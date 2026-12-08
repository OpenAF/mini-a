"use strict"

var browseHeading = document.getElementById("browse-heading")
var browseLogin = document.getElementById("browse-login")
var browseInput = document.getElementById("browse-token")
var browseStatus = document.getElementById("browse-status")
var browseContent = document.getElementById("browse-content")
var browseToken = ""
var browseRequest

// Provide the DOM helpers used by Studio's safe Markdown renderer.
function el(tag, text, parent) {
  var node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (parent) parent.append(node)
  return node
}

function button(parent, title, action) {
  var control = el("button", title, parent)
  control.type = "button"
  control.addEventListener("click", action)
  return control
}

// Keep browse destinations usable as ordinary links and in browser history.
function browseUrl(wiki, path, page, offset) {
  var query = new URLSearchParams()
  if (wiki) query.set("wiki", wiki)
  if (path) query.set(page ? "page" : "folder", path)
  if (offset > 0) query.set("offset", offset)
  var suffix = query.toString()
  return location.pathname + (suffix ? "?" + suffix : "")
}

function browseLink(parent, title, url, icon) {
  var link = withIcon(el("a", title, parent), icon)
  link.href = url
  link.addEventListener("click", function(event) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    browseNavigate(url)
  })
  return link
}

function browseNavigate(url) {
  history.pushState(null, "", url)
  renderBrowse(true)
}

// Read existing Studio resources with the same bearer authentication as the editor.
async function browseGet(path, signal) {
  var reply = await fetch("/api/v1/" + path, { headers: { Authorization: "Bearer " + browseToken }, signal: signal })
  var data = await reply.json()
  if (!reply.ok) {
    var error = new Error(data.error?.message || "Wiki request failed (HTTP " + reply.status + ")")
    error.status = reply.status
    throw error
  }
  return data
}

// Resolve relative Markdown links against the page and wiki links against the root.
function browseMarkdownLink(wiki, page, target, wikiLink) {
  var path = target.split("#")[0]
  if (!path) return
  try {
    path = decodeURIComponent(path)
  } catch (error) {
    browseStatus.textContent = "This link has an invalid path."
    return
  }
  var folder = /(?:^|\/)(?:\.|\.\.)$|\/$/.test(path)
  var parts = wikiLink || path.startsWith("/") ? [] : page.split("/").slice(0, -1)
  path.split("/").forEach(function(part) {
    if (part === "..") parts.pop()
    else if (part && part !== ".") parts.push(part)
  })
  if (parts[0]?.startsWith("@")) {
    browseStatus.textContent = "Wiki mounts are unavailable in Studio."
    return
  }
  path = parts.join("/")
  if (!folder && !/\.md$/i.test(path)) path += ".md"
  browseNavigate(browseUrl(wiki, path, !folder))
}

// Show the wiki and folders as breadcrumbs, with the current location as text.
function browseCrumbs(wiki, path) {
  var crumbs = el("nav", undefined, browseContent)
  crumbs.className = "row breadcrumbs"
  crumbs.setAttribute("aria-label", "Browse breadcrumbs")
  browseLink(crumbs, "Wikis", browseUrl(), "folder")
  el("span", "/", crumbs)
  var parts = path ? path.split("/") : []
  if (parts.length) browseLink(crumbs, wiki.name, browseUrl(wiki.id), "folder")
  else el("span", wiki.name, crumbs).setAttribute("aria-current", "page")
  parts.forEach(function(part, index) {
    el("span", "/", crumbs)
    if (index === parts.length - 1) el("span", part, crumbs).setAttribute("aria-current", "page")
    else browseLink(crumbs, part, browseUrl(wiki.id, parts.slice(0, index + 1).join("/")), "folder")
  })
  if (parts.length) {
    browseLink(browseContent, "Parent folder", browseUrl(wiki.id, parts.slice(0, -1).join("/")), "back").className = "browse-parent"
  }
}

// Render one folder or page at a time and cancel reads after navigation.
async function renderBrowse(moveFocus) {
  if (!browseToken) return
  if (browseRequest) browseRequest.abort()
  var request = new AbortController()
  browseRequest = request
  var signal = request.signal
  var query = new URLSearchParams(location.search)
  var id = query.get("wiki") || ""
  var page = query.get("page") || ""
  var path = page || query.get("folder") || ""
  var offset = Number(query.get("offset") || 0)
  var limit = 100
  var wikiApi = "wikis/" + encodeURIComponent(id)
  var paging = new URLSearchParams({ offset: offset, limit: limit })
  browseContent.replaceChildren()
  browseStatus.textContent = "Loading…"
  try {
    if (id && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) throw new Error("Invalid wiki ID.")
    var wiki = id ? await browseGet(wikiApi, signal) : null
    if (signal.aborted) return
    if (wiki) browseCrumbs(wiki, path)
    if (page && wiki) {
      var article = el("article", undefined, browseContent)
      article.className = "page-preview"
      var result = await browseGet(wikiApi + "/page?" + new URLSearchParams({ path: page }), signal)
      if (signal.aborted) return
      studioMarkdown(result.content, article, (target, wikiLink) => browseMarkdownLink(id, page, target, wikiLink))
    } else {
      paging.set("path", path)
      var listing = await browseGet(wiki ? wikiApi + "/children?" + paging : "wikis?" + paging, signal)
      if (signal.aborted) return
      if (!listing.items.length) el("p", wiki ? "Empty folder" : "No wikis on this page.", browseContent)
      var list = el("ul", undefined, browseContent)
      list.className = "browse-list"
      listing.items.forEach(function(entry) {
        var folder = entry.kind === "folder"
        var href = wiki ? browseUrl(id, entry.path, !folder) : browseUrl(entry.id)
        browseLink(el("li", undefined, list), entry.name + (folder ? "/" : ""), href, folder || !wiki ? "folder" : "pages")
      })
      if (offset > 0 || listing.truncated) {
        var nav = el("nav", undefined, browseContent)
        nav.setAttribute("aria-label", "Listing pages")
        if (offset > 0) browseLink(nav, "Previous", browseUrl(id, path, false, Math.max(0, offset - limit)), "back")
        if (listing.truncated) browseLink(nav, "Next", browseUrl(id, path, false, offset + limit), "open")
      }
    }
    browseStatus.textContent = ""
  } catch (error) {
    if (signal.aborted) return
    browseStatus.textContent = error.message
    if (error.status === 401) {
      browseToken = ""
      browseContent.hidden = true
      browseLogin.hidden = false
      browseInput.focus()
      return
    }
    if (!browseContent.firstChild) browseLink(browseContent, "All wikis", browseUrl(), "folder")
    button(browseContent, "Retry", () => renderBrowse(true))
  }
  if (moveFocus) {
    browseHeading.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }
}

// Strip the launch fragment before loading content and keep the token in memory.
function unlockBrowse(token) {
  browseToken = token
  browseInput.value = ""
  browseLogin.hidden = true
  browseContent.hidden = false
  renderBrowse(false)
}

browseLogin.addEventListener("submit", function(event) {
  event.preventDefault()
  unlockBrowse(browseInput.value.trim())
})
window.addEventListener("popstate", () => renderBrowse(false))
var browseLaunch = new URLSearchParams(location.hash.slice(1)).get("token")
if (browseLaunch) {
  history.replaceState(null, "", location.pathname + location.search)
  unlockBrowse(browseLaunch)
}
browseLaunch = null
