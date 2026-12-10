"use strict"

var tester = { token: "", session: "", info: null, calls: [], events: [], stats: {}, simulations: [],
  busy: false, page: "Tools", tabs: [], saved: [], encoding: "approx" }
var historyLimit = 10
var historyChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("mini-a-mcptest-history") : null

// Keep large responses in IndexedDB and separate histories by authenticated tester scope.
function openHistoryStorage() {
  return new Promise(function(resolve, reject) {
    var request = indexedDB.open("mini-a-mcptest-history", 1)
    request.onupgradeneeded = () => request.result.createObjectStore("calls", { keyPath: ["scope", "time", "id"] })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Commit mutations and retention together so two open tabs can't overwrite each other's changes.
function historyTransaction(db, scope, change) {
  return new Promise(function(resolve, reject) {
    var transaction = db.transaction("calls", change ? "readwrite" : "readonly")
    var store = transaction.objectStore("calls")
    var range = IDBKeyRange.bound([scope], [scope, []], false, true)
    var read
    transaction.onabort = () => reject(transaction.error)
    transaction.oncomplete = () => resolve(read.result.reverse().map(record => record.call))
    if (change?.add) {
      var call = change.add
      store.put({ scope: scope, time: call.time, id: call.id, call: call })
      var keys = store.getAllKeys(range)
      keys.onsuccess = function() {
        keys.result.slice(0, -historyLimit).forEach(key => store.delete(key))
        read = store.getAll(range)
      }
      return
    }
    if (change?.remove) store.delete([scope, change.remove.time, change.remove.id])
    else if (change) store.delete(range)
    read = store.getAll(range)
  })
}

// Drop a stale preview while leaving editable drafts and virtual sessions available.
function refreshHistory(calls) {
  tester.calls = calls
  var preview = tester.tabs.find(tab => tab.preview)
  if (preview && !calls.some(call => call.id === preview.call.id)) {
    var index = removeTab(preview)
    if (tester.activeTab === preview) {
      tester.activeTab = tester.tabs[Math.max(0, index - 1)]
      updateTabs()
      if (tester.page === "Tools") {
        page("Tools")
        var target = tester.activeTab?.entry || byId("history-link")
        target.focus()
        return
      }
    }
  }
  if (tester.page === "Call history") page("Call history")
  else refreshWorkspaceTree()
}

// Read the committed history when another tab changes it.
if (historyChannel) historyChannel.onmessage = async function(event) {
  var scope = tester.historyScope
  if (!tester.historyDB || event.data !== scope) return
  try {
    var calls = await historyTransaction(tester.historyDB, scope)
    if (scope === tester.historyScope) refreshHistory(calls)
  } catch (error) {
    if (scope === tester.historyScope) notice("Could not refresh browser history.", true)
  }
}

// Retain the tab's history when browser storage is disabled.
async function changeHistory(change) {
  var scope = tester.historyScope
  var calls
  if (tester.historyDB) {
    calls = await historyTransaction(tester.historyDB, scope, change)
    historyChannel?.postMessage(scope)
  } else if (change.add) calls = [change.add].concat(tester.calls).slice(0, historyLimit)
  else if (change.remove) calls = tester.calls.filter(call => call.id !== change.remove.id)
  else calls = []
  if (scope === tester.historyScope) refreshHistory(calls)
}

// Confirm and commit a history deletion before reporting success.
async function deleteHistory(call) {
  var message = call ? "Delete this call from history?" : "Clear all call history for this tester?"
  if (!confirm(message)) return
  var scope = tester.historyScope
  try {
    await changeHistory(call ? { remove: call } : {})
  } catch (error) {
    if (scope === tester.historyScope) notice("Could not delete browser history. Try again.", true)
    return
  }
  if (scope !== tester.historyScope) return
  if (tester.page === "Call history") byId("history-heading").focus()
  notice(call ? "History entry deleted." : "Call history cleared.")
}

// Send the launch credential and the separate tab handle only to this origin.
async function api(route, body) {
  var owner = tester.session
  var response = await fetch("/api/v1/tester/" + route, {
    method: body === undefined ? "GET" : "POST", cache: "no-store",
    headers: { Authorization: "Bearer " + tester.token, "X-Tester-Session": tester.session, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  var data = await response.json()
  if (!response.ok) {
    if (owner === tester.session && response.status === 410 && data.error?.code === "expired") {
      byId("body").hidden = true
      byId("dock-control").hidden = true
      byId("unlock").hidden = false
    }
    throw Error(data.error?.message || "Tester request failed")
  }
  return data
}

function uuid() {
  var bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + b.toString(16).padStart(2, "0")).join("")
}

// Follow an operation by ID; polling never resubmits the initial request.
async function operate(action, body) {
  if (tester.busy) throw Error("Finish the current operation first.")
  tester.busy = true
  tester.pendingTool = action === "call" ? body.name : null
  var session = tester.session
  var id = uuid()
  var activity = byId("activity")
  var promptId, login, task
  activity.replaceChildren()
  var progress = el("p", "Working…", activity)
  var interaction = el("div", undefined, activity)
  if (action === "connect") button(activity, "Cancel connection", async function() {
    await api("close", {})
    await newTabSession()
  })
  try {
    await api("run", Object.assign({}, body, { id: id, action: action }))
    while (session === tester.session) {
      var state = await api("state")
      if (session !== tester.session) throw Error("Connection changed")
      var run = state.run
      if (!run || run.id !== id) throw Error("The operation is no longer active")
      tester.events = state.events
      tester.stats = state.stats
      if (run.state !== "running") {
        if (run.resultBytes > 0) {
          progress.textContent = "Loading result…"
          run.value = await api("result?id=" + encodeURIComponent(id))
          if (session !== tester.session) throw Error("Connection changed")
        }
        tester.lastRun = run
        if (tester.page === "Stats") {
          tester.pendingTool = null
          page("Stats")
        }
        if (run.error) throw Error(run.error)
        return run.value
      }
      if (run.taskId && run.taskId !== task) {
        task = run.taskId
        progress.textContent = "Task " + task + " is running"
        button(activity, "Cancel task", () => api("cancel", { id: id }))
      }
      if (run.loginURL && run.loginURL !== login) {
        login = run.loginURL
        var authUrl = new URL(login)
        if (!["http:", "https:"].includes(authUrl.protocol)) throw Error("Invalid authorization URL")
        var link = el("a", "Open provider login · " + authUrl.host, interaction)
        link.href = login
        link.target = "_blank"
        link.rel = "noopener noreferrer"
      }
      if (state.prompt && promptId !== state.prompt.id) {
        promptId = state.prompt.id
        interaction.replaceChildren()
        inputRequest(interaction, state.prompt)
      } else if (promptId && !state.prompt) {
        promptId = null
        interaction.replaceChildren()
      }
      await new Promise(resolve => setTimeout(resolve, 350))
    }
    throw Error("Connection closed")
  } finally {
    if (session === tester.session) {
      tester.busy = false
      tester.pendingTool = null
      activity.replaceChildren()
    }
  }
}

function inputRequest(parent, prompt) {
  var box = el("fieldset", undefined, parent)
  el("legend", "The server needs your input", box)
  el("p", prompt.request.message, box)
  var read
  if (prompt.request.mode === "url") {
    var link = el("a", "Open " + new URL(prompt.request.url).host, box)
    link.href = prompt.request.url
    link.target = "_blank"
    link.rel = "noopener noreferrer"
  } else read = schemaForm(box, prompt.request.requestedSchema)
  ;["accept", "decline", "cancel"].forEach(function(action) {
    button(box, { accept: "Submit response", decline: "Decline", cancel: "Cancel" }[action], async function() {
      await api("answer", { id: prompt.id, action: action, content: action === "accept" && read ? read() : undefined })
      box.disabled = true
    })
  })
}

// Keep the tool draft mounted while browsing secondary destinations.
function page(name) {
  tester.page = name
  refreshWorkspaceTree()
  notice("")
  var toolPage = name === "Tools"
  var readOnly = ["Capabilities", "Stats", "Call flow"].includes(name)
  byId("connection").hidden = !toolPage || !!tester.info || !!tester.activeTab
  byId("open-requests").hidden = !toolPage || !tester.activeTab
  byId("request-workspace").hidden = !toolPage
  byId("choose-request").hidden = !toolPage || !tester.info || !!tester.activeTab
  var host = byId("secondary")
  var controls = byId("page-controls")
  controls.hidden = toolPage || readOnly
  host.hidden = toolPage
  controls.replaceChildren()
  host.replaceChildren()
  charts.forEach(function(chart) {
    if (!chart.canvas?.isConnected) {
      chart.destroy()
      charts.delete(chart)
    }
  })
  if (toolPage) return
  var display = el("div", undefined, host)
  var titles = { Converter: "Converted output", Prompts: "Prompt", Skills: "Skill", Resources: "Resource", Tasks: "Task status" }
  el("h2", titles[name] || name, display)
  var panel = el("div", undefined, controls)
  if (!controls.hidden && name !== "Call history") el("h2", name, panel)
  if (name === "Call flow") return callViews.flow(display, tester.events)
  if (name === "Converter") return converter(panel, display)
  if (name === "Virtual sessions") return sessionView(panel, display)
  if (name === "Call history") return historyView(panel, display)
  if (!tester.info) return el("p", "Connect to an MCP server first.", display)
  if (name === "Capabilities") {
    panel = display
    var info = tester.info
    el("p", [info.label, info.server.version, info.transport, info.protocol || "Protocol not reported"].filter(Boolean).join(" · "), panel)
    var table = dataTable(panel, ["Feature", "Negotiated support"])
    info.features.forEach(function(item) {
      var row = el("tr", undefined, table)
      el("td", item.feature, row)
      el("td", item.state, row)
    })
    var features = new Set(info.features.map(item => item.feature))
    function advertised(feature) {
      if (features.has(feature)) return
      var row = el("tr", undefined, table)
      el("td", feature, row)
      el("td", "Advertised by the server", row)
    }
    Object.keys(info.capabilities).filter(key => key !== "extensions").forEach(advertised)
    Object.keys(info.capabilities.extensions || {}).forEach(advertised)
    inspector(disclosure(panel, "Advertised capabilities and extensions"), info.capabilities)
  } else if (name === "Stats") statsView(display)
  else if (name === "Tasks") tasksView(panel, display)
  else browse(panel, name, display).catch(error => { if (panel.isConnected) el("p", error.message, display) })
}

async function newTabSession() {
  var token = tester.token
  var data = await api("open", {})
  if (tester.token !== token) return
  if (tester.instance !== data.instance || tester.historyScope !== data.historyScope) {
    tester.simulations = []
    tester.activeSim = undefined
  }
  if (tester.historyScope !== data.historyScope) {
    var db, calls
    try {
      db = await openHistoryStorage()
      calls = await historyTransaction(db, data.historyScope)
    } catch (error) {
      db?.close()
      db = null
      calls = []
    }
    if (tester.token !== token) {
      db?.close()
      return
    }
    tester.historyDB?.close()
    tester.historyDB = db
    tester.historyScope = data.historyScope
    tester.calls = calls
  }
  tester.instance = data.instance
  tester.session = data.session
  byId("dock-control").hidden = false
  byId("body").hidden = false
  byId("unlock").hidden = true
  tester.connections = data.connections
  tester.mermaid = data.mermaid
  tester.encodings = data.encodings
  tester.info = null
  tester.busy = false
  tester.events = []
  tester.stats = {}
  tester.lastRun = null
  tester.tabs = []
  tester.saved = []
  buildSavedList()
  tester.activeTab = null
  byId("activity").replaceChildren()
  byId("request-workspace").replaceChildren()
  byId("request-tabs").replaceChildren()
  byId("request-filter").value = ""
  buildRequestList()
  byId("connection-status").hidden = true
  connectionForm()
  page("Tools")
  if (!tester.historyDB) notice("Browser storage is unavailable. Call history will last for this tab only.", true)
}

function connectionForm() {
  var panel = byId("connection")
  panel.replaceChildren()
  el("h2", "Connect to a server", panel)
  var configured = field(panel, "Connection", [])
  tester.connections.forEach(item => { el("option", item.label, configured).value = item.id })
  el("option", "Enter an MCP URL", configured).value = ""
  var remote = el("div", undefined, panel)
  var url = field(remote, "MCP URL")
  url.type = "url"
  url.placeholder = "http://localhost:9090/mcp"
  var transport = field(disclosure(remote, "Connection options"), "Transport", ["Streamable HTTP", "SSE"])
  var auth = field(remote, "Authentication", ["None", "Bearer token", "OAuth 2"])
  var token = field(remote, "Bearer token")
  token.type = "password"
  var oauth = disclosure(remote, "OAuth settings")
  var grant = field(oauth, "Grant", ["Browser login", "Client credentials"])
  var client = field(oauth, "Client ID")
  var secret = field(oauth, "Client secret")
  secret.type = "password"
  var redirect = field(oauth, "Registered loopback callback URL")
  var scopes = field(oauth, "Scopes (space separated)")
  var scopeChoices = el("div", undefined, oauth)
  button(oauth, "Discover scopes", async function() {
    var data = await api("scopes", { url: url.value })
    scopeChoices.replaceChildren()
    if (!data.scopes.length) el("p", "No scopes advertised. Enter them above or use the provider default.", scopeChoices)
    data.scopes.forEach(function(scope) {
      var item = check(scopeChoices, scope)
      item.checked = scopes.value.split(/\s+/).includes(scope)
      item.onchange = function() {
        var selected = new Set(scopes.value.split(/\s+/).filter(Boolean))
        if (item.checked) selected.add(scope)
        else selected.delete(scope)
        scopes.value = Array.from(selected).join(" ")
      }
    })
  })
  function update() {
    remote.hidden = configured.value !== ""
    token.parentElement.hidden = auth.value !== "Bearer token"
    oauth.hidden = auth.value !== "OAuth 2"
  }
  auth.onchange = configured.onchange = update
  update()
  var connectButton = button(panel, "Connect", async function() {
    var info = await operate("connect", { connection: configured.value, url: url.value, transport: transport.value === "SSE" ? "sse" : "remote", auth: { None: "none", "Bearer token": "bearer", "OAuth 2": "oauth2" }[auth.value],
      token: token.value, clientId: client.value, clientSecret: secret.value, redirectURI: redirect.value, scope: scopes.value,
      grant: grant.value === "Browser login" ? "authorization_code" : "client_credentials" })
    tester.info = info
    token.value = secret.value = ""
    var badge = byId("connection-status")
    badge.textContent = info.label
    badge.title = "Server capabilities · " + (info.protocol || "Protocol not reported")
    badge.hidden = false
    buildRequestList()
    if (info.tools.length === 1) openTool(info.tools[0])
    else page("Tools")
  })
  connectButton.className = "primary"
  url.onkeydown = function(event) {
    if (event.key === "Enter") connectButton.click()
  }
}

// The sidebar opens a tool draft by name. Importing or replaying a request opens an independent copy.
function buildRequestList() {
  var list = byId("request-list")
  list.replaceChildren()
  if (!tester.info) return
  var tools = tester.info.tools
  byId("request-count").textContent = tools.length
  byId("choose-request").querySelector("p").textContent = tools.length ? "Select a tool in Requests or import a saved request." : "This server advertises no tools. Open Server to explore its other features."
  tools.forEach(function(tool) {
    var entry = withIcon(button(list, tool.name, () => openTool(tool)), "exchange")
    entry.dataset.treeKey = "tool-" + tool.name
    entry.title = tool.description || tool.name
  })
}

// Saved requests are named argument snapshots, scoped to the current connection in this browser tab.
function buildSavedList() {
  var list = byId("saved-requests")
  list.replaceChildren()
  byId("saved-branch").hidden = !tester.saved.length
  byId("saved-count").textContent = tester.saved.length
  tester.saved.forEach(function(saved) {
    var entry = withIcon(button(list, saved.name, function() {
      var draft = tester.tabs.find(tab => tab.saved === saved)
      if (draft) return activateTab(draft)
      openTool(saved.tool, saved.arguments, saved.name, saved)
    }), "pages")
    entry.dataset.treeKey = saved.id
    entry.title = saved.tool.name
  })
}

// A draft owns its live editor and latest response, including work that finishes in a background tab.
function createTab(label, preview) {
  var id = uuid()
  var panel = el("section", undefined, byId("request-workspace"))
  panel.className = "request-panel"
  panel.id = "panel-" + id
  panel.hidden = true
  panel.setAttribute("role", "tabpanel")
  panel.setAttribute("aria-labelledby", "tab-" + id)
  var tab = { id: id, label: label, panel: panel, preview: preview }
  var entry = button(byId("request-tabs"), undefined, () => activateTab(tab))
  entry.append(svgIcon(preview ? "clock" : "exchange"), el("span", label))
  entry.id = "tab-" + id
  entry.classList.toggle("history-preview", preview)
  entry.setAttribute("role", "tab")
  entry.setAttribute("aria-controls", panel.id)
  tab.entry = entry
  tester.tabs.push(tab)
  return tab
}

// Restore the selected draft or history preview without rebuilding editors or issuing a call.
function activateTab(tab) {
  tester.activeTab = tab
  updateTabs()
  page("Tools")
  if (tab) tab.entry.scrollIntoView({ block: "nearest", inline: "nearest" })
  byId("results-pane").scrollTop = 0
}

// Expose the active panel and keep an in-flight call available until it completes.
function updateTabs() {
  tester.tabs.forEach(function(tab) {
    var active = tab === tester.activeTab
    tab.panel.hidden = !active
    tab.entry.tabIndex = active ? 0 : -1
    tab.entry.setAttribute("aria-selected", String(active))
  })
  byId("close-request").disabled = !!tester.activeTab?.running
}

// Keep unsaved changes visible while switching among drafts.
function markEdited(tab, edited) {
  tab.dirty = edited
  tab.entry.toggleAttribute("data-edited", edited)
  tab.entry.title = edited ? tab.label + " · Unsaved changes" : tab.label
}

// Remove a tab and return its position so the caller can restore focus.
function removeTab(tab) {
  var index = tester.tabs.indexOf(tab)
  tab.panel.remove()
  tab.entry.remove()
  tester.tabs.splice(index, 1)
  return index
}

// Close a tab explicitly while keeping its captured exchange in History.
function closeTab(tab) {
  if (!tab || tab.running) return
  if (tab.dirty && !confirm("Close this tab and discard its edited arguments?")) return
  var index = removeTab(tab)
  activateTab(tester.tabs[Math.max(0, index - 1)])
  if (tester.activeTab) tester.activeTab.entry.focus()
  else (tester.info ? byId("requests-branch").querySelector("summary") : byId("home")).focus()
}

// Keep duplicate tabs distinguishable and show the actual tool beneath a user-supplied name.
function nameRequestTab(tab, name, heading) {
  var title = name
  var suffix = 2
  while (tester.tabs.some(other => other !== tab && other.label === title)) title = name + " (" + suffix++ + ")"
  tab.label = title
  tab.entry.querySelector("span").textContent = title
  heading.textContent = title
  if (title !== tab.tool.name) el("small", tab.tool.name, heading).className = "tool-target"
}

// Save an independent snapshot in this connection or download the existing named-request file format.
function requestSaveControls(tab, actions, heading, name, snapshot) {
  var tool = tab.tool
  var savePanel = el("div", undefined, tab.panel)
  savePanel.className = "save-request"
  savePanel.hidden = true
  var saveToggle = iconButton(actions, "Save", "save", "Save request options", function() {
    savePanel.hidden = !savePanel.hidden
    saveToggle.setAttribute("aria-expanded", String(!savePanel.hidden))
    if (!savePanel.hidden) fileName.focus()
  })
  savePanel.id = "save-" + tab.id
  saveToggle.setAttribute("aria-controls", savePanel.id)
  saveToggle.setAttribute("aria-expanded", "false")
  var fileName = field(savePanel, "Request name", null, name)
  var saveActions = el("div", undefined, savePanel)
  saveActions.className = "row"
  iconButton(saveActions, "Save", "save", "Save to sidebar", function() {
    var name = fileName.value.trim()
    if (!name) throw Error("Enter a request name")
    if (tester.saved.some(other => other !== tab.saved && other.name === name)) throw Error("Choose a different request name")
    var args = snapshot()
    if (!tab.saved) {
      tab.saved = { id: uuid(), tool: tool }
      tester.saved.push(tab.saved)
    }
    tab.saved.name = name
    tab.saved.arguments = args
    nameRequestTab(tab, name, heading)
    markEdited(tab, false)
    savePanel.hidden = true
    saveToggle.setAttribute("aria-expanded", "false")
    buildSavedList()
    refreshWorkspaceTree()
    remove.hidden = false
    tab.entry.scrollIntoView({ block: "nearest", inline: "nearest" })
    saveToggle.focus()
  })
  iconButton(saveActions, "Download", "download", "Download request JSON", function() {
    var name = fileName.value.trim() || tool.name
    saveJson(name, { version: 1, name: name, tool: tool.name, arguments: snapshot() })
  })
  var remove = iconButton(saveActions, "Remove", "trash", "Remove saved request", function() {
    if (!tab.saved || !confirm("Remove this request from the sidebar?")) return
    tester.saved = tester.saved.filter(item => item !== tab.saved)
    tab.saved = undefined
    remove.hidden = true
    buildSavedList()
    refreshWorkspaceTree()
  })
  remove.hidden = !tab.saved
  el("small", "Saved for this connection. Download a copy to use it later.", savePanel)
}

// Build the guided request editor once and keep it mounted while other tabs are visible.
function openTool(tool, args, label, saved) {
  var existing = tester.tabs.filter(tab => tab.tool === tool && !tab.saved)
  if (args === undefined && existing.length) return activateTab(existing.find(tab => tab === tester.activeTab) || existing[0])
  var tab = createTab(label || tool.name, false)
  tab.tool = tool
  tab.saved = saved
  var top = el("div", undefined, tab.panel)
  top.className = "row tool-toolbar"
  var heading = el("h2", undefined, top)
  nameRequestTab(tab, label || tool.name, heading)
  var actions = el("div", undefined, top)
  actions.className = "request-actions"
  requestSaveControls(tab, actions, heading, label || tool.name, snapshot)
  var fieldsBox = disclosure(tab.panel, "Request arguments")
  fieldsBox.open = true
  var form = el("div", undefined, fieldsBox)
  if (tool.description) el("p", tool.description, form)
  el("small", tool.testerAccess + " · server annotations", form)
  tab.result = el("div", undefined, tab.panel)
  tab.result.className = "tab-result"
  var emptyResponse = el("p", "Send the request to see its response.", tab.result)
  emptyResponse.className = "muted"
  form.addEventListener("input", () => markEdited(tab, true))
  form.addEventListener("change", () => markEdited(tab, true))
  var controls = el("fieldset", undefined, form)
  el("legend", "Arguments", controls)
  var fields = el("div", undefined, controls)
  var read
  // Restore typed arguments in the shared schema editor.
  function fill(value) {
    fields.replaceChildren()
    read = schemaForm(fields, tool.inputSchema, value)
  }
  fill(args)
  var paste = disclosure(controls, "Paste arguments")
  var format = field(paste, "Input format", testerFormats.concat("text"))
  var source = textArea(paste, "Source")
  var strings = Object.entries(tool.inputSchema?.properties || {}).filter(pair => pair[1].type === "string" && !pair[1].enum).map(pair => pair[0])
  var dest = field(paste, "Text destination", strings)
  dest.parentElement.hidden = true
  format.onchange = () => { dest.parentElement.hidden = format.value !== "text" }
  iconButton(paste, "Apply", "check", "Use arguments", async function() {
    if (format.value === "text") {
      if (!dest.value || !read.setText) throw Error("This tool has no string argument for plain text")
      read.setText(dest.value, source.value)
      paste.open = false
      return
    }
    var editor = read
    var value = (await api("convert", { source: source.value, from: format.value, to: "json" })).value
    if (editor !== read || !fields.isConnected) return
    if (!value || Array.isArray(value) || typeof value !== "object") throw Error("Tool arguments must be a map")
    await api("validate", { name: tool.name, arguments: value })
    if (editor !== read || !fields.isConnected) return
    fill(value)
    paste.open = false
  })
  tab.fill = fill
  var output = tab.result

  // Start a fresh draft on this tab while keeping any saved request and call history available.
  var reset = iconButton(actions, "Reset", "reset", "Reset request", function() {
    fill()
    format.selectedIndex = 0
    source.value = ""
    dest.selectedIndex = 0
    dest.parentElement.hidden = true
    paste.open = false
    output.replaceChildren(emptyResponse)
    fieldsBox.open = true
    markEdited(tab, !!tab.saved)
    notice("")
    var firstField = fields.querySelector("input:not(:disabled), select:not(:disabled), textarea:not(:disabled)")
    if (firstField) firstField.focus()
  })

  var go = iconButton(actions, "Send", "play", "Send request", async function() {
    if (tester.busy) throw Error("Finish the current operation first.")
    var args = snapshot()
    if ((tool.annotations?.destructiveHint || tool.metadata?.destructiveHint) && !confirm("Run the potentially destructive tool " + tool.name + "?")) return
    var owner = tester.session
    page("Tools")
    tab.running = go.disabled = reset.disabled = controls.disabled = true
    fieldsBox.open = false
    updateTabs()
    var pending = { name: tool.name, server: tester.info.label, arguments: args, time: Date.now() }
    output.replaceChildren()
    var response = exchange(output, pending, false)
    el("p", "Waiting for the server…", response).setAttribute("role", "status")
    try {
      tester.lastRun = null
      var result
      try {
        result = await operate("call", { name: tool.name, arguments: args, streamResult: true })
      } catch (error) {
        if (owner !== tester.session) return
        if (!tester.lastRun?.tool) throw error
        result = { isError: true, content: [{ type: "text", text: error.message }] }
      }
      if (owner !== tester.session) return
      var item = { id: tester.lastRun.id, time: tester.lastRun.start, server: tester.info.label, name: tool.name, arguments: args, result: result,
        omitted: tester.lastRun.omitted, outcome: tester.lastRun.state,
        session: tester.session, events: tester.events.filter(event => event.run === tester.lastRun.id),
        description: tool.description || "", schema: tool.inputSchema || {}, elapsed: tester.lastRun.end - tester.lastRun.start }
      if (!tab.saved) markEdited(tab, false)
      var saving = changeHistory({ add: item }).catch(function() {
        if (owner === tester.session) notice("Could not save this call to browser history. The response is still in its request tab.", true)
      })
      var requestOpen = output.querySelector("details")?.open
      output.replaceChildren()
      showCall(output, item, false)
      if (requestOpen) output.querySelector("details").open = true
      await saving
    } catch (error) {
      if (owner === tester.session) {
        response.replaceChildren()
        el("h3", "Error response", response)
        el("p", error.message, response).className = "error"
      }
    } finally {
      tab.running = go.disabled = reset.disabled = controls.disabled = false
      if (owner === tester.session) updateTabs()
    }
  })
  go.className = "primary"
  // Reveal invalid fields even when the editor was folded after a previous send.
  function snapshot() {
    try { return JSON.parse(JSON.stringify(read())) } catch (error) {
      fieldsBox.open = true
      throw error
    }
  }

  var metadata = disclosure(form, "Tool details")
  metadata.ontoggle = function() {
    if (metadata.open && metadata.children.length === 1) tree(metadata, tool)
  }
  activateTab(tab)
  if (args !== undefined) (fields.querySelector("input:not(:disabled), select:not(:disabled), textarea:not(:disabled)") || tab.entry).focus()
}

// One replaceable history preview keeps the submitted arguments and captured response together.
function openHistory(call) {
  var tab = tester.tabs.find(item => item.preview) || createTab(call.name, true)
  if (tab.call !== call) {
    tab.call = call
    tab.panel.replaceChildren()
    tab.label = call.name + " · " + new Date(call.time).toLocaleTimeString()
    tab.entry.querySelector("span").textContent = tab.label
    tab.entry.title = "History · " + call.server + " · " + tab.label
    showCall(tab.panel, call, true)
  }
  activateTab(tab)
}

// A single exchange binds an immutable request to its response as the next draft changes.
function exchange(host, item, history) {
  var heading = el("div", undefined, host)
  heading.className = "row exchange-heading"
  var title = el("h2", history ? item.name : "Response", heading)
  if (history) {
    withIcon(title, "clock")
    var tool = item.session === tester.session && tester.info?.tools.find(tool => tool.name === item.name)
    if (tool) iconButton(heading, "Edit as new", "edit", "Edit as new request", () => openTool(tool, item.arguments))
    iconButton(heading, "Delete entry", "trash", "Delete history entry", () => deleteHistory(item)).classList.add("danger")
  }
  if (item.outcome) el("strong", item.outcome === "failed" || item.result?.isError ? "Failed" : "Completed", heading).className = "response-status"
  el("small", [item.server, new Date(item.time).toLocaleTimeString(),
    item.elapsed === undefined ? "" : item.elapsed + " ms", history && item.session !== tester.session ? "Previous connection" : ""].filter(Boolean).join(" · "), host)
  var count = Object.keys(item.arguments).length
  var request = disclosure(host, "Sent arguments (" + count + ")")
  var response = el("div", undefined, host)
  response.className = "exchange-response"
  request.addEventListener("toggle", function() {
    if (!request.open || request.children.length > 1) return
    tree(request, item.arguments)
  })
  return response
}

function showCall(host, item, history = true) {
  var response = exchange(host, item, history)
  var body = el("div")
  if (item.omitted) el("p", item.omitted, body)
  else inspector(body, item.result, true)
  if (history) el("h3", "Response", response)
  var actions = el("div", undefined, response)
  actions.className = "row response-views"
  actions.setAttribute("role", "group")
  actions.setAttribute("aria-label", "Response views")
  var detail = el("div", undefined, response)
  response.append(body)
  var views = []
  function view(label, icon, title, draw) {
    var control = iconButton(actions, label, icon, title, function() {
      views.forEach(node => node.setAttribute("aria-pressed", String(node === control)))
      body.hidden = !!draw
      detail.replaceChildren()
      if (draw) return draw()
    })
    control.setAttribute("aria-pressed", String(!draw))
    views.push(control)
  }
  view("Body", "pages", "View response body")
  view("Flow", "graph", "View call flow", () => callViews.flow(detail, item.events))
  if (item.omitted) return
  view("Tokens", "tokens", "Compare token use", () => comparison(detail, item))
  iconButton(actions, "Group", "add", "Add to virtual session", () => addToSession(item))
}

function converter(panel, display) {
  var from = field(panel, "From", testerFormats.concat("text"))
  var source = textArea(panel, "Source")
  var to = field(panel, "To", ["toon", "pretty", "yaml", "slon"])
  to.options[1].textContent = "JSON"
  var output = el("div", undefined, display)
  el("p", "Choose a format and convert your source to see the output here.", output).className = "muted"
  button(panel, "Convert", async function() {
    var target = to.value
    var result = await api("convert", { from: from.value, source: source.value, to: target })
    if (!output.isConnected) return
    output.replaceChildren()
    sourceBlock(output, result.text, target)
    var draft = tester.activeTab
    if (draft?.fill && result.value && typeof result.value === "object" && !Array.isArray(result.value)) button(output, "Use as arguments", async function() {
      await api("validate", { name: draft.tool.name, arguments: result.value })
      if (!tester.tabs.includes(draft)) return
      draft.fill(result.value)
      markEdited(draft, true)
      activateTab(draft)
    })
  }).className = "primary"
}

// Resource reads, skill verification and prompt retrieval use the current dedicated client.
async function browse(panel, name, display) {
  var key = name.toLowerCase()
  var caps = tester.info.capabilities
  if (!(name === "Skills" ? caps.extensions?.["io.modelcontextprotocol/skills"] : caps[key])) {
    el("p", "This server does not advertise " + name.toLowerCase() + ".", display)
    return
  }
  var result = await operate(key, {})
  if (!panel.isConnected) return
  if (!Array.isArray(result?.[key])) return inspector(display, result)
  var items = result[key]
  var pick = field(panel, "Choose " + name.toLowerCase().replace(/s$/, ""), [])
  el("option", "Choose…", pick).value = ""
  items.forEach((item, index) => { el("option", item.frontmatter?.name || item.name || item.uri, pick).value = index })
  if (!items.length) el("p", "No entries advertised.", panel)
  var editor = el("div", undefined, panel)
  var output = el("div", undefined, display)
  if (items.length) el("p", "Choose an entry to inspect it here.", output).className = "muted"
  pick.onchange = async function() {
    editor.replaceChildren()
    output.replaceChildren()
    if (pick.value === "") return
    var item = items[Number(pick.value)]
    var detail = el("div", undefined, output)
    try {
      if (name === "Skills") {
        var file = field(editor, "Skill file", [])
        ;(item.resources || []).forEach(resource => { el("option", resource.uri, file).value = resource.uri })
        file.value = item.uri
        var doc = el("div", undefined, detail)
        preview(detail, "Skill metadata", item.frontmatter)
        async function openFile(uri) {
          var data = await operate("skillFile", { skill: item.uri, uri: uri })
          if (!detail.isConnected || file.value !== uri) return
          doc.replaceChildren()
          if (/\.md$/i.test(uri)) markdown(doc, data.text, function(target) {
            var next = new URL(target, uri).href
            if (!(item.resources || []).some(r => r.uri === next)) throw Error("Reference is outside this skill's manifest")
            file.value = next
            return openFile(next)
          })
          el("pre", data.text, disclosure(doc, "Source"))
        }
        file.onchange = () => openFile(file.value).catch(error => notice(error.message, true))
        button(editor, "Verify all files", async function() {
          inspector(detail, await operate("verify", { skill: item.uri }))
        })
        await openFile(item.uri)
      } else if (name === "Prompts") {
        el("p", item.description || "", editor)
        var schema = { type: "object", properties: {}, required: [], additionalProperties: false }
        ;(item.arguments || []).forEach(function(arg) {
          Object.defineProperty(schema.properties, arg.name, { value: { type: "string", description: arg.description }, enumerable: true })
          if (arg.required) schema.required.push(arg.name)
        })
        var read = schemaForm(editor, schema)
        el("p", "Choose Get prompt to see its messages.", detail).className = "muted"
        iconButton(editor, "Get prompt", "play", "Get prompt", async function() {
          var data = await operate("prompt", { name: item.name, arguments: read() })
          detail.replaceChildren()
          ;(data.messages || []).forEach(function(msg) {
            el("h4", msg.role, detail)
            if (msg.content?.type === "text") markdown(detail, msg.content.text)
            else tree(detail, msg.content)
          })
          inspector(disclosure(detail, "Full response"), data)
        })
      } else {
        var data = await operate("resource", { uri: item.uri })
        resourceResult(detail, data)
      }
    } catch (error) { if (detail.isConnected) el("p", error.message, detail) }
  }
  if (name === "Resources") {
    var box = disclosure(panel, "Resource templates")
    button(box, "List templates", async function() {
      var data = await operate("templates", {})
      output.replaceChildren()
      inspector(output, data.resourceTemplates || data)
    })
    var uri = field(box, "Concrete resource URI")
    button(box, "Read URI", async function() {
      var data = await operate("resource", { uri: uri.value })
      output.replaceChildren()
      resourceResult(output, data)
    })
  }
}

function resourceResult(host, data) {
  ;(data.contents || []).forEach(function(block) {
    if (isSequenceSource(block.text)) diagram(host, block.text.trim())
    else if (typeof block.text === "string" && /markdown/i.test(block.mimeType || "")) markdown(host, block.text)
    else tree(host, block.text === undefined ? block : block.text)
  })
  inspector(disclosure(host, "Full response"), data)
}

function tasksView(panel, display) {
  var id = field(panel, "Task ID", null, tester.lastRun?.taskId || "")
  var out = el("div", undefined, display)
  el("p", "Enter a task ID to inspect its status.", out).className = "muted"
  ;["task", "cancelTask"].forEach(function(action) {
    button(panel, action === "task" ? "Get task status" : "Cancel task", async function() {
      if (action === "cancelTask" && !confirm("Request cancellation of this task?")) return
      var result = await operate(action, { taskId: id.value })
      out.replaceChildren()
      inspector(out, result)
    })
  })
}

// Manage the stored calls and group selected captures into a virtual session.
function historyView(panel, display) {
  display.replaceChildren()
  var toolbar = el("div", undefined, display)
  toolbar.className = "row exchange-heading"
  var heading = el("h2", "Call history", toolbar)
  heading.id = "history-heading"
  heading.tabIndex = -1
  if (!tester.calls.length) {
    el("p", "No calls in history.", display).className = "muted"
    return
  }
  iconButton(toolbar, "Clear history", "trash", "Clear call history", () => deleteHistory()).classList.add("danger")
  var capture = el("div", undefined, display)
  showCall(capture, tester.calls[0])

  el("h2", "Group calls", panel)
  var selected = []
  var all = check(panel, "Select all")
  var group
  function selectionChanged() {
    var eligible = selected.filter(item => !item.check.disabled)
    var count = eligible.filter(item => item.check.checked).length
    all.disabled = eligible.length === 0
    all.checked = eligible.length > 0 && count === eligible.length
    all.indeterminate = count > 0 && count < eligible.length
    group.disabled = count === 0
  }
  all.onchange = function() {
    selected.forEach(item => { if (!item.check.disabled) item.check.checked = all.checked })
    selectionChanged()
  }
  tester.calls.forEach(function(call) {
    var row = el("div", undefined, panel)
    row.className = "row"
    var pick = check(row, call.name + " · " + new Date(call.time).toLocaleTimeString())
    pick.title = call.server + " · " + call.elapsed + " ms"
    pick.disabled = !!call.omitted
    pick.onchange = selectionChanged
    selected.push({ call: call, check: pick })
    iconButton(row, "View", "search", "Inspect result", function() {
      capture.replaceChildren()
      showCall(capture, call)
    })
  })
  group = iconButton(panel, "Group", "add", "Group selected calls", function() {
    var items = selected.filter(item => item.check.checked).reverse().map(item => item.call)
    if (!items.length) throw Error("Select at least one call")
    addToSession(items)
  })
  selectionChanged()
}

function statsView(panel) {
  var summary = callViews.statistics(panel, tester.info.tools, tester.stats, tester.pendingTool)
  iconButton(panel, "Download", "download", "Download stats JSON", () => saveJson("mcp-stats", Object.assign({ server: tester.info.label, protocol: tester.info.protocol }, summary)))
}

// Restore browser history only after the launch credential has been accepted.
async function unlock(token) {
  if (tester.unlocking) return
  tester.unlocking = true
  tester.token = token
  try {
    await newTabSession()
    byId("token").value = ""
  } catch (error) {
    notice(error.message, true)
  } finally {
    tester.unlocking = false
  }
}

// Position the controls independently from the result being inspected.
MiniAPaneDock({ workspace: byId("body"), header: byId("dock-control"), menuBounds: document.documentElement,
  controls: "controls-pane", menuId: "tester-dock-options", label: "controls pane", key: "mini-a-mcptest",
  wide: "left", narrow: "top", size: 30, sideMinimum: 15, breakpoint: "(max-width:760px)" })

// Start with the focused workspace. Theme changes apply to mounted trees and charts.
byId("unlock").onsubmit = function(event) {
  event.preventDefault()
  unlock(byId("token").value)
}
byId("connection-status").onclick = () => page("Capabilities")
// Tab controls also work with the keyboard. Arrow keys move focus and selection together.
withIcon(byId("close-request"), "cross")
byId("close-request").onclick = () => closeTab(tester.activeTab)
byId("request-tabs").addEventListener("keydown", function(event) {
  var tabs = tester.tabs
  var index = tabs.findIndex(tab => tab.entry === event.target)
  if (index < 0) return
  var target
  if (event.key === "ArrowRight") target = tabs[(index + 1) % tabs.length]
  else if (event.key === "ArrowLeft") target = tabs[(index + tabs.length - 1) % tabs.length]
  else if (event.key === "Home") target = tabs[0]
  else if (event.key === "End") target = tabs[tabs.length - 1]
  else if (event.key === "Delete") closeTab(tabs[index])
  else return
  event.preventDefault()
  if (target) {
    activateTab(target)
    target.entry.focus()
  }
})

// Import the existing test format as its own editable tab on the selected connection.
var imported = disclosure(byId("request-import"), "Import request")
importFile(imported, "Request file", async function(file) {
  var owner = tester.session
  var tool = tester.info?.tools.find(item => item.name === file.tool)
  if (file.version !== 1 || !tool || !file.arguments || Array.isArray(file.arguments) || typeof file.arguments !== "object") throw Error("Choose a version 1 test for an advertised tool")
  await api("validate", { name: tool.name, arguments: file.arguments })
  if (owner !== tester.session) return
  imported.open = false
  openTool(tool, file.arguments, typeof file.name === "string" ? file.name : undefined)
})

byId("home").onclick = () => activateTab(null)
byId("history-link").onclick = function() {
  page("Call history")
  byId("results-pane").scrollTop = 0
}
byId("sessions-link").onclick = () => page("Virtual sessions")
withIcon(byId("home"), "open")
withIcon(byId("requests-branch").querySelector("summary"), "folder")
withIcon(byId("saved-branch").querySelector("summary"), "save")
withIcon(byId("history-link"), "settings")
;[["flow-link", "graph"], ["stats-link", "stats"], ["converter-link", "sync"]].forEach(function(pair) {
  var link = withIcon(byId(pair[0]), pair[1])
  link.onclick = () => page(link.dataset.page)
})
withIcon(byId("sessions-link"), "settings")
withIcon(byId("calls-branch").querySelector("summary"), "clock")
withIcon(byId("sessions-branch").querySelector("summary"), "graph")
withIcon(byId("explore").querySelector("summary"), "folder")
var destinations = { Capabilities: "info", Prompts: "edit", Resources: "folder", Skills: "pages", Tasks: "jobs" }
Object.keys(destinations).forEach(function(name) {
  var entry = withIcon(button(byId("menu"), name, () => page(name)), destinations[name])
  entry.dataset.page = name
})

// Disconnect belongs to the server and is available even when it advertises no tools.
var disconnect = iconButton(byId("menu"), "Disconnect", "disconnect", "Disconnect", async function() {
  if ((tester.busy || tester.saved.length || tester.tabs.some(tab => tab.dirty)) && !confirm("Disconnect and clear this connection’s drafts and saved requests?")) return
  await api("close", {})
  await newTabSession()
})

// Filter only the request and history lists. Restore disclosure state when the search is cleared.
function filterRequests() {
  var query = byId("request-filter").value.trim().toLowerCase()
  var count = 0
  ;["request-list", "recent-calls", "saved-requests"].forEach(function(id) {
    var list = byId(id)
    var branch = list.closest("details")
    var matches = 0
    Array.from(list.children).forEach(function(entry) {
      entry.hidden = !!query && !(entry.textContent + " " + entry.title).toLowerCase().includes(query)
      if (!entry.hidden) matches++
    })
    count += matches
    if (query) {
      if (!branch.hasAttribute("data-before-filter")) branch.dataset.beforeFilter = String(branch.open)
      if (matches) branch.open = true
    } else if (branch.hasAttribute("data-before-filter")) {
      branch.open = branch.dataset.beforeFilter === "true"
      delete branch.dataset.beforeFilter
    }
  })
  byId("filter-empty").hidden = !query || count > 0
}
byId("request-filter").oninput = filterRequests

// Update the dynamic branches without replacing the disclosure controls or losing keyboard focus.
function refreshWorkspaceTree() {
  var nav = byId("workspace-tree")
  var focused = document.activeElement?.dataset.treeKey
  var calls = byId("recent-calls")
  byId("requests-branch").hidden = !tester.info
  byId("request-filter").hidden = !tester.info && !tester.calls.length
  byId("home").hidden = !!tester.info
  disconnect.hidden = !tester.info
  var sessions = byId("saved-sessions")
  calls.replaceChildren()
  sessions.replaceChildren()
  byId("calls-count").textContent = tester.calls.length
  byId("sessions-count").textContent = tester.simulations.length
  tester.calls.forEach(function(call) {
    var entry = withIcon(button(calls, call.name, () => openHistory(call)), call.outcome === "failed" || call.result?.isError ? "cross" : "check")
    entry.dataset.treeKey = call.id
    entry.title = call.name + " · " + call.server + " · " + call.elapsed + " ms"
    el("small", new Date(call.time).toLocaleTimeString(), entry)
  })
  tester.simulations.forEach(function(session, index) {
    var entry = withIcon(button(sessions, session.name, function() {
      tester.activeSim = index
      page("Virtual sessions")
    }), "graph")
    entry.dataset.treeKey = "session-" + index
  })
  filterRequests()
  var key
  if (tester.page === "Virtual sessions" && tester.simulations[tester.activeSim]) key = "session-" + tester.activeSim
  if (tester.page === "Tools" && tester.activeTab) {
    var tab = tester.activeTab
    key = tab.preview ? tab.call.id : tab.saved?.id || "tool-" + tab.tool.name
  }
  nav.querySelectorAll("button").forEach(function(entry) {
    var active = key ? entry.dataset.treeKey === key : entry.dataset.page === tester.page
    if (active) {
      entry.setAttribute("aria-current", "page")
      var branch = entry.closest("details")
      if (branch) branch.open = true
    } else entry.removeAttribute("aria-current")
    if (focused && focused === entry.dataset.treeKey) entry.focus()
  })
}

// Native disclosures support Enter/Space; arrows also move between visible branches and leaves.
byId("workspace-tree").addEventListener("keydown", function(event) {
  var node = event.target.closest("summary,button")
  if (!node) return
  var branch = node.closest("details")
  var entries = Array.from(this.querySelectorAll("summary,button")).filter(item => item.getClientRects().length)
  var index = entries.indexOf(node)
  if (event.key === "ArrowRight" && node.tagName === "SUMMARY") {
    if (branch.open && entries[index + 1]) entries[index + 1].focus()
    branch.open = true
  } else if (event.key === "ArrowLeft" && branch) {
    if (node.tagName === "SUMMARY") branch.open = false
    else branch.querySelector("summary").focus()
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    entries[Math.max(0, Math.min(entries.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))].focus()
  } else if (event.key === "Home" || event.key === "End") {
    entries[event.key === "Home" ? 0 : entries.length - 1].focus()
  } else return
  event.preventDefault()
})

function refreshAppearance() {
  byId("theme").replaceChildren(svgIcon(isDark() ? "moon" : "sun"))
  document.body.classList.toggle("markdown-body-dark", isDark())
  document.querySelectorAll(".tester-source code").forEach(node => node.classList.toggle("hljs_dark", isDark()))
  document.querySelectorAll(".json-view").forEach(node => node.classList.toggle("njsmap_dark", isDark()))
  document.querySelectorAll("[data-tester-diagram]").forEach(node => node.refreshDiagram())
  if (tester.page === "Stats") page("Stats")
}
byId("theme").onclick = function() {
  var mode = document.documentElement.dataset.theme
  var next = !mode ? (isDark() ? "light" : "dark") : mode === "dark" ? "light" : "system"
  if (next === "system") delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = next
  try { localStorage.setItem("mini-a-studio-theme", next) } catch (ignore) {}
  refreshAppearance()
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", refreshAppearance)
refreshAppearance()
var fragment = new URLSearchParams(location.hash.slice(1))
if (fragment.has("token")) {
  history.replaceState(null, "", location.pathname)
  unlock(fragment.get("token"))
}

// Release a closed tab's client. Idle expiry also covers interrupted browsers.
window.addEventListener("pagehide", function(event) {
  if (!event.persisted && tester.session) fetch("/api/v1/tester/close", {
    method: "POST", keepalive: true, headers: { Authorization: "Bearer " + tester.token, "X-Tester-Session": tester.session }
  }).catch(function() {})
})
