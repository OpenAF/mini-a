/* Studio uses a single authenticated client; token is held only in memory. */
"use strict";
const StudioActivity = {
  requests: new Set(),
  timer: null,
  begin(path, method, queued = false, cancel) {
    const request = { path, method, cancel, queuedAt: Date.now(), startedAt: queued ? null : Date.now() };
    this.requests.add(request);
    this.render();
    if (this.timer === null) this.timer = setInterval(() => this.render(), 1000);
    return request;
  },
  start(request) {
    request.startedAt = Date.now();
    this.render();
  },
  finish(request) {
    this.requests.delete(request);
    request.item?.remove();
    if (!this.requests.size) { clearInterval(this.timer); this.timer = null; }
    this.render();
  },
  render() {
    const node = document.getElementById("studio-activity");
    node.hidden = this.requests.size === 0;
    const text = this.requests.size > 1 ? "Processing requests… (" + this.requests.size + " pending)" : "Processing request…";
    const status = document.getElementById("studio-activity-text");
    if (status.textContent !== text) status.textContent = text;
    const cancelAll = document.getElementById("studio-activity-cancel");
    if (cancelAll) cancelAll.onclick = () => { for (const request of this.requests) request.cancel?.(); };
    const list = document.getElementById("studio-activity-requests");
    if (typeof StudioIndicators !== "undefined") StudioIndicators.requests(this.requests.size);
    const elapsed = since => Math.floor((Date.now() - since) / 1000) + "s";
    for (const request of this.requests) {
      if (!request.item) {
        request.item = document.createElement("li");
        const path = document.createElement("code");
        path.textContent = request.method + " " + request.path;
        request.timing = document.createElement("span");
        request.item.append(path, request.timing);
        if (request.cancel) {
          const cancel = document.createElement("button");
          cancel.type = "button"; cancel.textContent = "Cancel";
          cancel.title = "Stop waiting for this request. Server work already started may continue.";
          cancel.onclick = () => { cancel.disabled = true; request.cancel(); };
          request.item.append(cancel);
        }
        list.append(request.item);
      }
      const timing = request.startedAt === null ? "Queued · waiting " + elapsed(request.queuedAt) : "Running · " + elapsed(request.startedAt);
      if (request.timing.textContent !== timing) request.timing.textContent = timing;
    }
  }
};
// A fetch rejected before any HTTP response (Safari: "Load failed", Chrome:
// "Failed to fetch"), e.g. a reused keep-alive socket the server already
// closed, or a backgrounded tab. Never a user cancel or an HTTP error status.
function isTransientNetworkError(error) {
  return !!error && error.name === "TypeError" && error.status === undefined;
}
const StudioApi = {
  token: "",
  tail: Promise.resolve(),
  request(path, method = "GET", body, options = {}) {
    return this.perform(path, method, options, signal => this.send(path, method, body, signal), true);
  },
  perform(path, method, options, send, queued = false) {
    const controller = new AbortController();
    let activity, rejectCancellation;
    const cancelled = new Promise((resolve, reject) => { rejectCancellation = reject; });
    const cancel = () => {
      if (controller.signal.aborted) return;
      const error = new Error(activity?.startedAt === null ? "Queued request cancelled before it was sent." : "Request cancelled. Server work already started may continue; check Activity before retrying changes.");
      error.name = "AbortError";
      controller.abort(error); rejectCancellation(error);
    };
    activity = options.silent ? null : StudioActivity.begin(path, method, queued, cancel);
    options.signal?.addEventListener("abort", cancel, { once: true });
    if (options.signal?.aborted) cancel();
    const operation = (queued ? this.tail : Promise.resolve()).then(() => {
      controller.signal.throwIfAborted();
      if (activity) StudioActivity.start(activity);
      return send(controller.signal);
    });
    if (queued) this.tail = operation.catch(() => {});
    return Promise.race([operation, cancelled]).finally(() => {
      options.signal?.removeEventListener("abort", cancel);
      if (activity) StudioActivity.finish(activity);
    });
  },
  async send(path, method = "GET", body, signal) {
    var headers = { Authorization: "Bearer " + this.token, "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }
    if (/\/mcp\//.test(path)) headers["X-Studio-Session"] = this.mcpSession
    const response = await fetch("/api/v1/" + path, { method, signal, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    const result = await response.json();
    signal?.throwIfAborted();
    if (!response.ok) { const error = new Error(result.error?.message || "Request failed"); error.details = result.error?.details; error.status = response.status; throw error; }
    if (method !== "GET" && !/\/knowledge\/(answer|query|status|gaps)$/.test(path)) {
      const match = /^wikis\/([^/?]+)/.exec(path);
      if (match && !(method === "DELETE" && path === "wikis/" + match[1])) SummaryCache.invalidate(decodeURIComponent(match[1]));
      else if (match) SummaryCache.entries.delete(decodeURIComponent(match[1]));
      else if (path.startsWith("jobs/")) SummaryCache.invalidateAll();
    } else if (/^jobs\/[^/?]+$/.test(path) && result.wikiId && terminalStates.includes(result.status) && !SummaryCache.completedJobs.has(result.id)) {
      SummaryCache.completedJobs.add(result.id);
      SummaryCache.invalidate(result.wikiId);
    }
    return result;
  },
  async background(path) {
    // Share the server-safe queue with interactive calls, yielding between reads.
    for (let attempt = 0; ; attempt++) {
      await new Promise(resolve => setTimeout(resolve, attempt ? attempt * 500 : 0));
      try { return await this.request(path, "GET", undefined, { silent: true }); }
      catch (error) { if (!(error.status === 423 || isTransientNetworkError(error)) || attempt >= 3) throw error; }
    }
  },
  async raw(path, options = {}, consume, queued = false) {
    const { silent = false, ...fetchOptions } = options;
    return this.perform(path, options.method || "GET", options, async signal => {
      const response = await fetch("/api/v1/" + path, { ...fetchOptions, signal, headers: { ...fetchOptions.headers, Authorization: "Bearer " + this.token } });
      if (!response.ok) {
        var problem = (await response.json()).error || {}
        var error = new Error(problem.message || "Request failed")
        error.code = problem.code
        error.status = response.status
        throw error
      }
      const result = consume ? await consume(response) : response;
      signal.throwIfAborted();
      return result
    }, queued)
  },
  async graphHtml(wikiId) { return this.raw("wikis/" + encodeURIComponent(wikiId) + "/graph/html", {}, response => response.text(), true); },
  async events(jobId, cursor, options = {}) { return this.raw("jobs/" + encodeURIComponent(jobId) + "/events", { ...options, headers: { "Last-Event-ID": String(cursor) } }, response => response.text()); },
  async upload(uploadId, path, file) { return this.raw("uploads", { method: "POST", headers: { "X-Upload-ID": uploadId, "X-Upload-Path": encodeURIComponent(path) }, body: file }, response => response.json()); },
  wikis(offset = 0) { return this.request("wikis?limit=100&offset=" + offset); },
  register(wiki) { return this.request("wikis", "POST", wiki); }
};
// Session-only snapshots, collected one request at a time without blocking navigation.
const SummaryCache = {
  entries: new Map(),
  completedJobs: new Set(),
  entry(id) {
    if (!this.entries.has(id)) this.entries.set(id, { snapshot: null, error: null, dirty: true, pending: null, listeners: new Set(), lintFresh: false });
    return this.entries.get(id);
  },
  notify(entry) {
    for (const listener of entry.listeners) {
      if (!listener.host.isConnected) entry.listeners.delete(listener);
      else listener.update();
    }
  },
  invalidate(id) {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.dirty = true;
    entry.lintFresh = false;
    this.load(id);
  },
  // Lint is costly on large wikis: gather it only while a panel showing findings is open
  wantsLint(entry) {
    for (const listener of entry.listeners) {
      if (listener.needsLint && listener.host.isConnected) return true;
    }
    return false;
  },
  invalidateAll() { for (const id of this.entries.keys()) this.invalidate(id); },
  load(id, refresh = false) {
    const entry = this.entry(id);
    if (refresh) entry.dirty = true;
    if (entry.pending) return entry.pending;
    const withLint = this.wantsLint(entry);
    if (!entry.dirty && entry.snapshot && (entry.lintFresh || !withLint)) return Promise.resolve(entry.snapshot);
    // A current snapshot that only lacks findings gathers just the lint report
    const lintOnly = !entry.dirty && !!entry.snapshot;
    entry.dirty = false;
    const base = "wikis/" + encodeURIComponent(id) + "/";
    entry.pending = (async () => {
      const reports = [];
      for (const [index, path] of ["overview", "lint", "graph/stats"].entries()) {
        if (lintOnly && path !== "lint") {
          reports.push(entry.snapshot.reports[index]);
          continue;
        }
        // Without a findings panel, keep the last lint result (or mark it as not checked)
        if (path === "lint" && !withLint) {
          reports.push(entry.snapshot?.reports[1]?.status === "fulfilled" ? entry.snapshot.reports[1] : { status: "skipped" });
          continue;
        }
        reports.push((await Promise.allSettled([StudioApi.background(base + path)]))[0]);
      }
      const jobs = await Promise.allSettled([(async () => {
        const items = [];
        let result;
        do {
          result = await StudioApi.background("jobs?wikiId=" + encodeURIComponent(id) + "&limit=100&offset=" + items.length);
          items.push(...result.items);
        } while (result.truncated && result.items.length);
        return { items };
      })()]);
      if (!entry.dirty) {
        const failed = reports.concat(jobs).find(report => report.status === "rejected");
        entry.error = failed ? (failed.reason.status === 423 ? "Wiki is busy. Refresh after the active operation finishes." : "Refresh incomplete: " + failed.reason.message) : null;
        if (!failed || !entry.snapshot) entry.snapshot = { reports, jobs: jobs[0], gatheredAt: lintOnly ? entry.snapshot.gatheredAt : Date.now(), lintFresh: withLint };
        // Attempted counts as fresh so a failing check is not retried in a loop; Refresh retries it
        entry.lintFresh = withLint;
      }
    })().finally(() => {
      entry.pending = null;
      this.notify(entry);
      // A write during collection invalidates that collection too; a findings panel
      // opened meanwhile needs the lint the collection skipped.
      if (entry.dirty || (!entry.lintFresh && this.wantsLint(entry))) this.load(id);
    });
    this.notify(entry);
    return entry.pending;
  }
};
// Use ordinary buttons/panels instead of native details/summary activation on iOS.
function initializeDisclosure(node) {
  if (Object.getOwnPropertyDescriptor(node, "open")) return;
  Object.defineProperty(node, "open", {
    get() { return node.dataset.open === "true"; },
    set(value) {
      node.dataset.open = String(!!value);
      const toggle = node.querySelector(".disclosure-toggle");
      if (toggle) toggle.setAttribute("aria-expanded", String(!!value));
    }
  });
  node.open = false;
}
// Expand/collapse chevron as inline SVG (Unicode triangles render inconsistently across OSes/fonts).
// CSS rotates it 90deg when the owning control is expanded. Self-contained so it is usable before ICONS loads.
function chevronIcon() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: 14, height: 14, fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false", class: "studio-chevron" })) svg.setAttribute(k, v);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", "m9 6 6 6-6 6"); svg.append(path); return svg;
}
function bindDisclosure(toggle) {
  if (toggle.dataset.disclosureBound) return;
  toggle.dataset.disclosureBound = "true";
  toggle.type = "button";
  toggle.prepend(chevronIcon());
  const panel = toggle.parentElement;
  initializeDisclosure(panel);
  toggle.setAttribute("aria-expanded", String(panel.open));
  toggle.addEventListener("click", event => {
    event.preventDefault(); event.stopPropagation();
    panel.open = !panel.open;
  });
}
const el = (tag, text, parent) => {
  const node = document.createElement(tag === "disclosure" ? "div" : tag === "disclosure-toggle" ? "button" : tag);
  if (text !== undefined) node.textContent = text;
  if (parent) parent.append(node);
  if (tag === "disclosure") { node.className = "studio-disclosure"; initializeDisclosure(node); }
  if (tag === "disclosure-toggle") { node.className = "disclosure-toggle"; bindDisclosure(node); }
  return node;
};
document.querySelectorAll("#studio-activity .disclosure-toggle").forEach(bindDisclosure);

// Use Studio's keyboard and touch controls for optional tools and reports.
function disclosure(parent, label) {
  var box = el("disclosure", undefined, parent)
  el("disclosure-toggle", label, box)
  return box
}

// Keep short counts readable for both a single result and a large collection.
function studioCount(value, noun, plural) {
  return value.toLocaleString() + " " + (value === 1 ? noun : plural || noun + "s")
}

function disclosureStates(host) {
  return [...host.querySelectorAll(".studio-disclosure")].map(node => ({
    title: node.querySelector(".disclosure-toggle")?.textContent, open: node.open
  }));
}
function restoreDisclosures(host, states) {
  [...host.querySelectorAll(".studio-disclosure")].forEach((node, index) => {
    if (states[index]?.title === node.querySelector(".disclosure-toggle")?.textContent) node.open = states[index].open;
  });
}

// JSON is rendered with nJSMap (as in Mini-A web Advanced). Values are escaped first because nJSMap emits HTML,
// and inline style attributes are removed because Studio's CSP forbids them; studio.css themes the classes instead.
const escapeHtml = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function jsonView(value, parent) {
  const view = el("div", undefined, parent); view.className = "json-view";
  const prepare = v => v === null || v === undefined ? "—" : typeof v === "string" ? escapeHtml(v) : Array.isArray(v) ? v.map(prepare) : typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [escapeHtml(k), prepare(x)])) : v;
  try {
    if (typeof window.nJSMap !== "function" || value === null || typeof value !== "object") throw new Error("nJSMap unavailable");
    view.innerHTML = window.nJSMap(prepare(value), undefined, isDarkTheme()).replace(/ style="[^"]*"/g, "");
  } catch (_) { view.textContent = JSON.stringify(value, null, 2); view.classList.add("json-fallback"); }
  return view;
}
// Show structured results by default and keep the original JSON available.
function structuredResult(value, parent) {
  var format = field(row(parent), "View", ["Rendered", "JSON"], "Rendered")
  var body = el("div", undefined, parent)

  // Render only the selected format.
  function display() {
    body.replaceChildren()
    if (format.value === "JSON") {
      el("pre", JSON.stringify(value, null, 2), body).className = "json-view json-fallback"
    } else {
      jsonView(value, body)
    }
  }

  format.addEventListener("change", display)
  display()
}

const VIEW_ICONS = { Skills: "tree", "Ontology Families": "tree", Ontology: "ontology", Discovery: "graph", Import: "sources", Maintenance: "health", Activity: "jobs", Overview: "overview", Pages: "pages", Graph: "graph", Sources: "sources", Absorb: "absorb", Dreams: "dreams", Jobs: "jobs", Health: "health", Settings: "settings" }
const BUTTON_ICONS = [[/^all wikis|^first page|^previous/i, "back"], [/cancel|unregister|^delete/i, "trash"], [/^add |^new |^create|^queue|^stage/i, "add"], [/^save/i, "save"], [/^revert|reload|^restore|^apply|rerun/i, "reset"], [/refresh|^search/i, "refresh"], [/download/i, "download"], [/^open|^inspect|^next|^use /i, "open"], [/^move|^rename/i, "move"], [/^preview|^generate/i, "play"], [/^snapshot/i, "snapshot"], [/^folder tree/i, "tree"], [/^status$/i, "info"], [/^show$/i, "open"], [/^resume$/i, "play"], [/\.md$/i, "pages"]];
const STATE_ICONS = { completed: "check", succeeded: "check", done: "check", failed: "cross", error: "cross", cancelled: "stop", canceled: "stop", running: "jobs", queued: "clock" };
// Inline status line; the header message chip keeps the latest non-empty message.
function message(text, error = false) {
  var node = document.getElementById("message")
  node.textContent = text
  node.className = error ? "error" : ""
  StudioIndicators.notify(text, error, node)
}
const safely = fn => async (...args) => { try { await fn(...args); } catch (error) { message(error.message, error.name !== "AbortError"); } };

// Effective appearance: a saved Light/Dark choice wins over the operating system setting.
var THEME_KEY = "mini-a-studio-theme"
function systemPrefersDark() {
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches
}
function isDarkTheme() {
  var root = document.documentElement
  var forced = root && root.dataset ? root.dataset.theme : undefined
  if (forced === "dark") return true
  if (forced === "light") return false
  return systemPrefersDark()
}

// Flip the appearance; choosing what the system already shows drops the override.
function toggleTheme() {
  var next = isDarkTheme() ? "light" : "dark"
  var root = document.documentElement
  var follows = (next === "dark") === systemPrefersDark()
  if (follows) delete root.dataset.theme
  else root.dataset.theme = next
  try {
    if (follows) localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, next)
  } catch (_) {
    // Storage unavailable: the choice lasts for this page only.
  }
  refreshThemedCharts()
  StudioIndicators.showTheme()
}

// Header status chips: one place for requests, jobs, messages, wiki alerts, models and theme.
// Every method is a no-op until init() finds the indicator host, so test fixtures and older markup still work.
var StudioIndicators = {
  host: null,
  chips: {},
  last: null,
  requestTimer: null,
  openModels: null,

  // Build the chips and start watching the header once the page markup is available.
  init: function() {
    var host = document.getElementById("studio-indicators")
    if (!host || typeof host.append !== "function") return
    this.host = host
    this.chip("requests", "sync", function() { StudioIndicators.showRequests() })
    this.chip("jobs", "jobs", function() { return StudioIndicators.showJobs() })
    this.chip("alert", "warning", function() { return navigate("Maintenance", true, undefined, "Recovery") })
    this.chip("message", "check", function() { StudioIndicators.showLast() })
    this.chip("models", "check", function() { if (StudioIndicators.openModels) StudioIndicators.openModels(StudioIndicators.chips.models.node) })
    this.chip("tokenUsage", "stats", function() { return showTokenUsage(StudioIndicators.chips.tokenUsage.node) })
    this.chip("theme", "sun", toggleTheme)
    this.set("requests", { hidden: true, title: "No requests in progress" })
    this.set("jobs", { hidden: true, title: "No background jobs running" })
    this.set("alert", { hidden: true, state: "warning", label: "Recovery", title: "This wiki needs recovery before edits or imports can continue. Review recovery" })
    this.set("message", { hidden: true })
    this.set("models", { hidden: true, label: "Models" })
    this.set("tokenUsage", { title: "Token usage" })
    this.chips.tokenUsage.node.setAttribute("aria-haspopup", "dialog")
    this.showTheme()
    this.watchHeader()
  },

  // One chip: icon, optional count and short label; the accessible name lives in aria-label.
  chip: function(name, icon, action) {
    var node = document.createElement("button")
    node.type = "button"
    node.className = "studio-chip"
    node.dataset.chip = name
    node.dataset.state = "idle"
    var count = document.createElement("span")
    count.className = "chip-count"
    var label = document.createElement("span")
    label.className = "chip-label"
    node.append(svgIcon(icon, 16), count, label)
    node.onclick = safely(action)
    this.host.append(node)
    this.chips[name] = { node: node, count: count, label: label }
  },

  // Update only the given chip properties.
  set: function(name, options) {
    var chip = this.chips[name]
    if (!chip) return
    if (options.state !== undefined) chip.node.dataset.state = options.state
    if (options.count !== undefined) chip.count.textContent = options.count ? String(options.count) : ""
    if (options.label !== undefined) chip.label.textContent = options.label
    if (options.hidden !== undefined) chip.node.hidden = options.hidden
    if (options.busy !== undefined) chip.node.dataset.busy = String(!!options.busy)
    if (options.unread !== undefined) chip.node.dataset.unread = String(!!options.unread)
    if (options.icon !== undefined) chip.node.firstChild.replaceWith(svgIcon(options.icon, 16))
    if (options.title !== undefined) {
      chip.node.title = options.title
      chip.node.setAttribute("aria-label", options.title)
    }
  },

  // Requests: appear only after a short delay so quick reads do not flicker the bar.
  requests: function(count) {
    if (!this.host) return
    var self = this
    if (!count) {
      clearTimeout(this.requestTimer)
      this.requestTimer = null
      this.set("requests", { hidden: true, count: 0, busy: false })
      return
    }
    var title = count + (count === 1 ? " request" : " requests") + " in progress. Show details"
    var visible = !this.chips.requests.node.hidden
    if (visible) {
      this.set("requests", { count: count, title: title })
      return
    }
    if (this.requestTimer !== null) return
    this.requestTimer = setTimeout(function() {
      self.requestTimer = null
      var pending = StudioActivity.requests.size
      if (!pending) return
      self.set("requests", { hidden: false, state: "active", busy: true, count: pending, label: pending === 1 ? "request" : "requests", title: pending + (pending === 1 ? " request" : " requests") + " in progress. Show details" })
    }, 300)
  },

  // Open the request list where Cancel lives and bring it into view.
  showRequests: function() {
    var panel = document.getElementById("studio-activity")
    if (!panel || panel.hidden) return
    panel.open = true
    panel.scrollIntoView({ block: "nearest" })
    var toggle = panel.querySelector(".disclosure-toggle")
    if (toggle) toggle.focus()
  },

  // Jobs: count live jobs; idle inside a wiki the chip is a shortcut to Activity.
  jobs: function(jobs) {
    if (!this.host) return
    var inWiki = !!currentWiki && !!document.getElementById("wiki-nav")
    if (!jobs.length) {
      this.set("jobs", { hidden: !inWiki, state: "idle", busy: false, count: 0, label: "", title: "No background jobs running. Open Activity" })
      return
    }
    var latest = jobs[jobs.length - 1]
    var summary = jobTitle(latest) + " · " + human(latest.phase || latest.status)
    if (jobs.length > 1) summary += " · " + (jobs.length - 1) + " more active"
    this.set("jobs", { hidden: false, state: "active", busy: true, count: jobs.length, label: jobs.length === 1 ? "job" : "jobs", title: summary + ". View activity" })
  },

  // Open the most recent live job, or this wiki's Activity view when nothing runs.
  showJobs: function() {
    var jobs = Array.from(liveJobs.values())
    if (jobs.length) return jobDetail(jobs[jobs.length - 1].id)
    if (currentWiki && document.getElementById("wiki-nav")) return navigate("Activity")
  },

  // Wiki alert chip mirrors the recovery alert under the wiki tabs.
  alert: function(needed) {
    this.set("alert", { hidden: !needed })
  },

  // Models chip opens the existing availability dialog.
  models: function(needsAttention, open) {
    this.openModels = open
    this.set("models", { hidden: false, state: needsAttention ? "notice" : "ok", icon: needsAttention ? "warning" : "check", title: "Model availability: " + (needsAttention ? "needs attention" : "configured") })
  },

  // Theme chip shows the appearance a click switches to.
  showTheme: function() {
    var dark = isDarkTheme()
    var root = document.documentElement
    var forced = root && root.dataset ? root.dataset.theme : undefined
    var current = (dark ? "Dark" : "Light") + (forced ? " theme" : " theme (following system)")
    this.set("theme", { icon: dark ? "sun" : "moon", title: current + ". Switch to " + (dark ? "light" : "dark") })
  },

  // Remember the latest message; show a toast when the inline message is not on screen.
  notify: function(text, error, inline) {
    if (!this.host || text === "") return
    this.last = { text: text, error: !!error }
    this.set("message", { hidden: false, state: error ? "error" : "ok", icon: error ? "cross" : "check", unread: true, title: (error ? "Error: " : "Last message: ") + text })
    if (!this.onScreen(inline)) this.toast(text, error)
  },

  // Re-show the latest message until dismissed.
  showLast: function() {
    if (!this.last) return
    this.set("message", { unread: false })
    this.toast(this.last.text, this.last.error, true)
  },

  // True when the element is visible below the app bar.
  onScreen: function(node) {
    if (!node || typeof node.getBoundingClientRect !== "function") return true
    var box = node.getBoundingClientRect()
    var header = document.getElementById("studio-header")
    var top = header ? header.getBoundingClientRect().bottom : 0
    return box.height > 0 && box.bottom > top && box.top < window.innerHeight
  },

  // Stack at most three toasts; errors stay until dismissed, other messages fade after 4 seconds.
  toast: function(text, error, sticky) {
    var host = document.getElementById("studio-toasts")
    if (!host) return
    Array.from(host.children)
      .filter(function(node) { return node.dataset.text === text })
      .forEach(function(node) { node.remove() })
    var toast = document.createElement("div")
    toast.className = "studio-toast"
    toast.dataset.kind = error ? "error" : "success"
    toast.dataset.text = text
    var body = document.createElement("p")
    body.textContent = text
    var close = document.createElement("button")
    close.type = "button"
    close.title = "Dismiss"
    close.setAttribute("aria-label", "Dismiss message")
    close.append(svgIcon("cross", 14))
    close.onclick = function() { toast.remove() }
    toast.append(svgIcon(error ? "cross" : "check", 16), body, close)
    host.append(toast)
    while (host.children.length > 3) host.firstChild.remove()
    if (!error && !sticky) setTimeout(function() { toast.remove() }, 4000)
  },

  // Current wiki beside the title; it links to the wiki's Overview.
  crumb: function(name, id) {
    var node = document.getElementById("studio-crumb")
    if (!node) return
    node.textContent = name || ""
    node.hidden = !name
    if (!name) return
    node.href = "#wiki=" + encodeURIComponent(id) + "&view=Overview"
    node.title = "Open " + name + " overview"
    node.onclick = safely(async function(event) {
      event.preventDefault()
      await navigate("Overview")
    })
  },

  // Condense after scrolling past the full header and expand only near the top, so short pages cannot oscillate.
  // The bar height is published as --studio-bar-h for sticky panels, toasts and scroll padding.
  watchHeader: function() {
    var header = document.getElementById("studio-header")
    var top = document.getElementById("header-sentinel")
    var condense = document.getElementById("header-sentinel-condense")
    if (!header || !top || !condense) return
    if (typeof IntersectionObserver === "function") {
      var observer = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
          if (entry.target === condense && !entry.isIntersecting && entry.boundingClientRect.top < 0) header.dataset.condensed = "true"
          if (entry.target === top && entry.isIntersecting) delete header.dataset.condensed
        })
      })
      observer.observe(top)
      observer.observe(condense)
    }
    var publish = function() {
      document.documentElement.style.setProperty("--studio-bar-h", Math.round(header.getBoundingClientRect().height) + "px")
    }
    if (typeof ResizeObserver === "function") new ResizeObserver(publish).observe(header)
    publish()
  }
}
StudioIndicators.init()
async function unlock(token) {
  StudioApi.mcpSession = crypto.randomUUID()
  StudioApi.token = token; studioSession = await StudioApi.request("session");
  showModelAvailability();
  document.getElementById("token").value = ""; document.getElementById("login").hidden = true; await dashboard();
}
withIcon(document.querySelector("#login button"), "unlock");
document.getElementById("login").addEventListener("submit", safely(async event => { event.preventDefault(); await unlock(document.getElementById("token").value); }));
// The launcher opens the browser with #token=...; fragments are never sent to the server. Clear it immediately.
{ const match = /^#token=([^&]+)/.exec(location.hash); if (match) { history.replaceState(null, "", location.pathname); safely(() => unlock(decodeURIComponent(match[1])))(); } }
async function dashboard(offset = 0) {
  const host = document.getElementById("workspace"); host.hidden = false; host.replaceChildren();
  StudioIndicators.crumb("")
  StudioIndicators.alert(false)
  StudioIndicators.jobs(Array.from(liveJobs.values()))
  const wikis = await StudioApi.wikis(offset);
  withIcon(el("h2", "Your wikis", host), "logo");
  var list = el("div", undefined, host)
  list.className = "wiki-library"
  if (!wikis.items.length) el("p", "Register an existing wiki or create one in an operator-allowlisted directory.", host);
  wikis.items.forEach(wiki => dashboardWiki(list, wiki))
  if (offset) button(host,"Previous wikis",()=>dashboard(Math.max(0,offset-100)));
  if (wikis.truncated) button(host,"Next wikis",()=>dashboard(offset+100));
  var registration = host
  if (wikis.items.length) {
    registration = el("disclosure", undefined, host)
    el("disclosure-toggle", "Add wiki", registration)
  }
  addWikiForm(registration)
  button(host, "Build web command", () => webCommandWizard(), "open")
}

// Offer registry repair and removal directly beside an inaccessible wiki.
function dashboardWiki(host, wiki) {
  var broken = wiki.rootState && wiki.rootState !== "ok"
  var entry = row(host)
  entry.classList.add("wiki-entry")
  var open = withIcon(el("button", wiki.name + " · " + (wiki.access === "rw" ? "Editable" : "Read-only"), entry), wiki.access === "rw" ? "edit" : "lock")
  el("span", wiki.root, entry).className = "wiki-root muted"
  if (!broken) {
    open.onclick = safely(() => openWiki(wiki))
    return
  }
  entry.classList.add("wiki-broken")
  open.disabled = true
  open.title = "Root folder needs attention: " + wiki.root
  var labels = { missing: "root folder missing", changed: "root folder replaced", unavailable: "backend unavailable" }
  el("span", labels[wiki.rootState] || wiki.rootState, entry).className = "badge"
  if (wiki.rootState !== "unavailable") button(entry, "Change root…", () => changeRoot(wiki), "folder")
  if (studioSession.role === "admin") {
    var unregister = button(entry, "Unregister…", async function() {
      if (unregister.disabled) return
      unregister.disabled = true
      try {
        await unregisterWiki(wiki)
      } finally {
        unregister.disabled = false
      }
    }, "trash")
  }
}

// Remove only the selected registry entry after confirming its name and path.
async function unregisterWiki(wiki) {
  if (!(await askConfirmation("Unregister " + wiki.name + " (" + wiki.id + ")?\n" + wiki.root + "\nOnly the Studio registry entry will be removed. Any wiki files will remain."))) return
  await StudioApi.request("wikis/" + encodeURIComponent(wiki.id), "DELETE")
  await dashboard()
  message("Unregistered " + wiki.name)
}

// Re-point a registered wiki at another existing folder after showing what that folder holds.
async function changeRoot(wiki, reopen = false) {
  const missing = wiki.rootState === "missing";
  const start = missing ? wiki.root.slice(0, wiki.root.lastIndexOf("/")) : wiki.root;
  const picked = await rootPicker(start, { forWiki: wiki.id, existingOnly: true, title: "Change root for " + wiki.name });
  if (picked === null) return;
  if (picked.currentRoot && !missing && wiki.rootState !== "changed") { message("That folder is already this wiki's root."); return; }
  const summary = describeContents(picked.contents);
  const warning = picked.contents && !picked.contents.hasIndex ? " It has no index.md, so it may not be this wiki." : "";
  if (!(await askConfirmation("Point " + wiki.name + " at " + picked.path + "? " + summary + warning + " Files are not moved or copied."))) return;
  await StudioApi.request("wikis/" + encodeURIComponent(wiki.id), "PATCH", { root: picked.path });
  // Settings reopens the wiki; the dashboard just refreshes. The message goes last so navigation keeps it.
  if (reopen) await openWiki(await StudioApi.request("wikis/" + encodeURIComponent(wiki.id)), "Settings", false)
  else await dashboard();
  message("Root changed for " + wiki.name + " to " + picked.path);
}

// Human summary of describeRoot contents (bounded scan; never reads page text).
function describeContents(contents) {
  if (!contents) return "";
  const parts = [contents.markdownFiles + (contents.truncated ? "+" : "") + " Markdown page" + (contents.markdownFiles === 1 ? "" : "s"), contents.folders + " folder" + (contents.folders === 1 ? "" : "s")];
  const marks = [];
  if (contents.hasIndex) marks.push("index.md");
  if (contents.hasAgents) marks.push("AGENTS.md");
  if (contents.hasSearchIndex) marks.push("search index");
  if (contents.hasGraph) marks.push("graph");
  return "Contains " + parts.join(", ") + (marks.length ? "; has " + marks.join(", ") : "; no wiki files yet") + ".";
}

// Add-wiki form: the root is typed or picked, and "create" is derived from whether the folder exists.
function addWikiForm(host) {
  const form = el("form", undefined, host);
  form.className = "card add-wiki";
  withIcon(el("h3", "Add wiki", form), "add");
  const fields = {};
  // Root path with a Browse button and a live status line.
  const rootLabel = el("label", "Absolute root", form);
  const rootRow = row(rootLabel);
  rootRow.classList.add("root-input");
  fields.root = el("input", undefined, rootRow);
  fields.root.required = true;
  fields.root.placeholder = "/path/beneath/an/allowroot/my-wiki";
  fields.root.spellcheck = false;
  button(rootRow, "Browse…", async () => {
    const picked = await rootPicker(fields.root.value.trim());
    if (picked === null) return;
    fields.root.value = picked.path;
    autoFill(picked.path);
    showStatus(picked);
  }, "folder");
  const status = el("small", "", form);
  status.className = "muted root-status";
  status.setAttribute("role", "status");

  for (const [key, title] of [["id", "Stable ID"], ["name", "Display name"]]) {
    const label = el("label", title, form);
    fields[key] = el("input", undefined, label);
    fields[key].required = true;
  }
  fields.id.title = "Lower-case letters, digits, underscores or hyphens";

  const accessLabel = el("label", "Access", form);
  fields.access = el("select", undefined, accessLabel);
  ["rw", "ro"].forEach(value => {
    const option = el("option", value === "rw" ? "Editable" : "Read-only", fields.access)
    option.value = value;
  });
  withIcon(el("button", "Add wiki", form), "add");

  // Fill ID and name from the folder name unless the user typed their own.
  const auto = { id: "", name: "" };
  function autoFill(path) {
    const base = path.replace(/\/+$/, "").split("/").pop() || "";
    const id = base.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[^a-z0-9]+/, "").replace(/-+$/, "").substring(0, 64);
    if (fields.id.value === "" || fields.id.value === auto.id) { fields.id.value = id; auto.id = id; }
    if (fields.name.value === "" || fields.name.value === auto.name) { fields.name.value = base; auto.name = base; }
  }

  // Reflect the server's view of the root: existing, to be created, or blocked.
  let lastStatus = null;
  function showStatus(info) {
    lastStatus = info;
    const roOption = fields.access.querySelector("option[value=ro]");
    roOption.disabled = false;
    if (info === null) { status.textContent = ""; return; }
    if (!info.selectable) { status.textContent = "Not allowed: " + info.reason; status.classList.add("error"); return; }
    status.classList.remove("error");
    if (info.exists) {
      const lead = info.looksLikeWiki ? "Existing wiki folder; it will be registered as-is. " : "Existing folder; it will be registered without initializing content. ";
      const empty = info.contents && info.contents.markdownFiles === 0 ? " Registering an empty folder gives an empty wiki; leave it as a new folder name instead to initialize it." : "";
      status.textContent = lead + describeContents(info.contents) + empty;
    }
    else {
      status.textContent = "New folder: it will be created and initialized as a wiki (requires editable access).";
      roOption.disabled = true;
      fields.access.value = "rw";
    }
  }
  async function rootStatus(path) {
    const result = await StudioApi.request("roots/browse?path=" + encodeURIComponent(path), "GET", undefined, { silent: true });
    return result.current;
  }
  let checkTimer = null, checkVersion = 0;
  fields.root.addEventListener("input", () => {
    clearTimeout(checkTimer);
    const version = ++checkVersion, path = fields.root.value.trim();
    if (!path.startsWith("/")) { showStatus(null); return; }
    checkTimer = setTimeout(async () => {
      try {
        const info = await rootStatus(path);
        if (version === checkVersion) showStatus(info);
      } catch (error) {
        if (version === checkVersion) { lastStatus = null; status.textContent = "Not allowed: " + error.message; status.classList.add("error"); }
      }
    }, 350);
  });
  fields.root.addEventListener("change", () => autoFill(fields.root.value.trim()));

  // Recheck the root at submit time so "create" always matches the filesystem.
  form.onsubmit = safely(async event => {
    event.preventDefault();
    const path = fields.root.value.trim();
    const info = await rootStatus(path);
    showStatus(info);
    if (!info.selectable) throw new Error(info.reason);
    const body = { id: fields.id.value.trim(), name: fields.name.value.trim(), root: info.path, access: fields.access.value, create: !info.exists };
    var registered = await StudioApi.register(body)
    message(body.create ? "Wiki created and registered" : "Wiki registered")
    if (registered?.families && registered.access === "rw" && await askConfirmation("Review approved bases for this wiki before importing sources?")) {
      return openWiki(registered, "Ontology Families")
    }
    await dashboard();
  });
}

// Remember the last browsed folder for this browser session only; storage may be unavailable.
const ROOT_PICKER_KEY = "mini-a-studio.rootPicker.last";
function lastPickerFolder() {
  try { return sessionStorage.getItem(ROOT_PICKER_KEY) || ""; } catch (_) { return ""; }
}
function rememberPickerFolder(path) {
  try { if (path) sessionStorage.setItem(ROOT_PICKER_KEY, path); } catch (_) { /* per-viewer convenience only */ }
}

// Modal folder browser limited to studioallowroots; resolves to the chosen entry or null.
// options: forWiki (re-point: own root is not a clash), existingOnly (no virtual folders), title.
function rootPicker(initial, options = {}) {
  return new Promise(resolve => {
    const forQuery = options.forWiki ? "for=" + encodeURIComponent(options.forWiki) : "";
    const browsePath = path => "roots/browse?" + [path ? "path=" + encodeURIComponent(path) : "", forQuery].filter(Boolean).join("&");
    // Picking a row remembers the listing it came from; picking the current folder remembers its parent.
    // Rows carry no contents summary, so fetch the folder's details before handing it back.
    const pick = async (entry, listing) => {
      rememberPickerFolder(listing);
      chosen = entry;
      if (entry.exists && !entry.contents) {
        try { chosen = (await StudioApi.request(browsePath(entry.path), "GET", undefined, { silent: true })).current; } catch (_) { /* keep the row entry */ }
      }
      dialog.close();
    };
    const previous = document.activeElement;
    const dialog = el("dialog", undefined, document.body);
    dialog.className = "root-picker";
    const heading = el("h3", options.title || "Choose wiki root", dialog);
    heading.id = "root-picker-title";
    dialog.setAttribute("aria-labelledby", heading.id);
    const body = el("div", undefined, dialog);
    const problem = el("p", "", dialog);
    problem.className = "error";
    problem.setAttribute("role", "alert");
    const footer = row(dialog);
    footer.classList.add("root-picker-actions");
    let chosen = null, state = null;

    // Close always resolves exactly once and restores focus.
    dialog.addEventListener("close", () => {
      dialog.remove();
      previous?.focus();
      resolve(chosen);
    }, { once: true });

    // Load one directory (or the allowroot list when path is empty) and redraw.
    // Errors stay inside the dialog because the page message line is behind the modal.
    async function load(path) {
      try {
        state = await StudioApi.request(browsePath(path), "GET", undefined, { silent: true });
        problem.textContent = "";
        render();
        if (state.path) rememberPickerFolder(state.path);
      } catch (error) {
        problem.textContent = error.message;
      }
    }

    function render() {
      body.replaceChildren();
      footer.replaceChildren();
      if (!state.allowRoots.length) {
        el("p", "No allowed parent directories are configured, so Studio cannot browse for a root.", body);
        el("p", "Restart Studio with a dedicated, visible data directory as an allowroot, for example:", body);
        el("pre", "ojob mini-a-wiki-studio.yaml studioallowroots='[\"/absolute/path/to/wikis\"]'", body);
        el("p", "Use canonical paths (on macOS /private/tmp, not /tmp). Hidden and system directories are refused.", body).className = "muted";
        button(footer, "Close", () => dialog.close(), "cross");
        return;
      }
      if (state.path === null) renderRoots();
      else renderFolder();
      button(footer, "Cancel", () => dialog.close(), "cross");
      (body.querySelector(".root-picker-open, .root-picker-list button") || body.querySelector("input"))?.focus();
    }

    // Top level: one entry per configured allowroot.
    function renderRoots() {
      el("p", "Pick an allowed parent directory to browse. Wiki roots must be beneath one of these.", body);
      const list = el("ul", undefined, body);
      list.className = "root-picker-list";
      state.allowRoots.forEach(root => {
        const item = el("li", undefined, list);
        const open = withIcon(el("button", root.path, item), "folder");
        open.type = "button";
        open.onclick = () => load(root.path);
      });
    }

    // Folder level: breadcrumb, typed path, children with badges, new-folder and use actions.
    function renderFolder() {
      const current = state.current;
      const crumbs = row(body);
      crumbs.classList.add("breadcrumbs");
      const top = button(crumbs, "Allowed roots", () => load(""), "back");
      top.classList.add("link-button");
      const rel = state.path.substring(state.allowRoot.length).split("/").filter(Boolean);
      // The allowroot shows as its folder name; hover reveals the full path.
      const rootName = state.allowRoot.split("/").pop();
      const segments = [[rootName, state.allowRoot]].concat(rel.map((name, i) => [name, state.allowRoot + "/" + rel.slice(0, i + 1).join("/")]));
      segments.forEach(([name, path], i) => {
        el("span", "/", crumbs);
        const crumb = el(i === segments.length - 1 ? "strong" : "button", name, crumbs);
        crumb.title = path;
        if (i < segments.length - 1) {
          crumb.type = "button";
          crumb.className = "link-button";
          crumb.onclick = () => load(path);
        }
      });

      const go = el("form", undefined, body);
      go.className = "row root-picker-go";
      const typed = el("input", undefined, go);
      typed.value = state.path;
      typed.spellcheck = false;
      typed.setAttribute("aria-label", "Folder path");
      withIcon(el("button", "Go", go), "open");
      go.onsubmit = event => {
        event.preventDefault();
        load(typed.value.trim());
      };

      const summary = el("p", "", body);
      summary.className = "muted";
      if (!current.exists) summary.textContent = options.existingOnly ? "This folder does not exist. Change root needs an existing folder." : "This folder does not exist yet. It is created only when you add the wiki.";
      else if (current.registeredAs) summary.textContent = "Registered as wiki " + current.registeredAs + ".";
      else if (!current.selectable) summary.textContent = current.reason;
      else summary.textContent = (current.currentRoot ? "This is the wiki's current root. " : "") + describeContents(current.contents);

      if (current.exists) {
        const list = el("ul", undefined, body);
        list.className = "root-picker-list";
        if (!state.items.length) el("li", "No sub-folders.", list).className = "muted";
        state.items.forEach(entry => folderRow(list, entry));
        listKeyboard(list);
        if (state.truncated) el("p", "Only the first 500 folders are shown; type a path to go further.", body).className = "muted";
      }

      const tools = row(body);
      if (state.parent !== null) button(tools, "Up one level", () => load(state.parent), "back");
      if (!options.existingOnly) newFolderControl(tools);

      const use = button(footer, current.exists ? "Use this folder" : "Use this new folder", () => pick(current, state.parent || state.path), "check");
      use.classList.add("primary");
      const blocked = !current.selectable ? current.reason : options.existingOnly && !current.exists ? "Choose an existing folder" : "";
      if (blocked) {
        use.disabled = true;
        use.title = blocked;
      }
    }

    // One child directory: open it, or pick it directly when allowed.
    function folderRow(list, entry) {
      const item = el("li", undefined, list);
      const open = withIcon(el("button", entry.name, item), "folder");
      open.type = "button";
      open.className = "root-picker-open";
      open.title = "Open " + entry.path;
      open.onclick = () => load(entry.path);
      if (entry.currentRoot) el("span", "current root", item).className = "badge";
      else if (entry.registeredAs) el("span", "wiki: " + entry.registeredAs, item).className = "badge";
      else if (entry.looksLikeWiki) el("span", "has index.md", item).className = "badge";
      if (!entry.selectable && !entry.registeredAs) {
        const blocked = el("span", "blocked", item);
        blocked.className = "badge";
        blocked.title = entry.reason;
      }
      if (entry.selectable) {
        const use = button(item, "Use", () => pick(entry, state.path), "check");
        use.setAttribute("aria-label", "Use " + entry.path);
      }
    }

    // Arrow keys move between folders, Right/Enter opens, Left/Backspace goes up, Home/End jump.
    function listKeyboard(list) {
      const folders = [...list.querySelectorAll(".root-picker-open")];
      folders.forEach((node, i) => { node.tabIndex = i === 0 ? 0 : -1; });
      list.addEventListener("keydown", event => {
        const index = folders.indexOf(document.activeElement);
        const move = target => {
          if (!folders[target]) return;
          event.preventDefault();
          folders.forEach(node => { node.tabIndex = -1; });
          folders[target].tabIndex = 0;
          folders[target].focus();
        };
        if (event.key === "ArrowDown") move(index < 0 ? 0 : index + 1);
        else if (event.key === "ArrowUp") move(index < 0 ? 0 : index - 1);
        else if (event.key === "Home") move(0);
        else if (event.key === "End") move(folders.length - 1);
        else if (event.key === "ArrowRight" && index >= 0) { event.preventDefault(); folders[index].click(); }
        else if ((event.key === "ArrowLeft" || event.key === "Backspace") && state.parent !== null) { event.preventDefault(); load(state.parent); }
      });
    }

    // Inline "New folder" input; the folder stays virtual until the wiki is added.
    function newFolderControl(parent) {
      const form = el("form", undefined, parent);
      form.className = "row root-picker-new";
      const name = el("input", undefined, form);
      name.placeholder = "new-folder-name";
      name.setAttribute("aria-label", "New folder name");
      name.title = "A visible folder name without slashes";
      withIcon(el("button", "New folder", form), "add");
      form.onsubmit = event => {
        event.preventDefault();
        const value = name.value.trim();
        if (!/^[^/.\x00-\x1f][^/\x00-\x1f]{0,254}$/.test(value)) {
          problem.textContent = "Use a visible folder name without slashes.";
          return;
        }
        // Existing names simply open that folder; new names become a virtual path.
        load(state.path + "/" + value);
      };
    }

    dialog.showModal();
    // Start at the typed path when it is browsable, otherwise at the allowroot list.
    (async () => {
      const start = initial && initial.startsWith("/") ? initial : lastPickerFolder();
      try {
        state = await StudioApi.request(browsePath(start), "GET", undefined, { silent: true });
      } catch (_) {
        state = await StudioApi.request(browsePath(""), "GET", undefined, { silent: true });
      }
      render();
    })().catch(error => { message(error.message, true); dialog.close(); });
  });
}
let currentWiki, activePage, dirty = false, graphBlob, graphFrameBlob, studioSession, editing = false;
let activeView = "Pages", navigationVersion = 0, navigating = false;
const pageStates = new Map(), importPanes = new Map(), charts = new Set();
const terminalStates = ["completed", "failed", "partial", "recovery-required", "interrupted", "cancelled"];
function pageState() {
  if (!pageStates.has(currentWiki.id)) pageStates.set(currentWiki.id, {expanded: new Set([""]), selected: "", folder: "", scroll: 0, marked: new Set()});
  return pageStates.get(currentWiki.id);
}
function row(parent) { const node = el("div", undefined, parent); node.className = "row"; return node; }
function technical(value, parent, title = "Technical details") { const d = el("disclosure", undefined, parent); el("disclosure-toggle", title, d); jsonView(value, d); return d; }
function human(value) { return String(value || "").replace(/[._-]+/g, " ").replace(/^./, c => c.toUpperCase()); }
function bytes(value) { return new Intl.NumberFormat(undefined, {maximumFractionDigits: 1}).format(value / (value >= 1048576 ? 1048576 : 1024)) + (value >= 1048576 ? " MiB" : " KiB"); }
// Display Studio timestamps consistently in the browser's local timezone.
function date(value) {
  if (value === undefined || value === null || value === "") return "—"
  var timestamp = new Date(value)
  if (isNaN(timestamp.getTime())) return "—"
  var pad = function(part) { return String(part).padStart(2, "0") }
  return timestamp.getFullYear() + "-" + pad(timestamp.getMonth() + 1) + "-" + pad(timestamp.getDate()) + ", " + pad(timestamp.getHours()) + ":" + pad(timestamp.getMinutes()) + ":" + pad(timestamp.getSeconds())
}
// Associate visible reasons with the form control for assistive technology.
let controlReasonId = 0
function explainControl(control, reason) {
  const note = el("small", reason, control.parentElement)
  note.className = "muted control-reason"
  note.id = "control-reason-" + ++controlReasonId
  control.setAttribute("aria-describedby", note.id)
}
function disable(control, reason) {
  control.disabled = !!reason
  control.title = reason || ""
  if (reason) explainControl(control, reason)
  return control
}
// Explain configuration for each capability without exposing server model settings.
const modelRequirements = {
  test: "OAF_MODEL", distill: "OAF_MODEL", absorb: "OAF_MODEL", reorg: "OAF_MODEL",
  graphEnrichment: "OAF_LC_MODEL, OAF_MODEL or OAF_DECIDE_MODEL",
  relationshipValidation: "OAF_LC_MODEL or OAF_MODEL", embeddings: "OAF_EMBED_MODEL"
}
function modelReason(action) {
  if (studioSession?.models?.actions[action] === true || !studioSession?.models && studioSession?.canTestWiki) return ""
  return "Configure " + modelRequirements[action] + " in the Studio server environment"
}
function showModelAvailability() {
  const host = document.getElementById("model-availability")
  const roles = studioSession?.models?.roles
  if (!host || !roles) return
  host.replaceChildren()
  host.hidden = false
  const missing = Object.values(roles).every(role => role.status === "missing")
  const needsAttention = Object.values(roles).some(role => role.status !== "configured")
  const trigger = el("button", "Model availability", host)
  trigger.type = "button"
  trigger.className = "model-availability-trigger"
  trigger.setAttribute("aria-haspopup", "dialog")
  const icon = svgIcon(needsAttention ? "warning" : "check")
  icon.classList.add(needsAttention ? "model-status-warning" : "model-status-ready")
  trigger.prepend(icon)

  // Keep the report in Studio's modal layer and restore focus to its footer control.
  const dialog = el("dialog", undefined, host)
  const heading = el("h3", "Model availability", dialog)
  heading.id = "model-availability-title"
  dialog.setAttribute("aria-labelledby", heading.id)
  el("p", (missing ? "No models configured. " : "") + "Browse, edit, search, import text and build structural graphs without a model. Configuration is checked locally.", dialog)
  const list = el("ul", undefined, dialog)
  const uses = { main: "Wiki test, distillation, absorption, reorganization and graph assistance", lowCost: "Graph assistance and relationship validation", decision: "Graph assistance", vision: "Image descriptions", embedding: "Hybrid graph reconciliation and embedding cache" }
  const statuses = { missing: "Missing", invalid: "Invalid or unresolved", configured: "Configured locally", "main-fallback": "Uses main model · vision support unverified" }
  Object.entries(roles).forEach(([role, state]) => {
    const item = el("li", state.variable + " · ", list)
    const status = el("span", statuses[state.status], item)
    status.className = state.status === "configured" ? "model-status-ready" : state.status === "main-fallback" ? "model-status-warning" : "model-status-unavailable"
    item.append(" · " + uses[role])
  })
  const close = el("button", "Close", dialog)
  close.type = "button"
  close.onclick = () => dialog.close()

  // Footer link and header chip open the same dialog; focus returns to whichever opened it.
  var opener = trigger
  var open = function(source) {
    opener = source || trigger
    dialog.showModal()
    close.focus()
  }
  trigger.onclick = () => open(trigger)
  dialog.addEventListener("close", () => opener.focus())
  StudioIndicators.models(needsAttention, open)
}

// Compare the provider-reported totals on a shared scale across all models.
function renderTokenUsage(host, models) {
  host.replaceChildren()
  if (!models.length) {
    el("p", "No model token usage reported since Studio started.", host)
    return
  }
  var metrics = { input: "Input", output: "Output", cached: "Cached" }
  var keys = Object.keys(metrics)
  var max = models.reduce(function(largest, model) {
    return Math.max(largest, model.input || 0, model.output || 0, model.cached || 0)
  }, 1)
  var format = new Intl.NumberFormat()
  models.slice().sort(function(a, b) {
    return a.model.localeCompare(b.model) || a.provider.localeCompare(b.provider)
  }).forEach(function(model) {
    var group = el("section", undefined, host)
    group.className = "token-usage-model"
    el("h4", model.model, group)
    el("small", model.provider, group).className = "muted"
    keys.forEach(function(key) {
      var value = model[key]
      var row = el("div", undefined, group)
      row.className = "token-usage-row"
      row.dataset.metric = key
      el("span", metrics[key], row)
      var bar = el("span", undefined, row)
      bar.className = "token-usage-bar"
      bar.setAttribute("aria-hidden", "true")
      if (value !== null) {
        var fill = el("span", undefined, bar)
        fill.style.width = (value / max * 100) + "%"
      }
      el("span", value === null ? "Unreported" : format.format(value), row)
    })
  })
}

// Refresh on open and keep the last rendered result available if a request fails.
async function showTokenUsage(opener) {
  var dialog = el("dialog", undefined, document.body)
  dialog.className = "token-usage-dialog"
  var heading = el("h3", "Token usage", dialog)
  heading.id = "studio-token-usage-title"
  dialog.setAttribute("aria-labelledby", heading.id)
  var period = el("p", undefined, dialog)
  period.className = "muted"
  var status = el("p", undefined, dialog)
  status.setAttribute("role", "status")
  var chart = el("div", undefined, dialog)
  var note = el("p", "Counts reflect usage reported by each provider. Cached tokens can also be included in input.", dialog)
  note.className = "muted"
  note.hidden = true
  var actions = el("div", undefined, dialog)
  actions.className = "row"
  var refresh = withIcon(el("button", "Refresh", actions), "refresh")
  var close = el("button", "Close", actions)
  refresh.type = close.type = "button"
  var controller = new AbortController()
  var hasResult = false

  // Keep the dialog responsive when requests are queued or the user closes it.
  async function loadUsage() {
    if (refresh.disabled) return
    refresh.disabled = true
    status.classList.remove("error")
    status.textContent = "Loading token usage…"
    try {
      var data = await StudioApi.request("token-usage", "GET", undefined, { silent: true, signal: controller.signal })
      period.textContent = "Since " + new Date(data.startedAt).toLocaleString()
      renderTokenUsage(chart, data.models)
      note.hidden = data.models.length === 0
      hasResult = true
      status.textContent = ""
    } catch (error) {
      if (controller.signal.aborted) return
      status.classList.add("error")
      status.textContent = (hasResult ? "Showing the last loaded totals. " : "") + "Could not load token usage. Select Refresh to retry."
    } finally {
      refresh.disabled = false
    }
  }

  refresh.onclick = loadUsage
  close.onclick = function() { dialog.close() }
  dialog.addEventListener("close", function() {
    controller.abort()
    dialog.remove()
    opener.focus()
  }, { once: true })
  dialog.showModal()
  close.focus()
  await loadUsage()
}

// Disable a model-dependent choice while keeping the rest of the selector usable.
function modelOption(control, value, action) {
  const reason = modelReason(action)
  const option = Array.from(control.children).find(item => item.value === value)
  if (option && reason) {
    option.disabled = true
    explainControl(control, option.textContent + " unavailable. " + reason + ".")
  }
  return !!reason
}
function writeReason(model = false) { return currentWiki.access !== "rw" ? "This wiki is read-only" : model ? modelReason(model === true ? "reorg" : model) : ""; }
async function allItems(path) {
  let result, offset = 0, items = [];
  do { result = await StudioApi.request(path + (path.includes("?") ? "&" : "?") + "limit=100&offset=" + offset); items.push(...result.items); offset += result.items.length; } while (result.truncated && result.items.length);
  return items;
}
// Canvas colors must follow the live appearance (system change or theme toggle) along with the surrounding CSS.
function refreshThemedCharts() {
  var palette = getComputedStyle(document.documentElement)
  charts.forEach(function(chart) {
    chart.data.datasets[0].backgroundColor = palette.getPropertyValue("--chart").trim()
    chart.options.scales.x.ticks.color = palette.getPropertyValue("--ink").trim()
    chart.options.scales.y.ticks.color = chart.options.scales.x.ticks.color
    chart.options.scales.x.grid.color = palette.getPropertyValue("--line").trim()
    chart.update("none")
  })
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", function() {
  refreshThemedCharts()
  StudioIndicators.showTheme()
})
// Summarize what an ontology Dream left for a person to decide
function ontologyReview(result, parent) {
  var review = result.review
  if (review && review.ok !== false) {
    var section = el("section", undefined, parent)
    el("h4", "Ready for review", section)
    var list = el("ul", undefined, section)
    el("li", review.disputed + " disputed relationships", list)
    el("li", review.suggestions + " suggestions", list)
    if (review.mergeCandidates !== undefined) el("li", review.mergeCandidates + " Discovery relationships not merged yet", list)
    if (result.advisor) el("li", result.advisor.proposals + " cached model proposals", list)
    if (review.skippedPages?.length) technical(review.skippedPages, section, "Unsupported pages (" + review.skipped + ")")
  } else if (review) el("p", "The review counts could not be read. Open the Ontology view to check them.", parent)
  if (result.advisor && !result.advisor.ok) el("p", "Model proposals were not updated · " + human(result.advisor.error || "unavailable"), parent)
  else if (result.advisor?.remaining) el("p", result.advisor.remaining + " proposal batches remain. Repeat the task to continue.", parent)
  if (result.advisor?.failed) el("p", studioCount(result.advisor.failed, "proposal batch", "proposal batches") + " skipped after three unusable replies.", parent)
}
function destroyDetachedCharts() { for (const chart of charts) if (!chart.canvas?.isConnected) { chart.destroy(); charts.delete(chart); } }
function outcome(parent, result) {
  if (!result) return;
  // Surface Office parts and skipped sources before the technical result.
  if (typeof result.dryrun === "boolean") {
    var writes = result.dryrun ? result.planned_writes : result.written
    var removals = result.dryrun ? result.planned_removals : result.removed
    if (Array.isArray(writes)) {
      var summaryText = result.dryrun ? "Estimated changes" : "Import result"
      el("h4", summaryText, parent)
      el("p", writes.length + (writes.length === 1 ? " page" : " pages") + (result.dryrun ? " to write" : " written") + " · " +
        (removals?.length || 0) + (result.dryrun ? " to remove" : " removed") +
        (result.section ? " · Folder " + result.section : ""), parent)
    }
    if (result.skipped_unchanged) el("p", result.skipped_unchanged + " unchanged source files skipped.", parent)
    if (removals?.length) technical(removals, parent, "Pages to remove (" + removals.length + ")")
  }
  if (result.index_link_warnings?.length) {
    var links = el("section", undefined, parent)
    el("h4", "Preserved index links to review", links)
    el("p", "These links will stay exactly as written. Check them against the destination layout.", links)
    var warnings = el("ul", undefined, links)
    result.index_link_warnings.slice(0, 100).forEach(function(item) {
      el("li", item.page + ": " + item.link + (item.destination ? " → " + item.destination : " · " + item.reason), warnings)
    })
    if (result.index_link_warnings.length > 100) el("p", "See Technical details for more links.", links)
  }
  if (result.retained_managed_indexes?.length) {
    el("p", "Previously imported landing pages were left unchanged: " + result.retained_managed_indexes.slice(0, 10).join(", "), parent)
  }
  if (result.office_documents?.length) {
    var office = el("section", undefined, parent)
    el("h4", "Office documents split into parts", office)
    var documents = el("ul", undefined, office)
    result.office_documents.slice(0, 100).forEach(function(item) {
      if (item.selectionStale) el("p", "This document changed. Choose Office content again to review the dividers.", office)
      el("li", item.source + " · " + item.parts + " " + (item.parts === 1 ? "part" : "parts") + " · " + item.index, documents)
    })
  }
  if (result.dryrun && result.planned_writes?.length) {
    var proposed = el("disclosure", undefined, parent)
    el("disclosure-toggle", "Proposed pages (" + result.planned_writes.length + ")", proposed)
    var pages = el("ul", undefined, proposed)
    result.planned_writes.slice(0, 100).forEach(path => el("li", path, pages))
    if (result.planned_writes.length > 100) el("li", "See Technical details for the full list.", pages)
  }
  if (result.skipped_oversized?.length || result.failed?.length) {
    var issues = el("section", undefined, parent)
    el("h4", "Files that could not be processed", issues)
    var failures = el("ul", undefined, issues)
    ;(result.skipped_oversized || []).slice(0, 100).forEach(item => el("li", (item.path || item.source || item) + " · File size limit exceeded", failures))
    ;(result.failed || []).slice(0, 100).forEach(item => el("li", item.source + " · " + item.error, failures))
  }
  if (result.skipped_model?.length) {
    const section = el("section", undefined, parent)
    el("h4", result.skipped_model.length + " skipped · Vision model required", section)
    const list = el("ul", undefined, section)
    result.skipped_model.forEach(item => el("li", item.path + " · " + item.reason, list))
    if (result.dryrun && result.eligible_sources.length) {
      el("h4", result.eligible_sources.length + " eligible files", section)
      const eligible = el("ul", undefined, section)
      result.eligible_sources.forEach(path => el("li", path, eligible))
    }
    if (!result.dryrun) el("p", result.written.length + " pages written", section)
  }
  if (result.dryrun && result.pending_image_extraction?.length) {
    el("p", result.pending_image_extraction.length + " image files will be described by the configured model during import.", parent)
  }
  if (result.ontology) {
    var report = result.ontology
    var label = report.ok ? report.statements + " statements · " + report.changed + " pages updated · " +
      report.pending + " pending · " + report.skipped + " skipped" : "Check the Wiki index and retry the ontology update."
    if (["claim_limit", "state_limit"].includes(report.error)) label = "The wiki exceeds the ontology storage limit. Repeating the update will not help. " + (report.changed || 0) + " pages were updated before it stopped."
    withIcon(el("p", "Ontology · " + label, parent), "ontology")
  }
  if (result.mode === "ontology") ontologyReview(result, parent)
  // Summary fields (ok, status, dryrun, discovered, ...) render as one nJSMap table instead of loose lines
  var scalar = Object.entries(result)
                     .filter(([k, v]) => ["string", "number", "boolean"].includes(typeof v) && !/^(?:id|version)$/.test(k))
  if (scalar.length > 0 && typeof result.dryrun !== "boolean") {
    var summary = jsonView(Object.fromEntries(scalar.map(([k, v]) => [human(k), v])), parent)
    summary.classList.add("outcome-summary")
  }

  for (const key of ["changes","findings","issues","conflicts","warnings","proposals"]) if (Array.isArray(result[key]) && result[key].length) {
    const section = el("section",undefined,parent); el("h4",human(key),section);
    result[key].slice(0,100).forEach(item => { if (typeof item === "string") el("p",item,section); else { el("p",[item.path,item.action || item.type || item.classification,item.message || item.reason].filter(Boolean).join(" · ") || human(key),section); if (item.unifiedDiff) el("pre",item.unifiedDiff,section); technical(item,section); } });
    if (result[key].length>100) el("p","Showing the first 100 entries; the complete result is in Technical details.",section);
  }
  technical(result,parent);
}

async function studioDialog(title, initial, confirmation, danger) {
  const previous = document.activeElement, dialog = el("dialog", undefined, document.body), form = el("form", undefined, dialog);
  form.method = "dialog"; const heading = el("h3", title, form); heading.id = "studio-dialog-title"; dialog.setAttribute("aria-labelledby", heading.id);
  if (danger) {
    var warning = el("p", danger.message, form)
    warning.id = "studio-dialog-warning"
    dialog.setAttribute("aria-describedby", warning.id)
    dialog.classList.add("studio-danger")
  }
  let input;
  if (!confirmation) { const label = el("label", title, form); input = el("input", undefined, label); input.value = initial || ""; input.required = true; }
  const row = el("div", undefined, form); row.className = "row";
  const cancel = withIcon(el("button", "Cancel", row), "cross"); cancel.value = "cancel"; cancel.type = "button"; cancel.onclick = () => dialog.close("cancel");
  var accept = withIcon(el("button", danger ? danger.label : confirmation ? "Confirm" : "Continue", row), "check")
  accept.value = "accept"
  if (danger) accept.classList.add("danger")
  const result = new Promise(resolve => dialog.addEventListener("close", () => { const value = dialog.returnValue === "accept" ? confirmation ? true : input.value : confirmation ? false : null; dialog.remove(); previous?.focus(); resolve(value); }, { once: true }));
  dialog.showModal(); (input || cancel).focus(); if (input) input.select(); return result;
}
const askText = (title, initial) => studioDialog(title, initial, false);
const askConfirmation = title => studioDialog(title, "", true);
async function mayLeave() { return !dirty || await askConfirmation("Discard unsaved changes?"); }
function button(parent, title, action, icon) { const b = el("button", title, parent); if (/^(?:Delete|Clear eligible|Unregister)/.test(title)) b.classList.add("danger"); else if (/^(?:Save|Edit$|Preview changes|4\. Import|Download webpage|Download captions|Upload and prepare|Start )/.test(title)) b.classList.add("primary"); b.type = "button"; b.onclick = safely(action); const hit = BUTTON_ICONS.find(([re]) => re.test(title)); return withIcon(b, icon || (hit ? hit[1] : "pages")); }
function navButton(nav, name, action) { return button(nav, name, action, VIEW_ICONS[name]); }
function wikiPath(suffix = "") { return "wikis/" + encodeURIComponent(currentWiki.id) + (suffix ? "/" + suffix : ""); }
StudioApi.wiki = function(suffix, method, body) { return this.request(wikiPath(suffix), method, body); };
async function openWiki(wiki, target = "Pages", record = true, path, pane) {
  if (navigating) return;
  if (!(await mayLeave())) return;
  currentWiki = wiki; activePage = null; dirty = false; editing = false;
  delete pageState().searchOrigin
  const host = document.getElementById("workspace"); host.replaceChildren();
  const heading = row(host); button(heading, "All wikis", async () => { if (!navigating && await mayLeave()) { dirty = false; history.pushState({dashboard:true}, "", location.pathname); await dashboard(); } });
  // The header shows the wiki name; keep it as the page heading for assistive technology only.
  el("h2", wiki.name, heading).className = "visually-hidden"
  var access = withIcon(el("span", wiki.access === "rw" ? "Editable wiki" : "Read-only wiki", heading), wiki.access === "rw" ? "edit" : "lock")
  access.className = "badge"
  const nav = el("nav", undefined, host); nav.setAttribute("aria-label", "Wiki views"); nav.id = "wiki-nav";
  const alerts = el("div",undefined,host); alerts.id="wiki-alerts";
  const content = el("div", undefined, host); content.id = "view";
  // Keep the related knowledge views together before the wiki administration views.
  ;["Overview", "Pages", "Skills", "Import"].forEach(function(name) {
    navButton(nav, name, () => navigate(name)).dataset.view = name
  })
  if (wiki.discoveryManaged || wiki.discovery || wiki.investigations) {
    navButton(nav, "Discovery", () => navigate("Discovery", true, undefined,
      activeView === "Ontology" && currentOntologyRun() ? "run/" + currentOntologyRun() : undefined)).dataset.view = "Discovery"
  }
  if (wiki.discovery || wiki.ontology) {
    navButton(nav, "Ontology", () => navigate("Ontology", true, undefined,
      activeView === "Discovery" && currentOntologyRun() || (wiki.ontology ? "@wiki" : undefined))).dataset.view = "Ontology"
  }
  if (wiki.families) {
    navButton(nav, "Ontology Families", () => navigate("Ontology Families")).dataset.view = "Ontology Families"
  }
  ;["Maintenance", "Activity", "Settings"].forEach(function(name) {
    navButton(nav, name, () => navigate(name)).dataset.view = name
  })
  StudioIndicators.crumb(wiki.name, wiki.id)
  StudioIndicators.alert(false)
  StudioIndicators.jobs(Array.from(liveJobs.values()))
  await navigate(target, record, path, pane)
  SummaryCache.load(wiki.id);
}
async function navigate(name, record = true, path, pane) {
  if (navigating || !(await mayLeave())) return;
  navigating=true;
  // Match the existing navigation lock so a click during the initial page load cannot be lost.
  var waiting = document.querySelectorAll("#wiki-nav button:enabled")
  waiting.forEach(function(control) { control.disabled = true })
  try {
  dirty = false; editing = false; activePage = null; activeView = name;
  const version = ++navigationVersion, wikiId = currentWiki.id, content = document.getElementById("view");
  if (graphBlob) { URL.revokeObjectURL(graphBlob); graphBlob = null; }
  if (graphFrameBlob) { URL.revokeObjectURL(graphFrameBlob); graphFrameBlob = null; }
  content.replaceChildren()
  content.className = ""
  destroyDetachedCharts()
  message("")
  document.querySelectorAll("#wiki-nav button").forEach(b => { b.classList.toggle("selected",b.dataset.view===(name === "Graph" ? "Pages" : name)); if (b.dataset.view===(name === "Graph" ? "Pages" : name)) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current"); });
  if (record) history.pushState({wikiId,view:name,path,pane},"", "#wiki="+encodeURIComponent(wikiId)+"&view="+encodeURIComponent(name)+(path?"&page="+encodeURIComponent(path):"")+(pane?"&pane="+encodeURIComponent(pane):""));
  await showView(name, content, pane, path)
  if (version!==navigationVersion) return;

  const alerts=document.getElementById("wiki-alerts");
  const entry = SummaryCache.entry(wikiId);
  const updateAlerts = () => {
    const report = entry.snapshot?.reports[0];
    alerts.replaceChildren();
    const needsRecovery = report?.status === "fulfilled" && !!report.value.studio.pendingRecovery?.length;
    StudioIndicators.alert(needsRecovery);
    if (needsRecovery) {
      el("p","This wiki needs recovery before edits or imports can continue.",alerts).className="error";
      button(alerts, "Review recovery", () => navigate("Maintenance", true, undefined, "Recovery"))
    }
  };
  // The alert host survives navigation within a wiki; replace its old subscription.
  if (alerts.summaryListener) entry.listeners.delete(alerts.summaryListener);
  alerts.summaryListener = { host: alerts, update: updateAlerts };
  entry.listeners.add(alerts.summaryListener); updateAlerts();
  } finally {
    navigating = false
    waiting.forEach(function(control) { control.disabled = false })
  }
}
window.addEventListener("popstate",safely(async event=>{
  if (!(await mayLeave())) { history.pushState({wikiId:currentWiki?.id,view:activeView,path:activePage?.path},"",location.href); return; }
  dirty=false;
  if(!event.state?.wikiId){await dashboard();return;}
  const wiki=await StudioApi.request("wikis/"+encodeURIComponent(event.state.wikiId));
  await openWiki(wiki, event.state.view || "Pages", false, event.state.path, event.state.pane)
}));
// Keep previews separate from the active selection and require confirmation before changing it.
async function familyView(content) {
  var version = navigationVersion
  var token = StudioApi.token
  var session = StudioApi.mcpSession
  var wiki = currentWiki
  var workspace = el("fieldset", undefined, content)
  workspace.className = "family-workspace"
  var toolbar = row(workspace)
  var status = el("span", "Loading approved bases…", toolbar)
  status.setAttribute("role", "status")
  button(toolbar, "Reload families", () => run("status"), "refresh")
  var panels = el("div", undefined, workspace)
  panels.className = "family-panels"
  var form = el("section", undefined, panels)
  var report = el("section", undefined, panels)
  panels.hidden = true
  var state
  var pins
  var modules
  var sources
  var reviewing = false
  var pickStatement
  var pickName

  // Keep reads and confirmations tied to this view and session.
  function active() {
    return workspace.isConnected && wiki === currentWiki && version === navigationVersion &&
      token === StudioApi.token && session === StudioApi.mcpSession
  }

  // Checkboxes allow multiple choices on touch screens and wrap long digests.
  function choices(parent, title, values, selected, names) {
    var group = el("fieldset", undefined, parent)
    group.className = "family-choices"
    group.hidden = !values.length
    el("legend", title, group)
    var list = el("div", undefined, group)
    return values.map(function(value) {
      var option = check(list, names && names[value] || value)
      option.value = value
      option.parentElement.title = value
      option.checked = selected.includes(value)
      return option
    })
  }

  // Preserve catalog order across previews and mutations.
  function checked(options) {
    return options.filter(o => o.checked).map(o => o.value)
  }

  // Keep the reviewed inputs fixed while the user resolves conflicts.
  function selection() {
    return { pins: checked(pins), modules: checked(modules), sources: sources.value }
  }

  // Keep validation feedback in view, including on narrow screens.
  function showError(text) {
    status.textContent = text
    status.classList.add("error")
    status.scrollIntoView({ block: "nearest" })
  }

  // A changed draft must never leave the old proposal's apply action visible.
  form.addEventListener("input", function() {
    if (!reviewing) return
    reviewing = false
    render(state)
    status.classList.remove("error")
    status.textContent = "Inputs changed. Review again before applying."
  })

  // Summarize what new ontology versions change in this wiki, with the most used items first.
  function ontologyEffect(effect) {
    withIcon(el("h4", "Changes to this wiki's ontology", report), "ontology")
    if (!effect.available) {
      el("p", "No comparison available · " + human(effect.reason), report).className = "muted"
      return
    }
    if (effect.partial) el("p", "Some pages or ontologies are not included in this comparison.", report).className = "muted"
    var usage = item => typeof item.pages === "number" ? " · " + studioCount(item.entries, "entry", "entries") + ", " + studioCount(item.pages, "page") : ""
    var groups = {
      removed: ["Removed", item => item.name + usage(item)],
      contradicted: ["New contradictions", item => item.detail],
      ambiguous: ["Names to decide", item => item.detail],
      moved: ["Entries that change class", item => item.from + " → " + item.to + usage(item)],
      renamed: ["Renamed", item => item.from + " → " + item.to + usage(item)],
      deprecated: ["Deprecated", item => item.name + (item.replacement ? " → " + item.replacement : "") + usage(item)],
      added: ["Added", item => item.name + " · " + item.layer],
      folded: ["Labels that join an inherited class", item => item.label + " → " + item.class],
      settled: ["No longer contradicted", item => item.detail]
    }
    var shown = Object.keys(groups).filter(key => effect.totals[key])
    if (!shown.length) el("p", "Nothing changes in the classes and entries.", report).className = "muted"
    shown.forEach(function(key) {
      var list = disclosure(report, groups[key][0] + " · " + effect.totals[key])
      effect[key].forEach(item => el("p", groups[key][1](item), list))
    })
  }

  // An exception needs a decision if the new version changed its statement. Preview again with the decisions.
  function staleExceptions(items, preview) {
    withIcon(el("h4", "Exceptions to decide", report), "ontology")
    el("p", "The selected versions changed what these exceptions refer to.", report).className = "muted"
    var decisions = items.map(item => field(report, item.was + " · " + item.reason, ["Choose", "Keep for the new version", "Drop"]))
    var again = button(row(report), "Preview with these decisions", function() {
      var chosen = {}
      decisions.forEach((input, i) => chosen[items[i].id] = input.selectedIndex === 1 ? "keep" : "drop")
      return run("preview", { exceptions: JSON.stringify(chosen) })
    }, "play")
    again.disabled = true
    decisions.forEach(function(input) {
      input.onchange = () => again.disabled = decisions.some(d => d.selectedIndex === 0)
    })
  }

  // An ontology can change what pages mean, so it is applied from its preview only.
  function needsReview() {
    return !!(state.ontologies && state.ontologies.length) || state.bases.some(base => base.ontology && checked(pins).includes(base.pin))
  }

  // Offer a change only where this session could save it.
  function canChange() {
    return state.canSelect && wiki.access === "rw"
  }

  // Name what is open between the inherited ontologies, and lead to the form that settles it.
  function openQuestions(result, preview) {
    if (result.ontologiesOmitted) el("p", "Ontologies are not used while a source filter is set.", report).className = "muted"
    if (result.ontologies && result.ontologies.length && !result.ontologiesInModel) el("p", "The ontology of this wiki is off, so pages do not use these ontologies yet.", report).className = "muted"
    var issues = result.ontologyIssues || []
    if (issues.length) {
      var list = disclosure(report, "Open questions · " + issues.length)
      list.open = true
      issues.slice(0, 50).forEach(function(issue) {
        el("p", human(issue.kind) + " · " + issue.detail, list)
        if (preview || !canChange() || !issue.targets || !issue.targets.length) return
        var actions = row(list)
        issue.targets.forEach(target => button(actions, "Change “" + target.text + "” from " + target.layer, () => pickStatement(target.text, target.id), "edit"))
      })
      if (issues.length > 50) el("p", "First 50 listed.", list).className = "muted"
      if (preview) el("p", "You can settle these after you apply the selection.", list).className = "muted"
    }
    var names = result.sharedNames || []
    var decided = result.meanings || []
    if (names.length || decided.length) {
      var shared = disclosure(report, "Shared class names · " + names.length)
      names.forEach(function(name) {
        el("p", name.name + " could mean " + name.choices.map(c => c.name + (c.definition ? " (" + c.definition + ")" : "")).join(" or "), shared)
        if (!preview && canChange()) button(row(shared), "Decide what “" + name.name + "” means", () => pickName(name.key), "edit")
      })
      decided.forEach(function(item) {
        el("p", item.text + " · " + human(item.state), shared)
        if (!preview && canChange()) button(row(shared), "Remove this decision", () => run("mean", { decision: "remove", name: item.id }), "minus").classList.add("danger")
      })
    }
  }

  // List recorded exceptions. Only this wiki's own can be removed here. A parent's can be undone for this wiki.
  function exceptionList(result, preview) {
    if (result.exceptionsWaiting) el("p", studioCount(result.exceptionsWaiting, "exception") + " wait until an ontology is selected.", report).className = "muted"
    if (!result.exceptions || !result.exceptions.length) return
    var list = disclosure(report, "Exceptions to inherited ontologies · " + result.exceptions.length)
    result.exceptions.forEach(function(e) {
      el("p", e.by + " · " + e.was + (e.now ? " → " + e.now : " · " + human(e.action)) + " · " + human(e.state) +
        (e.due ? " · review due" : "") + " · " + e.reason + (e.author ? " · " + e.author : ""), list)
      if (preview || !canChange()) return
      if (e.by === "this wiki") button(row(list), "Remove this exception", () => run("except", { target: e.id, decision: "remove" }), "minus").classList.add("danger")
      else if (e.state !== "stale") button(row(list), "Use the original here", () => pickStatement(e.was, e.id, "restore"), "reset")
    })
  }

  // Select the version that replaces an attached ontology, keep the other bases, and preview it.
  function reviewUpgrade(upgrade) {
    var old = state.ontologies.find(layer => layer.name === upgrade.name && layer.version === upgrade.from)
    pins.forEach(function(pin) {
      pin.checked = pin.value === upgrade.pin || state.selected.pins.includes(pin.value) && pin.value !== old.pin
    })
    return run("preview")
  }

  // Render each shared parent once, preserving all incoming dependency links.
  function render(result, preview, previewed) {
    report.replaceChildren()
    var titles = { exceptPreview: "Exception preview", meanPreview: "Decision preview" }
    withIcon(el("h4", titles[previewed] || (preview ? "Selection preview" : "Current selection"), report), "tree")
    var keys = Object.keys(result.dependencies)
    if (!keys.length) {
      el("p", result.unavailable ? "Selection unavailable. Detach it or restore access." : "Standalone wiki. No bases attached.", report).className = "muted"
    }
    var graph = el("div", undefined, report)
    graph.className = "family-tree"
    var shown = new Set()

    // Show diamond joins as keyboard-accessible links to the first occurrence.
    function branch(parent, pin) {
      var base = result.versions[pin]
      var label = base.name + " v" + base.version + " · " + pin.slice(0, 12)
      if (shown.has(pin)) {
        button(parent, label, () => document.getElementById("base-" + pin).focus(), "open")
        return
      }
      shown.add(pin)
      var node = el("div", undefined, parent)
      var title = el("strong", label, node)
      title.id = "base-" + pin
      title.tabIndex = -1
      title.title = pin
      var layer = (result.ontologies || []).find(item => item.pin === pin)
      if (layer) {
        el("small", "Ontology · " + [studioCount(layer.classes, "class", "classes"), studioCount(layer.entries, "entry", "entries"),
          studioCount(layer.relations, "relation"), studioCount(layer.rules, "rule")].join(", "), node).className = "muted"
      }
      result.dependencies[pin].forEach(p => branch(node, p))
    }
    result.selected.pins.forEach(pin => branch(graph, pin))
    if (keys.length) {
      var counts = row(report)
      Object.entries(result.counts).forEach(function([name, count]) {
        el("span", human(name) + " · " + count, counts).className = "badge"
      })
    }
    if (result.conflicts.length) el("p", "Conflicts · " + result.conflicts.join(", "), report).className = "error"
    ;(result.upgrades || []).forEach(function(u) {
      var line = row(report)
      el("span", u.name + " " + u.to + " is available" + (u.direct ? "" : " through a new version of a selected ontology"), line)
      if (u.direct) button(line, "Review upgrade to " + u.name + " " + u.to, () => reviewUpgrade(u), "play")
    })
    if (result.ontologyEffect) ontologyEffect(result.ontologyEffect)
    openQuestions(result, preview)
    if (titles[previewed]) {
      if (!result.ontologyEffect) el("p", "This changes nothing in the combined ontology.", report).className = "muted"
      var target = previewed === "exceptPreview" ? "except" : "mean"
      if (canChange()) button(row(report), target === "except" ? "Save exception" : "Save decision", () => run(target, preview), "check").classList.add("primary")
      return
    }
    if (preview) {
      var changed = Array.from(new Set(Object.keys(state.effective).concat(Object.keys(result.effective))))
        .filter(k => JSON.stringify(state.effective[k]) !== JSON.stringify(result.effective[k]))
      technical(changed.map(key => ({ key, before: state.effective[key], after: result.effective[key] })), report, "Changed entries · " + changed.length)
      if (result.staleExceptions) {
        staleExceptions(result.staleExceptions, preview)
      } else if (state.canSelect && wiki.access === "rw") {
        var decisions = result.conflicts.map(key => field(report, key, ["Choose resolution", "local", "incoming"]))
        var apply = button(row(report), "Apply reviewed rebase", function() {
          var resolutions = {}
          decisions.forEach((input, i) => resolutions[result.conflicts[i]] = input.value)
          return run("rebase", Object.assign({}, preview, { resolutions: JSON.stringify(resolutions) }))
        }, "check")
        apply.disabled = decisions.length > 0
        decisions.forEach(function(input) {
          input.onchange = () => apply.disabled = decisions.some(d => d.selectedIndex === 0)
        })
      }
    }

    // Hide empty reports on a standalone wiki.
    function detail(title, value) {
      if (value && Object.keys(value).length) technical(value, report, title)
    }

    detail("Effective knowledge", result.effective)
    detail("Definitions, references and unverified patterns", result.inherited)
    detail("Local overlay", result.selected.overlay)
    detail("Knowledge status", result.states)
    detail("Publishing revisions", result.origins)
    detail("Mappings, rejections and exceptions", result.reviews)
    exceptionList(result, preview)
    detail("Full digests", result.dependencies)
  }

  // Find one inherited statement, then say what this wiki uses instead.
  function exceptionForm() {
    var box = disclosure(form, "Change an inherited statement")
    var search = row(box)
    var words = field(search, "Words in the statement")
    var find = button(search, "Find statements", () => load(), "search")
    var rest = el("div", undefined, box)
    rest.hidden = true
    var statement = field(rest, "Statement", [])
    var action = field(rest, "In this wiki", [])
    var value = field(rest, "Replacement")
    var reason = field(rest, "Reason")
    var author = field(rest, "Your name")
    var due = field(rest, "Check again on (optional)")
    due.type = "date"
    var labels = { suppress: "Leave it out", replace: "Use something else", restore: "Use the original statement" }
    var found = []
    var wanted
    words.onkeydown = function(event) {
      if (event.key === "Enter" && !event.isComposing) find.click()
    }

    function options(input, rows) {
      input.replaceChildren()
      rows.forEach(function(item) {
        var option = el("option", item[1], input)
        option.value = item[0]
      })
    }

    // An exception of a parent ontology can only be undone for statements that have one.
    function choose() {
      var item = found.find(s => s.id === statement.value)
      var inherited = (state.exceptions || []).some(e => e.id === item.id && e.by !== "this wiki")
      options(action, item.actions.concat(inherited ? "restore" : []).map(key => [key, labels[key]]))
      if (wanted && [...action.options].some(o => o.value === wanted)) action.value = wanted
      wanted = undefined
      action.onchange()
    }
    statement.onchange = choose
    action.onchange = () => value.parentElement.hidden = action.value !== "replace"

    async function load(id) {
      var result = await run("statements", { query: words.value })
      if (!result) return
      found = result.statements
      rest.hidden = !found.length
      if (!found.length) return
      options(statement, found.map(s => [s.id, s.text + " · " + s.layer]))
      if (found.some(s => s.id === id)) statement.value = id
      choose()
    }

    button(row(rest), "Preview exception", function() {
      if (!reason.value.trim() || !author.value.trim()) return showError("Enter a reason and your name.")
      return run("exceptPreview", { target: statement.value, decision: action.value, value: action.value === "replace" ? value.value : "",
        reason: reason.value, author: author.value, reviewBy: due.value })
    }, "play")
    pickStatement = async function(text, id, decision) {
      box.open = true
      words.value = text
      wanted = decision
      await load(id)
      statement.focus()
    }
  }

  // Say what a class name means here if several ontologies use it, or that two classes are one.
  function nameForm(names) {
    var box = disclosure(form, "Decide shared class names")
    var tasks = names.length ? ["A name means one of the classes", "Two classes are the same"] : ["Two classes are the same"]
    var task = field(box, "Decision", tasks)
    var name = field(box, "Class name", names.map(n => n.name))
    var means = field(box, "It means", [])
    var path = field(box, "Page, or folder ending in / (blank for the whole wiki)")
    var keep = field(box, "Class to keep")
    var other = field(box, "Class that is the same")
    var author = field(box, "Your name")
    var reason = field(box, "Reason (optional)")
    var same = () => task.value === tasks[tasks.length - 1]

    // Show only the fields that the chosen decision needs.
    function update() {
      ;[name, means, path].forEach(input => input.parentElement.hidden = same())
      ;[keep, other].forEach(input => input.parentElement.hidden = !same())
      means.replaceChildren()
      if (names.length) names[name.selectedIndex].choices.forEach(c => el("option", c.name, means).value = c.id)
    }
    task.onchange = update
    name.onchange = update
    update()
    button(row(box), "Preview decision", function() {
      if (!author.value.trim()) return showError("Enter your name.")
      if (same() && (!keep.value.trim() || !other.value.trim())) return showError("Enter both classes.")
      return run("meanPreview", { decision: same() ? "same" : "use", name: same() ? keep.value : name.value, means: same() ? other.value : means.value,
        path: same() ? "" : path.value, author: author.value, reason: reason.value })
    }, "play")
    pickName = function(key) {
      box.open = true
      task.selectedIndex = 0
      name.selectedIndex = names.findIndex(n => n.key === key)
      update()
      means.focus()
    }
  }

  // Show the common search and base selection tasks before the optional tools.
  function controls(result) {
    form.replaceChildren()
    var writable = wiki.access === "rw" && result.canSelect
    var search = row(form)
    var query = field(search, "Search local pages and family vocabulary")
    query.type = "search"
    var find = button(search, "Search", () => run("search", { query: query.value }), "search")
    button(search, "Ask", () => run("answer", { query: query.value }), "pages")
    query.onkeydown = function(event) {
      if (event.key === "Enter" && !event.isComposing) find.click()
    }
    var peers = choices(form, "Shared wikis", result.peers, [])
    var aliases = () => checked(peers).join(",")
    if (peers.length) button(row(form), "Search across wikis", () => run("federate", { query: query.value, peers: aliases() }), "search")

    // Keep suggestions available without requiring an operator to recognize a digest.
    withIcon(el("h4", "Approved bases", form), "ontology")
    if (result.available.length) {
      var suggest = row(form)
      var terms = field(suggest, "Product or domain terms (optional)")
      button(suggest, "Suggest bases", () => run("suggest", { query: terms.value, inventory: inventory.value }), "search")
    } else {
      el("p", "No approved bases. Ask the host to authorize a catalog version.", form).className = "muted"
    }
    var names = {}
    result.bases.forEach(base => names[base.pin] = base.name + " v" + base.version + (base.ontology ? " · ontology" : "") + " · " + base.pin.slice(0, 12))
    pins = choices(form, "Bases to use", result.available, result.selected.pins, names)
    var filters = disclosure(form, "Modules and source labels")
    filters.hidden = !pins.length && !result.canPublish
    modules = choices(filters, "Modules", result.modules, result.selected.modules || result.modules)
    sources = field(filters, "Source labels (comma separated, blank for all)", undefined, (result.selected.sources || []).join(","))
    if (pins.length) {
      var actions = row(form)
      button(actions, "Preview", () => run("preview"), "play").classList.add("primary")
      if (writable) button(actions, "Attach selection", () => run(needsReview() ? "preview" : "attach"), "add")
    }

    if (writable && result.ontologies && result.ontologies.length) {
      exceptionForm()
      nameForm(result.sharedNames || [])
    }

    // Separate changes to existing inheritance from selecting a new base.
    var attached = result.selected.pins.length || result.unavailable
    if (pins.length || writable && (attached || result.history.length)) {
      var manage = disclosure(form, "Dependencies and revisions")
      if (pins.length) {
        var inspect = row(manage)
        button(inspect, "Dependency impact", () => run("impact", { pin: checked(pins)[0] }), "tree")
        button(inspect, "Preview decomposition", () => run("decomposePreview"), "play")
      }
      if (writable && result.history.length) {
        var restore = row(manage)
        var history = field(restore, "Earlier revision", result.history.slice().reverse())
        button(restore, "Rollback", () => run("rollback", { target: history.value }), "reset").classList.add("danger")
      }
      if (writable && attached) {
        var detach = row(manage)
        button(detach, "Detach all", () => run("detach"), "disconnect").classList.add("danger")
        if (result.canMaterialize && !result.unavailable) {
          button(detach, "Materialize and detach", () => run("materialize"), "disconnect").classList.add("danger")
        }
      }
    }
    if (writable) {
      if (Object.keys(result.inherited).length) {
        var review = disclosure(form, "Review a mapping or exception")
        var entry = field(review, "Inherited key", Object.keys(result.inherited))
        var actionType = field(review, "Decision", ["map", "reject", "dispute", "exception", "clear"])
        var identifier = field(review, "Local identifier")
        var citation = row(review)
        var path = field(citation, "Local evidence page")
        var line = field(citation, "Line")
        var note = field(review, "Review note")
        button(review, "Record review", () => run("review", { key: entry.value, decision: actionType.value,
          identifier: identifier.value, path: path.value, line: line.value, note: note.value }), "check")
      }
      var edit = disclosure(form, "Edit local overlay")
      var key = field(edit, "Definition or pattern key")
      var decision = field(edit, "Action", ["local", "exclude", "clear"])
      var value = field(edit, "Local text")
      decision.onchange = () => value.parentElement.hidden = decision.value !== "local"
      button(edit, "Save local change", () => run("edit", { key: key.value, decision: decision.value, value: value.value }))
    }
    var compare = disclosure(form, "Compare source structures")
    var inventory = field(compare, "Local schema descriptors (JSON)")
    button(compare, "Review delta and mappings", () => run("plan", { inventory: inventory.value }), "exchange")
    var traverse = disclosure(form, "Explore directed relationships")
    var endpoints = row(traverse)
    var subject = field(endpoints, "From")
    var object = field(endpoints, "To (blank for neighbors)")
    var namespace = field(traverse, "Namespace (optional)")
    button(traverse, "Explore", () => run("graph", { subject: subject.value, object: object.value, namespace: namespace.value }), "graph")

    // Publishing always starts with a review of the proposed contents.
    if (result.canPublish) {
      var draft = disclosure(form, "Create from wiki ontology")
      var identity = row(draft)
      var name = field(identity, "Base namespace")
      var number = field(identity, "Version", undefined, "1")
      var documents = field(draft, "Markdown pages or folders ending in / (optional)")
      el("p", "Review page paths, section fingerprints and header field names and types before publishing.", draft).className = "muted"
      var claims = field(draft, "Claim IDs (blank for all)")
      var promote = field(draft, "Peer review", ["Find common entries", "Promote independently supported entries"])
      promote.parentElement.hidden = !peers.length
      var runId = field(draft, "Discovery run ID (optional)")
      var parents = choices(draft, "Parent and imports (optional)", result.available, [], names)
      var captured = field(draft, "Captured computation (optional)", [""].concat(result.drafts))
      captured.parentElement.hidden = !result.drafts.length
      var manual = field(advancedOptions(draft), "Manual modules (JSON)")
      if (peers.length) {
        el("p", "Select shared wikis above to extract common definitions. Leave them empty for a Discovery run or manual proposal.", draft).className = "muted"
      }
      button(draft, "Review proposal", () => run("propose", { name: name.value, version: number.value, claims: claims.value,
        documents: documents.value, promote: promote.selectedIndex === 1, draft: captured.value, sources: sources.value,
        modules: checked(modules).join(","), runId: runId.value, manual: manual.value, peers: aliases(), parents: checked(parents).join(",") }), "pages")
    }
  }

  // Tell the operator what a confirmed change will do to the current selection.
  var confirmations = {
    attach: "Attach the selected bases and modules in place of the current selection?",
    detach: "Detach all bases? The wiki will lose inherited knowledge. Its pages and local changes will remain.",
    materialize: "Copy the effective entries into local changes and detach all bases?",
    rollback: "Restore the earlier selection in place of the current selection?",
    edit: "Save this change to the local overlay?",
    except: "Save this change to the exceptions of this wiki? The inherited ontology stays as it is.",
    mean: "Save this change to the class name decisions of this wiki?",
    review: "Save this review for the selected inherited entry?",
    rebase: "Replace the current selection with the reviewed bases and resolutions?",
    decompose: "Remove the identical local entries and use the reviewed inherited versions?",
    publish: "Publish the reviewed entries and source labels to the shared catalog? This creates an immutable version."
  }

  // Never replay mutations automatically after network failures.
  async function run(action, values) {
    if (!active() || workspace.disabled) return
    var write = typeof confirmations[action] === "string"
    var params = state ? { revision: state.revision } : {}
    if (values) Object.assign(params, values)
    status.classList.remove("error")
    if (["attach", "preview", "decomposePreview"].includes(action)) {
      Object.assign(params, selection())
      if (!params.pins.length || !params.modules.length) return showError("Choose at least one base and one module.")
    }
    if (action === "impact" && checked(pins).length !== 1) return showError("Select one base to check its dependency impact.")
    workspace.disabled = true
    try {
      if (write && !await askConfirmation(confirmations[action])) return
      if (!active()) return
      status.textContent = write ? "Saving changes…" : "Loading…"
      var result = await StudioApi.wiki("families/" + action, "POST", { params: params, confirm: write })
      if (!active()) return
      if (!result.ok) throw new Error(result.error || "Unable to load families")
      // Statements fill a form, so the report beside it stays.
      if (action === "statements") {
        status.textContent = result.total ? studioCount(result.total, "statement") + " found" +
          (result.total > result.statements.length ? " · first " + result.statements.length + " listed" : "") : "No inherited statement has these words."
        return result
      }
      var previews = ["preview", "exceptPreview", "meanPreview"].includes(action)
      reviewing = previews || ["decomposePreview", "propose"].includes(action)
      if (["search", "answer", "graph", "plan", "suggest", "impact", "federate", "decomposePreview", "propose", "publish"].includes(action)) {
        report.replaceChildren()
        var titles = { search: "Search results", answer: "Answer", graph: "Relationships", plan: "Delta and mappings",
          suggest: "Suggested bases", impact: "Dependency impact", federate: "Shared wiki results",
          decomposePreview: "Decomposition preview", propose: "Review proposal", publish: "Published version" }
        withIcon(el("h4", titles[action], report), "pages")
        status.textContent = action === "publish" ? "Published. The host must authorize the new digest." :
          action === "propose" ? "Review for private information before publishing." : titles[action]
        if (action === "suggest") {
          if (!result.suggestions.length) el("p", "No compatible catalog entries available.", report)
          result.suggestions.forEach(function(match) {
            var line = row(report)
            var version = match.version
            button(line, "Preview " + version.name + " v" + version.version, function() {
              pins.forEach(pin => pin.checked = pin.value === match.pin)
              return run("preview")
            }, "play")
            el("span", match.overlap + " definitions or patterns · " + match.lexical + " terms · " + match.structure + " structures", line).className = "muted"
          })
          technical(result, report, "Match details")
        } else {
          structuredResult(result, report)
        }
        if (action === "decomposePreview" && result.equivalent && result.removed.length && state.canSelect && wiki.access === "rw") {
          button(report, "Remove identical local entries", () => run("decompose", Object.assign({}, params, { digest: result.digest })), "minus").classList.add("danger")
        }
        if (action === "propose" && wiki.access === "rw" && !result.proposal.disputed.length && Object.keys(result.proposal.entries).length) {
          button(report, "Publish reviewed proposal", () => run("publish", Object.assign({}, values, { digest: result.digest })), "upload")
        }
      } else {
        if (!previews) {
          state = result
          controls(result)
          panels.hidden = false
        }
        status.textContent = previews ? "Preview only" : "Selection revision " + state.revision
        if (result.unavailable) status.textContent += " · Unavailable selection. Detach or restore access."
        // Apply exactly the ontology change that this preview shows.
        render(result, action === "preview" ? Object.assign({}, params, result.digest ? { digest: result.digest } : {}) : previews ? params : null, action)
      }
      if (action !== "status" && matchMedia("(max-width: 900px)").matches) {
        report.scrollIntoView({ block: "start" })
      }
    } catch (error) {
      if (active()) {
        reviewing = false
        report.replaceChildren()
        showError(error.message)
      }
    } finally {
      workspace.disabled = false
    }
  }

  await run("status")
}

async function showView(name, content, pane, path) {
  withIcon(el("h3", name, content), VIEW_ICONS[name]);
  if (name === "Skills") return studioSkills(content, path)
  if (name === "Pages") return pagesView(content, path, pane)
  if (currentWiki.families && name === "Import") {
    button(content, "Select a base before Import", () => navigate("Ontology Families"), "tree")
  }
  if (name === "Import") {
    if (pane === "plans") {
      button(content, "Source library", () => navigate("Import"))
      return absorbView(content)
    }
    if (importPanes.has(currentWiki.id)) { content.append(importPanes.get(currentWiki.id)); return; }
    const form = el("div", undefined, content)
    importPanes.set(currentWiki.id, form)
    return sourcesView(form)
  }
  if (name === "Ontology Families" && currentWiki.families) return familyView(content)
  if (name === "Ontology" && (currentWiki.discovery || currentWiki.ontology)) return ontologyView(content, pane)
  if (name === "Discovery") {
    var tools = row(content)
    tools.classList.add("studio-tools")
    if (currentWiki.discoveryManaged) {
      discoveryEditor(currentWiki, tools, pane?.startsWith("staged/") ? pane.slice(7) : undefined)
    }
    var refreshQueue = currentWiki.investigations ? investigationQueue(tools) : undefined
    if (currentWiki.families) button(tools, "Select a base before Discovery", () => navigate("Ontology Families"), "tree")
    if (currentWiki.discovery) return discoveryView(content, false, pane, refreshQueue)
    return
  }
  if (name === "Activity") return jobsView(content);
  if (name === "Maintenance") return maintenanceView(content, pane)
  if (name === "Overview" || name === "Health") {
    await summaryView(content, name === "Health")
    if (name === "Overview") {
      var test = el("disclosure", undefined, content)
      el("disclosure-toggle", "Test this wiki", test)
      var libraryMode = skillModeSelector(test)
      var hint = el("p", "Checking for virtual skills…", test)
      var overview = SummaryCache.entry(currentWiki.id)
      function describeTest() {
        var summary = overview.snapshot?.reports[0]?.value?.studio?.skills
        if (!summary || typeof summary.count !== "number") {
          hint.textContent = "Automatic mode checks for virtual skills when launching the test."
          return
        }
        var effective = libraryMode() === "auto" ? (summary.count ? "both" : "wiki") : libraryMode()
        hint.textContent = summary.kind + " · " + studioCount(summary.count, "skill") + " · " + skillModeLabel(effective) +
          (effective !== "wiki" ? ". Try “Use skillwiki to recommend a skill for my task” or copy a $wiki: prompt from Skills. Automatic detection enables the tool, while the model decides when to use it." : "")
      }
      overview.listeners.add({ host: hint, update: describeTest })
      libraryMode.input.onchange = describeTest
      describeTest()
      button(test, "Build web command", () => webCommandWizard(currentWiki.id), "open")
      const session = studioSession || await StudioApi.request("session");
      if (session.canTestWiki) {

        el("p", "Chat with this wiki in Mini-A Web. The wiki opens read-only; shell access is disabled. Test servers stop when Studio exits.", test);
        const servers = el("div", undefined, test);
        async function refreshTestServers() {
          const result = await StudioApi.wiki("test");
          servers.replaceChildren();
          if (!result.items.length) el("p", "No running test servers for this wiki.", servers);
          result.items.forEach(server => {
            const row = el("div", undefined, servers); row.className = "row";
            const link = el("a", (server.advanced ? "Open test (Advanced view)" : "Open test (Simple view)") + " · " + skillModeLabel(server.mode), row);
            link.href = server.url; link.target = "_blank"; link.rel = "noopener noreferrer";
            button(row, "Stop server", async () => { await StudioApi.wiki("test", "DELETE", {advanced:server.advanced}); await refreshTestServers(); });
          });
        }
        button(test, "Refresh test servers", refreshTestServers);
        await refreshTestServers();
        var launch = await workflowTuning(test, "test", { maxsteps: "Maximum consecutive non-success steps", maxcontext: "Context tokens" });
        // Identify the wiki supplying this overview's launch defaults.
        el("p", "Launch defaults come from wiki " + currentWiki.id + ".", launch.box).className = "muted"
        var advanced = check(launch.box, "Enable Advanced view (trusted console controls)")
        button(test, "Open wiki test in new tab", async () => {
          const tab = window.open("about:blank", "_blank");
          if (!tab) throw new Error("Allow pop-ups for Studio to open the wiki test.");
          tab.opener = null; tab.document.body.textContent = "Starting Mini-A Web…";
          try { const result = await StudioApi.wiki("test", "POST", { advanced: advanced.checked, tuning: launch.values(), mode: libraryMode() }); tab.location.replace(result.url); await refreshTestServers(); }
          catch(error) { tab.close(); throw error; }
        }, "open");
      } else {

        disable(button(test, "Open wiki test in new tab", () => {}, "open"), modelReason("test"))
      }
    }

    return;
  }
  if (name === "Settings") {
    // Keep each registration value beside its own control.
    var wiki = currentWiki
    var registration = el("section", undefined, content)
    async function updateRegistration(changes) {
      await StudioApi.wiki("", "PATCH", changes)
      importPanes.delete(wiki.id)
      await openWiki(await StudioApi.request("wikis/" + encodeURIComponent(wiki.id)), "Settings", false)
    }
    function setting(label, value, action, edit, icon) {
      var line = row(registration)
      el("strong", label, line)
      el("span", value, line)
      button(line, action, edit, icon)
    }
    setting("Display name", wiki.name, "Rename", async function() {
      var name = await askText("Display name", wiki.name)
      if (name) await updateRegistration({ name })
    }, "edit")
    setting("Server folder", wiki.root, "Change root…", () => changeRoot(wiki, true), "folder")
    var editable = wiki.access === "rw"
    setting("Access", editable ? "Editable" : "Read-only", editable ? "Make read-only" : "Enable writes",
      () => updateRegistration({ access: editable ? "ro" : "rw" }), "lock")
    var graphEnabled = wiki.graph?.enabled === true
    setting("Knowledge graph", graphEnabled ? "Enabled" : "Disabled", graphEnabled ? "Disable graph" : "Enable graph",
      () => updateRegistration({ graph: { enabled: !graphEnabled } }), "graph")
    discoverySettings(wiki, content)
    button(content, "Build web command", () => webCommandWizard(wiki.id), "open")
    technical(wiki, content)
    var removal = el("section", undefined, content)
    el("h4", "Remove registration", removal)
    el("p", "Unregistering this wiki keeps its files on the server.", removal)
    button(removal, "Unregister wiki", () => unregisterWiki(wiki), "trash")
    return;
  }
  if (window.studioToolsView) return window.studioToolsView(name, content);
  el("p", "This feature is unavailable in this build.", content);
}
// Explain why Discovery/Ontology tabs are on or off and offer a sample profile download.
// The profile is an operator file: Studio only produces text for the browser, never writes it.
var DISCOVERY_ERRORS = {
  profile_required: "The profile file does not exist or the path is not absolute; check the wikidiscoveryprofile= path for typos.",
  profile_conflict: "wikidiscoveryprofile and MINIA_DISCOVERY_PROFILE name different files.",
  profile_parse_error: "The profile is not valid JSON or YAML.",
  yaml_alias_denied: "YAML anchors and aliases are not allowed in profiles.",
  scope_denied: "The profile root does not match this wiki, or the file is inside the wiki or has loose permissions.",
  store_denied: "The store must be an existing canonical directory outside the wiki.",
  directory_required: "The store or wiki directory does not exist.",
  unsupported_policy: "The profile has keys Discovery does not support."
}
// Keep one draft per mounted editor, including fields only exposed in Advanced.
function stagedCitation(ref) {
  var cite = ref.staged
  if (!cite) return ref.page || ref.source + " / " + ref.tool
  var range = cite.line === cite.lastLine ? cite.line : cite.line + "–" + cite.lastLine
  return cite.sourceId + " / " + cite.path + " · " + cite.kind + " " + range + " · " + cite.revision.slice(0, 10) +
    (cite.parts ? " · " + cite.parts.map(p => p.label).join(", ") : "") + (cite.origin?.git ? " · " + cite.origin.git.commit.slice(0, 12) : "")
}

// Link only known browser routes. Converted text offsets are not Git source lines.
function stagedGitLink(parent, cite) {
  var git = cite?.origin?.git
  if (!git?.repository || !/^[a-f0-9]{40,64}$/.test(git.commit)) return
  var host = new URL(git.repository).hostname
  var route = host === "github.com" ? "/blob/" : host === "gitlab.com" ? "/-/blob/" : ""
  if (!route) return
  var anchor = el("a", "View committed file", parent)
  anchor.href = git.repository.replace(/\.git\/?$/, "") + route + git.commit + "/" +
    (git.folder ? git.folder + "/" + cite.path : cite.path).split("/").map(encodeURIComponent).join("/") + (cite.kind === "lines" ? "#L" + cite.line : "")
  anchor.target = "_blank"
  anchor.rel = "noopener noreferrer"
}

// Edit the managed profile and optionally open a selection from Import.
async function discoveryEditor(wiki, host, stagedId) {
  var panel = el("disclosure", undefined, host)
  panel.classList.add("discovery-settings", "discovery-editor")
  var toggle = el("disclosure-toggle", undefined, panel)
  el("span", "Configure", toggle)
  var title = el("span", "Loading Discovery profile…", toggle)
  title.className = "muted"
  toggle.disabled = true
  var version = navigationVersion
  var session = StudioApi.mcpSession
  var token = StudioApi.token
  var active = () => panel.isConnected && wiki === currentWiki && version === navigationVersion &&
    session === StudioApi.mcpSession && token === StudioApi.token
  var request = body => StudioApi.request("wikis/" + encodeURIComponent(wiki.id) + "/discovery/profile", "POST", body)
  var initial
  try {
    initial = await request({ action: "get" })
  } catch (error) {
    if (!active()) return
    panel.replaceChildren()
    panel.open = true
    el("p", "Could not load the Discovery profile. " + error.message, panel).className = "error"
    button(panel, "Retry", function() {
      panel.remove()
      return discoveryEditor(wiki, host, stagedId)
    }, "refresh")
    return
  }
  if (!active()) return
  var draft = structuredClone(initial.profile)
  toggle.disabled = false
  title.textContent = initial.active ? "Active" : "Setup required"
  title.className = "badge"
  if (initial.active) title.dataset.state = "completed"
  panel.open = !!stagedId || !initial.active || activeView === "Settings"
  var form = el("fieldset", undefined, panel)
  var last = el("p", initial.last ? "Last run · " + initial.last.runId + " (" + initial.last.status + ")" : "No runs yet", form)
  last.className = "muted discovery-profile-status"
  var sources = el("div", undefined, form)
  var staging
  var limits = el("div", undefined, form)
  var advanced = advancedOptions(form)
  el("p", draft.root + " → " + draft.store + " · Public evidence", advanced).className = "muted"
  var publication = check(advanced, "Publish reviewed documented findings as Markdown")
  publication.onchange = function() {
    draft.publish = publication.checked
    sync()
  }
  el("p", "Planner, maintenance and other profile settings · YAML or JSON", advanced)
  var editor = el("textarea", undefined, advanced)
  editor.setAttribute("aria-label", "Advanced YAML or JSON profile")
  editor.rows = 14
  var actions = row(form)
  var comparison = el("div", undefined, panel)
  var status = el("p", "", panel)
  status.setAttribute("role", "status")
  var pending = false

  // Form changes update the full document. Unapplied source text blocks saves.
  function sync() {
    comparison.replaceChildren()
    editor.value = JSON.stringify(draft, null, 2)
    status.textContent = ""
    pending = false
  }
  editor.oninput = function() {
    pending = true
    status.textContent = "Apply YAML or JSON before saving."
    publication.disabled = sources.inert = limits.inert = true
  }

  function bind(parent, label, obj, key, choices, fallback) {
    var value = obj[key] ?? fallback
    var input = typeof value === "boolean" ? check(parent, label) : field(parent, label, choices, Array.isArray(value) ? value.join(", ") : value)
    if (typeof value === "boolean") input.checked = value
    if (typeof value === "number") {
      input.type = "number"
      input.min = "1"
      input.max = String({ calls: 64, seconds: 300, concurrency: 4, freshSeconds: 31536000 }[key])
    }
    input.oninput = function() {
      if (Array.isArray(value)) {
        var parts = input.value.split(",").map(s => s.trim()).filter(Boolean)
        obj[key] = key === "lines" ? parts.map(Number) : parts
      } else if (typeof value === "boolean") obj[key] = input.checked
      else obj[key] = typeof value === "number" ? Number(input.value) : input.value
      sync()
    }
    return input
  }

  var selectedMcp
  var updateCapacity

  // Keep the connection picker separate from the editable profile and the legacy gateway catalog.
  async function explore(parent, type) {
    var box = el("div", undefined, parent)
    box.className = "discovery-settings discovery-exploration"
    withIcon(el("h4", "Autonomous exploration", box), "graph")
    var grants = el("div", undefined, box)
    // Keep saved and newly toggled grants in sync without losing the open tool inspector.
    function showGrants() {
      grants.replaceChildren()
      draft.sources.filter(s => s.mcp).forEach(function(source) {
        var line = row(grants)
        el("span", source.id + " · " + source.mcp.map(t => t.name + (t.write ? " (automatic write)" : "")).join(", "), line)
        button(line, "Remove", function() {
          draft.sources.splice(draft.sources.indexOf(source), 1)
          render()
        }, "minus")
      })
    }
    showGrants()
    var message = el("p", "Loading available MCP connections…", box)
    message.className = "muted"
    message.setAttribute("role", "status")
    if (wiki.access !== "rw") {
      message.textContent = "Open with write access to authorize tools."
      return
    }
    try {
      var catalog = await request({ action: "catalog" })
      if (!active() || !box.isConnected) return
      var items = catalog.items

      // Pass only the catalog index back to the connection picker.
      items.forEach(function(item, index) {
        el("option", "MCP · " + item.label, type).value = "mcp-" + index
      })
      var consent

      // Allow connection setup even before a compatible model is available.
      function modelControls() {
        if (!catalog.models.length) {
          message.textContent = "Configure OAF_LC_MODEL or OAF_MODEL on the host. Discovery needs a provider with bounded output and usage reports."
          if (catalog.unavailable.length) el("p", catalog.unavailable.map(m => m.role + " · " + human(m.reason)).join(", "), box)
          return
        }
        var models = catalog.models
        var saved = models.findIndex(m => m.recipient === draft.exploration?.recipient)
        var selector = field(box, "Exploration model", models.map(m => m.label))
        selector.selectedIndex = Math.max(0, saved)
        consent = check(box, "Share selected wiki excerpts, staged file excerpts, the goal and authorized tool metadata and results with the selected model")
        consent.checked = saved >= 0
        var budget = el("div", undefined, box)
        var prior = draft.exploration || {}

        // Make missing prices and each model's data destination explicit before consent.
        function showModel() {
          var model = models[selector.selectedIndex]
          var rates = model.pricing
          message.textContent = "Public data only. " + model.label + ". " + (rates ?
            "USD per million tokens · " + rates.input_per_million + " input · " + rates.output_per_million + " output." :
            "Cost unknown. Only call, time and token limits apply. Configure pricing to enforce a USD limit.")
          budget.replaceChildren()
          updateCapacity = undefined
          if (!consent.checked) return
          var line = row(budget)

          // Optional ceilings supplement the reserved input and output limits per call.
          function ceiling(key, label, maximum, step) {
            var input = field(line, label, null, draft.exploration[key] ?? "")
            input.type = "number"
            input.min = key === "tokens" ? "1" : key === "inputTokens" ? "2048" : key === "outputTokens" ? "8" : "0"
            input.max = String(maximum)
            input.step = step
            input.oninput = function() {
              if (input.value === "") delete draft.exploration[key]
              else draft.exploration[key] = Number(input.value)
              updateCapacity?.()
              sync()
            }
          }

          // Each model call reserves its full allowance, so a run token limit can allow far fewer calls than the profile.
          function showCapacity() {
            var perCall = (draft.exploration.inputTokens || 8192) + (draft.exploration.outputTokens || 1024)
            var allowed = draft.exploration.tokens === undefined ? draft.calls : Math.min(draft.calls, Math.floor(draft.exploration.tokens / perCall))
            capacity.textContent = "Up to " + allowed + " model calls per run · " + perCall + " tokens reserved per call." +
              (allowed < draft.calls ? " The run token limit allows fewer than the " + draft.calls + " calls in this profile. Clear it to use them all." : "")
            capacity.className = allowed < draft.calls ? "discovery-warning" : "muted"
          }
          ceiling("tokens", "Run token limit (optional)", 1048576, "1")
          if (model.role !== "gateway") {
            ceiling("inputTokens", "Input tokens per call (optional)", 32768, "1")
            line.lastElementChild.querySelector("input").placeholder = "Default 8192 · max 32768"
            ceiling("outputTokens", "Output tokens per call (optional)", 8192, "1")
            line.lastElementChild.querySelector("input").placeholder = "Default 1024 · max 8192"
          }
          if (model.role !== "gateway" && (rates || draft.exploration.maxCostUsd !== undefined)) {
            ceiling("maxCostUsd", "Run cost limit in USD (optional)", 1000000, "0.000001")
          }
          // The gateway's own limits are set on the host and are not known here.
          var capacity = el("p", undefined, budget)
          capacity.setAttribute("role", "status")
          updateCapacity = model.role === "gateway" ? undefined : showCapacity
          updateCapacity?.()
        }
        selector.onchange = function() {
          consent.checked = false
          delete draft.exploration
          showModel()
          sync()
        }
        consent.onchange = function() {
          if (consent.checked) {
            var model = models[selector.selectedIndex]
            draft.exploration = { ...prior, recipient: model.recipient }
            if (model.role === "gateway") {
              delete draft.exploration.inputTokens
              delete draft.exploration.outputTokens
            }
            draft.calls = Math.max(12, draft.calls)
            draft.sources.filter(s => s.wiki).forEach(function(s) {
              s.wiki.semantic = true
              s.wiki.modelAssistance = "off"
            })
          } else delete draft.exploration
          render()
        }
        showModel()
        if (draft.exploration && saved < 0) el("p", "The saved model or its settings changed. Review the recipient and authorize sharing again.", box)
      }
      modelControls()
      if (!items.length) {
        el("p", "No MCP connections. Restart Studio with mcp= to add a source.", box)
        return
      }
      var selection = el("p", undefined, box)
      var controls = row(box)
      var choice = field(controls, "Existing MCP connection", items.map(item => item.label))
      var info = el("p", undefined, box)
      info.className = "muted"
      var list = el("div", undefined, box)
      var settings = el("div", undefined, box)
      var inspect = button(controls, "Inspect tools", inspectTools, "search")
      var preferred = items.findIndex(item => item.id === selectedMcp)
      if (preferred >= 0) choice.selectedIndex = preferred
      choice.onchange = showConnection
      showConnection()

      // Route Add source through the same review and approval path as the connection picker.
      type.openMcp = function(index) {
        if (choice.selectedIndex !== index) {
          choice.selectedIndex = index
          showConnection()
        }
        choice.focus()
        controls.scrollIntoView({ block: "center" })
        if (!inspect.disabled) inspect.click()
      }

      // Keep host policy separate from the tool selection saved in the profile.
      function showConnection() {
        var item = items[choice.selectedIndex]
        selectedMcp = item.id
        selection.textContent = ""
        settings.replaceChildren()
        list.replaceChildren()
        inspect.onclick = safely(inspectTools)
        inspect.disabled = !item.enabled
        info.textContent = (item.generated ? "Automatic ID · " : "ID · ") + item.id + ". "
        if (!item.settings) {
          info.textContent += item.enabled ? "Using the discovery map from mcp=." :
            "Unavailable. Check the discovery safeguards, roots and host policy in mcp=."
          return
        }
        var values = item.settings.defaults
        var savedWrites = values.writes || []
        var ready = item.enabled && values.reads.length + savedWrites.length > 0
        if (!ready) info.textContent += "Inspect tools, select permissions, confirm the safeguards and save defaults."
        if (values.reads.length) info.textContent += " Allowed reads · " + values.reads.join(", ")
        if (savedWrites.length) info.textContent += " Automatic writes · " + savedWrites.join(", ")
        inspect.disabled = false
        var panel = el("disclosure", undefined, settings)
        el("disclosure-toggle", "Discovery defaults", panel)
        panel.open = !ready
        if (!ready) inspect.onclick = safely(reviewTools)
        el("p", "Only for this wiki in Studio. Verify each condition independently before enabling reads.", panel)
        var flags = {}
        var labels = {
          readOnly: "The account is read-only",
          publicRelease: "Results may be shared publicly",
          enforcedLimits: "The server enforces work limits",
          zeroCost: "Reads incur no charges"
        }
        Object.keys(labels).forEach(function(key) {
          flags[key] = check(panel, labels[key])
          flags[key].checked = values[key]
        })
        var reads = new Set(values.reads)
        var writes = new Set(savedWrites)
        var warning = el("p", undefined, panel)

        // Write access replaces the read-only account declaration only for this connection.
        function showAccess() {
          flags.readOnly.disabled = writes.size > 0
          if (writes.size) flags.readOnly.checked = false
          warning.hidden = !writes.size
          warning.textContent = "Automatic writes · " + Array.from(writes).join(", ") +
            ". The model can generate arguments and change external data without asking again. Tools declared read-only by the server can run repeatedly with distinct inputs. Restrict the account accordingly."
        }
        showAccess()
        var actions = row(panel)
        button(actions, "Review tools", reviewTools, "search")
        var notice = el("p", undefined, panel)
        notice.setAttribute("role", "status")
        var tools = el("div", undefined, panel)

        // Keep the result beside the trigger even when the catalog is longer than the viewport.
        function report(text, failed) {
          notice.textContent = text
          notice.classList.toggle("error", failed === true)
          notice.scrollIntoView({ block: "nearest" })
        }

        // Inspecting a connection before approval only lists schemas.
        async function reviewTools() {
          if (form.disabled || pending) return
          panel.open = true
          form.disabled = true
          list.replaceChildren()
          tools.replaceChildren()
          report("Reading tool schemas from " + item.label + "…")
          try {
            var result = await request({ action: "catalog", connection: item.id, review: true })
            if (!active() || !panel.isConnected) return
            var eligible = result.items.filter(tool => tool.eligible)
            var writable = result.items.filter(tool => tool.write)
            if (!result.items.length) {
              report(item.label + " advertised no tools.", true)
            } else if (!eligible.length && !writable.length) {
              report("No eligible tools on " + item.label + ". Check the host policy and tool schemas.", true)
            } else {
              report(eligible.length + " of " + result.items.length + " tools eligible for read-only use. " +
                (writable.length ? "Automatic writes require separate authorization. " : "") + "Select permissions below, then save defaults.")
            }
            result.items.forEach(function(tool) {
              var option = check(tools, tool.name + (tool.eligible ? "" : " · read unavailable"))
              option.disabled = !tool.eligible
              option.checked = tool.eligible && reads.has(tool.name)
              var write
              if (tool.write) {
                write = check(tools, "Allow automatic writes · " + tool.name)
                write.checked = writes.has(tool.name)
                write.onchange = function() {
                  if (write.checked) {
                    writes.add(tool.name)
                    reads.delete(tool.name)
                    option.checked = false
                  } else writes.delete(tool.name)
                  showAccess()
                }
              }
              option.onchange = function() {
                if (option.checked) {
                  reads.add(tool.name)
                  writes.delete(tool.name)
                  if (write) write.checked = false
                } else reads.delete(tool.name)
                showAccess()
              }
              el("p", tool.description || "No description", tools)
              var schema = el("disclosure", undefined, tools)
              el("disclosure-toggle", "Input schema", schema)
              structuredResult(tool.schema, schema)
            })
            reads = new Set(Array.from(reads).filter(name => eligible.some(t => t.name === name)))
            writes = new Set(Array.from(writes).filter(name => writable.some(t => t.name === name)))
            showAccess()
          } catch (error) {
            if (active() && panel.isConnected) report(item.label + " · " + error.message, true)
          } finally {
            form.disabled = false
          }
        }

        // Changed authorization invalidates fingerprints in the draft.
        async function saveDefaults(reset) {
          if (form.disabled || pending) return
          var defaults = { reads: reset ? [] : Array.from(reads) }
          if (!reset && writes.size) defaults.writes = Array.from(writes)
          Object.keys(flags).forEach(key => defaults[key] = !reset && flags[key].checked)
          form.disabled = true
          try {
            var question = (reset ? "Disable all tools" : "Save Discovery defaults") + " for " + item.label +
              " on this wiki? Changes apply immediately. Select tools again and save the profile to use them."
            if (defaults.writes) question += "\nAllow automatic writes without further confirmation using " +
              defaults.writes.join(", ") + "? Model-generated arguments can permanently change or delete data."
            if (!await askConfirmation(question) || !active()) return
            report("Saving defaults…")
            item.settings = await request({ action: "saveDefaults", connection: item.id, defaults,
              revision: item.settings.revision, confirm: true, confirmWrites: !!defaults.writes })
            if (!active() || !panel.isConnected) return
            if (Object.keys(flags).some(key => values[key] !== defaults[key]) ||
                JSON.stringify(values.reads) !== JSON.stringify(defaults.reads) ||
                JSON.stringify(savedWrites) !== JSON.stringify(defaults.writes || [])) {
              draft.sources = draft.sources.filter(s => !s.mcp || s.id !== item.id)
              showGrants()
              sync()
            }
            item.enabled = (defaults.readOnly || !!defaults.writes) && defaults.enforcedLimits && defaults.zeroCost && defaults.publicRelease
            showConnection()
            selection.textContent = !item.enabled || !defaults.reads.length && !defaults.writes ?
              "Defaults saved. Tools are disabled." : "Defaults saved. Inspect tools to select tools for this profile."
            selection.scrollIntoView({ block: "nearest" })
          } catch (error) {
            if (active() && panel.isConnected) report(error.message, true)
          } finally {
            form.disabled = false
          }
        }
        button(actions, "Save defaults", () => saveDefaults(false))
        button(actions, "Reset defaults", () => saveDefaults(true))
      }

      // Pin approved tools to this profile only after inspecting the current schema.
      async function inspectTools() {
        if (form.disabled || pending) return
        var item = items[choice.selectedIndex]
        form.disabled = true
        if (settings.firstElementChild) settings.firstElementChild.open = false
        list.textContent = "Reading tool schemas…"
        try {
          var tools = await request({ action: "catalog", connection: item.id })
          if (!active() || !box.isConnected) return
          list.replaceChildren()
          if (!tools.items.length) list.textContent = "This server advertised no tools."
          var selected = draft.sources.find(s => s.id === item.id && s.mcp)
          tools.items.forEach(function(tool) {
            var card = el("section", undefined, list)
            var allow = check(card, tool.name + (tool.write ? " · automatic write" : tool.approved ? "" : " · unavailable"))
            allow.disabled = !tool.approved
            allow.checked = !!selected?.mcp.some(t => t.name === tool.name && t.digest === tool.digest)
            el("p", tool.description || "No description", card)
            if (tool.repeatableRead) el("p", "Server declares read-only access. Discovery can generate distinct inputs for repeated calls.", card)
            var schema = el("disclosure", undefined, card)
            el("disclosure-toggle", "Input schema", schema)
            structuredResult(tool.schema, schema)
            allow.onchange = function() {
              if (!selected) {
                selected = { id: item.id, domain: "external", inventory: true, mcp: [] }
                draft.sources.push(selected)
              }
              selected.mcp = selected.mcp.filter(t => t.name !== tool.name)
              if (allow.checked) {
                var pin = { name: tool.name, digest: tool.digest }
                if (tool.write) pin.write = true
                selected.mcp.push(pin)
              }
              if (!selected.mcp.length) {
                draft.sources.splice(draft.sources.indexOf(selected), 1)
                selected = undefined
              }
              showGrants()
              sync()
              selection.textContent = (selected?.mcp.length || 0) + " tools selected on " + item.label +
                (consent?.checked ? ". Save to activate." : ". Enable sharing before saving.")
            }
          })
        } catch (error) {
          if (active() && box.isConnected) list.textContent = item.label + " · " + error.message
        } finally {
          form.disabled = false
        }
      }
    } catch (error) {
      if (active()) message.textContent = error.message
    }
  }

  // Resolve a retained revision before editing the profile. No origin is contacted.
  async function stagedPicker(parent, preferred, replacing) {
    var box = el("section", undefined, parent)
    box.className = "discovery-settings"
    var message = el("p", "Loading staged revisions…", box)
    message.setAttribute("role", "status")
    var ready = () => active() && box.isConnected
    button(box, "Cancel", () => box.remove(), "cross")
    try {
      var result = await request({ action: "stagePreview" })
      if (!ready()) return
      var items = result.sources.filter(s => !preferred || s.sourceId === preferred)
      if (!items.length) {
        message.textContent = preferred ? "This registration is unavailable. Check the source library." : "Stage a source in Import first."
        return
      }
      message.textContent = "Select the files to release as public evidence. Empty filters include the whole eligible collection."
      var controls = el("fieldset", undefined, box)
      var choice = field(controls, "Staged revision", items.map(s => s.name + " · " + s.sourceId + " · " + s.revision.slice(0, 8)))
      var include = field(controls, "Files or folders, comma separated")
      var exclude = field(controls, "Excluded paths, comma separated")
      var formats = field(controls, "Extensions, comma separated")
      var limits = advancedOptions(controls)
      var values = {}
      function ceiling(key, label, maximum, initial) {
        var input = field(limits, label, null, String(initial))
        input.type = "number"
        input.min = key === "visionCalls" ? "0" : "1"
        input.max = String(maximum)
        values[key] = input
      }
      ceiling("maxFiles", "Files", 50, 50)
      ceiling("maxFileBytes", "Bytes per file (above 8 MiB for Office only)", 33554432, 8388608)
      ceiling("maxTotalBytes", "Total input bytes", 33554432, 33554432)
      ceiling("maxExtractedBytes", "Extracted bytes", 4194304, 4194304)
      ceiling("visionCalls", "Vision calls during preparation", 8, 0)
      var structured = check(limits, "Read Office documents by sheet, slide or section")
      var preview = el("div", undefined, box)
      var sequence = 0
      controls.oninput = function() {
        sequence++
        preview.replaceChildren()
      }
      var parts = input => input.value.split(",").map(s => s.trim()).filter(Boolean)
      button(controls, "Preview evidence", async function() {
        if (!form.reportValidity()) return
        var item = items[choice.selectedIndex]
        var selection = { sourceId: item.sourceId, revision: item.revision, inventory: item.inventory,
          include: parts(include), exclude: parts(exclude), formats: parts(formats).map(s => s.toLowerCase()) }
        Object.keys(values).forEach(key => { selection[key] = Number(values[key].value) })
        selection.structuredOffice = structured.checked
        if (replacing) selection.previous = replacing.stagedSource
        var current = ++sequence
        preview.replaceChildren()
        message.textContent = "Checking selection…"
        try {
          var plan = await request({ action: "stagePreview", selection })
          if (!ready() || sequence !== current) return
          message.textContent = plan.files.length + " eligible · " + plan.bytes + " bytes · " + plan.excluded + " excluded · " + plan.deferred.length + " deferred"
          var selected = []
          plan.files.forEach(function(file) {
            var input = check(preview, file.path + " · " + file.size + " bytes")
            input.checked = true
            var entry = { input, path: file.path, count: file.partCount }
            if (file.parts) {
              technical(file.parts, preview, "Office parts · " + file.parts.length + " of " + file.partCount)
              entry.ordinals = field(preview, "Part numbers for " + file.path + " (comma separated, blank for all)")
              input.onchange = function() { entry.ordinals.disabled = !input.checked }
            }
            selected.push(entry)
          })
          if (plan.deferred.length) technical(plan.deferred, preview, "Deferred files")
          if (!selected.length) return
          var retain = replacing && check(preview, "Keep previous selections authorized for history and incremental refresh")
          var keep = item.adhoc && check(preview, "Keep this ad-hoc source in the library for Discovery")
          var vision = plan.vision && check(preview, "Send up to " + plan.visionCalls + " images to " + plan.vision.label + " during preparation. Provider charges may apply.")
          var approve = check(preview, "Allow the selected files as public Discovery evidence" +
            (draft.exploration ? " and share excerpts with the approved exploration model" : ""))
          button(preview, "Prepare selected files", async function() {
            if (form.disabled || !ready()) return
            var paths = selected.filter(entry => entry.input.checked).map(entry => entry.path)
            if (!paths.length || !approve.checked || keep && !keep.checked || vision && paths.some(path => /\.(png|jpe?g)$/i.test(path)) && !vision.checked) {
              message.textContent = "Select files and confirm the applicable permissions."
              return
            }
            form.disabled = true
            message.textContent = "Preparing evidence…"
            try {
              selection.officeParts = {}
              selected.forEach(function(entry) {
                if (!entry.input.checked || !entry.ordinals?.value.trim()) return
                var numbers = parts(entry.ordinals).map(Number)
                if (!numbers.length || numbers.some(n => !Number.isInteger(n) || n < 1 || n > entry.count)) {
                  throw new Error("Choose part numbers from 1 to " + entry.count + " for " + entry.path)
                }
                selection.officeParts[entry.path] = numbers
              })
              var prepared = await request({ action: "stagePrepare", confirm: true, selection: {
                ...selection, include: paths, keep: !!keep, retainPrevious: !!retain?.checked, recipient: plan.vision?.recipient
              } })
              if (!ready() || sequence !== current) return
              if (replacing) replacing.stagedSource = prepared.stagedSource
              else {
                var number = draft.sources.length + 1
                while (draft.sources.some(s => s.id === "staged-" + number)) number++
                draft.sources.push({ id: "staged-" + number, domain: "wiki", inventory: true,
                  publicRelease: true, stagedSource: prepared.stagedSource })
              }
              render()
              sync()
              status.textContent = prepared.count + (prepared.count === 1 ? " file prepared." : " files prepared.") +
                (prepared.stagedSource.previous ? " Save the profile, then refresh evidence." : " Validate and save the profile, then start a new run.")
              technical(prepared.delta, comparison, "Selection changes")
            } catch (error) {
              if (ready()) message.textContent = error.message
            } finally {
              form.disabled = false
            }
          }, "graph")
        } catch (error) {
          if (ready() && current === sequence) message.textContent = error.message
        }
      }, "search")
    } catch (error) {
      if (ready()) message.textContent = error.message
    }
  }


  // Show only controls relevant to each selected source.
  function render() {
    publication.checked = draft.publish === true
    publication.disabled = sources.inert = limits.inert = false
    sources.replaceChildren()
    limits.replaceChildren()
    withIcon(el("h4", "Sources", sources), "tokens")
    draft.sources.forEach(function(s, i) {
      if (s.mcp) return
      var card = el("section", undefined, sources)
      card.className = "discovery-settings"
      var bar = row(card)
      el("strong", s.wiki ? "Current wiki" : s.document ? "Reviewed document" : s.studioImport ? "Studio import" : s.stagedSource ? "Staged source" : "MCP template catalog", bar)
      button(bar, "Remove", function() {
        draft.sources.splice(draft.sources.indexOf(s), 1)
        render()
      }, "minus")
      var fields = row(card)
      if (typeof s === "string") {
        var ids = initial.catalogIds || []
        if (!ids.includes(s)) el("p", "Unavailable catalog ID “" + s + "”. Remove this entry and choose a connection under Add source.", card)
        if (ids.length) bind(fields, "Catalog ID", draft.sources, i, ids.includes(s) ? ids : [s].concat(ids))
        return
      }
      bind(fields, "Source ID", s, "id")
      bind(fields, "Domain", s, "domain")
      if (s.wiki) {
        var scope = bind(fields, "Scope", s.wiki, "scope", ["all", "folders", "pages"])
        scope.onchange = render
        if (s.wiki.scope !== "all") {
          var included = bind(fields, "Included paths, comma separated", s.wiki, "include", null, [])
          var browse = el("div", undefined, card)
          // Navigate only the current folder. Keep manual entry for bulk selections.
          async function list(path) {
            var items = await allItems(wikiPath("children?path=" + encodeURIComponent(path)))
            if (!active() || !browse.isConnected) return
            browse.replaceChildren()
            var nav = row(browse)
            if (path) button(nav, "Up", () => list(path.split("/").slice(0, -1).join("/")))
            el("strong", "/" + path, nav)
            items.forEach(function(item) {
              var folder = item.kind === "folder"
              if (!folder && s.wiki.scope === "folders") return
              var line = row(browse)
              if (folder) button(line, item.name, () => list(item.path), "folder")
              if (folder === (s.wiki.scope === "folders")) {
                var select = check(line, item.path)
                select.checked = (s.wiki.include || []).includes(item.path)
                select.onchange = function() {
                  s.wiki.include = (s.wiki.include || []).filter(p => p !== item.path)
                  if (select.checked) s.wiki.include.push(item.path)
                  included.value = s.wiki.include.join(", ")
                  sync()
                }
              }
            })
          }
          button(fields, "Browse paths", () => list(""))
        }
        bind(fields, "Excluded paths, comma separated", s.wiki, "exclude", null, [])
        if (!draft.exploration) bind(fields, "Send prose to the operator-approved local model", s.wiki, "modelAssistance", ["off", "on"], "off")

        // Keep evidence checkboxes together below the source fields.
        var checks = row(card)
        bind(checks, "Internal links", s.wiki, "links", null, true)
        bind(checks, "Explicit statements", s.wiki, "statements", null, true)
        if (!draft.exploration) bind(checks, "Discover topics and Graph V2 concepts", s.wiki, "semantic", null, false)
      } else if (s.stagedSource) {
        var grant = s.stagedSource
        el("p", grant.sourceId + " · " + grant.revision, card)
        button(card, "Review latest revision", () => stagedPicker(card, grant.sourceId, s))
      } else if (s.document) {
        bind(fields, "Absolute server page path", s.document, "path")
        bind(fields, "SHA-256", s.document, "sha256")
        bind(fields, "Lineage", s.document, "lineage")
        bind(fields, "Reviewed lines", s.document, "lines")
      } else if (s.studioImport) bind(fields, "Registered source ID", s.studioImport, "sourceId")
    })
    var add = row(sources)
    staging = el("div", undefined, sources)
    var type = field(add, "Add source", ["Current wiki", "Reviewed document", "Studio import", "Staged source"])
    ;(initial.catalogIds || []).forEach(function(id) {
      if (!draft.sources.includes(id)) el("option", "Template catalog · " + id, type).value = "template-" + id
    })
    button(add, "Add", function() {
      if (type.value === "Staged source") return stagedPicker(staging)
      if (type.value.startsWith("mcp-")) return type.openMcp(Number(type.value.slice(4)))
      var s = { id: "source-" + (draft.sources.length + 1), domain: "wiki", inventory: true }
      if (type.selectedIndex === 0) s.wiki = { scope: "all", semantic: !!draft.exploration, modelAssistance: "off" }
      else if (type.value.startsWith("template-")) s = type.value.slice(9)
      else {
        s.publicRelease = true
        if (type.selectedIndex === 1) s.document = { path: draft.root + "/", sha256: "", lineage: "manual", lines: [] }
        else s.studioImport = { ...initial.binding, sourceId: "" }
      }
      draft.sources.push(s)
      render()
    }, "add")

    // Keep preparation and file review right below the source picker.
    if (wiki.access === "rw") {
      var prepare = button(add, "Prepare new source", async function() {
        prepare.disabled = true
        var container = el("section", undefined, staging)

        // Return keyboard focus to the control that opened the form.
        function close() {
          container.remove()
          prepare.disabled = false
          prepare.focus()
        }

        button(container, "Close preparation", close, "cross")
        await sourcesView(el("div", undefined, container), function(source) {
          if (!active() || !container.isConnected) return
          close()
          stagedPicker(staging, source.id)
        })
      }, "upload")
    }
    explore(sources, type)
    withIcon(el("h4", "Execution", limits), "settings")
    var execution = row(limits)
    bind(execution, "Maximum calls", draft, "calls", null, 4).addEventListener("input", () => updateCapacity?.())
    bind(execution, "Time limit (seconds)", draft, "seconds", null, 30)
    bind(execution, "Freshness (seconds)", draft, "freshSeconds", null, 86400)
    bind(execution, "Concurrency", draft, "concurrency", null, 1)
    bind(limits, "Require approval", draft, "requireApproval", null, false)
    sync()
  }

  async function submit(action, format, content) {
    if (!active() || form.disabled || pending && content === undefined) return
    var invalid = form.querySelector("input:invalid")
    if (invalid && content === undefined && action !== "rollback") {
      invalid.reportValidity()
      return
    }
    form.disabled = true
    status.textContent = "Checking profile…"
    try {
      var saving = action === "save" || action === "rollback"
      var result = await request({ action: "validate", profile: draft, content, format })
      if (!active()) return
      if (content !== undefined) {
        draft = result.profile
        render()
      }
      comparison.replaceChildren()
      result.comparison.forEach(function(change) {
        var line = el("div", undefined, comparison)
        el("strong", change.field + " · ", line)
        if ([change.before, change.after].some(value => value !== null && typeof value === "object")) {
          structuredResult({ Before: change.before, After: change.after }, line)
        } else {
          el("span", (JSON.stringify(change.before) ?? "—") + " → " + (JSON.stringify(change.after) ?? "—"), line)
        }
      })
      status.textContent = "Valid · " + (result.changes.length ? "Changed fields · " + result.changes.join(", ") : "No changes")
      if (format && content === undefined) {
        var link = document.createElement("a")
        link.download = "discovery." + format
        link.href = URL.createObjectURL(new Blob([result.content]))
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      }
      if (!saving) return
      var question = (action === "rollback" ? "Restore previous profile" : "Save and activate profile") +
        "? Changed policies require a new run ID. Existing checkpoints require their original policy."
      var automatic = result.profile.sources.flatMap(s => (s.mcp || []).filter(t => t.write).map(t => s.id + "/" + t.name))
      if (automatic.length) question += "\nAutomatic writes without per-call confirmation · " + automatic.join(", ")
      if (!await askConfirmation(question) || !active()) return
      await request({ action, profile: draft, revision: initial.revision, confirm: true })
      if (!active()) return
      var refreshed = await StudioApi.request(wikiPath())
      if (active()) await openWiki(refreshed, "Discovery", false)
    } catch (error) {
      status.textContent = error.message
    } finally {
      form.disabled = false
    }
  }
  button(advanced, "Apply YAML or JSON", () => submit("validate", "yaml", editor.value))
  var file = field(advanced, "Import YAML or JSON from browser")
  file.type = "file"
  file.accept = ".yaml,.yml,.json"
  file.onchange = async function() {
    if (file.files.length) await submit("validate", "yaml", await file.files[0].text())
  }
  var files = row(advanced)
  button(files, "Download YAML", () => submit("validate", "yaml"))
  button(files, "Download JSON", () => submit("validate", "json"))
  button(actions, "Validate", () => submit("validate"), "check")
  if (wiki.access === "rw") {
    button(actions, "Save and activate", () => submit("save"), "save")
    if (initial.rollback) button(files, "Rollback", () => submit("rollback"), "reset")
  } else el("p", "Open with write access to activate a profile.", actions)
  render()
  if (stagedId) stagedPicker(staging, stagedId)
}

async function discoverySettings(wiki, content) {
  if (wiki.discoveryManaged) {
    var settings = el("section", undefined, content)
    withIcon(el("h4", "Discovery & ontology", settings), "graph")
    return discoveryEditor(wiki, settings)
  }
  var section = el("section", undefined, content)
  section.className = "discovery-settings"
  withIcon(el("h4", "Discovery & ontology", section), "graph")
  var status = el("p", "Checking Discovery profile…", section)
  status.setAttribute("aria-live", "polite")
  var session
  try {
    session = await StudioApi.request("session", "GET", undefined, { silent: true })
  } catch (error) {
    status.textContent = "Could not read Discovery status: " + error.message
    return
  }
  if (currentWiki !== wiki) return
  var profile = session.discoveryProfile || { configured: false }

  // One line per capability, worded for the operator who controls the launch.
  var lines = []
  if (wiki.discovery) lines.push("Discovery is active for this wiki.")
  else if (wiki.discoveryError) lines.push("Discovery profile rejected (" + wiki.discoveryError + "): " + (DISCOVERY_ERRORS[wiki.discoveryError] || "Run discovery.policy from the command line for details."))
  else if (profile.configured && profile.error) lines.push("Discovery profile unreadable (" + profile.error + "): " + (DISCOVERY_ERRORS[profile.error] || "Check the file.") + (profile.path ? "\nProfile: " + profile.path : ""))
  else if (profile.configured) lines.push("Discovery is configured for another wiki" + (profile.root ? " (" + profile.root + ")" : "") + ".")
  else lines.push("Discovery is off: Studio was started without wikidiscoveryprofile= or MINIA_DISCOVERY_PROFILE.")
  lines.push(wiki.ontology ? "Ontology is on" + (wiki.investigations ? " with investigations." : ".") : "Ontology is off: start Studio with wikiontology=true (add wikidiscoverygaps=review for investigations).")
  status.textContent = lines[0]
  lines.slice(1).forEach(text => el("p", text, section))
  if (wiki.discoveryError || (profile.configured && profile.error)) section.classList.add("discovery-settings-error")
  if (wiki.discovery) return

  // Sample profile: choose a format and optional store path, then download or copy.
  var form = row(section)
  var format = field(form, "Format", ["yaml", "json"], "yaml")
  var store = field(form, "Store directory (server path, optional)")
  store.placeholder = "/absolute/path/outside/the/wiki"
  var output = el("pre", undefined, section)
  output.className = "discovery-sample"
  output.hidden = true
  var note = el("p", undefined, section)
  note.setAttribute("aria-live", "polite")
  var last
  var generation = 0

  // The preview and clipboard must describe the currently selected format and path.
  form.addEventListener("input", function() {
    generation++
    last = undefined
    output.hidden = true
    output.textContent = note.textContent = ""
  })

  async function load() {
    var ticket = ++generation
    var query = "format=" + encodeURIComponent(format.value) + (store.value.trim().length > 0 ? "&store=" + encodeURIComponent(store.value.trim()) : "")
    var result = await StudioApi.wiki("discovery/sample?" + query)
    if (ticket !== generation || !section.isConnected || currentWiki !== wiki) return
    last = result
    output.textContent = last.content
    output.hidden = false
    var warnings = (last.warnings || []).map(w => w === "store_placeholder" ? "replace the store placeholder" : w === "owner_root_private" ? "make the wiki root rwx------" : w)
    note.textContent = "Save it outside the wiki and Studio allowroots" + (warnings.length ? ", " + warnings.join(", ") : "") + ", then restart Studio with:\n" + last.commands[0]
    return last
  }
  var actions = row(section)
  button(actions, "Preview sample profile", load, "search")
  button(actions, "Download sample profile", async function() {
    var sample = await load()
    if (!sample) return
    var url = URL.createObjectURL(new Blob([sample.content], { type: sample.format === "json" ? "application/json" : "application/yaml" }))
    var link = el("a", undefined, actions)
    link.href = url
    link.download = "discovery-profile." + sample.format
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }, "download")
  button(actions, "Copy sample profile", async function() {
    var sample = last || await load()
    if (!sample) return
    try {
      await navigator.clipboard.writeText(sample.content)
      if (sample !== last) return
      note.textContent = "Sample profile copied. " + note.textContent
    } catch (_) {
      if (sample === last) note.textContent = "Select the text above and copy it with Command-C / Ctrl-C."
    }
  }, "save")
}
function renderMarkdown(raw, parent) {
  studioMarkdown(raw, parent, async function(target, wikiLink) {
        let path = target.split("#")[0];
        if (path.startsWith("@")) { message("Mounted links are read-only and unavailable in this Studio build."); return; }
        if (!wikiLink && activePage) path = activePage.path.slice(0, activePage.path.lastIndexOf("/") + 1) + path;
        const parts = []; for (const part of path.split("/")) { if (part === "..") parts.pop(); else if (part && part !== ".") parts.push(part); }
        path = parts.join("/"); if (!/\.md$/i.test(path)) path += ".md";
        if (await mayLeave()) { dirty = false; await loadPage(path); }
        })
}
// Mirrors WikiStudio.markdownFileName: the page slug used for a chosen caption file name
function markdownSlug(value) {
  return String(value || "").trim()
         .replace(/\.md$/i, "")
         .toLowerCase()
         .replace(/[^a-z0-9_-]+/g, "-")
         .replace(/-+/g, "-")
         .replace(/^-|-$/g, "")
}

var isFolderPath = function(value) { return typeof value === "string" && value.length > 0 }

// Mirrors MiniAIngest._wikiPathFor for a staged source file (only new pages; pages
// imported before from the same source keep their current location)
function expectedPagePath(folder, rel, layout) {
  var keep = layout !== "flat"
  var slug = String(rel)
             .replace(/\.[^./]+$/, "")
             .replace(/[^A-Za-z0-9/_-]+/g, "-")
             .replace(/\/+/g, keep ? "/" : "-")
             .replace(/-+/g, "-")
             .replace(/^-|-$/g, "")
             .toLowerCase()

  if (keep) slug = slug.split("/").map(part => part.replace(/^-|-$/g, "") || "page").join("/")
  if (slug.length === 0) slug = "page"
  return folder + "/" + slug + ".md"
}
const parentOf = path => path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
// Folder-only destination picker. Resolves to a folder path ("" is the wiki root) or null when cancelled.
// Validate Studio regex arrays before staging or submitting a preview.
function validateSourceExclusions(value) {
  if (!Array.isArray(value) || value.length > 64) throw new Error("Enter an array of up to 64 regular expressions.")
  value.forEach(function(pattern, index) {
    if (typeof pattern !== "string" || !pattern.length || pattern.length > 256) throw new Error("Enter a string at pattern " + (index + 1) + ".")
    try { new RegExp(pattern) } catch (ignore) { throw new Error("Invalid regular expression at entry " + (index + 1) + ".") }
  })
  return value
}

// Accept JSON and SLON from the shared editor.
function readSourceExclusions(field) {
  return validateSourceExclusions(window.MiniADataEditor.parse(field.value.trim() || "[]").value)
}

async function pickFolder(title, excluded = [], hint = "", opts = {}) {
  const acceptLabel = opts.accept || "Move here", allowRoot = opts.allowRoot !== false;
  const previous = document.activeElement, dialog = el("dialog", undefined, document.body), form = el("form", undefined, dialog);
  form.method = "dialog"; const heading = el("h3", title, form); heading.id = "studio-picker-title"; dialog.setAttribute("aria-labelledby", heading.id);
  if (hint) el("p", hint, form).className = "muted";
  const box = el("div", undefined, form); box.className = "page-tree picker"; box.setAttribute("role", "tree"); box.setAttribute("aria-label", "Destination folders");
  const status = el("p", "", form); status.className = "muted"; status.setAttribute("role", "status");
  const actions = el("div", undefined, form); actions.className = "row";
  const newFolder = withIcon(el("button", "New folder here…", actions), "add"); newFolder.type = "button";
  const cancel = withIcon(el("button", "Cancel", actions), "cross"); cancel.type = "button"; cancel.onclick = () => dialog.close("cancel");
  const accept = withIcon(el("button", acceptLabel, actions), "check"); accept.value = "accept"; accept.disabled = true; accept.classList.add("primary");
  const blocked = path => excluded.some(x => path === x || path.startsWith(x + "/"));
  let chosen = null; const expanded = new Set([""]);
  function mark() {
    box.querySelectorAll('[role="treeitem"]').forEach(n => n.setAttribute("aria-selected", String(n.dataset.path === chosen)));
    accept.disabled = chosen === null;
    status.textContent = chosen === null ? "Choose a destination folder." : "Destination: " + (chosen || "wiki root");
  }
  async function node(parent, path, name, level) {
    const item = el("div", undefined, parent); item.setAttribute("role", "treeitem"); item.setAttribute("aria-level", String(level)); item.dataset.path = path;
    const label = el("div", undefined, item); label.className = "tree-label";
    const open = expanded.has(path), rootBlocked = path === "" && !allowRoot, disabled = rootBlocked || path !== "" && blocked(path);
    const arrow = el("button", undefined, label); arrow.append(chevronIcon()); arrow.type = "button"; arrow.className = "tree-arrow-btn"; arrow.setAttribute("aria-label", (open ? "Collapse " : "Expand ") + (name || "root")); arrow.setAttribute("aria-expanded", String(open));
    arrow.onclick = safely(async () => { if (expanded.has(path)) expanded.delete(path); else expanded.add(path); await render(); });
    const pick = withIcon(el("button", name, label), "folder"); pick.type = "button"; pick.className = "picker-name"; pick.disabled = disabled;
    if (disabled) pick.title = rootBlocked ? "Choose or create a folder; the wiki root cannot be used here" : "A selected folder cannot be its own destination";
    pick.onclick = () => { chosen = path; mark(); };
    if (open) {
      const group = el("div", undefined, item); group.setAttribute("role", "group");
      const folders = (await allItems(wikiPath("children?path=" + encodeURIComponent(path)))).filter(e => e.kind === "folder");
      for (const e of folders) await node(group, e.path, e.name, level + 1);
    }
  }
  async function render() { box.replaceChildren(); await node(box, "", currentWiki.name + " (wiki root)", 1); mark(); }
  newFolder.onclick = safely(async () => {
    const parent = chosen ?? "", name = await askText("New folder inside " + (parent || "the wiki root"), "new-folder"); if (!name) return;
    const path = (parent ? parent + "/" : "") + name.replace(/^\/+|\/+$/g, "");
    await StudioApi.wiki("folders", "POST", { path }); expanded.add(parent); chosen = path; await render();
  });
  const result = new Promise(resolve => dialog.addEventListener("close", () => { const value = dialog.returnValue === "accept" ? chosen : null; dialog.remove(); previous?.focus?.(); resolve(value); }, { once: true }));
  try { await render(); } catch (error) { dialog.remove(); throw error; }
  dialog.showModal(); (box.querySelector(".picker-name:not(:disabled)") || cancel).focus(); return result;
}
// Keyboard-accessible popup menu. `anchor` is an element or {x, y}; entries are {label, action, disabled?, danger?} or "-".
function showMenu(anchor, entries) {
  document.querySelectorAll(".studio-menu").forEach(n => n.remove());
  const previous = document.activeElement, menu = el("div", undefined, document.body); menu.className = "studio-menu"; menu.setAttribute("role", "menu");
  const outside = event => { if (!menu.contains(event.target)) close(false); };
  function close(restore = true) { menu.remove(); document.removeEventListener("pointerdown", outside, true); if (restore) previous?.focus?.(); }
  for (const entry of entries) {
    if (entry === "-") { el("hr", undefined, menu); continue; }
    const b = el("button", entry.label, menu); b.type = "button"; b.setAttribute("role", "menuitem"); b.tabIndex = -1;
    if (entry.disabled) { b.disabled = true; b.title = entry.disabled; }
    if (entry.danger) b.classList.add("danger");
    b.onclick = safely(async () => { close(false); await entry.action(); });
  }
  menu.addEventListener("keydown", event => {
    const enabled = [...menu.querySelectorAll("button:not(:disabled)")], at = enabled.indexOf(document.activeElement);
    if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); close(); }
    else if (event.key === "ArrowDown") { event.preventDefault(); enabled[(at + 1) % enabled.length]?.focus(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); enabled[(at - 1 + enabled.length) % enabled.length]?.focus(); }
    else if (event.key === "Home") { event.preventDefault(); enabled[0]?.focus(); }
    else if (event.key === "End") { event.preventDefault(); enabled.at(-1)?.focus(); }
  });
  document.addEventListener("pointerdown", outside, true);
  const box = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y };
  menu.style.left = Math.max(4, Math.min(box.left, window.innerWidth - 240)) + "px"; menu.style.top = Math.max(4, Math.min(box.bottom, window.innerHeight - menu.offsetHeight - 4)) + "px";
  (menu.querySelector("button:not(:disabled)") || menu).focus();
}
async function pagesView(content, requestedPath, pane) {
  content.classList.add("pages-view")
  const state=pageState(), toolbar=row(content), kinds=new Map();
  var searchTuning = await workflowTuning(content, "search", { limit: "Results per page (1–200)" })

  // Keep the search mode visible and restore valid selections when returning to Pages.
  var search = field(toolbar, "Search pages", undefined, state.query || "")
  search.type = "search"
  var searchModes = ["Index", "Graph", "Combined"]
  if (currentWiki.answers) searchModes.push("Ask")
  var mode = field(toolbar, "Search mode", searchModes, searchModes.includes(state.mode) ? state.mode : "Index")
  mode.parentElement.classList.add("page-search-mode")
  var reasoningModes = ["off", "documented", "curated", "both"]
  var reasoning = field(toolbar, "Ontology reasoning", ["Off", "Documented aliases", "Curated leads", "Both"])
  reasoning.title = "Only documented steps can support an answer. Curated leads retrieve related passages."
  reasoning.onchange = searchOptionsChanged
  button(toolbar, "Search", () => searchPages())
  var lookupBox = el("disclosure", undefined, content)
  el("disclosure-toggle", "Find passages by ontology name", lookupBox)
  var lookupFields = row(lookupBox)
  var lookupName = field(lookupFields, "Ontology name")
  var lookupProperty = field(lookupFields, "Find in source", ["Definition", "Default", "Owner", "Alias"])
  var lookupKind = field(lookupFields, "Kind (optional)")
  var lookupOwner = field(lookupFields, "Owner (optional)")
  var lookupPage = field(lookupFields, "Page path (optional)")
  ;[lookupName, lookupKind, lookupOwner, lookupPage].forEach(input => input.maxLength = input === lookupPage ? 512 : 100)
  el("p", "Use an exact name. Add a page path to narrow a large wiki or distinguish similar names.", lookupBox).className = "muted"
  var scope = field(searchTuning.box, "Search in", ["This wiki", "All registered wikis"], state.scope === "All registered wikis" ? state.scope : "This wiki")
  el("p", "All-wiki search examines at most 100 hits per wiki.", searchTuning.box).className = "muted"
  var graphOff = currentWiki.graph?.enabled !== true

  // Graph modes require a graph for local search and can report per-wiki coverage for all-wiki search.
  function syncModes() {
    var indexOnly = scope.value === "This wiki" && graphOff
    Array.from(mode.options).forEach(function(option) {
      option.disabled = option.value === "Ask" ? scope.value !== "This wiki" : indexOnly && option.value !== "Index"
    })
    if (mode.selectedOptions[0]?.disabled || !searchModes.includes(mode.value)) mode.value = "Index"
    reasoning.parentElement.hidden = mode.value !== "Ask" || !currentWiki.ontology
    lookupBox.hidden = reasoning.parentElement.hidden
    search.placeholder = mode.value === "Ask" ? "Ask a question about this wiki" : ""
    mode.title = indexOnly
      ? "Graph is disabled for this wiki in Settings. Index search is available."
      : "Index: full-text search index. Graph: pages linked to matching graph concepts and metadata. Combined: both, merged by rank."
  }
  syncModes()
  button(toolbar, "Graph", () => navigate("Graph"), "graph")
  // Open the configured reader on this origin and hand off the existing in-memory login.
  button(toolbar, "Browse wiki", function() {
    var url = new URL(studioSession?.browseUri || "/browse", location.origin)
    url.searchParams.set("wiki", currentWiki.id)
    url.hash = "token=" + encodeURIComponent(StudioApi.token)
    window.open(url.href, "_blank", "noopener")
  }, "open")
  const split=el("div",undefined,content);split.className="split";
  const aside=el("aside",undefined,split);aside.setAttribute("aria-label","Page explorer");
  const bar=el("div",undefined,aside);bar.className="selection-bar";bar.hidden=true;bar.setAttribute("role","toolbar");bar.setAttribute("aria-label","Selection actions");const rootDrop=el("div","Drop here to move to the wiki root",aside);rootDrop.className="root-drop";rootDrop.hidden=true;const tree=el("div",undefined,aside);tree.setAttribute("aria-multiselectable","true");tree.className="page-tree";tree.setAttribute("role","tree");tree.setAttribute("aria-label","Folders and pages");tree.id="page-list";
  const results=el("section",undefined,aside);results.hidden=true;
  const splitter=el("div",undefined,split);splitter.className="split-handle";splitter.tabIndex=0;splitter.setAttribute("role","separator");splitter.setAttribute("aria-orientation","vertical");splitter.setAttribute("aria-label","Resize page explorer");splitter.title="Drag to resize (double-click to reset)";
  const editor=el("div",undefined,split);editor.id="page-editor";
  (()=>{
    const KEY="miniaStudioTreeWidth",MIN=160,DEF=300;
    const maxW=()=>Math.max(MIN,(split.clientWidth||0)-320);
    const apply=(w,save)=>{if(!aside.style)return;w=Math.round(Math.max(MIN,Math.min(maxW(),w)));aside.style.width=w+"px";splitter.setAttribute("aria-valuemin",MIN);splitter.setAttribute("aria-valuemax",Math.round(maxW()));splitter.setAttribute("aria-valuenow",w);if(save)try{localStorage.setItem(KEY,String(w));}catch(e){}};
    let saved=DEF;try{saved=Number(localStorage.getItem(KEY))||DEF;}catch(e){}
    (typeof requestAnimationFrame==="function"?requestAnimationFrame:setTimeout)(()=>apply(saved,false));
    splitter.addEventListener("pointerdown",ev=>{
      if(ev.button!==0)return;ev.preventDefault();splitter.setPointerCapture(ev.pointerId);
      const x0=ev.clientX,w0=aside.getBoundingClientRect().width;split.classList.add("resizing");
      const move=e=>apply(w0+e.clientX-x0,false);
      const up=e=>{splitter.removeEventListener("pointermove",move);splitter.removeEventListener("pointerup",up);splitter.removeEventListener("pointercancel",up);split.classList.remove("resizing");apply(aside.getBoundingClientRect().width,true);};
      splitter.addEventListener("pointermove",move);splitter.addEventListener("pointerup",up);splitter.addEventListener("pointercancel",up);
    });
    splitter.addEventListener("dblclick",()=>apply(DEF,true));
    splitter.addEventListener("keydown",e=>{const w=aside.getBoundingClientRect().width,step=e.shiftKey?80:20;
      if(e.key==="ArrowLeft")apply(w-step,true);else if(e.key==="ArrowRight")apply(w+step,true);else if(e.key==="Home")apply(MIN,true);else if(e.key==="End")apply(maxW(),true);else if(e.key==="Enter")apply(DEF,true);else return;e.preventDefault();});
  })();
  el("p","Select a page to read it, or select a folder to browse its files.",editor);
  let lastFocus, typeBuffer="", typeAt=0;
  function focus(item) { tree.querySelectorAll('[role="treeitem"]').forEach(n=>n.tabIndex=-1);item.tabIndex=0;item.focus();lastFocus=item; }
  function select(item,path) { state.selected=path;tree.querySelectorAll('[role="treeitem"]').forEach(n=>n.setAttribute("aria-selected",String(n===item))); }
  const expandTo=path=>{const parts=path.split("/");for(let i=1;i<=parts.length;i++)state.expanded.add(parts.slice(0,i).join("/"));};
  const effective=()=>{const all=[...state.marked];return all.filter(p=>!all.some(o=>o!==p&&p.startsWith(o+"/")));};
  const treeItems=()=>[...tree.querySelectorAll('[role="treeitem"]')];
  const checkOf=n=>n.querySelector(":scope>.tree-label>.tree-check");
  let anchor=null,dragged=null;
  function paintMarks(){
    for(const n of treeItems()){const p=n.dataset.path,c=checkOf(n),marked=state.marked.has(p),implied=!marked&&[...state.marked].some(o=>p.startsWith(o+"/"));n.classList.toggle("marked",marked);n.classList.toggle("implied",implied);if(c){c.checked=marked||implied;c.disabled=implied;}}
    tree.classList.toggle("has-marks",state.marked.size>0);drawBar();
  }
  function toggleMark(path,on){if(on)state.marked.add(path);else state.marked.delete(path);anchor=treeItems().find(n=>n.dataset.path===path)||anchor;paintMarks();}
  function clearMarks(){state.marked.clear();paintMarks();}
  function rangeMark(item){const visible=treeItems().filter(n=>!n.parentElement.closest("[hidden]")&&checkOf(n)),b=visible.indexOf(item),a=visible.indexOf(anchor||item);if(b<0)return;for(let i=Math.min(a<0?b:a,b);i<=Math.max(a<0?b:a,b);i++)state.marked.add(visible[i].dataset.path);paintMarks();}
  function markSiblings(item){for(const n of treeItems())if(n.parentElement===item.parentElement&&checkOf(n))state.marked.add(n.dataset.path);paintMarks();}
  function drawBar(){
    bar.replaceChildren();bar.hidden=!state.marked.size;if(!state.marked.size)return;
    const chosen=effective(),ro=writeReason();el("strong",chosen.length+" selected",bar);
    const lock=b=>{if(ro){b.disabled=true;b.title=ro;}return b;};
    lock(button(bar,"Move to…",()=>moveTo(chosen),"move"));lock(button(bar,"Delete…",()=>transfer(chosen,null)));button(bar,"Clear",clearMarks,"cross");
    if (studioSession?.role === "admin") lock(button(bar, "Work with pages…", () => collectionTools(chosen)))
    if(ro)el("small",ro,bar).className="muted control-reason";
  }
  // Review the resolved input set before running a collection job.
  async function collectionTools(chosen) {
    if (!(await mayLeave())) return
    dirty = false
    activePage = null
    editing = false
    editor.replaceChildren()
    var panel = el("section", undefined, editor)
    var wikiId = currentWiki.id
    var live = function() { return panel.isConnected && currentWiki?.id === wikiId }
    el("h4", "Work with pages", panel)
    var names = { "Consolidate pages": "consolidate", "Compare folders": "compare", "Build folder index": "index", "Review duplicates": "duplicates" }
    var mode = field(panel, "Action", Object.keys(names))
    if (modelReason("distill")) mode.value = "Build folder index"
    var settings = el("div", undefined, panel)
    function configure() {
      settings.replaceChildren()
      var form = el("div", undefined, settings)
      var action = names[mode.value]
      var items = chosen.slice()
      var exclusions = []
      if (action === "compare") {
        el("p", "Compare folders in order. The first is the baseline.", form)
        items = items.filter(path => kinds.get(path) === "folder").slice(0, 2)
        ;[0, 1].forEach(function(i) {
          var input = field(form, i === 0 ? "Baseline folder" : "Comparison folder", undefined, items[i] || "")
          button(form, "Choose folder…", async function() {
            var path = await pickFolder("Choose comparison folder", [], "", { allowRoot: false })
            if (path && form.isConnected) { input.value = path; items[i] = path; invalidate() }
          })
          input.oninput = function() { items[i] = input.value.trim() }
        })
      }
      var destination = action === "duplicates" ? null : field(form, "New wiki page", undefined, action + ".md")
      var describe = ["compare", "index"].includes(action) ? check(form, action === "compare" ? "Draft a change summary with the main model" : "Add model-written descriptions") : null
      var review = action === "compare" ? check(form, "Suggest matches with the decision model") : null
      if (describe) disable(describe, modelReason("distill"))
      if (review && studioSession?.models?.roles?.decision?.status === "missing") disable(review, "Configure OAF_DECIDE_MODEL in the Studio server environment")
      var output = el("div", undefined, settings)
      var generation = 0
      function invalidate() {
        generation++
        output.replaceChildren()
      }
      form.addEventListener("input", invalidate)
      button(form, "Review selected pages", async function() {
        invalidate()
        var version = generation
        var options = { items: items.slice(), action: action, destination: destination?.value.trim(), describe: !!describe?.checked, review: !!review?.checked }
        if (destination && !options.destination) throw new Error("Enter a new wiki page path")
        var resolved = await StudioApi.wiki("collections/preview", "POST", options)
        if (!live() || !output.isConnected || version !== generation) return
        var details = el("details", undefined, output)
        el("summary", resolved.paths.length + " input pages · choose exclusions", details)
        var boxes = resolved.paths.map(function(path) {
          var box = check(details, path)
          box.checked = !exclusions.includes(path)
          return box
        })
        var generate = button(output, "Generate preview", async function() {
          generate.disabled = true
          try {
            options.exclude = resolved.paths.filter((path, i) => !boxes[i].checked)
            exclusions = options.exclude
            var inputs = await StudioApi.wiki("collections/preview", "POST", options)
            if (!live() || version !== generation) return
            options.revision = inputs.revision
            if (options.action === "compare" && options.matchNotes === undefined && (review?.checked || describe?.checked)) {
              // Show deterministic evidence before sending inputs to a model.
              var baseline = await queue("collections/draft", { ...options, review: false, describe: false })
              var exact = await baseline.finished
              if (!live() || !output.isConnected || version !== generation) return
              if (exact.status !== "completed" || !exact.result?.ok || exact.result.truncated) throw new Error("Comparison unavailable. Inspect Activity.")
              var evidence = el("details", undefined, output)
              evidence.open = true
              el("summary", "Deterministic differences", evidence)
              el("pre", exact.result.content, evidence)
              if (!(await askConfirmation("Continue with the selected model review?"))) return
              if (!live() || !output.isConnected || version !== generation) return
            }
            var job = await queue("collections/draft", options)
            var finished = await job.finished
            if (!live() || !output.isConnected || version !== generation) return
            if (finished.status !== "completed" || !finished.result?.ok || finished.result.truncated) throw new Error(finished.result?.warning || finished.warning || "Draft unavailable. Inspect Activity for details.")
            if (finished.result.suggestions) {
              var matchLabel = el("label", "Review suggested matches. Remove any you reject.", output)
              var notes = el("textarea", undefined, matchLabel)
              notes.value = finished.result.suggestions
              notes.rows = 8
              generate.hidden = true
              button(output, "Use reviewed matches", function() {
                options.matchNotes = notes.value.trim()
                options.review = false
                generate.click()
              })
              return
            }
            output.replaceChildren()
            if (action === "duplicates") {
              var copies = []
              var groups = finished.result.duplicates || []
              el("p", groups.length + " groups with identical bodies.", output)
              groups.forEach(function(group) {
                var keeper = field(output, "Keep one copy", group.map(page => page.path))
                copies.push({ group: group, keeper: keeper })
                group.forEach(function(page) {
                  technical(page, output, page.path + " · metadata and incoming links")
                })
              })
              if (groups.length) cleanup(output, () => copies.flatMap(c => c.group.map(page => page.path).filter(path => path !== c.keeper.value)))
              return
            }
            el("p", "Draft covers " + inputs.paths.length + " pages. Review before saving.", output)
            var label = el("label", "Draft Markdown", output)
            var draft = el("textarea", undefined, label)
            draft.rows = 18
            draft.value = finished.result.content
            draft.oninput = function() { dirty = true }
            var save = button(output, "Save new wiki page", async function() {
              save.disabled = true
              try {
                await StudioApi.wiki("pages", "POST", { path: options.destination, expectedRevision: null, content: draft.value, collection: options })
              } catch (error) {
                save.disabled = false
                throw error
              }
              if (!live() || !output.isConnected) return
              dirty = false
              draft.readOnly = true
              el("p", "Saved " + options.destination, output)
              await refresh()
              if (action === "consolidate") cleanup(output, () => inputs.paths)
            })
            // Cleanup always crosses the existing move/delete confirmation and snapshot workflow.
            function cleanup(parent, paths) {
              el("p", "Original pages are kept. Optionally manage the reviewed copies.", parent)
              async function run(deleting) {
                var latest = await StudioApi.wiki("collections/preview", "POST", options)
                if (latest.revision !== options.revision) throw new Error("Inputs changed. Review the selection again.")
                if (!live()) return
                var list = paths().filter(path => !/(^|\/)(index|log|AGENTS)\.md$/i.test(path))
                if (!list.length) throw new Error("The selection contains only protected wiki pages")
                if (list.length > 500) throw new Error("Use Explorer to manage these pages in groups of up to 500")
                if (deleting) await transfer(list, null, options)
                else await moveTo(list, options)
              }
              button(parent, "Archive selected pages…", () => run(false))
              button(parent, "Delete selected pages…", () => run(true))
            }
          } finally {
            if (generate.isConnected) generate.disabled = false
          }
        })
      })
    }
    mode.onchange = configure
    configure()
  }

  async function moveTo(list, collection){
    const folders=list.filter(p=>kinds.get(p)==="folder"),dest=await pickFolder("Move "+list.length+" item"+(list.length>1?"s":"")+" to…",folders,list.length===1?list[0]:list.length+" selected items");
    if(dest!==null)await transfer(list,dest,collection);
  }
  async function moveOnePage(path,destFolder,newPath){
    const wikiId=currentWiki.id,target=newPath||((destFolder?destFolder+"/":"")+path.slice(path.lastIndexOf("/")+1));
    if(target===path){message("The page is already there.");return;}
    if(!(await askConfirmation("Move "+path+" → "+target+"?\nLinks to it in other pages are updated. A recovery snapshot is taken first.")))return;
    const page=await StudioApi.wiki("page?path="+encodeURIComponent(path));
    await StudioApi.wiki("pages/move","POST",{source:path,destination:target,expectedRevision:page.revision});
    if(currentWiki.id!==wikiId)return;
    state.marked.delete(path);expandTo(parentOf(target));state.selected=target;activePage=null;await refresh();await loadPage(target);message("Moved to "+target);
  }
  async function deleteOnePage(path){
    if(!(await askConfirmation("Delete "+path+"?\nLinks to it in other pages stay for lint to report. A recovery snapshot is taken first.")))return;
    const wikiId=currentWiki.id,page=await StudioApi.wiki("page?path="+encodeURIComponent(path));
    await StudioApi.wiki("page?path="+encodeURIComponent(path),"DELETE",{expectedRevision:page.revision,confirmation:path});
    if(currentWiki.id!==wikiId)return;
    state.marked.delete(path);if(activePage?.path===path){activePage=null;editor.replaceChildren();}state.selected="";await refresh();message("Deleted "+path);
  }
  // Keep the Pages worker and activity history when a folder resolves to a virtual skill.
  async function moveSkillFolders(route, body, preview, wikiId) {
    var active = () => currentWiki?.id === wikiId && editor.isConnected
    var reviewed = await studioPageSkillMove(route, body, preview, active)
    if (!reviewed || !active()) return
    var job = await queue(route + "/move", reviewed)
    var finished = await job.finished
    if (!active()) return
    if (finished.status !== "completed") {
      message("Skill move " + human(finished.status) + ". Open Activity for details and recovery snapshots.", true)
      return
    }
    activePage = null
    editing = false
    state.marked.clear()
    state.selected = ""
    state.folder = body.destination
    expandTo(state.folder)
    editor.replaceChildren()
    await refresh()
    if (active()) message("Moved " + studioCount(preview.skills, "skill") + " with supporting files and updated references.")
  }

  // Show the skill impact of a recursive operation before asking for confirmation.
  function folderSkillImpact(preview, deleting, parent) {
    var skills = preview.affectedSkills || []
    if (!skills.length) return ""
    var files = skills.reduce((sum, item) => sum + item.resources, 0)
    var list = el("ul", undefined, parent)
    skills.forEach(item => el("li", "Skill · " + item.path + (deleting ? "" : " → " + item.to), list))
    return "\n" + (deleting ? "This deletes " : "This moves ") + studioCount(skills.length, "skill") +
      " and " + studioCount(files, "supporting file") + ". Saved Git destinations stay unchanged."
  }

  // One page uses the page endpoints (any backend, no whole-wiki transaction). Several items or any folder
  // use one previewed, snapshotted selection job so links and indexes are rewritten once.
  async function transfer(list,destination,collection){
    if(!list.length)return;
    if(!(await mayLeave()))return;
    dirty=false;
    const wikiId=currentWiki.id,deleting=destination===null;
    if(!collection&&list.length===1&&kinds.get(list[0])!=="folder"){await (deleting?deleteOnePage(list[0]):moveOnePage(list[0],destination));return;}
    if(!collection&&list.length===1){const only=list[0];await changeFolder(only,deleting,deleting?undefined:(destination?destination+"/":"")+only.slice(only.lastIndexOf("/")+1));return;}
    if(studioSession?.role!=="admin"){message("Moving or deleting several items or folders requires an administrator.",true);return;}
    const body={items:list,destination,collection},preview=await StudioApi.wiki("selection/preview","POST",body);
    if (preview.skills) return moveSkillFolders("selection", body, preview, wikiId)
    activePage=null;editing=false;editor.replaceChildren();
    el("h4",deleting?"Delete preview":"Move preview",editor);
    const ul=el("ul",undefined,editor);for(const e of preview.entries)el("li",e.to===null?e.from+" ("+e.kind+")":e.from+" → "+e.to,ul);
    const impact=preview.pages+" pages, "+preview.files+" files, "+preview.folders+" folders affected.\n"+preview.incomingLinks.length+" other pages link into the selection"+(deleting?" and keep dangling links for lint to report.":" and will be rewritten.")+"\nA verified recovery snapshot is created first." + folderSkillImpact(preview, deleting, editor)
    el("p",impact,editor);for(const link of preview.incomingLinks)el("p",link.path+" → "+link.targets.join(", "),editor);
    if(!(await askConfirmation(impact+"\n"+(deleting?"Delete these items?":"Move these items?")))){editor.replaceChildren();return;}
    let confirmation="";
    if(deleting){confirmation=await askText('Type "'+preview.confirmation+'" to delete');if(confirmation!==preview.confirmation){message("Confirmation did not match; nothing changed.");return;}}
    if(currentWiki.id!==wikiId||!editor.isConnected)return;
    const job=await queue(deleting?"selection/delete":"selection/move",{...body,expectedRevision:preview.revision,confirmation}),finished=await job.finished;
    if(finished.status!=="completed"){message("Selection "+(deleting?"delete":"move")+" "+human(finished.status)+". Open Activity for details and recovery snapshots.",true);return;}
    if(currentWiki.id!==wikiId||!editor.isConnected)return;
    state.marked.clear();state.selected="";editor.replaceChildren();
    if(!deleting){expandTo(destination);state.folder=destination;}
    await refresh();el("h4",deleting?"Selection deleted":"Selection moved",editor);el("p",list.length+" item(s) "+(deleting?"deleted.":"moved to "+(destination||"the wiki root")+"."),editor);
  }
  async function newPageAt(folder){if(!(await mayLeave()))return;const path=await askText("New Markdown path",(folder?folder+"/":"")+"new-page.md");if(!path)return;activePage={path,content:"# New page\n",revision:null,creating:true};editing=true;dirty=true;drawEditor();}
  async function newFolderAt(parent){
    const name=await askText("New folder path (created as a section with an index.md)",(parent?parent+"/":"")+"new-folder");if(!name)return;
    const made=await StudioApi.wiki("folders","POST",{path:name.replace(/^\/+|\/+$/g,"")});
    expandTo(made.path);state.selected=made.path;state.folder=made.path;await refresh();message("Created folder "+made.path);
  }
  async function renameItem(path,folder){
    if(folder){await changeFolder(path,false);return;}
    const target=await askText("New path for "+path,path);if(target&&target!==path)await moveOnePage(path,null,target);
  }
  function openMenu(item,anchor){
    const path=item.dataset.path,folder=item.dataset.kind==="folder",group=state.marked.has(path),targets=group?effective():[path],n=targets.length,ro=writeReason(),where=folder?path:parentOf(path);
    if (ro) return
    showMenu(anchor,[
      {label:"Open",action:()=>item.studioActivate()},"-",
      {label:"New page here",disabled:ro,action:()=>newPageAt(where)},
      {label:"New folder here",disabled:ro,action:()=>newFolderAt(where)},"-",
      ...(n===1?[{label:"Rename / move…",disabled:ro,action:()=>renameItem(path,folder)}]:[]),
      {label:n>1?"Move "+n+" selected to…":"Move to…",disabled:ro,action:()=>moveTo(targets)},
      {label:n>1?"Delete "+n+" selected…":"Delete…",danger:true,disabled:ro,action:()=>transfer(targets,null)}
    ]);
  }
  function startDrag(event,path){dragged=state.marked.has(path)?effective():[path];event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",dragged.join("\n"));tree.classList.add("dragging");rootDrop.hidden=false;}
  function endDrag(){dragged=null;tree.classList.remove("dragging");rootDrop.hidden=true;rootDrop.classList.remove("drop-target");tree.querySelectorAll(".drop-target").forEach(n=>n.classList.remove("drop-target"));}
  const validDrop=dest=>!!dragged&&!writeReason()&&dragged.every(p=>p!==dest&&!dest.startsWith(p+"/"))&&!dragged.every(p=>parentOf(p)===dest);
  function dragOver(event,dest,node){if(validDrop(dest)){event.preventDefault();event.dataTransfer.dropEffect="move";node.classList.add("drop-target");}}
  async function dropOn(event,dest,node){event.preventDefault();node.classList.remove("drop-target");const ok=validDrop(dest),list=dragged;endDrag();if(ok)await transfer(list,dest,collection);}
  rootDrop.ondragover=event=>dragOver(event,"",rootDrop);rootDrop.ondragleave=()=>rootDrop.classList.remove("drop-target");rootDrop.ondrop=safely(event=>dropOn(event,"",rootDrop));
  async function branch(parent,path,level,offset=0) {
    const response=await StudioApi.wiki("children?path="+encodeURIComponent(path)+"&offset="+offset+"&limit=100");
    for(const entry of response.items) {
      const item=el("div",undefined,parent);item.setAttribute("role","treeitem");item.setAttribute("aria-level",String(level));item.setAttribute("aria-selected",String(state.selected===entry.path));item.tabIndex=lastFocus?-1:0;lastFocus=lastFocus||item;item.dataset.path=entry.path;
      const label=el("div",undefined,item);label.className="tree-label";label.title=entry.path;
      const folder=entry.kind==="folder", arrow=el("span",undefined,label);if(folder)arrow.append(chevronIcon());arrow.className="tree-arrow";arrow.setAttribute("aria-hidden","true");kinds.set(entry.path,entry.kind);item.dataset.kind=entry.kind;
      let check=null;if(!writeReason() && (folder||!/^index\.md$/i.test(entry.name))){check=el("input",undefined,label);check.type="checkbox";check.className="tree-check";check.tabIndex=-1;check.setAttribute("aria-label","Select "+entry.path);check.checked=state.marked.has(entry.path);check.onclick=event=>event.stopPropagation();check.onchange=()=>toggleMark(entry.path,check.checked);}
      withIcon(el("span",entry.name,label),folder?"folder":"pages");
      const more=el("button","⋯",label);more.type="button";more.className="tree-menu-btn";more.hidden = !!writeReason();more.tabIndex=-1;more.setAttribute("aria-label","Actions for "+entry.path);more.onclick=event=>{event.stopPropagation();openMenu(item,more);};
      let group,loaded=false;
      async function expand(open) {
        item.setAttribute("aria-expanded",String(open));group.hidden=!open;
        if(open){state.expanded.add(entry.path);if(!loaded){await branch(group,entry.path,level+1);loaded=true;paintMarks();}}else state.expanded.delete(entry.path);
      }
      if(folder){group=el("div",undefined,item);group.setAttribute("role","group");group.hidden=true;item.setAttribute("aria-expanded","false");arrow.onclick=safely(async event=>{event.stopPropagation();focus(item);await expand(group.hidden);});}
      const activate=async()=>{if(!(await mayLeave()))return;dirty=false;editing=false;focus(item);select(item,entry.path);if(folder){document.getElementById("view").classList.toggle("reading", false);state.folder=entry.path;activePage=null;editor.replaceChildren();el("h4",entry.path,editor);el("p","Expand this folder to select a page. Its index.md file is its landing page.",editor);folderActions(entry.path);await expand(true);}else{state.folder=entry.path.includes("/")?entry.path.slice(0,entry.path.lastIndexOf("/")):"";await loadPage(entry.path);}};
      item.studioActivate=activate;
      label.onclick=safely(async event=>{if((event.metaKey||event.ctrlKey)&&check){event.preventDefault();toggleMark(entry.path,!state.marked.has(entry.path));return;}if(event.shiftKey&&check){event.preventDefault();rangeMark(item);return;}await activate();});
      label.oncontextmenu=event=>{event.preventDefault();openMenu(item,{x:event.clientX,y:event.clientY});};
      label.draggable=!writeReason();label.addEventListener("dragstart",event=>startDrag(event,entry.path));label.addEventListener("dragend",endDrag);
      if(folder){label.addEventListener("dragover",event=>dragOver(event,entry.path,label));label.addEventListener("dragleave",()=>label.classList.remove("drop-target"));label.addEventListener("drop",safely(event=>dropOn(event,entry.path,label)));}
      item.addEventListener("keydown",safely(async event=>{
        if(event.target!==item)return;
        const visible=[...tree.querySelectorAll('[role="treeitem"]')].filter(n=>!n.closest('[hidden]')),index=visible.indexOf(item);let next;
        if(event.key==="ArrowDown")next=visible[index+1];else if(event.key==="ArrowUp")next=visible[index-1];else if(event.key==="Home")next=visible[0];else if(event.key==="End")next=visible.at(-1);
        else if(event.key==="ArrowRight"&&folder){if(group.hidden)await expand(true);else next=group.querySelector('[role="treeitem"]');}
        else if(event.key==="ArrowLeft"){if(folder&&!group.hidden)await expand(false);else next=item.parentElement.closest('[role="treeitem"]');}
        else if(event.key==="Enter")await activate();
        else if(event.key===" "){if(check)toggleMark(entry.path,!state.marked.has(entry.path));else await activate();}
        else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="a")markSiblings(item);
        else if(event.key==="Escape"&&state.marked.size)clearMarks();
        else if(event.key==="ContextMenu"||(event.shiftKey&&event.key==="F10"))openMenu(item,more);
        else if(event.key.length===1&&!event.metaKey&&!event.ctrlKey){if(Date.now()-typeAt>700)typeBuffer="";typeAt=Date.now();typeBuffer+=event.key.toLowerCase();next=[...visible.slice(index+1),...visible.slice(0,index+1)].find(n=>n.querySelector('.tree-label').textContent.toLowerCase().startsWith(typeBuffer));}
        else return;
        event.preventDefault();event.stopPropagation();if(next)focus(next);
      }));
      if(folder&&state.expanded.has(entry.path))await expand(true);
    }
    if(response.truncated){
      const childName=state.selected.startsWith(path?path+"/":"")?state.selected.slice(path?path.length+1:0).split("/")[0]:"";
      if(childName&&!response.items.some(e=>e.name===childName)){await branch(parent,path,level,offset+response.items.length);return;}
      const more=button(parent,"Load more in "+(path||currentWiki.name),async()=>{more.remove();await branch(parent,path,level,offset+response.items.length);});more.classList.add("tree-more");}
    if(!response.items.length&&!offset)el("p","Empty folder",parent).className="muted";
  }
  async function changeFolder(source,deleting,preset) {
      const wikiId=currentWiki.id;
      const destination=deleting?null:preset||await askText("Move/rename folder — destination path",source);
      if(!deleting&&!destination)return;
      const preview=await StudioApi.wiki("folders/preview","POST",{source,destination});
      if (preview.skills) return moveSkillFolders("folders", { source, destination }, preview, wikiId)
      var review = el("section", undefined, editor)
      el("h4", "Folder operation preview", review)
      const impact=source+(destination?" → "+destination:"")+"\n"+preview.pages+" pages, "+preview.files+" files, "+preview.folders+" folders (including empty folders).\n"+preview.incomingLinks.length+" surviving pages link into this folder.\nA verified recovery snapshot will be created before changes." + folderSkillImpact(preview, deleting, review)
      el("p", impact, review)
      for(const link of preview.incomingLinks)el("p",link.path+" → "+link.targets.join(", "),review);
      if(!(await askConfirmation(impact+(deleting?"\nIncoming links will remain for lint to report. Delete this entire folder?":"\nExisting destinations are rejected. No redirects are created. Continue?"))))return;
      const confirmation=deleting?await askText("Type the exact source folder path to delete: "+source):"";
      if(deleting&&confirmation!==source){message("Confirmation did not match; nothing changed.");return;}
      if(currentWiki.id!==wikiId||!editor.isConnected)return;
      const job=await queue(deleting?"folders/delete":"folders/move",{source,destination,expectedRevision:preview.revision,confirmation});
      const finished=await job.finished;
      if(finished.status!=="completed"){message("Folder operation "+human(finished.status)+". Open Activity for details and recovery snapshots.",true);return;}
      if(currentWiki.id!==wikiId||!editor.isConnected)return;
      state.folder=deleting?(source.includes("/")?source.slice(0,source.lastIndexOf("/")):""):destination;
      state.selected=state.folder;state.expanded.add(state.folder);activePage=null;editor.replaceChildren();
      if(state.folder){await tree.reveal(state.folder);const selected=[...tree.querySelectorAll('[role="treeitem"]')].find(n=>n.dataset.path===state.folder);if(selected)await selected.studioActivate();}
      else {await refresh();el("h4",currentWiki.name,editor);el("p","Folder deleted. Select a page or folder in Explorer.",editor);}
  }
  function folderActions(source) {
    if (writeReason()) return
    const actions=row(editor),reason=writeReason()||(studioSession?.role!=="admin"?"Folder operations require an administrator":"");
    disable(button(actions,"Move/rename folder",()=>changeFolder(source,false)),reason);
    disable(button(actions,"Delete folder",()=>changeFolder(source,true)),reason);
    const create=row(editor);
    disable(button(create,"New page here",()=>newPageAt(source)),writeReason());
    disable(button(create,"New folder here",()=>newFolderAt(source),"folder"),writeReason());
    if(state.marked.size)disable(button(create,"Move "+effective().length+" selected here",()=>transfer(effective(),source),"move"),writeReason());
  }
  async function refresh(){state.scroll=aside.scrollTop;lastFocus=null;tree.replaceChildren();await branch(tree,"",1);paintMarks();aside.scrollTop=state.scroll;}
  tree.studioRefresh=refresh;tree.studioTransfer=transfer;tree.studioMoveTo=moveTo;tree.studioRename=path=>renameItem(path,false);
  tree.reveal=async path=>{const parts=path.split("/");for(let i=1;i<parts.length;i++)state.expanded.add(parts.slice(0,i).join("/"));state.selected=path;await refresh();const item=[...tree.querySelectorAll('[role="treeitem"]')].find(n=>n.dataset.path===path);if(item){focus(item);item.scrollIntoView({block:"nearest"});}else message("This folder has more entries. Use Load more to reveal the selected page.");};
  button(toolbar,"Refresh",refresh);
  if (!writeReason()) {
    button(toolbar, "New page", () => newPageAt(state.folder))
    button(toolbar, "New folder", () => newFolderAt(state.folder), "folder")
  }
  var searchVersion = 0

  // A change of search options invalidates results and paging from the previous search.
  function searchOptionsChanged() {
    syncModes()
    searchVersion++
    Object.assign(state, { scope: scope.value, mode: mode.value, offset: 0 })
    results.hidden = true
  }
  scope.onchange = searchOptionsChanged
  mode.onchange = searchOptionsChanged

  // Send an explicit mode for local and all-wiki searches.
  async function searchPages(offset=0){
    const version = ++searchVersion
    Object.assign(state, { query: search.value, scope: scope.value, mode: mode.value, offset })
    const query = search.value.trim()
    results.replaceChildren()
    results.hidden = !query
    if (!query) return
    if (mode.value === "Ask") content.insertBefore(results, split)
    else if (results.parentElement !== aside) aside.append(results)
    if (mode.value === "Ask") {
      var token = StudioApi.token
      var wiki = currentWiki
      el("p", "Checking evidence…", results)
      try {
        var params = { question: query }
        if (wiki.ontology && reasoning.selectedIndex > 0) params.reasoning = reasoningModes[reasoning.selectedIndex]
        if (wiki.ontology && lookupBox.open && lookupName.value.trim()) {
          params.ontologyLookup = { name: lookupName.value.trim(), property: lookupProperty.value.toLowerCase() }
          ;[["kind", lookupKind], ["owner", lookupOwner], ["page", lookupPage]].forEach(function(entry) {
            if (entry[1].value.trim()) params.ontologyLookup[entry[0]] = entry[1].value.trim()
          })
        }
        var response = await knowledgeRead("answer", params)
        if (version !== searchVersion || !results.isConnected || token !== StudioApi.token || currentWiki !== wiki) return
        results.replaceChildren()
        if (!response.ok) return el("p", "Unable to check evidence. Verify access and the Wiki index.", results)
        showWikiAnswer(results, response)
      } catch (error) {
        if (version === searchVersion && results.isConnected) results.textContent = "Could not load the answer. Try searching again."
      }
      return
    }
    el("h4","Search results",results);
    var params = new URLSearchParams({ q: query, limit: searchTuning.values().limit, offset: offset, mode: mode.value.toLowerCase() })
    var response = await StudioApi.request((scope.value === "All registered wikis" ? "search" : wikiPath("search")) + "?" + params)
    if (version !== searchVersion || !results.isConnected) return
    if(response.warning)el("p",response.warning,results);if(response.coverage)technical(response.coverage,results,"Search coverage");
    const items=response.results||response.items||[];
    for(const hit of items){const r=row(results);r.classList.add("search-hit");
      // Graph and combined hits say which engine matched and why.
      if(hit.matchedBy){const tag=el("span",hit.matchedBy.length>1?"index + graph":hit.matchedBy[0],r);tag.className="badge";if(hit.explanations?.length)tag.title=hit.explanations.join("; ");}
      button(r, (hit.wikiId ? hit.wikiId + " / " : "") + hit.path, async function() {
        if (!(await mayLeave())) return
        dirty = false
        if (hit.wikiId && hit.wikiId !== currentWiki.id) {
          var origin = currentWiki
          state.browseScroll = window.scrollY
          var destination = await StudioApi.request("wikis/" + encodeURIComponent(hit.wikiId))
          await openWiki(destination, "Pages", true, hit.path)
          pageState().searchOrigin = origin.id
        } else {
          await loadPage(hit.path)
        }
      })
      button(r,"Reveal in tree",async()=>{if(hit.wikiId&&hit.wikiId!==currentWiki.id){await openWiki(await StudioApi.request("wikis/"+hit.wikiId));}await document.getElementById("page-list").reveal(hit.path);});}
    if(!items.length)el("p","No matching pages in the reported search coverage.",results);
    if(offset)button(results,"Previous results",()=>searchPages(Math.max(0,offset-searchTuning.values().limit)));if(response.truncated)button(results,"More results",()=>searchPages(offset+searchTuning.values().limit));
  }
  search.onkeydown=safely(async e=>{if(e.key==="Enter"){e.preventDefault();await searchPages();}});search.oninput = function() {
    searchVersion++
    state.query = search.value
    state.offset = 0
    if (!search.value) results.hidden = true
  }
  const savedScroll = state.scroll
  await refresh()
  // An Ask refresh guards its own session and may wait on the writer. Leave navigation usable.
  if (state.query && !searchVersion) {
    if (mode.value === "Ask") searchPages(state.offset)
    else await searchPages(state.offset)
  }
  aside.scrollTop = savedScroll
  aside.onscroll = () => { state.scroll = aside.scrollTop }
  const landing = treeItems().find(item => item.dataset.path === "index.md")
  var path = requestedPath || (state.selected.endsWith(".md") ? state.selected : landing?.dataset.path)
  if (path && pane !== "browse") {
    try {
      await loadPage(path, false)
    } catch (error) {
      message(error.message, true)
    }
  } else if (pane === "browse") {
    window.scrollTo?.(0, state.browseScroll || 0)
  }
}
async function loadPage(path, record = true) {
  const wikiId=currentWiki.id, target=document.getElementById("page-editor");
  if (!target) return
  target.pendingPath = path
  if (!document.getElementById("view").classList.contains("reading")) pageState().browseScroll = window.scrollY
  const page=await StudioApi.wiki("page?path="+encodeURIComponent(path));
  if(currentWiki.id!==wikiId||!target.isConnected||target.pendingPath!==path)return;
  activePage=page;dirty=false;editing=false;pageState().selected=path;
  document.querySelectorAll('#page-list [role="treeitem"]').forEach(n=>n.setAttribute("aria-selected",String(n.dataset.path===path)));
  if(record)history.pushState({wikiId,view:"Pages",path},"","#wiki="+encodeURIComponent(wikiId)+"&view=Pages&page="+encodeURIComponent(path));
  drawEditor()
  if (matchMedia("(max-width: 800px)").matches) {
    target.tabIndex = -1
    target.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }
}
function drawEditor() {
  const editor = document.getElementById("page-editor"); if (!editor) return;
  editor.replaceChildren(); const page = activePage, wikiId = currentWiki.id;
  var view = document.getElementById("view")
  view.classList.add("reading")
  var back = button(editor, "Back to pages", async function() {
    if (!(await mayLeave())) return
    dirty = false
    var state = pageState()
    if (state.searchOrigin) {
      var origin = await StudioApi.request("wikis/" + encodeURIComponent(state.searchOrigin))
      delete state.searchOrigin
      await openWiki(origin, "Pages", true, undefined, "browse")
      return
    }
    // Retain the mounted query, result list and tree when returning from the reader.
    editing = false
    activePage = null
    editor.replaceChildren()
    view.classList.toggle("reading", false)
    history.pushState({ wikiId, view: "Pages", pane: "browse" }, "", "#wiki=" + encodeURIComponent(wikiId) + "&view=Pages&pane=browse")
    var explorer = document.getElementById("page-list")
    var focus = view.querySelector(".search-hit button") || explorer?.querySelector('[aria-selected="true"]') || view.querySelector('input[type="search"]')
    focus?.focus({ preventScroll: true })
    window.scrollTo?.(0, state.browseScroll || 0)
  }, "tree")
  back.className = "back-to-explorer"
  const crumbs=row(editor);crumbs.classList.add("breadcrumbs");
  button(crumbs, currentWiki.name, () => document.getElementById("page-list").reveal(page.path), "folder").classList.add("desktop-only")
  el("span", page.path, crumbs)
  if(!editing) {
    const toolbar = row(editor)
    if (!writeReason()) button(toolbar, "Edit", () => { editing = true; drawEditor() }, "edit")
    const list = document.getElementById("page-list")
    var isSkill = String(page.metadata?.type || "").trim().toLowerCase() === "skill" || /^mini-a\.skill\//i.test(String(page.metadata?.schema || "").trim())
    if (isSkill || !writeReason() && !/(^|\/)(index|log|agents)\.md$/i.test(page.path)) {
      button(toolbar, isSkill ? "Open skill" : "Convert to skill", () => navigate("Skills", true, page.path), "tree")
    }
    var reveal = button(toolbar, "Reveal in tree", () => list.reveal(page.path), "tree")
    reveal.classList.add("desktop-only")
    if (!writeReason()) {
      var more = button(toolbar, "Page actions", () => showMenu(more, [
        { label: "Rename / move", action: () => list.studioRename(page.path) },
        { label: "Move to folder…", action: () => list.studioMoveTo([page.path]) },
        { label: "Delete", danger: true, action: () => list.studioTransfer([page.path], null) }
      ]), "pages")
      more.setAttribute("aria-haspopup", "menu")
    }
    const article=el("article",undefined,editor);article.className="page-preview";renderMarkdown(page.content,article);
    technical({metadata:page.metadata,links:page.links,sourceIds:page.sourceIds,warnings:page.warnings},editor,"Page details and provenance");
    StudioApi.wiki("backlinks?path="+encodeURIComponent(page.path)).then(result=>{if(article.isConnected)technical(result,editor,"Incoming links");}).catch(e=>message(e.message,true));
    return;
  }
  el("h4", "Editing " + page.path, editor);
  if (page.sourceManaged) el("p", "Source-managed page: future imports may conflict with manual edits. " + (page.sourceIds || []).join(", "), editor);
  const toolbar = el("div", undefined, editor); toolbar.className = "row";
  const columns = el("div", undefined, editor); columns.className = "editor";
  const source = el("textarea", undefined, columns); source.setAttribute("aria-label", "Complete raw Markdown including frontmatter"); source.value = page.content; source.readOnly = currentWiki.access !== "rw";
  const modes=row(editor);editor.insertBefore(modes,columns);
  for (const mode of ["Source and preview", "Source", "Preview"]) {
    var control = button(modes, mode, function() {
      columns.className = "editor" + (mode === "Source and preview" ? "" : " single")
      source.hidden = mode === "Preview"
      preview.hidden = mode === "Source"
      modes.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.textContent === mode)))
    })
    control.setAttribute("aria-pressed", String(mode === "Source and preview"))
  }
  const preview = el("article", undefined, columns); preview.setAttribute("aria-label", "Safe Markdown preview"); renderMarkdown(source.value, preview);
  let editVersion = 0, pendingSave = null;
  source.oninput = () => { editVersion++; dirty = true; message("Unsaved changes"); renderMarkdown(source.value, preview); };
  function save() {
    if (pendingSave) return pendingSave;
    const submittedText = source.value, submittedVersion = editVersion;
    pendingSave = (async () => {
      try {
        const result = await StudioApi.wiki(page.creating ? "pages" : "page?path=" + encodeURIComponent(page.path), page.creating ? "POST" : "PUT", { path: page.path, content: submittedText, expectedRevision: page.revision });
        if (!editor.isConnected || currentWiki.id !== wikiId || activePage !== page) { message("Page saved"); return; }
        // Advance the server baseline even when newer local typing remains dirty.
        Object.assign(page, result); delete page.creating;
        const unchanged = editVersion === submittedVersion && source.value === submittedText;
        dirty = !unchanged; pageState().selected = result.path;
        if (unchanged) { editing = false; message("Saved"); drawEditor(); }
        else message("Saved submitted version. Newer edits are unsaved.");
        await document.getElementById("page-list")?.studioRefresh?.();
      } catch (e) {
        if (!editor.isConnected || currentWiki.id !== wikiId || activePage !== page) { message(e.message, true); return; }
        if (e.status === 409) {
          message("Conflict: your local text is preserved. Compare with the current server copy, copy/merge, then reload before retrying.", true);
          const server = await StudioApi.wiki("page?path=" + encodeURIComponent(page.path));
          if (!editor.isConnected || currentWiki.id !== wikiId || activePage !== page) return;
          const compare = el("section", undefined, editor); el("h4", "Server copy · " + server.revision, compare); el("pre", server.content, compare);
          button(compare, "Use current revision with my merged text", async () => { if (await askConfirmation("Have you merged the server changes into your local text?")) { page.revision = server.revision; message("Merged revision selected; review text and Save."); } });
        } else throw e;
      }
    })().finally(() => { pendingSave = null; });
    return pendingSave;
  }
  button(toolbar, "Save ⌘/Ctrl+S", save).disabled = currentWiki.access !== "rw";
  button(toolbar, "Cancel editing", async () => { if (await mayLeave()) { if(page.creating){dirty=false;editing=false;activePage=null;await navigate("Pages", true, undefined, "browse");}else await loadPage(page.path); } });
  button(toolbar, "Move / rename", async () => { if (dirty) throw new Error("Save or revert before moving"); const destination = await askText("Destination Markdown path", page.path); if (destination && destination !== page.path) { const moved = await StudioApi.wiki("pages/move", "POST", { source: page.path, destination, expectedRevision: page.revision }); if (!editor.isConnected || currentWiki.id !== wikiId || activePage !== page) return; activePage=moved; pageState().selected=activePage.path; await document.getElementById("page-list")?.studioRefresh?.(); drawEditor(); } }).disabled = currentWiki.access !== "rw" || page.creating;
  button(toolbar, "Delete", async () => { if (await askConfirmation("Delete " + page.path + "?")) { await StudioApi.wiki("page?path=" + encodeURIComponent(page.path), "DELETE", { expectedRevision: page.revision, confirmation: page.path }); if (!editor.isConnected || currentWiki.id !== wikiId || activePage !== page) return; dirty = false; activePage = null; editor.replaceChildren(); pageState().selected=""; await document.getElementById("page-list")?.studioRefresh?.(); await navigate("Pages", true, undefined, "browse"); message("Deleted"); } }).disabled = currentWiki.access !== "rw" || page.creating;
  source.onkeydown = safely(async event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); await save(); } });
  const metadata = el("disclosure", undefined, editor); el("disclosure-toggle", "Frontmatter, outgoing links and provenance", metadata); jsonView({ metadata: page.metadata, links: page.links, sourceIds: page.sourceIds, warnings: page.warnings }, metadata);
  if (!page.creating) StudioApi.wiki("backlinks?path=" + encodeURIComponent(page.path)).then(result => { const details = el("disclosure", undefined, editor); el("disclosure-toggle", "Incoming backlinks", details); jsonView(result, details); }).catch(e => message(e.message, true));
}
window.addEventListener("beforeunload", event => { if (dirty) { event.preventDefault(); event.returnValue = ""; } });
// Pin the embedded viewer to a manual Studio theme: frames follow only the OS appearance.
// The offline download keeps the original, system-following HTML.
function themedGraphHtml(html) {
  var root = document.documentElement
  var forced = root && root.dataset ? root.dataset.theme : undefined
  if (forced !== "light" && forced !== "dark") return html
  var query = forced === "light" ? "all" : "not all"
  return html
    .replace(/@media\s*\(prefers-color-scheme:\s*light\)/g, "@media " + query)
    .replace(/matchMedia\((['"])\(prefers-color-scheme: light\)\1\)/g, "matchMedia('" + query + "')")
}

async function graphView(content) {
  var wikiId = currentWiki.id
  button(content, "Back to pages", () => navigate("Pages"), "back")
  if (currentWiki.discovery) {
    // Keep the search and run selection while returning to the graph.
    var evidence = el("disclosure", undefined, content)
    var explore = el("disclosure-toggle", "Explore discovery evidence", evidence)
    explore.addEventListener("click", safely(function() {
      if (evidence.open && !evidence.querySelector(".discovery-panel")) return discoveryView(evidence, true)
    }))
  }
  var viewer = el("div", undefined, content)
  var status = el("p", "Opening graph…", viewer)
  status.setAttribute("role", "status")
  var build = el("disclosure", undefined, content)
  var toggle = el("disclosure-toggle", "Build or update graph", build)
  var controls = el("div", undefined, build)
  var loaded = false

  // Load the builder only when requested; viewing works independently of the build settings.
  toggle.addEventListener("click", safely(async function() {
    if (!build.open || loaded) return
    loaded = true
    try {
      await graphBuildControls(controls)
      button(controls, "Inspect meaningful connectivity", async function() {
        var detailed = await StudioApi.wiki("graph/stats?detailed=true")
        technical(detailed.stats.connectivity || detailed, controls, "Connectivity")
      })
    } catch (error) {
      loaded = false
      controls.replaceChildren()
      throw error
    }
  }))

  // Keep the frame sandbox and theme behavior shared by both export paths.
  function showFrame(html) {
    graphFrameBlob = URL.createObjectURL(new Blob([themedGraphHtml(html)], { type: "text/html" }))
    var frame = el("iframe", undefined, viewer)
    frame.title = "Wiki graph with search, filters and node details"
    frame.setAttribute("sandbox", "allow-scripts allow-downloads")
    // Delegate clipboard writes to the graph's opaque origin.
    frame.setAttribute("allow", "clipboard-write *")
    status.id = "graph-ready-status"
    status.textContent = "Loading graph viewer…"
    frame.src = graphFrameBlob
    setTimeout(function() {
      if (frame.isConnected && !frame.dataset.ready) status.textContent = "Viewer unavailable? Download the graph or return to Pages."
    }, 8000)
  }

  // Fetch the finished file only when the user chooses to open or download it.
  var exportPath = "wikis/" + encodeURIComponent(wikiId) + "/graph/export"
  function ready() {
    status.textContent = "Graph export ready."
    var actions = row(viewer)
    var pending
    function artifact() {
      if (!pending) pending = StudioApi.raw(exportPath + "?file=true", {}, async function(response) {
        return { blob: await response.blob(), nonce: response.headers.get("X-Graph-Nonce") }
      }).catch(function(error) {
        pending = null
        throw error
      })
      return pending
    }
    var launch = button(actions, "Open graph", async function() {
      launch.disabled = true
      try {
        var file = await artifact()
        var html = await file.blob.text()
        if (!viewer.isConnected) return
        showFrame(html.replace(/<script(?=[ >])/g, '<script nonce="' + file.nonce + '"').replace(/<style>/g, '<style nonce="' + file.nonce + '">'))
        launch.remove()
      } finally {
        launch.disabled = false
      }
    })
    button(actions, "Download HTML", async function() {
      var file = await artifact()
      if (!viewer.isConnected) return
      if (!graphBlob) graphBlob = URL.createObjectURL(file.blob)
      var link = el("a", undefined, actions)
      link.href = graphBlob
      link.download = wikiId + "-graph.html"
      link.click()
      link.remove()
    })
  }

  // Resume polling after navigation and offer a retry when a job terminates early.
  async function background(submit) {
    var job = await StudioApi.request(exportPath, submit ? "POST" : "GET", submit ? {} : undefined)
    while (viewer.isConnected && job.id && !terminalStates.includes(job.status)) {
      status.textContent = "Graph export " + job.status + "…"
      await new Promise(resolve => setTimeout(resolve, 1200))
      if (!viewer.isConnected) return
      job = await StudioApi.background("jobs/" + encodeURIComponent(job.id))
    }
    if (!viewer.isConnected) return
    if (job.ready || job.status === "completed") return ready()
    status.textContent = job.warning || (job.id ? "Graph export " + job.status + "." : "This graph needs a background export.")
    var generate = button(viewer, "Generate in background", async function() {
      generate.disabled = true
      try {
        await background(true)
        generate.remove()
      } finally {
        generate.disabled = false
      }
    })
  }

  // Ignore a response if the operator left this wiki while the graph was exporting.
  async function open() {
    try {
      var html = await StudioApi.graphHtml(wikiId)
      if (!viewer.isConnected) return
      graphBlob = URL.createObjectURL(new Blob([html], { type: "text/html" }))
      showFrame(html)
      var download = el("a", "Download offline HTML", viewer)
      download.href = graphBlob
      download.download = wikiId + "-graph.html"
    } catch (error) {
      if (!viewer.isConnected) return
      if (error.code === "graph_limit" || error.code === "result_limit") {
        try {
          await background(false)
          return
        } catch (exportError) {
          error = exportError
        }
      }
      if (!viewer.isConnected) return
      status.textContent = error.message
      button(viewer, "Retry graph", function() { return navigate("Graph", false) })
    }
  }
  open()
  StudioApi.background(wikiPath("graph/stats")).then(function(stats) {
    if (viewer.isConnected) viewer.insertBefore(el("p", stats.freshness), status)
  }).catch(function(error) {
    if (viewer.isConnected) el("p", "Graph status unavailable · " + error.message, viewer)
  })
}
window.addEventListener("message", safely(async event => {
  const frame = document.querySelector("#view iframe"), d = event.data;
  if (frame && event.source === frame.contentWindow && event.origin === "null" && d?.type === "mini-a-wiki-graph-ready" && d.version === 1) { frame.dataset.ready = "true"; const status = document.getElementById("graph-ready-status"); if (status) status.hidden = true; return; }
  if (!frame || event.source !== frame.contentWindow || event.origin !== "null" || !d || d.type !== "mini-a-wiki-graph-node" || d.version !== 1 || typeof d.path !== "string" || d.nodeId !== "doc:" + d.path || d.path.length > 512 || /[\\%:\x00-\x1f?#]/.test(d.path) || !/\.md$/i.test(d.path) || d.path.split("/").some(p => !p || p === "." || p === ".." || p.startsWith(".") || /^AGENTS\.md$/i.test(p))) return;
  await navigate("Pages", true, d.path)
}));
function field(parent, name, choices, initial) {
  const label = el("label", name, parent), input = el(choices ? "select" : "input", undefined, label);
  if (choices) choices.forEach(value => { const o = el("option", value, input); o.value = value; });
  if (initial !== undefined) input.value = initial;
  return input;
}
// A saved name follows the same history as other names for the identical Git tree.
function studioGitKey(git) {
  return JSON.stringify([git.repository, git.ref || "HEAD", git.folder || ""])
}

// Both reviews use the same read-only comparison and the importer's own history.
function studioGitUpdates(kind, git, sourceId, signal) {
  if (kind === "skills") return StudioApi.request(wikiPath("skills/gitUpdates"), "POST", { git: git }, { signal: signal })
  return StudioApi.request(wikiPath("git/updates"), "POST", { ...git, sourceId: sourceId }, { signal: signal })
}

// Render changed names as text, including paths supplied by the repository.
function studioGitDetails(parent, report) {
  if (report.ignored) return el("p", "No skill folders found", parent)
  if (report.warning) el("p", report.warning, parent).className = "error"
  if (!report.warning && !report.files.length && !report.skills.length) el("p", "No upstream changes", parent)
  function list(label, items, key) {
    if (!items.length) return
    el("h4", label + " (" + items.length + ")", parent)
    var rows = el("ul", undefined, parent)
    items.forEach(item => el("li", item.status + " · " + item[key], rows))
  }
  list("Changed skills", report.skills, "name")
  list("Changed files", report.files, "path")
}

// Collect all previews before confirmation. Each import retains its own revision checks.
async function studioGitBatch(parent, items, preview, back) {
  var wiki = currentWiki
  var session = StudioApi.mcpSession
  parent.replaceChildren()
  var panel = el("section", undefined, parent)
  var active = () => panel.isConnected && wiki === currentWiki && session === StudioApi.mcpSession
  var plans = []
  el("h3", "Review Git updates", panel)
  var status = el("p", "", panel)
  status.setAttribute("role", "status")
  button(panel, "Back to imports", back, "back")
  for (var item of items) {
    if (!active()) return
    status.textContent = "Preparing " + item.entry.name + "…"
    var card = el("section", undefined, panel)
    el("h4", item.entry.name + " · " + item.report.commit.slice(0, 12), card)
    studioGitDetails(disclosure(card, "Upstream changes"), item.report)
    var include = check(card, "Re-import " + item.entry.name)
    var detail = el("div", undefined, card)
    var note = el("p", "", card)
    try {
      var prepare = await preview(detail, item)
      if (!active()) return
      include.checked = true
      plans.push({ name: item.entry.name, include: include, prepare: prepare, note: note, detail: detail })
    } catch (error) {
      include.disabled = true
      note.textContent = error.message || String(error)
      note.className = "error"
    }
  }
  if (!active()) return
  status.textContent = plans.length + " of " + items.length + " selections available for review"
  if (!plans.length) return
  var submit = button(panel, "Re-import reviewed selections", async function() {
    if (!active() || submit.disabled) return
    submit.disabled = true
    try {
      var ready = []
      for (var plan of plans) {
        if (!plan.include.checked || plan.include.disabled) continue
        try {
          var apply = plan.prepare()
          if (apply) ready.push({ plan: plan, apply: apply })
        } catch (error) {
          plan.note.textContent = error.message || String(error)
          plan.note.className = "error"
          throw error
        }
      }
      if (!ready.length) throw new Error("Choose changes to re-import.")
      if (!await askConfirmation("Re-import into " + wiki.name + "?\n" + ready.map(item => item.plan.name).join("\n"))) return
      panel.inert = true
      var completed = 0
      for (var request of ready) {
        if (!active()) return
        var target = request.plan
        status.textContent = "Importing " + target.name + "…"
        try {
          var outcome = await request.apply()
          target.note.className = ""
          target.note.textContent = outcome || "Imported"
          target.include.disabled = true
          target.detail.inert = true
          completed++
        } catch (error) {
          target.note.className = "error"
          target.note.textContent = error.message || String(error)
        }
      }
      status.textContent = completed + " of " + ready.length + " imports completed"
    } finally {
      panel.inert = false
      submit.disabled = plans.every(plan => plan.include.disabled)
    }
  })
}

// Check one selection at a time so progress, cancellation and individual failures stay visible.
function studioGitOverview(parent, kind, review, reviewBatch, filter) {
  var wiki = currentWiki
  var session = StudioApi.mcpSession
  var panel = el("div", undefined, parent)
  var controls = row(panel)
  var status = el("p", "", panel)
  status.setAttribute("role", "status")
  var results = el("div", undefined, panel)
  var controller
  function active() {
    return panel.isConnected && wiki === currentWiki && session === StudioApi.mcpSession
  }
  var choices = []
  var scan = button(controls, "Check all for updates", async function() {
    scan.disabled = true
    choices = []
    batch.hidden = true
    cancel.hidden = false
    controller = new AbortController()
    var signal = controller.signal
    results.replaceChildren()
    status.textContent = "Reading saved selections…"
    try {
      var saved = await StudioApi.request(wikiPath("git/selections"), "GET", undefined, { signal: signal })
      if (!active()) return
      if (!saved.items.length) {
        status.textContent = "No saved Git selections for this wiki."
        return
      }
      var sources = kind === "content" ? await allItems(wikiPath("sources")) : []
      var checked = new Map()
      var changed = 0
      var failed = 0
      var ignored = 0
      var index = 0
      for (let entry of saved.items) {
        if (!active() || signal.aborted) return
        status.textContent = "Checking " + (++index) + " of " + saved.items.length + " · " + entry.name
        var key = studioGitKey(entry)
        var matches = sources.filter(source => source.git && studioGitKey(source.git) === key)
        var git = { repository: entry.repository, ref: entry.ref, folder: entry.folder }
        if (kind === "skills") {
          git.destination = entry.destination || "skills"
          git.preserveHierarchy = entry.preserveHierarchy === true
        }
        if (filter?.checked) git.ignoreNonSkills = true
        if (!checked.has(key)) checked.set(key, studioGitUpdates(kind, git, matches.length === 1 ? matches[0].id : undefined, signal))
        try {
          let report = await checked.get(key)
          if (!active() || signal.aborted) return
          if (report.ignored) {
            ignored++
            continue
          }
          var hasChanges = report.files.length || report.skills.length
          var state = !report.previous ? "First import" : hasChanges ? "Changed" : "Up to date"
          if (report.previous && hasChanges) changed++
          var counts = studioCount(report.files.length, "file")
          if (kind === "skills") counts += " · " + studioCount(report.skills.length, "skill")
          var group = el("div", undefined, results)
          if (reviewBatch && wiki.access === "rw" && report.previous && hasChanges && !report.warning) {
            var control = check(group, "Select " + entry.name)
            var destination = matches.length > 1 ? field(group, "Destination for " + entry.name, matches.map(source => source.id)) : null
            choices.push({ entry: entry, git: { ...git, commit: report.commit }, report: report, matches: matches, destination: destination, control: control })
            control.onchange = refreshBatch
            batch.hidden = false
          }
          var item = disclosure(group, entry.name + " · " + state + " · " + counts + (report.warning ? " · Warning" : ""))
          el("p", entry.repository + " · " + entry.ref + " · " + (entry.folder || "Repository root") + " · " + report.commit.slice(0, 12), item)
          if (kind === "skills") el("p", "Wiki destination · " + git.destination +
            (git.preserveHierarchy ? " · Preserve source hierarchy" : " · Flatten hierarchy"), item)
          // Build long change lists only when the user expands a saved selection.
          let details = el("div", undefined, item)
          item.querySelector(".disclosure-toggle").addEventListener("click", function() {
            studioGitDetails(details, report)
          }, { once: true })
          // Preserve source identity and exclusions when the same selection has several destinations.
          for (let source of matches.length ? matches : [null]) {
            var label = "Review " + entry.name + (matches.length > 1 ? " → " + source.id : "")
            button(item, label, function() {
              if (active()) return review({ entry: entry, report: report }, source)
            })
          }
        } catch (error) {
          if (!active() || signal.aborted) return
          failed++
          el("p", entry.name + " · Check failed · " + error.message, results).className = "error"
        }
      }
      status.textContent = saved.items.length + " checked · " + changed + " changed · " + failed + " failed" +
        (ignored ? " · " + ignored + " ignored" : "")
    } catch (error) {
      if (active() && !signal.aborted) status.textContent = error.message || String(error)
    } finally {
      if (signal.aborted && active()) status.textContent = "Check stopped · " + results.childElementCount + " checked"
      scan.disabled = false
      cancel.hidden = true
      refreshBatch()
    }
  })
  var cancel = button(controls, "Stop checking", () => controller.abort())
  cancel.hidden = true
  var batch = row(panel)
  batch.hidden = true
  button(batch, "Select all changed", function() {
    choices.forEach(item => { item.control.checked = true })
    refreshBatch()
  })
  var selected = button(batch, "Review selected changes", async function() {
    if (!active() || selected.disabled) return
    var unique = new Map()
    var picked = []
    for (var item of choices) {
      if (!item.control.checked) continue
      var source = item.destination ? item.matches.find(source => source.id === item.destination.value) : item.matches[0]
      var key = source ? source.id : studioGitKey(item.git)
      var prior = unique.get(key)
      if (prior) {
        if (kind === "skills" && (prior.git.destination !== item.git.destination || prior.git.preserveHierarchy !== item.git.preserveHierarchy)) {
          throw new Error("Choose one destination for the same Git source. Select either " + prior.entry.name + " or " + item.entry.name + ".")
        }
        continue
      }
      unique.set(key, item)
      picked.push({ entry: item.entry, git: item.git, report: item.report, source: source })
    }
    if (picked.length) await reviewBatch(picked)
  })
  function refreshBatch() {
    selected.disabled = scan.disabled || !choices.some(item => item.control.checked)
  }
  return function() {
    controller?.abort()
    choices = []
    batch.hidden = true
    results.replaceChildren()
    status.textContent = ""
  }
}

// Share editable Git fields and on-demand repository browsing across both import forms.
function studioGitPicker(parent, kind, options) {
  var previous = options.previous
  var reviewed = options.reviewed
  var box = el("div", undefined, parent)
  var wikiId = currentWiki.id
  var session = StudioApi.mcpSession
  var endpoint = wikiPath("git/")
  var saved = field(box, "Saved selections", ["Choose a saved selection"])
  var entries = []
  var filter = kind === "skills" ? check(box, "Ignore non-skill folders") : null
  var clearOverview = studioGitOverview(box, kind, options.reviewContent || function(result) {
    selectReviewed(result)
    status.scrollIntoView({ block: "nearest" })
  }, options.reviewBatch, filter)
  if (filter) filter.onchange = function() {
    clearOverview()
    folderList.replaceChildren()
    invalidate()
  }
  var repository = field(box, "Repository", studioSession.adapters.repositories, previous?.repository)
  repository.setAttribute("aria-label", "Repository")
  var ref = field(box, "Branch, tag or commit", null, previous?.ref || "HEAD")
  var refList = el("div", undefined, box)
  var folder = field(box, "Repository folder (blank for root)", null, previous?.folder || "")
  var folderList = el("div", undefined, box)
  var status = el("p", "", box)
  status.setAttribute("role", "status")
  var commit = reviewed?.report.commit
  var generation = 0

  var changes = el("div", undefined, box)
  function current() {
    return box.isConnected && currentWiki?.id === wikiId && StudioApi.mcpSession === session
  }

  // Store the moving ref, source folder and optional skill layout, never a pinned commit.
  function selection() {
    return { repository: repository.value, ref: ref.value.trim() || "HEAD", folder: folder.value, ...layout?.read() }
  }
  // Keep the original entry selected while the repository fields are being edited.
  function selectedEntry() {
    return saved.value === "" ? null : entries.find(item => item.name === saved.value)
  }
  function populate(items, title) {
    entries = items
    saved.replaceChildren(new Option(items.length ? "Choose a saved selection" : "No saved selections", ""))
    items.forEach(entry => saved.add(new Option(entry.name, entry.name)))
    saved.value = title || ""
    manage.hidden = !selectedEntry() || currentWiki.access !== "rw"
  }
  var savedReady = StudioApi.request(endpoint + "selections").then(function(result) {
    if (!current()) return
    populate(result.items)
    if (reviewed && generation === 0) selectReviewed(reviewed)
  }).catch(function(error) {
    if (current()) status.textContent = error.message || String(error)
  })
  saved.onchange = function() {
    var entry = selectedEntry()
    manage.hidden = !entry || currentWiki.access !== "rw"
    if (!entry) return
    refList.replaceChildren()
    resetTree()
    repository.value = entry.repository
    ref.value = entry.ref
    folder.value = entry.folder
    layout?.load(entry)
  }
  function invalidate() {
    changes.replaceChildren()
    generation++
    status.textContent = ""
  }
  folder.oninput = invalidate

  // Discard inventories that belong to a previous repository or ref.
  function resetTree() {
    invalidate()
    folderList.replaceChildren()
    folder.value = ""
    commit = undefined
    status.textContent = ""
  }
  repository.onchange = function() {
    refList.replaceChildren()
    ref.value = "HEAD"
    resetTree()
  }
  ref.oninput = resetTree

  // Browsing is optional when the caller already knows the exact ref and path.
  function browse(mode, list, target, label) {
    var control = button(box, label, async function() {
      var version = ++generation
      var payload = { repository: repository.value, ref: ref.value.trim() || "HEAD" }
      if (filter?.checked && mode === "folders") payload.ignoreNonSkills = true
      var isLatest = () => current() && generation === version
      status.textContent = "Reading repository…"
      control.disabled = true
      try {
        var result = await StudioApi.request(endpoint + mode, "POST", payload)
        if (!isLatest()) return
        list.replaceChildren()
        var items = mode === "refs" ? ["HEAD"].concat(result.refs) : [""].concat(result.folders)
        var choices = field(list, mode === "refs" ? "Available branches and tags" : "Available folders", items)
        if (mode === "folders") {
          choices.options[0].textContent = "Repository root"
          commit = result.commit
        }
        choices.value = target.value
        choices.onchange = function() {
          target.value = choices.value
          if (mode === "refs") resetTree()
          else invalidate()
          target.dispatchEvent(new Event("change", { bubbles: true }))
        }
        status.textContent = mode === "refs" ? studioCount(result.refs.length, "branch or tag", "branches and tags") :
          "Commit " + result.commit.slice(0, 12) + " · " + studioCount(result.folders.length, "folder")
      } catch (error) {
        if (isLatest()) status.textContent = error.message || String(error)
      } finally {
        control.disabled = false
      }
    })
    box.insertBefore(control, list)
  }
  browse("refs", refList, ref, "Browse branches and tags")
  browse("folders", folderList, folder, "Browse folders")
  var layout = options.layoutFields?.(box)
  var saveBox = disclosure(box, "Save named selection")
  var name = field(saveBox, "Selection name")
  saveBox.hidden = currentWiki.access !== "rw"

  // Apply one named-selection change and refresh the list returned by the shared store.
  async function persist(method, payload, title, notice) {
    box.inert = true
    try {
      await savedReady
      if (!current()) return
      var result = await StudioApi.request(endpoint + "selections", method, payload)
      if (!current()) return
      clearOverview()
      populate(result.items, title)
      status.textContent = notice
    } catch (error) {
      if (current()) status.textContent = error.message || String(error)
    } finally {
      box.inert = false
    }
  }
  button(saveBox, "Save selection", function() {
    var title = name.value.trim()
    return persist("POST", { name: title, selection: selection() }, title, "Selection saved")
  })

  var manage = disclosure(box, "Manage saved selection")
  manage.hidden = true
  el("p", layout ? "Save the source, wiki destination and skill layout above for future batch updates." :
    "Edit the repository, branch or tag, and folder above, then save your changes.", manage)
  button(manage, "Save selection changes", function() {
    var entry = selectedEntry()
    return persist("PUT", { expected: entry, name: entry.name, selection: { ...entry, ...selection() } }, entry.name, "Selection updated")
  })
  button(manage, "Rename selection", async function() {
    var entry = selectedEntry()
    var title = await askText("New name for “" + entry.name + "”", entry.name)
    if (title === null || !current() || selectedEntry() !== entry) return
    title = title.trim()
    return persist("PUT", { expected: entry, name: title, selection: entry }, title, "Selection renamed")
  })
  button(manage, "Delete selection", async function() {
    var entry = selectedEntry()
    if (!await askConfirmation("Delete saved selection “" + entry.name + "” from this wiki? Imported pages and import history are kept.")) return
    if (!current() || selectedEntry() !== entry) return
    await persist("DELETE", { expected: entry, confirmation: entry.name }, "", "Selection deleted")
    if (current()) saved.focus()
  })

  // Populate the draft from the checked tree even if a different tab has since renamed it.
  function selectReviewed(result) {
    var entry = result.entry
    var exact = entries.find(item => item.name === entry.name && studioGitKey(item) === studioGitKey(entry))
    saved.value = exact ? exact.name : ""
    manage.hidden = !exact || currentWiki.access !== "rw"
    refList.replaceChildren()
    resetTree()
    repository.value = entry.repository
    ref.value = entry.ref
    folder.value = entry.folder
    layout?.load(entry)
    displayReport(result.report)
  }

  function displayReport(report) {
    commit = report.commit
    box.dispatchEvent(new Event("change", { bubbles: true }))
    status.textContent = (report.previous ? "Since " + report.previous.slice(0, 12) : "First import · no recorded baseline") +
      " · current " + commit.slice(0, 12)
    studioGitDetails(changes, report)
  }

  // Pin the reviewed commit for the next preview or staging request.
  var checkUpdates = button(box, "Check for updates", async function() {
    var version = ++generation
    changes.replaceChildren()
    status.textContent = "Checking for updates…"
    checkUpdates.disabled = true
    try {
      var report = await studioGitUpdates(kind, { ...selection(), ignoreNonSkills: filter?.checked }, options.sourceId)
      if (current() && version === generation) displayReport(report)
    } catch (error) {
      if (current() && version === generation) status.textContent = error.message || String(error)
    } finally {
      checkUpdates.disabled = false
    }
  })
  box.append(status, changes)
  if (options.checkOnOpen) checkUpdates.click()
  function readSelection() {
    if (checkUpdates.disabled) throw new Error("Wait for the update review to finish.")
    return { ...selection(), commit: commit, ignoreNonSkills: filter?.checked }
  }
  readSelection.saved = selectedEntry
  return readSelection
}

// Keep technical tuning hidden until explicitly requested.
function advancedOptions(parent) {
  return disclosure(parent, "Advanced options")
}

// Load explicit workflow defaults and keep all tuning actions inside the disclosure.
async function workflowTuning(parent, workflow, labels, wikiId) {
  var box = parent.classList.contains("studio-disclosure") ? parent : advancedOptions(parent)
  var request = function(method, body) {
    return wikiId ? StudioApi.request("wikis/" + encodeURIComponent(wikiId) + "/settings/" + workflow, method, body) : StudioApi.wiki("settings/" + workflow, method, body)
  }
  var settings = await request("GET")
  var inputs = {}
  // Display inherited file limits separately from the optional override.
  function inputValue(data, key) {
    if (key === "maxfilesize" && (data === settings.defaults || settings.maxfilesizeInherited === true && data === settings.effective)) return ""
    return data[key] === undefined ? "" : String(data[key])
  }

  Object.keys(labels).forEach(function(key) {
    var value = settings.effective[key]
    var input = key === "contextguard" ? check(box, labels[key]) : field(box, labels[key])
    if (key === "contextguard") input.checked = value === true
    else {
      input.type = "number"
      input.value = inputValue(settings.effective, key)
    }
    if (input.type === "number") {
      input.min = key === "wikiingestbudget" ? "-1" : ["wikiingestmaxcalls", "wikimaxprompttokens"].includes(key) ? "0" : "1"
      input.step = "1"
      if (key === "maxfiles") input.max = "2000"
      if (key === "maxfilesize" && settings.limits) {
        input.max = String(settings.limits.maxfilesize)
        input.placeholder = "Automatic"
        if (settings.limits.ordinaryBytes !== undefined) {
          var hint = el("span", "Automatic allows " + bytes(settings.limits.ordinaryBytes) + " per ordinary file and " + bytes(settings.limits.officeBytes) + " per Office file.", input.parentElement)
          hint.className = "muted"
        }
      }
      if (key === "dreammaxsteps") input.max = "100"
      if (key === "limit") input.max = "200"
    }
    inputs[key] = input
  })
  function values() {
    var out = {}
    Object.keys(inputs).forEach(function(key) {
      var input = inputs[key]
      if (key === "contextguard") out[key] = input.checked
      else if (input.value.trim() !== "") {
        if (!Number.isFinite(Number(input.value)) || !Number.isInteger(Number(input.value)) || Number(input.value) < Number(input.min) || input.max && Number(input.value) > Number(input.max)) {
          box.open = true
          input.focus()
          throw new Error("Enter a whole number for " + labels[key] + " (minimum " + input.min + (input.max ? ", maximum " + input.max : "") + ")")
        }
        out[key] = Number(input.value)
      } else if (key === "maxfilesize" && inputValue(settings.effective, key) !== "") out[key] = null
    })
    return out
  }
  var toggle = box.querySelector(".disclosure-toggle")
  function customized() {
    var changed = Object.keys(inputs).some(function(key) {
      var input = inputs[key]
      return key === "contextguard" ? input.checked !== settings.effective[key] : input.value !== inputValue(settings.effective, key)
    })
    toggle.textContent = "Advanced options" + (changed ? " · Customized" : "")
  }
  box.addEventListener("input", customized)
  function apply(data) {
    Object.keys(inputs).forEach(function(key) {
      if (key === "contextguard") inputs[key].checked = data[key] === true
      else inputs[key].value = inputValue(data, key)
    })
    customized()
  }
  button(box, "Reset to saved defaults", function() { apply(settings.effective) })
  disable(button(box, "Save defaults for this wiki", async function() {
    settings = await request("PUT", values())
    apply(settings.effective)
    message("Defaults saved")
  }), writeReason())
  button(box, "Restore built-in defaults", function() { apply(settings.defaults) })
  return { box: box, values: values }
}

function check(parent, title) { const label = el("label", title, parent), input = el("input", undefined, label); label.className="check-field"; input.type = "checkbox"; label.prepend(input); return input; }
const trackedJobs = new Map()
const liveJobs = new Map()
const jobPolls = new Map()

// Persisted job parameters also identify previews created by earlier Studio versions.
function jobTitle(job) {
  if (job.operation?.startsWith("discovery.")) {
    var verbs = { start: "Discovery", resume: "Resumed discovery", refresh: "Refreshed discovery" }
    return verbs[job.operation.slice(10)] + (job.params?.runId ? " " + job.params.runId : "")
  }
  if (job.operation !== "ingest.run") return human(job.operation)
  var preview = job.params?.dryrun === true
  var verb = job.status === "completed" ? (preview ? "Previewed" : "Imported") : (preview ? "Preview" : "Import")
  return verb + " " + (job.params?.sourceName || job.params?.sourceId || "source")
}

// Turn job counters into bars. Leave out totals that are unknown or too small to be useful.
function jobMeters(job) {
  var p = job.progress
  var meters = []
  function add(label, value, max, budget) {
    if (typeof value === "number" && typeof max === "number" && max > 0) meters.push({ label: label, value: Math.min(value, max), max: max, budget: !!budget })
  }
  if (!p) return meters
  if (p.kind === "discovery") {
    // The stage in progress comes first because the compact status shows a single bar.
    if (p.excerpts) add("Excerpts reviewed", p.excerpts.reviewed, p.excerpts.total)
    if (p.passages) add("Passages examined", p.passages.examined, p.passages.total)
    if (p.eligible > 1) add("Reads completed", p.explored, p.eligible)
    add("Call budget used", p.calls, p.limit, true)
    return meters
  }
  var graph = p.graph && typeof p.graph === "object" ? p.graph : p
  if (typeof graph.candidates === "number" && typeof graph.pending === "number") {
    add("Pages reconciled", graph.processed, graph.processed + graph.pending)
  }
  add("Sections complete", graph.sectionsCompleted, graph.sectionsTotal)
  add("Pages visited", graph.processed, p.total)
  add("Call budget used", graph.calls, graph.effective?.maxCalls, true)
  return meters
}

// Update bars in place. Rebuilding them would restart the animation and lose focus nearby.
function renderJobMeters(host, meters) {
  meters.forEach(function(meter, i) {
    var line = host.children[i]
    if (!line) {
      line = el("div", undefined, host)
      line.className = "job-meter"
      el("span", "", line)
      el("span", "", line).className = "muted"
      el("progress", undefined, line)
    }
    var text = meter.value.toLocaleString() + " of " + meter.max.toLocaleString()
    if (line.children[0].textContent !== meter.label) line.children[0].textContent = meter.label
    if (line.children[1].textContent !== text) line.children[1].textContent = text
    line.children[2].max = meter.max
    line.children[2].value = meter.value
    line.children[2].setAttribute("aria-label", meter.label)
    line.classList.toggle("budget", meter.budget)
  })
  while (host.children.length > meters.length) host.lastElementChild.remove()
}

// Show measured work when a total is known. A budget is a ceiling, so it never stands for completion.
function setJobProgress(bar, job) {
  var meter = jobMeters(job).find(item => !item.budget)
  if (!meter) return bar.removeAttribute("value")
  bar.max = meter.max
  bar.value = meter.value
}

// Views can follow a job and stop when their element leaves the page.
const jobListeners = new Set()
function notifyJob(job) {
  jobListeners.forEach(function(listener) {
    if (!listener.host.isConnected) jobListeners.delete(listener)
    else if (listener.id === job.id) listener.update(job)
  })
}

// Keep one compact status for concurrent jobs. All outcomes remain in Activity.
function renderLiveJobs() {
  var host = document.getElementById("background-jobs")
  var jobs = Array.from(liveJobs.values())
  StudioIndicators.jobs(jobs)
  if (!jobs.length) return host.replaceChildren()
  var job = jobs[jobs.length - 1]
  var line = host.firstElementChild
  if (line?.dataset.job !== job.id) {
    host.replaceChildren()
    line = row(host)
    line.dataset.job = job.id
    line.classList.add("background-job")
    el("span", "", line)
    el("progress", undefined, line).setAttribute("aria-label", "Job progress")
    button(line, "View activity", () => jobDetail(job.id), "jobs")
  }
  var description = jobTitle(job) + " · " + human(job.phase || job.status)
  if (jobs.length > 1) description += " · " + (jobs.length - 1) + " more active"
  if (line.firstElementChild.textContent !== description) line.firstElementChild.textContent = description
  setJobProgress(line.querySelector("progress"), job)
}
function jobCancelButton(parent, id) {
  const cancel = button(parent, "Request cancellation", async () => {
    cancel.disabled = true; cancel.pending = true;
    try {
      const job = await StudioApi.request("jobs/" + id + "/cancel", "POST", {});
      cancel.requested = true;
      message(job.status === "cancelled" ? "Job cancelled before it started." : job.warning || "Cancellation requested. The engine may finish its current writes.");
    } finally { cancel.pending = false; cancel.disabled = !!cancel.requested; }
  }, "stop");
  return cancel;
}
async function queue(suffix, body) {
  const wikiId = currentWiki.id
  return trackJob(await StudioApi.wiki(suffix, "POST", body), wikiId)
}

// Follow a submitted job, or one found after reloading the page.
function trackJob(job, wikiId) {
  liveJobs.set(job.id, job)
  renderLiveJobs()
  // Automatic refreshes have their own progress UI; do not toggle the page banner.
  // The job runs server-side regardless of this poll, so transient network
  // failures only pause status updates (bounded at ~10 minutes of failures).
  let networkFailures=0;
  async function poll(){
    try {
      const latest = await StudioApi.request("jobs/" + job.id, "GET", undefined, { silent: true })
      networkFailures = 0
      trackedJobs.set(job.id, latest)
      notifyJob(latest)
      if (terminalStates.includes(latest.status)) {
        liveJobs.delete(job.id)
        renderLiveJobs()
        if (currentWiki?.id === wikiId && latest.status !== "completed") {
          message(jobTitle(latest) + " · " + human(latest.status) + ". See Activity for details.", true)
        }
        return latest
      }
      liveJobs.set(job.id, latest)
      renderLiveJobs()
    } catch (error) {
      if (!isTransientNetworkError(error) || ++networkFailures > 120) {
        liveJobs.delete(job.id)
        renderLiveJobs()
        message(error.message, true)
        return { status: "unavailable" }
      }
      liveJobs.set(job.id, { ...job, phase: "Reconnecting" })
      renderLiveJobs()
      return new Promise(resolve => setTimeout(() => resolve(poll()), Math.min(5000, 1500 * networkFailures)))
    }
    return new Promise(resolve=>setTimeout(()=>resolve(poll()),1500));
  }
  job.finished = poll()
  jobPolls.set(job.id, job.finished)
  job.finished.finally(() => jobPolls.delete(job.id))
  job.wikiId = wikiId
  return job
}
window.studioToolsView = async function(name, content) {
  if (name === "Graph") {
    return graphView(content)
  }
  if (name === "Jobs") return jobsView(content);
  if (name === "Sources") return sourcesView(content);
  if (name === "Absorb") return absorbView(content);
  if (name === "Dreams") return dreamsView(content);
};
async function jobsView(content) {
  const wikiId=currentWiki.id;
  const jobs=await allItems("jobs?wikiId="+encodeURIComponent(wikiId));
  const toolbar=row(content), filter=field(toolbar,"Status",["All",...new Set(jobs.map(j=>j.status))]), search=field(toolbar,"Find operation");
  button(toolbar,"Refresh",()=>navigate("Activity"));
  const selection=new Set(), tableHost=el("div",undefined,content);
  async function remove(ids){
    const selected=jobs.filter(j=>ids.includes(j.id)),eligible=selected.filter(j=>j.deletion?.allowed),blocked=selected.filter(j=>!j.deletion?.allowed);
    if(!eligible.length){message("No selected jobs can be deleted. Resolve recovery or wait for active jobs.",true);return;}
    const explanation=blocked.map(j=>human(j.operation)+": "+j.deletion.reason).join("\n");
    if(!(await askConfirmation("Delete history for "+eligible.length+" jobs in "+currentWiki.name+"? Logs and results will be removed permanently. Wiki pages, sources, snapshots and saved plans remain."+(blocked.length?"\nExcluded "+blocked.length+" jobs:\n"+explanation:""))))return;
    await StudioApi.request("jobs","DELETE",{wikiId,ids:eligible.map(j=>j.id),confirmation:"delete-history"});await navigate("Activity");
  }
  var cleanup = false
  var manage = button(toolbar, "Manage history", function() {
    cleanup = !cleanup
    selection.clear()
    manage.setAttribute("aria-pressed", String(cleanup))
    clear.hidden = !cleanup
    draw()
  })
  var clear = button(toolbar, "Clear eligible history", () => remove(jobs.map(j => j.id)), "trash")
  clear.hidden = true
  manage.disabled = !jobs.length
  function draw(){
    tableHost.replaceChildren()
    var matching = jobs.filter(j => (filter.value === "All" || j.status === filter.value)
      && jobTitle(j).toLowerCase().includes(search.value.toLowerCase()))
    if (!matching.length) {
      el("p", jobs.length ? "No matching jobs." : "No activity yet.", tableHost)
      return
    }
    var removeSelected
    if (cleanup) {
      removeSelected = button(tableHost, "Delete selected", () => remove([...selection]), "trash")
      removeSelected.disabled = !selection.size
    }
    var body = dataTable(tableHost, [...(cleanup ? ["Select"] : []), "Operation", "Status", "Started", "Duration", "Outcome", "Actions"])
    body.parentElement.classList.add("activity-table")
    for (const j of matching) {
      var line = el("tr", undefined, body)
      if (cleanup) {
        const box = check(el("td", undefined, line), "Select " + jobTitle(j))
        box.disabled = !j.deletion?.allowed
        box.title = j.deletion?.reason || ""
        box.checked = selection.has(j.id)
        box.onchange = function() {
          if (box.checked) selection.add(j.id)
          else selection.delete(j.id)
          removeSelected.disabled = !selection.size
        }
      }
      el("td", jobTitle(j), line)
      var status = el("span", human(j.status), el("td", undefined, line))
      status.className = "badge"
      status.dataset.state = j.status
      el("td", date(j.createdAt), line).className = "job-time"
      el("td", j.completedAt ? Math.max(0, Math.round((Date.parse(j.completedAt) - Date.parse(j.createdAt)) / 1000)) + " s" : "—", line).className = "job-time"
      el("td", j.warning || (j.progress?.kind === "discovery" ? studioCount(j.progress.observations, "observation") : j.changedPageCount !== undefined ? j.changedPageCount + " pages changed" : "—"), line)
      var actions = el("td", undefined, line)
      button(actions, "Details", () => jobDetail(j.id), "info")
      if (cleanup) disable(button(actions, "Delete history", () => remove([j.id]), "trash"), j.deletion?.allowed ? "" : j.deletion?.reason || "Unavailable")
    }
  }
  filter.onchange=draw;search.oninput=draw;draw();
  const counts={};jobs.forEach(j=>counts[j.status]=(counts[j.status]||0)+1);if (Object.keys(counts).length > 1) metricChart(content, "Outcomes in retained job history", counts)
  else if (jobs.length) el("p", jobs.length + " " + jobs[0].status, content).className = "muted"
}
async function jobDetail(id) {
  const previous=document.activeElement, dialog=el("dialog",undefined,document.body);dialog.className="job-dialog";
  el("h3","Activity details",dialog);button(dialog,"Close",()=>dialog.close(),"cross");
  const summary=el("div",undefined,dialog),log=el("disclosure",undefined,dialog);el("disclosure-toggle","Processing log",log);const events=el("pre","",log);
  const controls=row(dialog),cancel=jobCancelButton(controls,id);
  // Keep the dialog and its animated progress indicator mounted across polls.
  const title=el("h4","",summary), state=el("p","",summary);
  const warning=el("p","",summary);warning.className="error";warning.hidden=true;
  const changed=el("p","",summary);changed.hidden=true;
  const progress=el("progress",undefined,summary);progress.setAttribute("aria-label","Job in progress");
  progress.className = "job-progress"
  const meters = el("div", undefined, summary)
  meters.className = "job-meters"
  const phase=el("p","",summary), graphProgress=el("p","",summary), details=el("disclosure",undefined,summary);
  graphProgress.hidden=true;
  el("disclosure-toggle","Technical details",details);
  const detailBody=el("div",undefined,details);
  let cursor=0, detailValue, networkFailures=0;
  const updateText=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
  dialog.addEventListener("close",()=>{dialog.remove();previous?.focus();destroyDetachedCharts();},{once:true});dialog.showModal();
  async function refresh(){
    if(!dialog.isConnected)return;
    try {
      const job=await StudioApi.request("jobs/"+id,"GET",undefined,{silent:true});networkFailures=0;if(!dialog.isConnected)return;
      updateText(title,jobTitle(job));updateText(state,human(job.status)+" · "+date(job.createdAt));
      warning.hidden=!job.warning;updateText(warning,job.warning||"");
      changed.hidden=job.changedPageCount===undefined;updateText(changed,job.changedPageCount===undefined?"":job.changedPageCount+" pages changed");
      const finished=terminalStates.includes(job.status);cancel.disabled=!!(finished||job.cancelRequested||cancel.pending||cancel.requested);
      cancel.hidden = finished
      const bars = jobMeters(job)
      renderJobMeters(meters, bars)
      progress.hidden = finished || bars.some(meter => !meter.budget)
      phase.hidden = finished
      updateText(phase,human(job.phase)+". Updates automatically.");
      const gp=job.progress;graphProgress.hidden=!gp;
      if (gp) updateText(graphProgress, gp.kind === "discovery" ? studioCount(gp.observations, "observation") + " saved" +
        (gp.failures ? " · " + studioCount(gp.failures, "failed read") : "") : graphBuildProgressText(gp))
      const nextDetails=JSON.stringify(job);
      if(nextDetails!==detailValue){detailValue=nextDetails;detailBody.replaceChildren();jsonView(job,detailBody);}
      let received;
      do {received=0;for(const frame of (await StudioApi.events(id,cursor,{silent:true})).split("\n\n")){const line=frame.split("\n").find(l=>l.startsWith("data: "));if(!line)continue;const event=JSON.parse(line.slice(6));if(event.seq<=cursor)continue;cursor=event.seq;received++;events.textContent=(events.textContent+date(event.time)+" · "+event.message+"\n").slice(-100000);}}while(received===200&&dialog.isConnected);
      if(finished){
        outcome(summary, job.result)
        var reuse = job.result
        if (reuse?.family || reuse?.familyHits !== undefined || reuse?.familyDraft || reuse?.familyDelta) {
          el("h4", "Knowledge reuse", summary)
          jsonView({ pages: reuse.familyHits, sections: reuse.familySectionHits, extraction: reuse.family,
            review: reuse.familyDraft, delta: reuse.familyDelta }, summary)
        }
        if(job.backupId)button(summary,"View recovery snapshots",async()=>{dialog.close();if(currentWiki.id!==job.wikiId)await openWiki(await StudioApi.request("wikis/"+job.wikiId));await navigate("Maintenance", true, undefined, "Backups");},"snapshot");
        if (job.operation.startsWith("discovery.") && job.params?.runId && job.progress) button(summary, "Open run", async function() {
          if (!(await mayLeave())) return
          dirty = false
          dialog.close()
          if (currentWiki?.id !== job.wikiId) await openWiki(await StudioApi.request("wikis/" + job.wikiId))
          await navigate("Discovery", true, undefined, "run/" + job.params.runId)
        }, "graph")
        // Decisions left by an ontology refresh belong to the wiki-wide Ontology view
        if (job.operation === "dream.ontology" && job.result?.ok) button(summary, "Review in Ontology", async function() {
          if (!(await mayLeave())) return
          dirty = false
          dialog.close()
          if (currentWiki.id !== job.wikiId) await openWiki(await StudioApi.request("wikis/" + job.wikiId))
          await navigate("Ontology", true, undefined, "@wiki")
        }, "ontology")
        const changes=await StudioApi.request("wikis/"+encodeURIComponent(job.wikiId)+"/changes?jobId="+id);
        if(!dialog.isConnected)return;
        for(const change of changes.changes||[]){const r=row(summary);el("span",(job.result?.written?.includes(change.path) ? "Imported page" : job.operation === "ingest.run" ? "Other wiki change" : human(change.kind || change.type || change.action))+" · "+change.path,r);if(change.path&&!/delete|removed/i.test(change.kind||change.type||change.action||""))button(r,"Open page",async()=>{if(!(await mayLeave()))return;dirty=false;dialog.close();if(currentWiki.id!==job.wikiId)await openWiki(await StudioApi.request("wikis/"+job.wikiId));await navigate("Pages",true,change.path);});}
        technical(changes,summary,"Before and after changes");
        if(["partial","interrupted","recovery-required"].includes(job.status)&&!job.recoveryReviewedAt){el("p","Resolve engine recovery or restore a snapshot before marking this job reviewed. This action does not undo changes or remove journals.",summary);button(summary,"Mark recovery reviewed",async()=>{if(!(await askConfirmation("Have you resolved and checked recovery for this job? This acknowledges recovery; it does not repair the wiki.")))return;await StudioApi.request("jobs/"+id+"/review-recovery","POST",{confirmation:id});dialog.close();message("Recovery reviewed. History is eligible for cleanup when no journals remain.");});}
      }else setTimeout(refresh,1500);
    }catch(error){
      if(isTransientNetworkError(error)&&++networkFailures<=120){updateText(phase,"Reconnecting… the job keeps running on the server.");phase.hidden=false;setTimeout(refresh,Math.min(5000,1500*networkFailures));return;}
      el("p",error.message,summary).className="error";
    }
  }
  await refresh();
}
// Review the exact imported page, with no request to its original provider.
async function reviewImportedEvidence(body, source, grant, back) {
  var wiki = currentWiki
  var session = StudioApi.mcpSession
  var token = StudioApi.token
  var version = navigationVersion
  importPanes.delete(wiki.id)
  body.replaceChildren()
  var panel = el("section", undefined, body)
  panel.className = "discovery-panel discovery-review"
  var active = () => panel.isConnected && currentWiki === wiki && version === navigationVersion &&
    session === StudioApi.mcpSession && token === StudioApi.token
  var heading = row(panel)
  withIcon(el("h4", "Review for Discovery · " + source.name, heading), "pages")
  button(heading, "Back to sources", back, "back")
  var status = el("p", "Loading imported pages…", panel)
  status.setAttribute("role", "status")
  var base = { sourceId: source.id, revision: source.revision, id: grant.id }

  // The server resolves the page from the completed job on every submission.
  async function request(params, confirm) {
    var result = await StudioApi.wiki("discovery/import", "POST", { params: params, confirm: confirm })
    if (!result.ok) {
      if (result.error === "revision_conflict") throw new Error("Choose a new run ID for a different review.")
      if (result.error === "document_changed") throw new Error("The page has changed since import. Review a fresh import.")
      throw new Error("Check the selected lines, source grant and page size. " + result.error)
    }
    return result
  }

  var inventory
  try {
    inventory = await request(base, false)
  } catch (error) {
    if (active()) status.textContent = error.message
    return
  }
  if (!active()) return
  if (!inventory.pages.length) {
    status.textContent = "No completed import has a retained page receipt for this revision. Import the source first."
    return
  }
  var pages = field(panel, "Imported page", inventory.pages.map(item => item.page))
  var review = el("div", undefined, panel)
  var sequence = 0

  // Keep the text as plain, numbered lines. No imported HTML or links are executed.
  async function loadPage() {
    var current = ++sequence
    var item = inventory.pages[pages.selectedIndex]
    var params = { ...base, ...item }
    review.replaceChildren()
    status.textContent = "Checking the imported revision…"
    try {
      var doc = await request(params, false)
      if (!active() || current !== sequence) return
      status.textContent = "Choose what to share with public Discovery. The imported page stays unchanged."
      var lines = doc.text.split(/\r?\n/)
      var columns = el("div", undefined, review)
      columns.className = "discovery-columns"
      var original = el("div", undefined, columns)
      withIcon(el("h4", "Imported text", original), "logo")
      var preview = el("pre", lines.map((line, i) => (i + doc.firstLine) + "  " + line).join("\n"), original)
      preview.tabIndex = 0
      preview.className = "discovery-result"
      var meta = el("disclosure", undefined, original)
      el("disclosure-toggle", "Source details", meta)
      el("p", grant.id + " · Revision " + source.revision + " · SHA-256 " + doc.hash, meta)
      var selectionPanel = el("div", undefined, columns)
      withIcon(el("h4", "Documented statements", selectionPanel), "check")
      el("p", doc.choices.length ? "Select up to " + doc.maxRows + " lines supported by the text." :
        "No exact statements found. Propose a tentative relationship from a numbered line.", selectionPanel).className = "muted"
      var choices = doc.choices.map(function(item) {
        return { line: item.line, box: check(selectionPanel, "Line " + item.line + " · " + lines[item.line - doc.firstLine].trim()) }
      })
      var propose = check(selectionPanel, "Add a tentative relationship")
      var note = row(selectionPanel)
      note.classList.add("discovery-note")
      var line = field(note, "Evidence line")
      var subject = field(note, "Subject")
      var predicate = field(note, "Relationship", ["mapsTo", "references", "nextStep", "requires", "type", "onFailure", "outcome"])
      Array.from(predicate.options).forEach(item => item.textContent = item.value.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase())
      var object = field(note, "Object")
      note.hidden = true
      propose.onchange = () => { note.hidden = !propose.checked }
      var controls = row(review)
      var reviewer = field(controls, "Reviewer ID")
      var run = field(controls, "New run ID", null, "import-" + crypto.randomUUID().slice(0, 12))
      reviewer.placeholder = "Your public reviewer ID"
      el("p", "Reviewer IDs are self-reported. " + (doc.publish ? "Discovery can publish documented claims in Markdown." :
        "Markdown publication is off."), review).className = "muted"
      var save = button(row(review), "Approve for Discovery", async function() {
        if (save.disabled || !active()) return
        var selection = { reviewer: reviewer.value.trim(), runId: run.value.trim(), lines: choices.filter(c => c.box.checked).map(c => c.line) }
        if (propose.checked) selection.note = { line: Number(line.value), subject: subject.value.trim(), predicate: predicate.value, object: object.value.trim() }
        var ids = [selection.reviewer, selection.runId]
        if (selection.note) {
          ids.push(selection.note.subject, selection.note.object)
          if (!Number.isInteger(selection.note.line) || !lines[selection.note.line - doc.firstLine]?.trim() ||
              selection.lines.includes(selection.note.line)) throw new Error("Choose a nonempty evidence line outside the selected statements.")
        }
        if (ids.some(id => !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) || /^(constructor|prototype)$/i.test(id))) {
          throw new Error("Use 1–64 letters, digits, underscores or hyphens for IDs, subjects and objects. Start with a letter or digit.")
        }
        var count = selection.lines.length + (selection.note ? 1 : 0)
        if (!count || count > doc.maxRows) {
          throw new Error("Choose between 1 and " + doc.maxRows + " lines, including any tentative relationship.")
        }
        save.disabled = true
        pages.disabled = true
        try {
          if (!await askConfirmation("Approve the selected evidence from " + item.page + " for public Discovery run " + selection.runId + "?")) return
          if (!active()) return
          var receipt = await request({ ...params, selection: selection }, true)
          if (!active()) return
          await navigate("Discovery", true, undefined, "import/" + receipt.source + "/" + receipt.runId)
        } finally {
          save.disabled = false
          pages.disabled = false
        }
      }, "check")
      save.classList.add("primary")
    } catch (error) {
      if (active() && sequence === current) status.textContent = error.message
    }
  }
  pages.onchange = loadPage
  await loadPage()
}

// Start in the click handler so Safari can open the consent window. Keep PKCE in this tab.
async function youtubeGrant(settings, active) {
  var popup = window.open("about:blank", "_blank", "popup,width=550,height=720")
  if (!popup) throw new Error("Allow pop-ups for Wiki Studio and try again.")
  popup.opener = null
  var channel
  var timer
  try {
    var state = crypto.randomUUID()
    var encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    var verifier = encode(crypto.getRandomValues(new Uint8Array(32)))
    var digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
    var params = new URLSearchParams({
      client_id: settings.clientId, redirect_uri: settings.redirect, response_type: "code",
      scope: "https://www.googleapis.com/auth/youtube.force-ssl", access_type: "online",
      state: state, code_challenge_method: "S256", code_challenge: encode(new Uint8Array(digest))
    })

    // Same-origin delivery on a random channel also works when Google isolates its window.
    channel = new BroadcastChannel("studio-youtube-" + state)
    return await new Promise(function(resolve, reject) {
      var deadline = Date.now() + 300000
      channel.onmessage = function(event) {
        if (!active() || !event.data?.code) return reject(new Error("Google sign-in cancelled or denied."))
        resolve({ code: event.data.code, verifier: verifier })
      }
      timer = setInterval(function() {
        if (!active() || Date.now() >= deadline) reject(new Error("Google sign-in expired. Try again."))
      }, 500)
      popup.location.replace("https://accounts.google.com/o/oauth2/v2/auth?" + params)
    })
  } finally {
    clearInterval(timer)
    channel?.close()
    popup.close()
  }
}

// Keep shell arguments, cron syntax and browser credentials separate from the import data.
function studioImportAutomation(parent, source) {
  var panel = disclosure(parent, "Automate this import")
  panel.classList.add("import-automation")
  var wiki = currentWiki.id
  var summary = el("p", "", panel)
  var controls = el("div", undefined, panel)
  var format = field(controls, "Command", ["Preview", "Update", "Daily crontab · 03:00"])
  var consent = check(controls, source ? "Allow pruning missing source-owned pages on every run" :
    "Allow replacing changed skills and their supporting files on every run")
  var separate = check(controls, "Use a separate JSON settings file")
  var output = el("div", undefined, controls)
  var command = el("textarea", undefined, output)
  command.readOnly = true
  command.spellcheck = false
  command.setAttribute("aria-label", "Import command")
  var actions = row(output)
  var status = el("span", "", actions)
  status.setAttribute("role", "status")
  var settings
  var json
  var filename
  var warning = el("p", "", controls)
  var info = el("p", "Run locally with access to this Studio home and wiki. Studio can be closed. Preview refreshes the input without writing wiki pages. Update previews again before applying. Supply any required models or source credentials in the scheduler environment.", controls)
  info.className = "muted"
  var details = el("div", undefined, controls)

  // Select the entire line when the browser denies clipboard access.
  var copy = button(actions, "Copy command", async function() {
    var value = command.value
    try {
      await navigator.clipboard.writeText(value)
      if (value === command.value) status.textContent = "Copied."
    } catch (error) {
      if (value !== command.value) return
      command.focus()
      command.select()
      status.textContent = "Press Command-C or Ctrl-C to copy."
    }
  }, "save")
  actions.prepend(copy)

  // Long selections exceed common crontab line limits. Keep them in a separate JSON file.
  var download = button(actions, "Download settings", function() {
    var link = el("a", undefined, output)
    link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }))
    link.download = filename
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }, "download")

  // Encode UTF-8 once so OpenAF argument parsing preserves quotes, regexes and percent signs.
  function render() {
    status.textContent = ""
    var cron = format.selectedIndex === 2
    var write = format.selectedIndex !== 0
    var prune = settings.options?.prune === true
    consent.parentElement.hidden = !!source && !prune
    output.hidden = prune && !consent.checked
    warning.textContent = output.hidden ? "Confirm recurring pruning or turn it off and preview again." :
      !source && write && !consent.checked ? "The job stops for review if a selected skill changes." : ""
    var operation = source ? "ingest.run" : write ? "skills.importApply" : "skills.importPreview"
    var args = studioSession.importCommand.concat(["operation=" + operation, "wiki=" + wiki])
    if (source) args.push("source=" + source.id)
    if (prune && consent.checked) args.push("prune=true")
    if (!source && write && consent.checked) args.push("replace=true")
    if (write) args.push("wikiaccess=rw", "confirm=true")
    var line = args.map(studioShellQuote).join(" ")
    var bytes = new TextEncoder().encode(json)
    var encoded = bytes.length < 750 ? btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "") : ""
    separate.disabled = !encoded || line.length + encoded.length > 960
    if (separate.disabled) separate.checked = true
    var file = separate.checked
    download.hidden = !file
    if (file) {
      warning.textContent += " Save the downloaded settings as $HOME/" + filename + " on the scheduler host."
      line += ' settingsfile="$HOME/' + filename + '"'
    } else line += " settings=" + encoded
    command.value = output.hidden ? "" : cron ? "0 3 * * * " + line.replace(/%/g, "\\%") : line
  }
  format.onchange = render
  consent.onchange = render
  separate.onchange = render

  // Invalidate stale lines whenever the reviewed options or skill choices change.
  return function(value, note) {
    summary.textContent = note
    controls.hidden = !value
    command.value = ""
    consent.checked = false
    separate.checked = false
    format.selectedIndex = 0
    details.replaceChildren()
    if (!value) return
    settings = value
    technical(value, details, "Review command settings")
    json = JSON.stringify(value)
    filename = "mini-a-" + wiki + "-" + (source?.id || "skills") + "-" + crypto.randomUUID().slice(0, 8) + ".json"
    render()
  }
}

async function sourcesView(content, onStaged) {
  const editable = currentWiki.access === "rw"
  content.replaceChildren()
  el("p", onStaged ? "Prepare a source for Discovery. You’ll choose which files to share next." :
    editable ? "Add content to " + currentWiki.name + ". Review changes before importing them into your wiki." :
      "Browse the sources registered for this read-only wiki.", content)
  var nav = row(content)
  var body = el("div", undefined, content)
  function selectPane(title) {
    nav.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.textContent === title)))
  }
  button(nav, "Source library", () => library())
  if (editable) button(nav, "Add source", () => prepare())
  if (editable && !onStaged) button(nav, "Import from another wiki", async function() {
    selectPane("Import from another wiki")
    body.replaceChildren()
    var pane = el("div", undefined, body)
    await absorbView(pane)
  })
  async function library(){
    selectPane("Source library")
    body.replaceChildren()
    var libraryView = el("div", undefined, body)
    var sources = await allItems(wikiPath("sources"))
    if (libraryView.parentElement !== body) return
    if (editable && !onStaged && studioSession.adapters.repositories?.length) {
      studioGitOverview(libraryView, "content", reviewGit, reviewContentBatch)
    }
    if (!sources.length) {
      el("p", "No sources yet.", libraryView)
      if (editable) button(libraryView, "Add your first source", () => prepare())
      return
    }
    var table = dataTable(libraryView, ["Source", "Revision", "Status", "Actions"])
    for (const source of sources) {
      var item = el("tr", undefined, table)
      el("td", source.name, item)
      el("td", String(source.revision).slice(0, 12), item)
      el("td", human(source.lastStatus || source.status) + (source.adhoc ? " · ad-hoc (not kept)" : ""), item)
      var actions = el("td", undefined, item)
      if (editable) {
        if (!onStaged) button(actions, "Preview and import", () => review(source))
        discoveryAction(actions, source)
        if (studioSession.adapters.repositories?.includes(source.git?.repository)) {
          button(actions, "Check for updates", () => prepare(source, true))
        }
        button(actions, "Update source", () => prepare(source))
      }
      button(actions, "Details", function() {
        body.replaceChildren()
        button(body, "Back to sources", library)
        technical(source, body, "Inventory and revision lineage").open = true
      })
      if (editable) button(actions, "Delete", () => removeSource(source))
    }
  }
  // Reopen the matching library source or propose a new source using the saved name.
  function reviewGit(result, source) {
    return prepare(source, false, result)
  }
  async function prepare(existing, checkOnOpen, reviewed){
    selectPane("Add source")
    body.replaceChildren();el("h4",existing?"Update source: "+existing.name:"1. Choose a source",body);
    var methods = ["Files or ZIP", "Folder", "Webpage", "YouTube captions", "Local directory / checkout", "S3 bucket", "oJob Browse API", "MCP tool call"]
    if (studioSession.adapters.repositories?.length) methods.push("Git repository")
    var method = field(body, "Source method", methods)
    if (studioSession.adapters.repositoryWarning) {
      el("p", "Git repositories are unavailable. " + studioSession.adapters.repositoryWarning, body).className = "error"
    }
    if ((reviewed || existing?.git) && methods.includes("Git repository")) method.value = "Git repository"
    if (existing?.type === "s3") method.value = "S3 bucket"
    if (existing?.type === "s3browse") method.value = "oJob Browse API"
    if (existing?.type === "youtube") method.value = "YouTube captions"
    if (existing?.type === "mcp") method.value = "MCP tool call"

    // Ad-hoc imports go straight to preview and import, and are discarded once imported
    var adhoc = null
    if (!existing && !onStaged) {
      adhoc = check(body, "Ad-hoc import (don't keep this source in the library)")
      el("p", "The files are imported once; after a successful import the source and its staged files are discarded, so it cannot be updated or re-imported later.", body).className = "muted"
    }
    const panel=el("section",undefined,body);
    function draw(){
      panel.replaceChildren();el("h4","2. Prepare "+method.value.toLowerCase(),panel);
      const identity = row(panel), name = field(identity, "Source name", null, existing?.name || "")
      var advancedIdentity = advancedOptions(panel)
      const id = field(advancedIdentity, "Stable source ID", null, existing?.id || "")
      id.readOnly = !!existing
      var exclusions = field(advancedIdentity, "Exclude matching paths", null, JSON.stringify(existing?.excludeRegex || []))
      window.MiniADataEditor.bind(exclusions, { label: "Exclude matching paths", root: "array", validate: validateSourceExclusions })
      el("p",existing?"This creates a new revision of the existing source.":"Use a descriptive name. The source ID identifies future updates.",panel).className="muted";
      let idEdited=!!existing;id.oninput=()=>{idEdited=true;};name.oninput=()=>{if(!idEdited)id.value=name.value.toLowerCase().replace(/[^a-z0-9_-]+/g,"-").replace(/^-|-$/g,"").slice(0,64);};
      const inputRow=row(panel),status=el("p","",panel);status.setAttribute("role","status");let submit;
      // Capture the destination before any asynchronous approval or source lookup.
      var wiki = currentWiki
      var session = StudioApi.mcpSession
      var active = () => inputRow.isConnected && wiki === currentWiki && session === StudioApi.mcpSession
      async function stage(payload, authorize) {
        if (!name.value.trim() || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id.value)) throw new Error("Enter a source name and a valid lower-case source ID.")
        var version = navigationVersion
        var current = () => active() && version === navigationVersion
        var request = { id: id.value, name: name.value.trim(), ...payload, excludeRegex: readSourceExclusions(exclusions) }
        if (adhoc?.checked) request.adhoc = true
        if (authorize) request.google = await authorize(current)
        if (!current()) return
        if (!existing) {
          var known = await allItems(wikiPath("sources"))
          if (!current()) return
          if (known.some(source => source.id === request.id)) throw new Error("That source ID already exists. Choose Update source from the library.")
        }
        var source = await StudioApi.wiki("sources", "POST", request)
        if (current()) await review(source)
      }
      if (method.value === "MCP tool call") {
        var mcpPanel = el("div", undefined, panel)
        renderMcpSource(mcpPanel, existing, name, id, adhoc, review).catch(function(error) {
          if (mcpPanel.isConnected) status.textContent = error.message
        })
        return
      }
      if (method.value === "S3 bucket" || method.value === "oJob Browse API") {
        var direct = method.value === "S3 bucket"
        var previousRemote = existing?.remote
        var saved = previousRemote?.spec?.type === (direct ? "s3" : "s3browse") ? previousRemote : null
        var bucket = direct ? field(inputRow, "Bucket", null, saved?.spec.bucket || "") : null
        var prefix = field(inputRow, "Prefix", null, saved?.spec.prefix || "")
        var endpoint = field(inputRow, direct ? "Endpoint (optional)" : "Browse API URL", null, saved?.spec.endpoint || "")
        endpoint.type = "url"
        if (direct) endpoint.placeholder = "AWS S3 default"
        var mount = direct ? null : field(inputRow, "Browse mount", null, saved?.spec.mount || "/")
        var credentials = advancedOptions(panel)
        var region = direct ? field(credentials, "Region (optional)", null, saved?.spec.region || "") : null
        var accessKey = direct ? field(credentials, "Access key (optional)") : null
        var secret = field(credentials, direct ? "Secret key (optional)" : "Authorization header (optional)")
        secret.type = "password"
        secret.autocomplete = "new-password"
        var reuse = saved?.savedCredentials ? check(credentials, "Reuse saved credentials") : null
        if (reuse) reuse.checked = true
        if (direct) el("p", "Blank keys use the Studio server’s AWS credentials for the AWS endpoint, or anonymous access for a custom S3-compatible endpoint.", credentials).className = "muted"
        var browser = field(inputRow, direct ? "Reader-facing browser URL (optional)" : "Reader-facing browser URL", null, saved?.links?.browser || "")
        browser.type = "url"
        var browserPrefix = field(credentials, "Prefix served by browser", null, saved?.links?.prefix || "")
        var raw = check(credentials, "Offer raw download links")
        raw.checked = saved?.links?.raw === true
        submit = button(inputRow, "Prepare source", function() {
          return stage({ type: direct ? "s3" : "s3browse", remote: {
            bucket: bucket?.value.trim(), prefix: prefix.value.trim(), endpoint: endpoint.value.trim(),
            region: region?.value.trim(), mount: mount?.value.trim(), accesskey: accessKey?.value,
            secret: direct ? secret.value : undefined, authorization: direct ? undefined : secret.value,
            browser: browser.value.trim(), browserPrefix: browserPrefix?.value.trim(), raw: raw.checked, reuseCredentials: reuse?.checked === true
          } })
        }, "download")
      } else if(method.value==="Webpage"){
        const url=field(inputRow,"Webpage URL");url.type="url";url.placeholder="https://example.com/article";
        var format = field(advancedIdentity, "Page format", ["Automatic", "AsciiDoc"])
        submit=button(inputRow,"Download webpage",()=>stage({type:"web",url:url.value.trim(),format:format.value === "AsciiDoc" ? "asciidoc" : undefined}),"download");
      } else if (method.value === "YouTube captions") {
        var video = field(inputRow, "YouTube URL or video ID", null, existing?.origin || "")
        var lang = field(inputRow, "Caption language", null, "en")

        // Optional page file name; an update proposes the file name of the previous revision
        var previous = existing?.type === "youtube" ? Object.keys(existing.files || {}) : []
        var fileName = field(inputRow, "Markdown file name (optional)", null, previous.length === 1 ? previous[0].replace(/\.md$/i, "") : "")
        fileName.placeholder = "youtube-<video id>"
        var named = el("p", "", panel)
        named.className = "muted"
        var showName = function() {
          var slug = markdownSlug(fileName.value)
          if (fileName.value.trim().length > 0 && slug.length === 0) {
            named.textContent = "Use letters or digits in the file name."
          } else {
            named.textContent = "Saved as " + (slug.length > 0 ? slug : "youtube-<video id>") + ".md inside the wiki folder you choose in step 3."
          }
        }
        fileName.oninput = showName
        showName()

        // A separate action keeps public downloads independent of Google consent.
        var settings = studioSession.adapters.youtubeOAuth
        var googleButton
        var cancel
        var cancelled = false

        // Safari needs a fresh click to open the consent popup after the public request.
        function offerGoogle(offer) {
          if (!googleButton) return
          googleButton.classList.toggle("primary", offer)
          submit.classList.toggle("primary", !offer)
          if (offer) {
            status.textContent += " If you can edit this video's captions, try signing in with Google below."
            googleButton.focus()
          }
        }

        // Preserve the draft for a single authorized retry without repeating the public request.
        async function download(useGoogle) {
          if (submit.disabled) return
          var slug = markdownSlug(fileName.value)
          if (fileName.value.trim().length > 0 && slug.length === 0) throw new Error("Use letters or digits in the file name.")
          var payload = { type: "youtube", video: video.value.trim(), lang: lang.value.trim() || "en" }
          if (!payload.video.length) throw new Error("Enter a YouTube URL or video ID.")
          if (!/^[a-zA-Z0-9_-]{1,20}$/.test(payload.lang)) throw new Error("Enter a valid caption language code.")
          if (slug.length > 0) payload.filename = slug + ".md"
          cancelled = false
          var fallback = false
          offerGoogle(false)
          submit.disabled = true
          if (googleButton) googleButton.disabled = true
          status.className = "muted"
          status.textContent = useGoogle ? "Waiting for Google sign-in…" : "Downloading captions…"
          try {
            await stage(payload, useGoogle ? async function(current) {
              cancel.hidden = false
              var grant = await youtubeGrant(settings, () => current() && !cancelled)
              cancel.hidden = true
              status.textContent = "Downloading authorized captions…"
              return grant
            } : undefined)
          } catch (error) {
            if (active()) {
              fallback = !useGoogle && error.details?.youtubeOAuth === true && payload.video === video.value.trim()
              status.className = cancelled ? "muted" : "error"
              status.textContent = cancelled ? "Google sign-in cancelled." : error.message
            }
          } finally {
            submit.disabled = false
            if (googleButton) googleButton.disabled = false
            if (cancel) cancel.hidden = true
            if (fallback) offerGoogle(true)
          }
        }
        submit = button(inputRow, "Download captions", () => download(false), "download")
        if (settings && settings.redirect === location.origin + "/oauth/youtube") {
          var googleRow = row(panel)
          googleButton = button(googleRow, "Sign in with Google and download", () => download(true), "download")
          video.oninput = lang.oninput = function() {
            if (submit.disabled) return
            status.textContent = ""
            offerGoogle(false)
          }
          cancel = button(googleRow, "Cancel sign-in", function() {
            cancelled = true
          })
          cancel.hidden = true
          el("p", "For videos whose captions you can edit. Google requests broad YouTube permissions. Studio only reads video details and captions for this download and does not save tokens.", panel).className = "muted"
        } else {
          el("p", settings ? "Open Studio at " + new URL(settings.redirect).origin + " to sign in with Google." :
            "For videos you manage, configure a private youtube-oauth.json in Studio home or set STUDIO_YOUTUBE_CLIENT_ID and STUDIO_YOUTUBE_CLIENT_SECRET on the server.", panel).className = "muted"
        }
      } else if (method.value === "Git repository") {
        if (reviewed && !existing) {
          name.value = reviewed.entry.name
          name.oninput()
        }
        var selection = studioGitPicker(inputRow, "content", {
          previous: reviewed?.entry || existing?.git, sourceId: existing?.id, checkOnOpen: checkOnOpen,
          reviewContent: reviewGit, reviewed: reviewed, reviewBatch: onStaged ? undefined : reviewContentBatch
        })
        reviewed = undefined
        checkOnOpen = false
        submit = button(inputRow, "Prepare revision", () => stage({ type: "repository", ...selection() }))
      } else if (method.value === "Local directory / checkout") {
        const dirs=studioSession.adapters.directory||[];
        if(!dirs.length){el("p","Configure studiosourcedirs to select a trusted local directory or Git checkout.",inputRow);return;}
        const dir=field(inputRow,"Configured directory",dirs.map(d=>d.id)),kind=field(inputRow,"Kind",["directory","git"]);submit=button(inputRow,"Prepare source",()=>stage({type:kind.value,directoryId:dir.value}));
      } else {
        // Keep the supported formats visible before users select files.
        var file = field(inputRow, method.value === "Folder" ? "Choose folder" : "Choose files or one ZIP")
        file.type = "file"
        file.multiple = true
        if (method.value === "Folder") file.setAttribute("webkitdirectory", "")
        el("p", "Use Markdown, AsciiDoc, plain text, structured data (CSV, JSON, NDJSON, SLON, YAML, XML and more), Word, Excel, PowerPoint, RTF, PDF, PNG or JPEG. Office, RTF and PDF text extraction uses the Tika oPack on the Studio server.", panel).className = "muted"
        var inventory = el("p", "No files selected.", panel)
        file.onchange = function() {
          inventory.textContent = file.files.length + " files · " + bytes([...file.files].reduce((n, f) => n + f.size, 0))
        }

        // Upload each file under its original relative path before staging.
        submit = button(inputRow, "Upload and prepare", async function() {
          if (file.files.length === 0) throw new Error("Select files first")
          if (name.value.trim().length === 0 || id.value.length === 0) throw new Error("Enter a source name and ID before uploading")
          var uploadId = crypto.randomUUID()
          var index = 0
          for (var f of file.files) {
            status.textContent = "Uploading " + (++index) + " / " + file.files.length + " · " + f.name
            await StudioApi.upload(uploadId, f.webkitRelativePath || f.name, f)
          }
          await stage({ type: "upload", uploadId: uploadId })
        }, "upload")
      }
      disable(submit, writeReason())
      if (googleButton) disable(googleButton, writeReason())

      // The YouTube actions share a busy state while consent is pending.
      if (method.value !== "YouTube captions") {
        var action = submit.onclick
        submit.onclick = async function(event) {
          status.className = ""
          submit.disabled = true
          try {
            await action(event)
          } finally {
            if (submit.isConnected) submit.disabled = !!writeReason()
          }
          var notice = document.getElementById("message")
          if (notice.classList.contains("error")) {
            status.textContent = notice.textContent
            status.className = "error"
          }
        }
      }
      if (["Webpage", "YouTube captions"].includes(method.value)) {
        technical({ network: "Public HTTP/HTTPS only, private addresses refused, 5 MiB limit",
          result: "Staged Markdown. Downloading does not import into the wiki." }, panel, "Download details")
      }
    }
    method.onchange=draw;draw();
  }
  // An import never grants permission to use a source for Discovery.
  function discoveryAction(actions, source) {
    if (currentWiki.discoveryManaged && editable) {
      button(actions, "Explore with Discovery", () => onStaged ? onStaged(source) :
        navigate("Discovery", true, undefined, "staged/" + source.id), "graph")
    }
    if (onStaged || source.adhoc) return
    var grants = (currentWiki.discoveryImports || []).filter(g => g.sourceId === source.id)
    grants.forEach(function(grant) {
      var title = "Review for Discovery" + (grants.length > 1 ? " · " + grant.id : "")
      button(actions, title, () => reviewImportedEvidence(body, source, grant, library), "graph")
    })
  }

  // Removes a source from the library; pages already imported stay in the wiki
  async function removeSource(source){
    const confirmed=await askConfirmation("Delete source "+source.name+" ("+source.id+") from the library? Its staged files and revisions are removed permanently. Pages already imported into the wiki stay unchanged.");
    if(!confirmed)return;
    await StudioApi.wiki("sources/"+encodeURIComponent(source.id),"DELETE",{confirmation:source.id});
    message("Deleted source "+source.name);
    await library();
  }
  // Stage each pinned revision using its existing source identity and exclusion rules.
  async function reviewContentBatch(items) {
    var wiki = currentWiki
    var session = StudioApi.mcpSession
    if (!await askConfirmation("Stage " + items.length + " revisions in the source library for preview? Wiki pages are written after batch confirmation.")) return
    if (!body.isConnected || wiki !== currentWiki || session !== StudioApi.mcpSession) return
    await studioGitBatch(body, items, async function(detail, item) {
      var existing = item.source
      var name = existing?.name || item.entry.name
      var id = existing?.id || name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 64)
      if (!id) throw new Error("Use the individual review to choose a source ID.")
      var source = await StudioApi.wiki("sources", "POST", {
        type: "repository", id: id, name: name, ...item.git,
        excludeRegex: existing?.excludeRegex || [], expectedRevision: existing?.revision || null
      })
      if (!detail.isConnected || wiki !== currentWiki || session !== StudioApi.mcpSession) return
      return reviewSource(source, detail, true)
    }, library)
  }

  function review(source) {
    return reviewSource(source, body, false)
  }

  async function reviewSource(source, body, batch) {
    if (onStaged) return onStaged(source)
    const wikiId = currentWiki.id
    body.replaceChildren();el("h4","3. Preview changes · "+source.name,body);
    el("p","Review this source revision before importing. Preview reports engine estimates; application revalidates the current source.",body);
    if (source.adhoc) el("p", "Ad-hoc import: this source is discarded after a successful import and will not appear in the library.", body).className = "muted"

    discoveryAction(row(body), source)
    if (source.git) el("p", source.git.ref + " · " + (source.git.folder || "Repository root") + " · " + source.git.commit.slice(0, 12), body)
    if (source.remote?.example?.primary) {
      var citation = el("p", "Citation preview ", body)
      var originalLink = el("a", "Open original", citation)
      originalLink.href = source.remote.example.primary
      originalLink.target = "_blank"
      originalLink.rel = "noopener noreferrer"
      if (source.remote.example.raw) {
        citation.append(" · ")
        var rawLink = el("a", "Download original", citation)
        rawLink.href = source.remote.example.raw
        rawLink.rel = "noopener noreferrer"
      }
    }
    if (source.remote?.excluded?.count) {
      el("p", source.remote.excluded.count + " paths excluded during staging · " + source.remote.excluded.examples.join(", "), body).className = "muted"
    }

    // Destination wiki folder: visible up front, typed or picked from the wiki tree
    var destination = el("section", undefined, body)
    destination.className = "import-destination"
    el("h4", "Wiki folder", destination)
    var where = row(destination)
    var section = field(where, "Import into folder", null, source.id)
    section.placeholder = source.id
    button(where, "Choose folder…", async function() {
      var picked = await pickFolder("Import " + source.name + " into…", [], "Pick an existing folder or create a new one. Pages are created inside it.", { accept: "Import here", allowRoot: false })
      if (isFolderPath(picked)) {
        section.value = picked
        section.dispatchEvent(new Event("input", { bubbles: true }))
      }
    }, "folder")
    var indexPolicy = field(destination, "Folder indexes", ["preserve", "manage"], "preserve")
    indexPolicy.options[0].textContent = "Preserve source indexes (default)"
    indexPolicy.options[1].textContent = "Let Mini-A manage indexes"
    el("p", "Preserve keeps the supplied Markdown and links as written. Manage lets Mini-A build navigation; incoming indexes are ordinary pages.", destination).className = "muted"
    var destinationNote = el("p", "", destination)
    destinationNote.className = "muted"
    var expected = el("ul", undefined, destination)
    expected.className = "expected-pages"

    const advanced=el("disclosure",undefined,body);el("disclosure-toggle","Advanced options",advanced);
    var regexExclusions = field(advanced, "Additional regex exclusions", null, "[]")
    window.MiniADataEditor.bind(regexExclusions, { label: "Additional regex exclusions", root: "array", validate: validateSourceExclusions })
    const mode=field(advanced,"Processing",["auto","normalize","raw","distill"]),layout=field(advanced,"Layout",["source","flat"]),include=field(advanced,"Include patterns"),exclude=field(advanced,"Exclude patterns");
    el("p","Source layout keeps the source's sub-folders inside the wiki folder; flat puts every page directly in it.",advanced).className="muted";

    var folder = function() { return section.value.trim().replace(/^\/+|\/+$/g, "") }

    // Lists the page paths new source files are expected to get in the chosen folder
    function showDestination() {
      var target = folder() || source.id
      var files = Object.keys(source.files || {}).filter(p => !/\.zip$/i.test(p)).sort()
      var shown = files.slice(0, 8)

      destinationNote.textContent = (folder().length > 0 ? "" : "Empty uses the source ID. ")
        + "Pages are created under " + target + "/. Pages imported before from this source keep their current location; Preview changes shows the final paths."
      expected.replaceChildren()
      shown.forEach(function(p) {
        var path = expectedPagePath(target, p, indexPolicy.value === "preserve" && /(^|\/)index\.md$/i.test(p) ? "source" : layout.value)
        el("li", path, expected)
      })
      if (files.length > shown.length) el("li", "… and " + (files.length - shown.length) + " more", expected)
    }
    showDestination()

    var semantic = check(advanced, "Semantic extraction")
    var prune = check(advanced, "Remove source-owned pages missing from this revision")
    disable(semantic, writeReason("graphEnrichment"))
    var importReconcile = field(advanced, "Relationship reconciliation", ["saved", "off", "lexical", "hybrid"])
    var importValidation = field(advanced, "Relationship validation model", ["saved", "off", "auto"])
    if (modelOption(mode, "distill", "distill")) mode.value = "normalize"
    modelOption(importReconcile, "hybrid", "embeddings")
    modelOption(importValidation, "auto", "relationshipValidation")
    var tuning = await workflowTuning(advanced, "ingestion", { maxfiles: "Maximum files", maxfilesize: "File size override (bytes)", wikiingestmaxcalls: "Distillation calls per source (0 disables split recovery)", wikiingestbudget: "Estimated operation tokens (-1 unlimited; 0 defers model work)", wikimaxprompttokens: "Prompt tokens (0 automatic)", chunkchars: "Chunk characters", concurrency: "Concurrent distillations" })
    if (!advanced.isConnected || currentWiki?.id !== wikiId) return
    var officeParts = field(tuning.box, "Office extraction", ["auto", "always", "off"], "auto")
    var force = check(tuning.box, "Force reprocessing")
    const actions=row(body),result=el("div",undefined,body),approval=row(body);let approved=null,expectedModelSkips,working=false,indexChoices=[];
    var officeSelections = {}
    var officeReceipts = {}
    var picker = el("section", undefined, body)
    // Keep an explicit selection per source file and require preview after each edit.
    function showOfficeChoices(documents, jobId) {
      picker.replaceChildren()
      documents.forEach(function(doc) {
        if (!doc.dividers?.length) {
          el("p", "Update the Studio server’s Tika oPack to select individual dividers in " + doc.source, picker)
          return
        }
        var card = el("fieldset", undefined, picker)
        el("legend", doc.source, card)
        var saved = officeSelections[doc.source] || doc.selection
        if (saved && (saved.digest !== doc.digest || saved.layoutHash !== doc.layoutHash)) saved = null
        var slide = doc.rendered || /\.pptx?$/i.test(doc.source)
        var unit = doc.rendered ? "Page" : "Slide"
        var selectedIds = new Set(saved ? saved.groups.flatMap(group => group.ids) : doc.dividers.map(item => item.id))
        var controls = []
        var omitted = saved?.excludedParts || []
        var restore = omitted.length ? check(card, "Restore previously deleted pages (" + omitted.length + ")") : null
        if (slide) {
          var ranges = field(card, unit + " ranges (for example 2–6, 10–12)")
          ranges.value = saved ? saved.groups.map(group => group.ids[0] + (group.ids.length > 1 ? "-" + group.ids[group.ids.length - 1] : "")).join(", ") : "1-" + doc.dividers.length
          el("p", doc.dividers.length + " " + unit.toLowerCase() + "s", card)
          if (doc.rendered) {
            button(card, "Download rendered page preview", async function() {
              var pdf = await StudioApi.raw(wikiPath("office-preview/" + jobId + "?source=" + encodeURIComponent(doc.source)), {}, response => response.blob())
              if (!card.isConnected) return
              var link = el("a", undefined, card)
              link.href = URL.createObjectURL(pdf)
              link.download = "page-preview.pdf"
              link.click()
              link.remove()
              setTimeout(() => URL.revokeObjectURL(link.href), 10000)
            })
            var samples = el("details", undefined, card)
            el("summary", "Preview rendered pagination", samples)
            doc.dividers.forEach(item => el("p", item.label + " · " + (item.preview || "(empty)"), samples))
          }
        } else {
          var search = field(card, "Find a sheet or section")
          var list = el("details", undefined, card)
          list.open = true
          el("summary", "Sheets or sections", list)
          var nested = doc.dividers.some(item => item.parent)
          var cascade = nested ? check(card, "Select nested sections with their parent") : null
          if (cascade) cascade.checked = true
          var counts = new Map()
          doc.dividers.forEach(item => counts.set(item.label, (counts.get(item.label) || 0) + 1))
          doc.dividers.forEach(function(item) {
            var title = item.label
            if (counts.get(title) > 1) title += " (section " + item.id + ")"
            var box = check(list, title)
            box.checked = selectedIds.has(item.id)
            controls.push({ item: item, box: box })
            if (nested) {
              var parent = item.parent
              var depth = 0
              while (parent) {
                depth++
                parent = doc.dividers[parent - 1].parent
              }
              box.parentElement.style.marginInlineStart = depth + "em"
              box.onchange = function() {
                if (!cascade.checked) return
                var descendants = new Set([item.id])
                controls.forEach(function(child) {
                  if (descendants.has(child.item.parent)) {
                    descendants.add(child.item.id)
                    child.box.checked = box.checked
                  }
                })
              }
            }
          })
          search.oninput = function() {
            controls.forEach(function(c) { c.box.parentElement.hidden = !c.item.label.toLowerCase().includes(search.value.toLowerCase()) })
          }
          ;["Select all", "Clear"].forEach(function(label) {
            button(card, label, function() {
              controls.forEach(function(c) { c.box.checked = label === "Select all" })
              card.dispatchEvent(new Event("change"))
            })
          })
        }
        // Build disjoint groups so a slide belongs to exactly one destination folder.
        function collect() {
          var groups = []
          var seen = new Set()
          if (slide) {
            ranges.value.split(",").forEach(function(token) {
              var match = token.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/)
              var first = Number(match?.[1])
              var last = Number(match?.[2] || first)
              if (!match || first < 1 || last < first || last > doc.dividers.length) throw new Error( "Enter numbers between 1 and " + doc.dividers.length)
              var ids = []
              for (var n = first; n <= last; n++) {
                if (seen.has(n)) throw new Error(unit + " ranges overlap at " + n)
                seen.add(n)
                ids.push(n)
              }
              groups.push({ name: first === last ? unit + " " + first : unit + "s " + first + "–" + last, ids: ids })
            })
          } else {
            controls.filter(c => c.box.checked).forEach(function(c) { groups.push({ name: c.item.label, ids: [c.item.id] }) })
          }
          var picked = new Set(groups.flatMap(group => group.ids))
          var previouslyPicked = new Set((saved?.groups || []).flatMap(group => group.ids))
          var restored = doc.dividers.filter(item => picked.has(item.id) && !previouslyPicked.has(item.id))
          var excludedParts = restore?.checked ? [] : omitted.filter(n => !restored.some(item => item.first <= n && n <= item.last))
          return { digest: doc.digest, groups: groups, rendered: doc.rendered, layoutHash: doc.layoutHash, excludedParts: excludedParts }
        }
        function updateChoice() {
          resetAutomation()
          approved = null
          apply.disabled = true
          try {
            officeSelections[doc.source] = collect()
            preview.disabled = !!writeReason()
          } catch (error) {
            officeSelections[doc.source] = null
            preview.disabled = true
            message(error.message, true)
          }
        }
        card.addEventListener("change", updateChoice)
        if (slide) ranges.addEventListener("input", updateChoice)
        updateChoice()
      })
    }
    var options = function() {
      var selected = { mode: mode.value, layout: layout.value, indexpolicy: indexPolicy.value, section: folder(), include: include.value, exclude: exclude.value, excluderegex: readSourceExclusions(regexExclusions), semantic: semantic.checked, prune: prune.checked, officeparts: officeParts.value, tuning: tuning.values(), force: force.checked }
      selected.officeGrouped = officeParts.value !== "off"
      if (Object.keys(officeSelections).length) selected.officeSelections = officeSelections
      if (importReconcile.value !== "saved") selected.reconcile = importReconcile.value
      if (importValidation.value !== "saved") selected.reconcileLlm = importValidation.value
      return selected
    }
    // Commands are valid only for the options in a completed preview.
    function resetAutomation() {
      if (automation) automation(null, "Preview changes to generate commands for these settings.")
    }
    var signature = () => JSON.stringify(options())
    var preview = button(actions, "Preview changes", previewChanges)
    disable(preview, writeReason())
    async function previewChanges() {
      if (working) return
      working = true
      approved = null
      indexChoices = []
      resetAutomation()
      preview.disabled = true
      apply.disabled = true
      try {
        var requested = signature()
        result.replaceChildren()
        el("p", "Preparing preview…", result)
        var job = await queue("ingestions", {
          sourceId: source.id, revision: source.revision, preview: true,
          options: options(), confirmation: { acknowledgePrune: prune.checked }
        })
        var finished = await job.finished
        if (!result.isConnected || currentWiki?.id !== wikiId) return
        result.replaceChildren()
        el("h4", source.name, result)
        outcome(result, finished.result)
        const skipped = finished.result?.skipped_model || []
        const oversized = finished.result?.skipped_oversized || []
        const eligible = finished.result?.eligible_sources
        const noEligible = (skipped.length || oversized.length) && !eligible?.length
        expectedModelSkips = Array.isArray(eligible) ? skipped.map(item => item.path) : undefined
        if (finished.status === "completed" && !finished.result?.truncated && requested === signature() && !finished.result?.office_documents?.some(doc => doc.selectionStale) && !noEligible) {
          officeReceipts = Object.fromEntries((finished.result?.office_documents || []).map(doc => [doc.source, doc.receipt]))
          approved = requested
          if (automation) {
            var note = source.automation.refresh ? "Each run refreshes “" + source.name + "” in the library before previewing." :
              "Each run uses the latest staged revision of “" + source.name + "”. Update the source in Studio when the original changes."
            automation({ binding: source.automation.binding, options: JSON.parse(requested) },
              note + " Index replacements and skipped files require review.")
          }
          indexChoices = (finished.result?.index_replacements || []).map(function(entry) {
            var line = el("label", undefined, result)
            var choice = el("input", undefined, line)
            choice.type = "checkbox"
            line.append(" Replace existing index: " + entry.page + " with " + entry.source)
            choice.addEventListener("change", function() {
              apply.disabled = !!writeReason() || indexChoices.some(item => !item.choice.checked)
            })
            return { choice, id: entry.replacement_id }
          })
          apply.disabled = !!writeReason() || indexChoices.length > 0
          apply.textContent = skipped.length || oversized.length ? "Import eligible files" : "4. Import into wiki"
          el("p", "Preview ready. Review the result, then import.", result)
        } else {
          approved = null
          el("p", finished.result?.truncated ? "The preview exceeded the result limit. Preview fewer files before importing." : noEligible ? "No files are eligible for import. Review the skipped files and preview again." : "Preview is unavailable or options changed. Run Preview changes again.", result)
        }
      } finally {
        working = false
        if (preview.isConnected) preview.disabled = !!writeReason()
      }
    }
    if (Object.keys(source.files || {}).some(path => /\.(docx?|pptx?|xlsx?)$/i.test(path))) {
      var viewMode
      var choose = button(actions, "Choose Office content…", async function() {
        if (working) return
        working = true
        choose.disabled = true
        preview.disabled = true
        apply.disabled = true
        approved = null
        try {
          resetAutomation()
          var opts = options()
          delete opts.officeSelections
          opts.officeparts = "always"
          if (viewMode) opts.officeView = viewMode.value === "Rendered pages" ? "pages" : "headings"
          var job = await queue("ingestions", { sourceId: source.id, revision: source.revision, preview: true, options: opts, confirmation: { acknowledgePrune: prune.checked } })
          var finished = await job.finished
          if (!picker.isConnected || currentWiki?.id !== wikiId) return
          if (!finished.result?.office_documents?.length) {
            outcome(result, finished.result)
            return
          }
          if (!viewMode && finished.result.office_documents.some(doc => /\.docx$/i.test(doc.source) && doc.renderAvailable)) {
            viewMode = field(actions, "Word selection mode", ["Headings", "Rendered pages"])
            viewMode.onchange = function() { choose.click() }
          }
          showOfficeChoices(finished.result.office_documents, job.id)
        } finally {
          working = false
          choose.disabled = !!writeReason()
          preview.disabled = !!writeReason()
        }
      })
      disable(choose, writeReason())
    }
    var apply = button(approval, "4. Import into wiki", applyChanges)
    apply.hidden = batch
    function validatePreview() {
      if (working || !approved || approved !== signature() || indexChoices.some(item => !item.choice.checked)) {
        throw new Error("Review and approve the preview for " + source.name + " first.")
      }
      return applyChanges
    }
    async function applyChanges() {
      if (working) return
      validatePreview()
      working = true
      preview.disabled = true
      apply.disabled = true
      try {
        const latest = await allItems(wikiPath("sources"))
        if (!apply.isConnected || currentWiki?.id !== wikiId) return
        if (latest.find(item => item.id === source.id)?.revision !== source.revision) {
          approved = null
          throw new Error("Source revision changed. Select the current source from the library and preview again.")
        }
        if (prune.checked && !(await askConfirmation("Remove source-owned pages missing from this revision? Engine conflict checks still protect manual edits."))) {
          if (batch) throw new Error("Prune cancelled. This selection was skipped.")
          return
        }
        if (!apply.isConnected || currentWiki?.id !== wikiId) return
        if (!approved || approved !== signature() || indexChoices.some(item => !item.choice.checked)) throw new Error("Options changed. Run a fresh preview first.")
        const job = await queue("ingestions", {
          sourceId: source.id, revision: source.revision, preview: false, options: { ...options(), officeReceipts },
          expectedModelSkips, indexReplacements: indexChoices.map(item => item.id), confirmation: { acknowledgePrune: prune.checked }
        })
        approved = null
        const finished = await job.finished
        if (!result.isConnected || currentWiki?.id !== wikiId) return
        result.replaceChildren()
        el("h4", human(finished.status), result)
        outcome(result, finished.result)
        if (finished.result?.gitTrackingWarning) el("p", finished.result.gitTrackingWarning, result).className = "error"
        if (["stale-index-preview", "index-replacement-required"].includes(finished.result?.reason)) {
          el("p", "An index changed. Run Preview changes again before importing.", result)
        }
        for (const path of (finished.result?.written || []).slice(0, 8)) {
          button(result, "Open " + path, () => navigate("Pages", true, path), "pages")
        }
        button(result, "Inspect activity", () => jobDetail(job.id))
        if (source.adhoc && finished.status === "completed" && !finished.result?.skipped_model?.length && !finished.result?.skipped_oversized?.length) {
          el("p", "Ad-hoc source discarded after import.", result).className = "muted"
        } else if (finished.status === "completed") {
          discoveryAction(result, source)
        }
        if (batch) {
          if (finished.status !== "completed" || finished.result?.ok === false) throw new Error("Import " + finished.status + ". Check Activity.")
          if (finished.result?.skipped_model?.length || finished.result?.skipped_oversized?.length) throw new Error("Partially imported. Review skipped files.")
          return finished.result?.gitTrackingWarning
        }
      } finally {
        working = false
        if (apply.isConnected && currentWiki?.id === wikiId) {
          preview.disabled = !!writeReason()
          apply.disabled = !approved || approved !== signature() || !!writeReason() || indexChoices.some(item => !item.choice.checked)
        }
      }
    }
    apply.disabled = true
    // Any destination or option change refreshes the expected paths and requires a new preview
    var changed = function() {
      showDestination()
      resetAutomation()
      approved = null
      apply.disabled = true
      if (!working) {
        result.replaceChildren()
        el("p", "Options changed. Preview again before importing.", result)
      }
    }
    advanced.addEventListener("input", changed)
    advanced.addEventListener("change", changed)
    destination.addEventListener("input", changed)
    indexPolicy.addEventListener("change", changed)
    technical(source, body, "Source revision details")
    var automation = source.automation && studioSession.importCommand ? studioImportAutomation(body, source) : null
    resetAutomation()
    if (batch) {
      await previewChanges()
      return validatePreview
    }
  }
  if (onStaged) await prepare()
  else await library()
}
async function absorbView(content) {
  el("p", "Absorption uses Mini-A saved plans and recovery journals. Source wikis remain unchanged. A plan may require a model; apply reuses the saved plan.", content);
  const wikis = {items:await allItems("wikis")}, choices = el("div", undefined, content), selected = [];
  for (const wiki of wikis.items.filter(w => w.id !== currentWiki.id)) selected.push([wiki.id, check(choices, wiki.name)]);
  const advanced = advancedOptions(content);
  const paths = field(advanced, "Paths (comma-separated; empty means all)"), tags = field(advanced, "Tags (comma-separated)"), topic = field(advanced, "Topic"), exclude = field(advanced, "Exclusions (comma-separated)");
  var budgets = await workflowTuning(advanced, "absorption", { absorbmaxpages: "Maximum pages", absorbmaxtokens: "Estimated aggregate model input tokens" });
  var generate = button(content, "Generate saved plan", async function() {
    generate.disabled = true
    try {
      var body = { action: "plan", tuning: budgets.values(), sourceWikiIds: selected.filter(([, box]) => box.checked).map(([id]) => id) }
      for (const [key, input] of [["paths", paths], ["tags", tags], ["exclude", exclude]]) {
        if (input.value.trim()) body[key] = input.value.split(",").map(value => value.trim()).filter(Boolean)
      }
      if (topic.value) body.topic = topic.value
      var job = await queue("absorptions", body)
      var finished = await job.finished
      if (content.isConnected) await listPlans(finished.result?.id)
    } finally {
      syncGenerate()
    }
  })
  function syncGenerate() {
    generate.disabled = !!writeReason("absorb") || !selected.some(([, box]) => box.checked)
  }
  selected.forEach(([, box]) => { box.onchange = syncGenerate })
  syncGenerate()
  if (modelReason("absorb")) el("p", "Configure OAF_MODEL to generate a new plan.", content).className = "muted"
  var library = el("section", undefined, content)
  // Use the server inventory so plans survive restarts and job-history cleanup.
  async function listPlans(preferred) {
    var plans = await allItems(wikiPath("absorptions"))
    if (!content.isConnected) return
    library.replaceChildren()
    el("h4", "Saved plans", library)
    button(library, "Refresh plans", () => listPlans())
    if (!plans.length) {
      el("p", "No saved plans for this wiki.", library)
      return
    }
    var picker = field(library, "Saved plan", [])
    el("option", "Choose a plan", picker).value = ""
    for (const plan of plans) {
      el("option", date(plan.createdAt) + " · " + plan.status + " · " + plan.id.slice(0, 12), picker).value = plan.id
    }
    picker.value = preferred || ""
    var actions = row(library)
    function draw() {
      actions.replaceChildren()
      var plan = plans.find(item => item.id === picker.value)
      if (!plan) return
      for (const action of plan.actions) {
        button(actions, human(action) + " plan", async function() {
          if (action !== "show" && !(await askConfirmation(human(action) + " saved plan " + plan.id + "?"))) return
          var job = await queue("absorptions", { action, planId: plan.id, confirmation: { applySavedPlan: true } })
          var finished = await job.finished
          if (!content.isConnected) return
          if (action === "show" || finished.status !== "completed") await jobDetail(job.id)
          await listPlans(plan.id)
        }).disabled = !!writeReason()
      }
    }
    picker.onchange = draw
    draw()
  }
  await listPlans()
}
function summaryView(content, health = false) {
  const wikiId = currentWiki.id, entry = SummaryCache.entry(wikiId);
  const controls = row(content), status = el("span", "", controls), body = el("div", undefined, content);
  const refresh = button(controls, health ? "Refresh health" : "Refresh overview", () => SummaryCache.load(wikiId, true), "refresh");
  let rendered;
  const update = () => {
    refresh.disabled = !!entry.pending;
    status.textContent = entry.snapshot ? "Gathered " + date(entry.snapshot.gatheredAt) + (entry.pending ? " · Refreshing…" : " · Cached for this session") : "Gathering wiki information in the background…";
    if (entry.error) status.textContent += " · " + entry.error + (entry.snapshot ? " Showing the last gathered data." : "");
    if (entry.snapshot && rendered !== entry.snapshot) {
      rendered = entry.snapshot;
      const states = disclosureStates(body);
      body.replaceChildren(); destroyDetachedCharts();
      renderSummary(body, health, entry.snapshot);
      restoreDisclosures(body, states);
    }
  };
  entry.listeners.add({ host: body, update, needsLint: health });
  update(); SummaryCache.load(wikiId);
}
function renderSummary(content, health, snapshot) {
  const reports=snapshot.reports;
  reports.forEach((report,index)=>{if(report.status==="rejected")el("p",["Wiki context","Health check","Graph status"][index]+": "+report.reason.message,content).className="error";});
  const info=reports[0].status==="fulfilled"?reports[0].value:{studio:{pageCount:"Unavailable",pendingRecovery:[]}},lint=reports[1].status==="fulfilled"?reports[1].value:{issues:[],total_issues:reports[1].status==="skipped"?"Not checked":"Unavailable"},graph=reports[2].status==="fulfilled"?reports[2].value:{freshness:"Graph status unavailable"};
  const metrics=row(content);metrics.classList.add("metrics");
  for (var [label, value, target, pane] of [
    ["Pages", info.studio.pageCount, "Pages"],
    ...(info.studio.skills ? [["Skills · " + info.studio.skills.kind, info.studio.skills.count, "Skills"]] : []),
    [reports[1].status === "fulfilled" && !snapshot.lintFresh ? "Findings (last check)" : "Findings", lint.total_issues ?? lint.issues?.length ?? 0, "Maintenance", "Health"],
    ["Pending recovery", info.studio.pendingRecovery.length, "Maintenance", "Recovery"]
  ]) {
    const viewName = target, subview = pane
    var card = el("button", undefined, metrics)
    card.type = "button"
    card.onclick = safely(() => navigate(viewName, true, undefined, subview))
    el("strong", String(value), card)
    el("span", label, card)
  }
  if(info.studio.pendingRecovery.length)el("p","Recovery needs attention before further edits or imports.",content).className="error";
  if(health){
    const findings=lint.issues||[],counts={};findings.forEach(issue=>{const k=issue.type||issue.code||issue.kind||"Other";counts[k]=(counts[k]||0)+1;});

    const groups={};
    for(const issue of findings){const type=issue.type||issue.code||issue.kind||"Other";(groups[type] ||= []).push(issue);}
    for(const [type,issues] of Object.entries(groups)){
      const category=el("disclosure",undefined,content);el("disclosure-toggle",human(type)+" · "+issues.length+" findings",category);
      const body=dataTable(category,["Page","Details","Actions"]),pages={};
      issues.forEach(issue=>{const path=issue.page||issue.path||issue.section||"Wiki";(pages[path] ||= []).push(issue);});
      for(const [path,items] of Object.entries(pages)){
        const r=el("tr",undefined,body);el("td",path,r);const detail=el("td",undefined,r);
        el("p",items.map(issue=>issue.message||issue.reason||(issue.field||issue.key?"Missing "+(issue.field||issue.key):issue.target?"Link to "+issue.target:issue.parent?"Link from "+issue.parent:human(type))).filter((v,i,all)=>all.indexOf(v)===i).join("; "),detail);
        technical(items,detail);const actions=el("td",undefined,r);
        if(/\.md$/i.test(path)&&type!=="missing_index")button(actions,"Open page",()=>navigate("Pages",true,path));
        if(type==="missing_index")disable(button(actions,"Create landing page",async()=>{await navigate("Pages");activePage={path,content:"# "+(items[0].section||currentWiki.name)+"\n",revision:null,creating:true};editing=true;dirty=true;drawEditor();}),writeReason());
      }
    }
    if(lint.truncated){el("p","More findings are available.",content);button(content,"Load all findings",async()=>{let offset=findings.length,next;do{next=await StudioApi.wiki("lint?limit=100&offset="+offset);(next.issues||[]).forEach(issue=>{const section=el("section",undefined,content);el("p",issue.message||issue.path||human(issue.type),section);technical(issue,section);});offset+=(next.issues||[]).length;}while(next.truncated&&next.issues?.length);});}
    if (findings.length) metricChart(content, lint.truncated ? "Issue categories (loaded findings only)" : "Issue categories", counts)
    if(!findings.length&&reports[1].status==="fulfilled")el("p","No findings in the reported check coverage.",content);
    if (reports[1].status === "skipped") el("p", "Running the health check. Large wikis can take a few seconds; later checks reuse the result until pages change.", content).className = "muted"
  }else{
    const jobs=snapshot.jobs.status==="fulfilled"?snapshot.jobs.value.items:[];
    const active=jobs.filter(j=>!terminalStates.includes(j.status));
    el("h4","Activity when gathered",content);
    if(snapshot.jobs.status==="rejected")el("p","Activity unavailable: "+snapshot.jobs.reason.message,content).className="error";
    else if(!active.length)el("p","No running jobs in this snapshot.",content);
active.forEach(j=>button(content,human(j.operation)+" · "+human(j.status),()=>jobDetail(j.id)));
    button(content, "Review wiki health", () => navigate("Maintenance", true, undefined, "Health"))
  }
  el("p",graph.freshness,content);technical(info,content,"Wiki context");technical(graph,content,"Graph details");technical(lint,content,"Complete check result");
}
// Maintenance: Dream tasks plus health, backups, export and recovery tabs
async function maintenanceView(content, selected) {
  el("p", "Mini-A’s Dream feature checks, repairs and reorganizes your wiki. Dream tasks suggests what to run based on the latest health check.", content)
  var tabs = row(content)
  var panel = el("div", undefined, content)
  var renderers = {
    "Dream tasks": () => dreamsView(panel, openTab),
    "Health": () => summaryView(panel, true),
    "Backups": () => backupsView(panel),
    "Export": () => exportsView(panel),
    "Recovery": () => recoveryView(panel)
  }

  // Replace the panel with the named tab
  async function openTab(label, record = true) {
    if (record) return navigate("Maintenance", true, undefined, label)
    tabButtons.forEach((b, name) => b.classList.toggle("selected", name === label))
    panel.replaceChildren()
    destroyDetachedCharts()
    await renderers[label]()
  }

  var tabButtons = new Map()
  Object.keys(renderers).forEach(label => tabButtons.set(label, button(tabs, label, () => openTab(label))))
  await openTab(Object.hasOwn(renderers, selected) ? selected : "Dream tasks", false)
}
// Dream task catalogue: what each engine mode does, when to choose it and what it touches
var DREAM_TASKS = {
  plan: {
    title: "Check wiki",
    short: "Read-only check that lists what needs attention.",
    summary: "Read-only health check. Lists findings and previews what Repair, index updates and the graph rebuild would change.",
    when: "Start here when unsure, before any page-changing task, or after a large import.",
    effect: "Read-only",
    model: "No model"
  },
  repair: {
    title: "Repair",
    short: "Fix reported findings only, without rebuilds.",
    summary: "Fixes deterministic findings only: broken links and anchors, heading levels, missing front matter, missing or stale index pages and orphaned pages. Search and graph are not rebuilt.",
    when: "Check wiki reports fixable findings and you want just those fixes, quickly.",
    effect: "Edits pages",
    model: "No model"
  },
  apply: {
    title: "Apply maintenance",
    short: "Fix findings and refresh indexes, search and graph.",
    summary: "Everything Repair does, plus an AGENTS.md upgrade and a refresh of index pages, search and graph in one pass.",
    when: "Routine maintenance. The usual choice when there are fixable findings.",
    effect: "Edits pages and rebuilds",
    model: "No model"
  },
  auto: {
    title: "Automatic maintenance",
    short: "Resume interrupted work, repair and verify.",
    summary: "Journaled, verified maintenance: resumes interrupted imports, moves or absorptions, runs repair cycles, asks the model for repairs when one is configured, then rebuilds and verifies.",
    when: "A previous job was interrupted, or you want unattended maintenance with verification. Leave Apply repairs unchecked to preview only.",
    effect: "Preview, or edits pages",
    model: "Uses model if configured"
  },
  rebuild: {
    title: "Fully rebuild graph and index",
    short: "Expensive reconstruction; repeat to resume.",
    effect: "Reconstructs all derived data",
    model: "Optional model calls",
    summary: "Expensive opt-in: reconstruct the search index and entire graph from existing wiki content. Repeat this task to resume a pending rebuild. The index phase restarts after interruption; completed graph work is reused.",
    when: "You need a complete reconstruction of derived data. Stop external writers first. A backup is created before the job."
  },
  reindex: {
    title: "Rebuild search",
    short: "Refresh search after outside edits.",
    summary: "Rebuilds the search index only. Pages are not changed.",
    when: "Search misses pages or shows outdated text, typically after pages were edited outside Studio.",
    effect: "Rebuilds search",
    model: "No model"
  },
  indexes: {
    title: "Update indexes",
    short: "Regenerate every folder landing page.",
    summary: "Regenerates every folder's index page from the current folder structure. Broader than Repair, which only fixes reported index findings.",
    when: "Folder landing pages list the wrong pages after moves, deletes or manual reorganization.",
    effect: "Rewrites index pages",
    model: "No model"
  },
  graph: {
    title: "Rebuild graph",
    short: "Refresh page relationships.",
    summary: "Rebuilds page relationships. Optional semantic extraction uses the model to infer concepts beyond Markdown links.",
    when: "No graph snapshot exists yet, or the Graph view looks outdated after edits.",
    effect: "Rebuilds graph",
    model: "Model optional"
  },
  ontology: {
    title: "Refresh ontology",
    short: "Update typed relationships from current pages.",
    summary: "Repeats the ontology update until every changed page is processed, then counts conflicts, suggestions and merge candidates that need your review. It never accepts proposals, merges objects or edits pages.",
    when: "Pages changed since the last ontology update, or the Ontology view reports pending pages. Run Rebuild search first after edits made outside Studio.",
    effect: "Updates ontology",
    model: "Model optional"
  },
  reorg: {
    title: "Reorganize pages",
    short: "Model moves, merges or removes pages.",
    summary: "Lets the model move, merge or remove pages to improve structure. Live edit, not a replay of a preview.",
    when: "Near-duplicate or weakly linked pages, or a folder structure that no longer fits the content. Run Check wiki first.",
    effect: "Moves, merges or deletes pages",
    model: "Requires model"
  },
  compact: {
    title: "Compact storage",
    short: "Reclaim space while the wiki is offline.",
    summary: "Offline compaction of the wiki storage. Pages are not changed.",
    when: "After large imports or deletions, to reclaim space. Stop external CLI readers and writers first.",
    effect: "Storage only",
    model: "No model"
  }
}

// Dream task groups, ordered as the usual workflow: diagnose, fix, refresh, restructure, storage
var DREAM_TASK_GROUPS = [
  { title: "Find out what needs attention", hint: "Safe to run any time. Nothing is changed.", tasks: ["plan"] },
  { title: "Fix problems", hint: "Edit pages to resolve findings. A verified backup is taken first.", tasks: ["apply", "repair", "auto"] },
  { title: "Refresh derived data", hint: "Rebuild what Mini-A derives from your pages. Page content stays the same.", tasks: ["reindex", "indexes", "graph", "ontology", "rebuild"] },
  { title: "Restructure with the model", hint: "Larger structural changes driven by the model. Review findings first.", tasks: ["reorg"] },
  { title: "Storage", hint: "Housekeeping for the files behind the wiki.", tasks: ["compact"] }
]

// Lint finding types that the deterministic repair pass fixes
var DREAM_REPAIRABLE = ["broken_link", "heading_hierarchy", "index_missing_links", "invalid_anchor", "missing_frontmatter", "missing_index", "stale_index", "structural_orphan"]

// Lint finding types that only a model-driven reorganization can address
var DREAM_STRUCTURAL = ["near_duplicate", "semantic_orphan"]

// Derive task suggestions, with the reason for each, from a gathered health snapshot.
// ontology is the optional status report of a wiki with the ontology enabled.
function dreamSuggestions(snapshot, ontology) {
  var out = []
  if (!snapshot) return out
  var reports = snapshot.reports
  var info = reports[0].status === "fulfilled" ? reports[0].value : null
  // The health check is still being gathered for this panel
  if (reports[1].status === "skipped") return out
  var lint = reports[1].status === "fulfilled" ? reports[1].value : null
  var graph = reports[2].status === "fulfilled" ? reports[2].value : null

  // Pending recovery comes first: page-changing tasks should wait for it
  var pending = info && info.studio && Array.isArray(info.studio.pendingRecovery) ? info.studio.pendingRecovery.length : 0
  if (pending > 0) out.push({ view: "Recovery", reason: pending + " pending recovery item(s). Review them in Recovery before running page-changing tasks." })

  if (!lint) {
    out.push({ mode: "plan", reason: "The last health check could not be gathered. Check wiki shows what needs attention without changing anything." })
    return out
  }

  // Count findings by type and describe the most frequent ones
  var counts = {}
  ;(lint.issues || []).forEach(issue => {
    var type = issue.type || issue.code || issue.kind || "other"
    counts[type] = (counts[type] || 0) + 1
  })
  var scope = lint.truncated ? " among the loaded findings" : ""
  var describe = types => types.filter(t => counts[t] > 0)
                               .sort((a, b) => counts[b] - counts[a])
                               .map(t => counts[t] + " " + human(t).toLowerCase())
                               .join(", ")
  var total = types => types.reduce((n, t) => n + (counts[t] || 0), 0)

  // Deterministic findings: Apply fixes and refreshes, Repair only fixes
  var fixable = total(DREAM_REPAIRABLE)
  if (fixable > 0) {
    out.push({ mode: "apply", reason: fixable + " fixable finding(s)" + scope + " (" + describe(DREAM_REPAIRABLE) + "). Apply maintenance fixes them and refreshes indexes, search and graph." })
    out.push({ mode: "repair", inline: false, reason: "Same " + fixable + " fixable finding(s), when you only want the fixes without rebuilds." })
  }

  // Structural findings need the model
  var structural = total(DREAM_STRUCTURAL)
  if (structural > 0) out.push({ mode: "reorg", reason: structural + " structural finding(s)" + scope + " (" + describe(DREAM_STRUCTURAL) + "). Reorganize pages can merge or relink them; review them in Health first." })

  // Stale pages are a content question no Dream task answers
  if ((counts.stale || 0) > 0) out.push({ view: "Health", reason: counts.stale + " page(s) have not been updated for a long time. Review their content; no Dream task updates facts." })

  // A missing graph snapshot means the Graph view falls back to Markdown links
  if (graph && graph.source === "markdown-links-fallback") out.push({ mode: "graph", reason: "No extracted graph snapshot yet; the Graph view only shows Markdown links." })

  // Unsupported pages stay pending after a refresh, so only outdated pages count here
  if (ontology && ontology.outdated > 0) out.push({ mode: "ontology", reason: ontology.outdated + " page(s) changed since the last ontology update." })

  if (!out.length) out.push({ mode: "plan", reason: "No findings in the last health check. Nothing urgent; run Check wiki periodically and Rebuild search after editing pages outside Studio." })
  return out
}

// Dream tasks: grouped task cards, data-driven suggestions and the selected task's options.
// openTab, when given by the Maintenance view, switches to its Health or Recovery tab.
async function dreamsView(content, openTab) {
  // Only an explicit change overrides the server preference for this visit.
  var policyBox = el("section", undefined, content)
  policyBox.className = "dream-block"
  var controls = row(policyBox)
  var preserve = check(controls, "Preserve existing pages")
  var policyOverride
  var refreshPolicy
  var selectedWiki = currentWiki
  preserve.checked = selectedWiki.dreamwikipolicy === "preserve"
  preserve.onchange = function() {
    policyOverride = preserve.checked ? "preserve" : "manage"
    if (refreshPolicy) refreshPolicy()
  }
  var savePolicy = button(controls, "Save as wiki default", async function() {
    if (savePolicy.disabled || selectedWiki !== currentWiki) return
    savePolicy.disabled = true
    preserve.disabled = true
    try {
      var saved = await StudioApi.wiki("dreams/settings", "PUT", { dreamwikipolicy: preserve.checked ? "preserve" : "manage" })
      selectedWiki.dreamwikipolicy = saved.policy
      policyOverride = undefined
      if (policyBox.isConnected) message("Dream write policy saved · " + saved.policy)
    } finally {
      savePolicy.disabled = false
      preserve.disabled = false
    }
  })
  disable(savePolicy, writeReason(false))
  el("p", "Skip page edits, moves and repairs. Only managed catalogs and derived data can change. Applies to Dream tasks during this visit unless saved.", policyBox).className = "muted"
  var suggestionsHost = el("section", undefined, content)
  suggestionsHost.className = "dream-suggestions-panel"
  var layout = el("div", undefined, content)
  layout.className = "dream-layout"
  var groupsHost = el("div", undefined, layout)
  groupsHost.className = "dream-groups"
  var optionsPanel = el("section", undefined, layout)
  optionsPanel.className = "dream-details"
  var selectedMode = "plan"
  var suggestions = []
  var wikiId = currentWiki.id
  var entry = SummaryCache.entry(wikiId)
  var rendered
  var whyHost
  var ontology

  // Check ontology freshness apart from the shared health snapshot. A failed check only omits the suggestion.
  async function checkOntology() {
    if (!selectedWiki.ontology || selectedWiki.access !== "rw") return
    try {
      var status = await knowledgeRead("status", {})
      if (!content.isConnected || selectedWiki !== currentWiki) return
      ontology = status.ok ? status : undefined
    } catch (error) {
      return
    }
    if (!entry.snapshot) return
    suggestions = dreamSuggestions(entry.snapshot, ontology)
    drawSuggestions()
    drawGroups()
    drawWhy()
  }

  // Reasons a task is currently suggested
  function reasonsFor(mode) {
    return suggestions.filter(s => s.mode === mode)
                      .map(s => s.reason)
  }

  // Render the suggestion list from the cached health snapshot
  function drawSuggestions() {
    suggestionsHost.replaceChildren()
    var head = row(suggestionsHost)
    head.classList.add("dream-suggestions-head")
    el("h4", "Suggested for this wiki", head)
    var label = entry.snapshot ? "From the health check of " + date(entry.snapshot.gatheredAt) : "Gathering wiki health…"
    if (entry.pending && entry.snapshot) label += " · Refreshing…"
    el("small", label, head).className = "muted"
    disable(button(head, "Refresh health", () => SummaryCache.load(wikiId, true), "refresh"), entry.pending ? "Refreshing" : "")
    if (!entry.snapshot) {
      el("p", "Not sure where to start? Check wiki is read-only and lists what needs attention.", suggestionsHost).className = "muted"
      return
    }
    var list = el("ul", undefined, suggestionsHost)
    list.className = "dream-suggestions"
    suggestions.filter(s => s.inline !== false).forEach(s => {
      var item = el("li", undefined, list)
      var target = s.mode ? DREAM_TASKS[s.mode].title : s.view
      button(item, s.mode ? target : "Open " + target, () => s.mode ? select(s.mode, true) : openTab ? openTab(s.view) : navigate("Maintenance"))
      var text = el("span", s.reason, item)
      if (s.mode === "apply" && reasonsFor("repair").length) {
        var alt = el("small", " Only want the fixes? ", text)
        alt.className = "muted"
        var link = el("button", "Use Repair instead", alt)
        link.type = "button"
        link.className = "link-button"
        link.onclick = () => select("repair", true)
      }
    })
  }

  // Render why the selected task is suggested, if it is
  function drawWhy() {
    if (!whyHost) return
    whyHost.replaceChildren()
    var reasons = reasonsFor(selectedMode)
    if (!reasons.length) return
    var note = el("div", undefined, whyHost)
    note.className = "dream-note dream-why"
    el("strong", "Why it is suggested", note)
    reasons.forEach(reason => el("p", reason, note))
  }

  // Render the task groups as separated, numbered blocks of selectable tasks
  function drawGroups() {
    groupsHost.replaceChildren()
    DREAM_TASK_GROUPS.forEach((group, index) => {
      var block = el("div", undefined, groupsHost)
      block.className = "dream-group"
      var head = el("div", undefined, block)
      head.className = "dream-group-head"
      el("span", String(index + 1), head).className = "dream-step"
      var text = el("div", undefined, head)
      el("h4", group.title, text)
      el("small", group.hint, text).className = "muted"
      var list = el("div", undefined, block)
      list.className = "dream-task-list"
      group.tasks.filter(mode => mode !== "ontology" || selectedWiki.ontology).forEach(mode => {
        var task = DREAM_TASKS[mode]
        var option = el("button", undefined, list)
        option.type = "button"
        option.className = "dream-task"
        option.setAttribute("aria-pressed", String(mode === selectedMode))
        option.dataset.mode = mode
        option.onclick = () => select(mode, true)
        var top = el("span", undefined, option)
        top.className = "dream-task-title"
        el("strong", task.title, top)
        if (reasonsFor(mode).length) el("span", "Suggested", top).className = "badge suggested"
        el("span", task.short, option).className = "muted"
      })
    })
  }

  // Render the selected task's explanation and options; the job payloads are unchanged
  async function select(mode, fromList) {
    selectedMode = mode
    drawGroups()
    // A dedicated detail screen gives the mobile task a visible return path.
    if (fromList && matchMedia("(max-width: 1000px)").matches) {
      content.classList.add("task-open")
      optionsPanel.scrollIntoView({ block: "start" })
    }
    optionsPanel.replaceChildren()
    var back = button(optionsPanel, "Back to tasks", function() {
      content.classList.toggle("task-open", false)
      groupsHost.querySelector('[data-mode="' + selectedMode + '"]')?.focus()
    }, "back")
    back.className = "back-to-tasks"
    var task = DREAM_TASKS[mode]
    var title = task.title

    // What the task is and when to pick it
    el("small", mode === "compact" ? "Storage task" : "Dream task", optionsPanel).className = "muted dream-kicker"
    el("h3", title, optionsPanel)
    var tags = row(optionsPanel)
    tags.classList.add("dream-tags")
    el("span", task.effect, tags).className = "badge task-tag"
    el("span", task.model, tags).className = "badge task-tag"
    el("p", task.summary, optionsPanel)
    var when = el("div", undefined, optionsPanel)
    when.className = "dream-note"
    el("strong", "When to use", when)
    el("p", task.when, when)
    whyHost = el("div", undefined, optionsPanel)
    drawWhy()

    if (mode === "graph") {
      await graphBuildControls(optionsPanel, true)
      return
    }

    if (mode === "ontology") {
      ontologyDreamControls(optionsPanel, selectedWiki)
      return
    }

    // Full reconstruction has an explicit cost acknowledgement and bounded model work.
    if (mode === "rebuild") {
      var modelHelp = field(optionsPanel, "Model enrichment", ["off", "auto"])
      modelOption(modelHelp, "auto", "graphEnrichment")
      var rebuildAdvanced = advancedOptions(optionsPanel)
      var retryFailed = check(rebuildAdvanced, "Retry failed sections")
      el("p", "Preserves successful work and resets the two-cycle failure limits.", rebuildAdvanced)
      retryFailed.disabled = modelHelp.value !== "auto"
      modelHelp.onchange = function() {
        retryFailed.disabled = modelHelp.value !== "auto"
        if (retryFailed.disabled) retryFailed.checked = false
      }
      var maxCalls = field(optionsPanel, "Maximum model calls per run")
      maxCalls.type = "number"
      maxCalls.min = "1"
      maxCalls.value = "100"
      var maxTokens = field(optionsPanel, "Maximum estimated tokens per run")
      maxTokens.type = "number"
      maxTokens.min = "1"
      maxTokens.step = "1"
      maxTokens.value = "200000"
      var maxMinutes = field(optionsPanel, "Maximum minutes per run")
      maxMinutes.type = "number"
      maxMinutes.min = "0.1"
      maxMinutes.step = "0.1"
      maxMinutes.value = "10"
      var acknowledge = check(optionsPanel, "I understand this fully rebuilds derived data and can be expensive")
      var stopped = check(optionsPanel, "External readers and writers are stopped")
      disable(button(optionsPanel, "Start / resume full rebuild", async function() {
        if (!acknowledge.checked || !stopped.checked) {
          throw new Error("Acknowledge the rebuild cost and stop external processes first")
        }
        await queue("dreams", { mode: "rebuild", options: { dreamwikipolicy: policyOverride, rebuild: { modelHelp: modelHelp.value, retryFailed: retryFailed.checked, maxCalls: Number(maxCalls.value), maxTokens: Number(maxTokens.value), maxMinutes: Number(maxMinutes.value) } }, confirmation: { externalProcessesStopped: true } })
        retryFailed.checked = false
      }), writeReason())
      return
    }

    // Task options, shown only for tasks that have them
    var hasOptions = !["plan", "compact"].includes(mode)
    var optionsBlock = hasOptions ? el("div", undefined, optionsPanel) : null
    if (optionsBlock) {
      optionsBlock.className = "dream-block"
      el("h4", "Options", optionsBlock)
    }
    var semantic = ["graph", "reorg"].includes(mode) ? check(optionsBlock, "Use model semantic extraction") : null
    if (semantic) disable(semantic, writeReason("graphEnrichment"))
    var organize = mode === "reorg" ? field(optionsBlock, "Organization", ["none", "topics"]) : null
    var instructions = mode === "reorg" ? field(optionsBlock, "Reorganization guidance") : null
    var tuning = null
    if (["reorg", "auto"].includes(mode)) {
      var labels = { dreammaxsteps: "Maximum model steps" }
      if (mode === "reorg") Object.assign(labels, { maxcontext: "Context tokens", contextguard: "Enable context guard", toolresultmaxinline: "Inline tool-result size", readresultmaxmatches: "Read-result matches" })
      tuning = await workflowTuning(optionsBlock, mode, labels)
    }
    var mutate = mode === "auto" ? check(optionsBlock, "Apply repairs (otherwise only preview)") : null
    var compact = !["plan", "compact"].includes(mode) ? check(optionsBlock, "Compact storage after success") : null

    // Safety confirmations for tasks that change the wiki
    var safetyBlock = mode !== "plan" ? el("div", undefined, optionsPanel) : null
    if (safetyBlock) {
      safetyBlock.className = "dream-block"
      el("h4", "Before you start", safetyBlock)
      el("small", "A verified backup is created first. Keep external writers stopped while the task runs.", safetyBlock).className = "muted"
    }
    var external = safetyBlock ? check(safetyBlock, "External CLI readers and writers are stopped") : null
    var structural = mode === "reorg" ? check(safetyBlock, "Allow structural changes after a verified backup") : null

    // Start the task
    var actions = row(optionsPanel)
    var start = () => {
      if (mode === "compact") return queue("maintenance", { action: "compact", externalProcessesStopped: external.checked })
      return queue("dreams", {
        mode,
        options: {
          dreamwikipolicy: preserve.checked ? "preserve" : policyOverride,
          semantic: semantic?.checked || false,
          organize: organize?.value || "none",
          instructions: instructions?.value || "",
          tuning: tuning ? tuning.values() : {},
          compact: compact?.checked || false,
          dryrun: mode === "plan" || mode === "auto" && !mutate.checked
        },
        confirmation: {
          acknowledgeStructuralChanges: structural?.checked || false,
          externalProcessesStopped: external?.checked || false
        }
      })
    }
    actions.classList.add("dream-actions")
    var submit = button(actions, (mode === "compact" ? "Start " : "Start Dream · ") + title.toLowerCase(), start)
    // Keep approval for structural changes separate from maintenance-only runs.
    refreshPolicy = function() {
      var safeReorg = mode === "reorg" && preserve.checked
      if (structural) {
        structural.disabled = safeReorg
        if (safeReorg) structural.checked = false
      }
      var reason = writeReason(mode === "reorg" && !safeReorg)
      var note = document.getElementById(submit.getAttribute("aria-describedby"))
      if (note) note.remove()
      submit.removeAttribute("aria-describedby")
      disable(submit, reason)
    }
    refreshPolicy()
    technical({ engineMode: mode }, optionsPanel)

  }

  // Refresh suggestions whenever the shared health snapshot changes
  function update() {
    if (rendered === entry.snapshot && rendered) {
      drawSuggestions()
      return
    }
    rendered = entry.snapshot
    suggestions = dreamSuggestions(entry.snapshot, ontology)
    drawSuggestions()
    drawGroups()
    drawWhy()
    checkOntology()
  }

  entry.listeners.add({ host: suggestionsHost, update, needsLint: true })
  update()
  await select(selectedMode)
  SummaryCache.load(wikiId)
}
// Options for the ontology Dream. The model choice only appears when Studio allows the advisor.
function ontologyDreamControls(parent, wiki) {
  var proposals
  var limits
  if (wiki.ontologyAdvisor) {
    var block = el("div", undefined, parent)
    block.className = "dream-block"
    el("h4", "Options", block)
    proposals = check(block, "Also update cached model proposals")
    disable(proposals, writeReason(true))
    limits = el("div", undefined, block)
    limits.hidden = true
    el("p", "Sends uncached passages and consolidation evidence to the main model. Charges may apply. Proposals wait for your review.", limits)
    var calls = ontologyLimit(limits, "Maximum model calls", 4, 32)
    var tokens = ontologyLimit(limits, "Maximum tokens", 32768, 655360)
    var seconds = ontologyLimit(limits, "Maximum seconds", 120, 1800)
    proposals.onchange = function() {
      limits.hidden = !proposals.checked
    }
  }
  el("p", "Pages are not changed and no backup is needed. Progress is saved after every pass, so a stopped run can be repeated.", parent).className = "muted"

  var actions = row(parent)
  actions.classList.add("dream-actions")
  var submit = button(actions, "Start Dream · refresh ontology", async function() {
    var options = {}
    if (proposals && proposals.checked) {
      var invalid = [calls, tokens, seconds].find(input => !input.value || !input.checkValidity())
      if (invalid) {
        invalid.reportValidity()
        throw new Error("Choose 1–32 calls, 1–655360 tokens and 1–1800 seconds.")
      }
      if (!await askConfirmation("Send uncached passages from " + wiki.name + " to the main model in up to " + calls.value + " calls?")) return
      options = { proposals: true, maxCalls: Number(calls.value), maxTokens: Number(tokens.value), maxSeconds: Number(seconds.value) }
    }
    await queue("dreams", { mode: "ontology", options: { ontology: options }, confirmation: { modelAccess: options.proposals === true } })
  })
  disable(submit, writeReason())
  button(actions, "Open ontology", () => navigate("Ontology", true, undefined, "@wiki"), "ontology")
  technical({ engineMode: "ontology" }, parent)
}

// One bounded whole-number limit with a persistent label
function ontologyLimit(parent, label, value, maximum) {
  var input = field(parent, label)
  input.type = "number"
  input.min = "1"
  input.step = "1"
  input.max = String(maximum)
  input.value = String(value)
  return input
}

// Show actionable journal identities only after the engine has inspected them.
async function recoveryView(content) {
  var overview = await StudioApi.wiki("overview")
  var pending = overview.studio.pendingRecovery
  el("h4", "Recovery journals", content)
  if (!pending.length) el("p", "No pending recovery journals.", content)
  for (const item of pending) el("p", human(item.kind) + " · " + human(item.phase), content)
  if (pending.some(item => item.kind === "ingest")) {
    var journals = el("div", undefined, content)
    var inspect = button(content, "Inspect ingestion recovery", async function() {
      inspect.disabled = true
      try {
        var job = await queue("ingestions", { action: "recovery" })
        var finished = await job.finished
        journals.replaceChildren()
        var entries = finished.result?.recoveries
        if (!Array.isArray(entries)) {
          button(journals, "Inspect activity", () => jobDetail(job.id))
          return
        }
        if (!entries.length) el("p", "No pending ingestion journals.", journals)
        for (const entry of entries) {
          var line = row(journals)
          el("strong", entry.scope?.section || entry.id, line)
          el("span", entry.error || human(entry.phase), line)
          if (entry.invalid) continue
          for (const action of ["resume", "discard"]) {
            button(line, human(action), async function() {
              if (!(await askConfirmation(human(action) + " journal " + entry.id + "? Discarding a journal keeps any pages already written."))) return
              var next = await queue("ingestions", { action, recoveryId: entry.id })
              await next.finished
              if (content.isConnected) await navigate("Maintenance", false, undefined, "Recovery")
            })
          }
        }
      } finally {
        inspect.disabled = !!writeReason()
      }
    })
    disable(inspect, writeReason())
  }
  if (pending.some(item => item.kind === "absorb")) {
    el("p", "Use the saved plan in Import from another wiki to resume absorption.", content)
    button(content, "Open saved plans", () => navigate("Import", true, undefined, "plans"))
  }
  button(content, "Open activity", () => navigate("Activity"))
}
async function exportsView(content) {
  const section=el("section",undefined,content);el("h4","Export wiki",section);
  el("p","Create a ZIP with every page plus the search index and graph, ready to use on another Mini-A instance — for example unzip it and upload all files to an S3 bucket prefix. The wiki is not changed.",section);
  const advanced = advancedOptions(section)
  const loose=check(advanced,"Keep index folders loose (do not create mini-a-wiki-index.zip)");
  el("small","Default: pages plus a single mini-a-wiki-index.zip for S3 or HTTP hosting. Loose: the index folders are stored directly inside the ZIP.",advanced).className="muted";
  const refresh=async()=>{content.replaceChildren();destroyDetachedCharts();await exportsView(content);};
  button(section,"Create export",async()=>{const job=await queue("exports",{nobundle:loose.checked});await job.finished;if(section.isConnected)await refresh();},"download");
  button(section,"Refresh",refresh);
  section.append(advanced)
  const items = await allItems(wikiPath("exports"))
  if (!items.length) {
    el("p", "No exports yet. The five most recent exports are kept.", section)
    return
  }
  const table = dataTable(section, ["Created", "Layout", "Pages", "Size", "Actions"])
  for(const item of items){const r=el("tr",undefined,table);el("td",date(item.createdAt),r);el("td",item.mode==="folders"?"Loose index folders":"Nested mini-a-wiki-index.zip",r);el("td",String(item.pages),r);el("td",bytes(item.size),r);const actions=el("td",undefined,r);
    button(actions,"Download",async()=>{const blob=await StudioApi.raw(wikiPath("exports/"+item.id+"/download"),{},response=>response.blob()),url=URL.createObjectURL(blob),a=el("a",undefined,actions);a.href=url;a.download=currentWiki.id+"-"+String(item.createdAt).slice(0,10)+".zip";a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);},"download");
    button(actions,"Delete",async()=>{if(!(await askConfirmation("Delete the export from "+date(item.createdAt)+" ("+bytes(item.size)+")?")))return;await StudioApi.wiki("exports/"+item.id,"DELETE",{confirmation:item.id});await refresh();});
  }
}
async function backupsView(content) {
  const section=el("section",undefined,content);el("h4","Backups",section);
  el("p","Verification checks snapshot integrity automatically. Manual and automatic snapshots can be removed when no active work or recovery depends on them.",section);
  disable(button(section,"Create snapshot",async()=>{const job=await queue("backups",{});await job.finished;if(section.isConnected){content.replaceChildren();destroyDetachedCharts();await backupsView(content);}}),writeReason());
  button(section,"Refresh",async()=>{content.replaceChildren();destroyDetachedCharts();await backupsView(content);});
  const backups = await allItems(wikiPath("backups"))
  if (!backups.length) {
    el("p", "No restore points yet. Create a snapshot to save this wiki.", section)
    return
  }
  var latest = backups.filter(b => b.verified).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  var status = el("p", latest ? "Latest verified restore point · " + date(latest.createdAt) : "No verified restore point.", section)
  section.insertBefore(status, section.children[1])

  // Reload the tab after a change
  async function reload(){content.replaceChildren();destroyDetachedCharts();await backupsView(content);}

  // Delete the given snapshots, warning when no verified restore point would remain
  async function remove(ids){
    const chosen=backups.filter(b=>ids.includes(b.id));
    if(!chosen.length){message("Select one or more snapshots to delete.",true);return;}
    const last=chosen.some(b=>b.verified)&&backups.filter(b=>b.verified&&!ids.includes(b.id)).length===0;
    const total=chosen.reduce((sum,b)=>sum+(Number(b.size)||0),0);
    const what=chosen.length===1?"the "+date(chosen[0].createdAt)+" snapshot ("+bytes(chosen[0].size)+")":chosen.length+" snapshots ("+bytes(total)+")";
    if(!(await askConfirmation("Permanently delete "+what+"?"+(last?" No verified backup will remain. You will have no verified restore point.":""))))return;
    if(chosen.length===1)await StudioApi.wiki("backups/"+chosen[0].id,"DELETE",{confirmation:chosen[0].id,acknowledgeLast:last});
    else await StudioApi.wiki("backups","DELETE",{ids:chosen.map(b=>b.id),confirmation:"delete-backups",acknowledgeLast:last});
    await reload();
  }

  // Selection toolbar for bulk deletion
  const selection=new Set(),boxes=[],eligible=backups.filter(b=>b.deletion?.allowed);
  const toolbar=row(section),all=check(toolbar,"Select all eligible");
  const deleteSelected=disable(button(toolbar,"Delete selected",()=>remove([...selection]),"trash"),writeReason()||(eligible.length?"":"No snapshots can be deleted now"));
  // Keep the select-all box and the delete button in step with the row boxes
  function sync(){
    all.checked=eligible.length>0&&selection.size===eligible.length;
    all.indeterminate=selection.size>0&&selection.size<eligible.length;
    if(!deleteSelected.title)deleteSelected.disabled=selection.size===0;
    deleteSelected.textContent="";
    withIcon(deleteSelected,"trash").append(selection.size?"Delete selected ("+selection.size+")":"Delete selected");
  }
  all.disabled=!!writeReason()||!eligible.length;
  all.onchange=()=>{for(const [id,box] of boxes){if(box.disabled)continue;box.checked=all.checked;all.checked?selection.add(id):selection.delete(id);}sync();};

  const table=dataTable(section,["Select","Created","Origin","Size","Verification","Actions"]);

  for(const backup of backups){const r=el("tr",undefined,table),cell=el("td",undefined,r),box=check(cell,"Select "+date(backup.createdAt));
    box.disabled=!!writeReason()||!backup.deletion?.allowed;box.title=box.disabled?(writeReason()||backup.deletion?.reason||"Unavailable"):"";
    box.onchange=()=>{box.checked?selection.add(backup.id):selection.delete(backup.id);sync();};boxes.push([backup.id,box]);
    el("td",date(backup.createdAt),r);el("td",human(backup.origin),r);el("td",bytes(backup.size),r);el("td",backup.verified?"Integrity checked at creation":"Not verified",r);const actions=el("td",undefined,r);
    disable(button(actions,"Restore",async()=>{if(!(await askConfirmation("Stop external readers and writers. Restore replaces the wiki tree after creating a verified pre-restore backup. Continue?")))return;const overview=await StudioApi.wiki("overview"),fingerprint=overview.studio.fingerprint;await queue("backups/"+backup.id+"/restore",{expectedFingerprint:fingerprint,confirmation:backup.id+":"+fingerprint,externalProcessesStopped:true});}),writeReason()||(!backup.verified?"Snapshot is not verified":""));
    disable(button(actions,"Delete",()=>remove([backup.id])),writeReason()||(backup.deletion?.allowed?"":backup.deletion?.reason||"Unavailable"));
    technical(backup,actions);
  }
  sync();
  const sizes={};backups.slice(0,10).forEach(b=>sizes[date(b.createdAt)+" · "+b.id.slice(0,8)]=Math.round(b.size/1024));metricChart(content,"Storage used by the 10 most recent snapshots",sizes,"KiB");
}

// Show one set of test modes in the Overview and command builder.
function skillModeLabel(mode) {
  return { auto: "Automatic", both: "Wiki + Skills", skills: "Skills only", wiki: "Wiki only" }[mode]
}

function skillModeSelector(parent) {
  var modes = ["auto", "wiki", "both", "skills"]
  var input = field(parent, "Test mode", modes.map(skillModeLabel))
  var selected = function() { return modes[input.selectedIndex] || "auto" }
  selected.input = input
  return selected
}

// Quote complete argv values for macOS/Linux shells, including apostrophes.
function studioShellQuote(value) { return "'" + String(value).replace(/'/g, "'\"'\"'") + "'"; }
function studioWebCommand(job, wikis, mode, port, advanced, tuning, libraryMode) {
  var library = !libraryMode || libraryMode === "auto" ? (wikis.some(w => w.skillCount > 0) ? "both" : "wiki") : libraryMode
  var tools = library === "both" ? "wiki,skillwiki" : library === "skills" ? "skillwiki" : "wiki"
  var prefix = library === "skills" ? "skillwiki" : "wiki"
  var args = [job, "mode=" + mode, "onport=" + port, "usewiki=" + (library !== "skills"),
    "useskillswiki=" + (library !== "wiki"), "useutils=true", "utilsallow=" + tools,
    "wikiaccess=ro", "wikiretrievalv2=true", "useshell=false", "webadvanced=" + advanced]
  Object.keys(tuning || {}).forEach(function(key) { args.push(key + "=" + tuning[key]) });
  if (wikis.length === 1) args.push(prefix + "root=" + wikis[0].root);
  else args.push(prefix + "mounts=" + JSON.stringify(wikis.map(w => ({name:w.id, backend:"fs", root:w.root}))));
  return "ojob " + args.map(studioShellQuote).join(" ");
}
async function webCommandWizard(selectedId) {
  const session = await StudioApi.request("session"), wikis = [];
  let page, offset = 0;
  do { page = await StudioApi.wikis(offset); wikis.push(...page.items); offset += page.items.length; } while (page.truncated && page.items.length);
  const previous = document.activeElement, dialog = el("dialog", undefined, document.body); dialog.className = "web-command-wizard";
  const heading = el("h3", "Build a Mini-A Web command", dialog); heading.id = "web-command-title"; dialog.setAttribute("aria-labelledby", heading.id);
  el("p", "1. Choose one or more wikis. Multiple wikis become read-only named mounts.", dialog);
  const choices = wikis.map(wiki => { const input = check(dialog, wiki.name + " (" + wiki.id + ")"); input.checked = wiki.id === selectedId; return {wiki,input}; });
  if (!wikis.length) el("p", "Register a wiki first to build a command.", dialog);
  el("p", "2. Choose launch options.", dialog);
  var testMode = skillModeSelector(dialog)
  var revision = 0
  const mode = field(dialog, "Mode", ["webini", "web"]), port = field(dialog, "Port"); port.type = "number"; port.min = "1"; port.max = "65535"; port.value = "8888";
  var launch = await workflowTuning(dialog, "test", { maxsteps: "Maximum consecutive non-success steps", maxcontext: "Context tokens" }, selectedId);
  const advanced = check(launch.box, "Enable Advanced view (trusted console controls)");
  el("p", "3. Copy and run in a terminal with OAF_MODEL configured. Wiki access is read-only and shell access is disabled. This preview does not start a server.", dialog);
  const preview = el("textarea", undefined, dialog); preview.readOnly = true; preview.setAttribute("aria-label", "Command preview");
  const status = el("p", "", dialog); status.setAttribute("role", "status");
  const copy = button(dialog, "Copy command", async () => { try { await navigator.clipboard.writeText(preview.value); status.textContent = "Command copied."; } catch (_) { preview.focus(); preview.select(); status.textContent = "Select Copy from your browser or press Command-C / Ctrl-C."; } }, "save");
  button(dialog, "Close", () => dialog.close(), "cross");
  async function update() {
    var ticket = ++revision
    const selected = choices.filter(c => c.input.checked).map(c => c.wiki), valid = selected.length > 0 && /^\d+$/.test(port.value) && Number(port.value) >= 1 && Number(port.value) <= 65535;
    copy.disabled = true
    preview.value = ""
    if (valid && testMode() === "auto") {
      status.textContent = "Checking selected wikis for skills…"
      try {
        for (var wiki of selected) {
          if (typeof wiki.skillCount !== "number") wiki.skillCount = (await StudioApi.request("wikis/" + encodeURIComponent(wiki.id) + "/skills/summary")).count
          if (ticket !== revision || !dialog.isConnected) return
        }
      } catch (error) {
        if (ticket === revision) status.textContent = "Cannot detect skills. Select an explicit test mode. " + error.message
        return
      }
    }
    copy.disabled = !valid
    preview.value = valid ? studioWebCommand(session.webJob, selected, mode.value, port.value, advanced.checked, launch.values(), testMode()) : ""
    status.textContent = valid ? "After startup, open http://localhost:" + port.value + (advanced.checked ? " using the generated access URL printed in your terminal." : ".") : "Select at least one wiki and a port between 1 and 65535.";
  }
  dialog.addEventListener("input", update); dialog.addEventListener("change", update);
  dialog.addEventListener("close", () => { dialog.remove(); previous?.focus(); }, {once:true});
  update(); dialog.showModal();
}

// Describe section progress and distinguish automatic continuation from explicit retries.
// Resume retains journal settings unless the user explicitly selects overrides.
function graphResumeParameters(options, override) {
  return Object.assign(override ? options : {}, { confirmExpensive: true })
}

function graphBuildProgressText(p) {
  if (typeof p.indexed === "number" && typeof p.candidates === "number") return human(p.status) + " · " + p.indexed + " discovery pages indexed · " + p.processed + " pages reconciled · " + p.pending + " pending · " + p.added + " memberships added · " + p.calls + " validation calls · " + p.embeddingCalls + " embedding calls · " + p.embeddingHits + " vector cache hits"
  var roles = p.callsByRole || {}
  return human(p.stage) + " · " + (p.processed || 0) + " pages visited · " + (p.sectionsCompleted || 0) + "/" + (p.sectionsTotal || 0) + " sections complete · " + (p.failedAttempts || 0) + " failed attempts · " + (p.deferredSections || 0) + " deferred sections · " + (p.relationshipsAccepted || 0) + " relationships accepted · " + (p.calls || 0) + "/" + (p.effective?.maxCalls || "?") + " calls (LC " + (roles.lc || 0) + ", main " + (roles.main || 0) + ", decision " + (roles.decision || 0) + ") · " + (p.estimatedTokens || 0) + "/" + (p.effective?.maxTokens || "?") + " estimated tokens · " + ((p.elapsedMs || 0) / 60000).toFixed(2) + "/" + (p.effective?.maxMinutes || "?") + " minutes" + (p.resumable ? " · Runnable work remains; run again to continue." : "") + (p.retryRequired ? " · Use Retry failed sections to reset failure limits; successful work is preserved." : "")
}

// Present the shared graph contract without saving one-run retry actions.
async function graphBuildControls(content, dream) {
  var settings = await StudioApi.wiki("graph/settings")
  var box = el("section", undefined, content)
  el("h2", "Build graph", box)
  var extraction = field(box, "Extraction", ["structural", "semantic"])
  var modelHelp = field(box, "Model assistance", ["off", "auto"])
  var strategy = field(box, "Build strategy", ["incremental", "full", "resume"])
  var advanced = advancedOptions(box)
  var preset = field(advanced, "Budget preset", ["custom", "small", "moderate", "large", "reset"])
  var calls = field(advanced, "Maximum calls")
  var tokens = field(advanced, "Estimated total tokens")
  var minutes = field(advanced, "Elapsed minutes")
  var force = check(advanced, "Force extraction (ignore semantic caches)")
  var retryFailed = check(advanced, "Retry failed sections")
  var reconcile = field(advanced, "Relationship reconciliation", ["off", "lexical", "hybrid"])
  var reconcileLlm = field(advanced, "Relationship validation model", ["off", "auto"])
  var reconcileRetry = check(advanced, "Retry failed relationship validation")
  el("p", "Lexical discovery grounds shared concepts across existing pages. Hybrid ranks candidates with cached embeddings. Model validation has a separate opt-in and budget.", advanced)
  var reconcileInputs = {}
  ;[["reconcileMaxCandidates", "Candidates per page", 16], ["reconcileMaxEdges", "New memberships per page", 16], ["reconcileMaxPages", "Pages per invocation", 100], ["reconcileMaxCalls", "Validation calls", 8], ["reconcileMaxTokens", "Estimated validation tokens", 16000], ["reconcileMaxMinutes", "Reconciliation minutes", 1], ["embeddingMaxCalls", "Embedding cache misses", 8]].forEach(function(entry) {
    var control = field(advanced, entry[1])
    control.type = "number"
    control.min = "0"
    control.step = entry[0] === "reconcileMaxMinutes" ? "any" : "1"
    control.value = String(entry[2])
    reconcileInputs[entry[0]] = control
  })
  el("p", "Preserves successful work and resets the two-cycle failure limits for this run.", advanced)
  advanced.append(modelHelp.parentElement)
  var review = el("div", undefined, advanced)
  el("p", settings.fallback, advanced)
  var builtIn = { extraction: "structural", modelHelp: "off", maxCalls: 100, maxTokens: 200000, maxMinutes: 10 }

  // Restore reusable extraction and budget preferences.
  function apply(value) {
    extraction.value = value.extraction
    modelHelp.value = noGraphModels ? "off" : value.modelHelp
    calls.value = String(value.maxCalls)
    tokens.value = String(value.maxTokens)
    minutes.value = String(value.maxMinutes)
    retryFailed.checked = false
    reconcile.value = noEmbeddingModel && value.reconcile === "hybrid" ? "lexical" : value.reconcile || "off"
    reconcileLlm.value = noValidationModel ? "off" : value.reconcileLlm || "off"
    reconcileRetry.checked = false
    Object.keys(reconcileInputs).forEach(function(key) {
      if (typeof value[key] === "number") reconcileInputs[key].value = String(value[key])
    })
  }
  var noGraphModels = modelOption(modelHelp, "auto", "graphEnrichment")
  var noEmbeddingModel = modelOption(reconcile, "hybrid", "embeddings")
  var noValidationModel = modelOption(reconcileLlm, "auto", "relationshipValidation")
  apply(settings.effective)
  strategy.value = "incremental"

  // Reveal invalid budgets before submitting a job.
  function values() {
    for (var input of [calls, tokens, minutes]) {
      var value = Number(input.value)
      if (!String(input.value).trim() || !Number.isFinite(value) || value <= 0 || input !== minutes && !Number.isInteger(value)) {
        advanced.open = true
        input.focus()
        throw new Error("Graph budgets must be positive; calls and tokens must be integers")
      }
    }
    var result = { extraction: extraction.value, modelHelp: extraction.value === "structural" ? "off" : modelHelp.value, strategy: strategy.value, force: force.checked, retryFailed: retryFailed.checked, maxCalls: Number(calls.value), maxTokens: Number(tokens.value), maxMinutes: Number(minutes.value), reconcile: reconcile.value, reconcileLlm: reconcile.value === "off" ? "off" : reconcileLlm.value, reconcileRetryFailed: reconcileRetry.checked }
    Object.keys(reconcileInputs).forEach(function(key) {
      var number = Number(reconcileInputs[key].value)
      if (!reconcileInputs[key].value.trim() || !Number.isFinite(number) || number < 0 || key !== "reconcileMaxMinutes" && !Number.isInteger(number)) throw new Error("Invalid relationship budget: " + key)
      result[key] = number
    })
    return result
  }

  // Keep incompatible actions unavailable as the extraction mode changes.
  function refresh() {
    modelHelp.disabled = extraction.value === "structural" || currentWiki.access !== "rw"
    force.disabled = extraction.value !== "semantic" || strategy.value === "resume" || currentWiki.access !== "rw"
    if (force.disabled) force.checked = false
    retryFailed.disabled = extraction.value !== "semantic" || modelHelp.value !== "auto" || currentWiki.access !== "rw"
    if (retryFailed.disabled) retryFailed.checked = false
    reconcileRetry.disabled = reconcile.value === "off" || reconcileLlm.value !== "auto" || currentWiki.access !== "rw"
    if (reconcileRetry.disabled) reconcileRetry.checked = false
    var parameters = { effective: values(), models: settings.models }
    review.replaceChildren()
    jsonView(parameters, review)
  }
  preset.onchange = function() {
    if (preset.value === "reset") {
      apply(builtIn)
      strategy.value = "incremental"
      force.checked = false
    } else if (settings.presets[preset.value]) {
      var v = settings.presets[preset.value]
      calls.value = v.maxCalls
      tokens.value = v.maxTokens
      minutes.value = v.maxMinutes
    }
    refresh()
  }
  ;[calls, tokens, minutes].forEach(function(input) {
    input.type = "number"
    input.min = "0.000001"
    input.step = input === minutes ? "any" : "1"
  })
  ;[extraction, modelHelp, strategy, calls, tokens, minutes, force, retryFailed, reconcile, reconcileLlm, reconcileRetry].concat(Object.values(reconcileInputs)).forEach(function(control) {
    control.onchange = refresh
    control.oninput = refresh
    disable(control, writeReason(false))
  })
  disable(preset, writeReason(false))
  disable(button(advanced, "Save defaults", async function() {
    var v = values()
    delete v.force
    delete v.strategy
    delete v.retryFailed
    delete v.reconcileRetryFailed
    await StudioApi.wiki("graph/settings", "PUT", v)
    message("Graph defaults saved")
  }), writeReason(false))
  var compact = dream ? check(advanced, "Compact storage after success") : null
  var external = dream ? check(box, "External CLI readers and writers are stopped") : null
  button(advanced, "Reset to saved defaults", function() { apply(settings.effective); refresh() })
  var submitButtons = []
  var submitting = false

  // Keep a queued workflow single-submission until its background result arrives.
  async function submitGraph(route, options) {
    if (submitting) return
    submitting = true
    submitButtons.forEach(function(control) { control.disabled = true })
    try {
      var queued = await queue(route, options)
      if (queued && queued.finished) await queued.finished
    } finally {
      submitting = false
      refreshSubmitControls()
    }
  }
  var runButton = button(box, "Run graph build", async function() {
    var options = values()
    if (compact && compact.checked) {
      options.compact = true
      options.confirmation = { externalProcessesStopped: external.checked }
    }
    await submitGraph("graph/rebuild", options)
    retryFailed.checked = false
    if (box.isConnected) refresh()
  })
  submitButtons.push(runButton)
  var upgradeResult = el("div", undefined, advanced)
  var previewButton = button(advanced, "Preview graph upgrade", async function() {
    if (previewButton.disabled) return
    previewButton.disabled = true
    upgradeResult.replaceChildren()
    try {
      var preview = await StudioApi.wiki("graph/preview", "POST", values())
      if (upgradeResult.isConnected) jsonView(preview, upgradeResult)
    } finally { previewButton.disabled = false }
  })
  var expensive = check(advanced, "Run an expensive staged graph upgrade from current pages")
  var resumeOverrides = check(advanced, "Override saved upgrade settings with these controls when resuming")
  var upgrade = button(advanced, "Upgrade complete graph", async function() {
    if (!expensive.checked) throw new Error("Select the expensive staged graph upgrade first")
    await submitGraph("graph/upgrade", Object.assign(values(), { confirmExpensive: true }))
  })
  var resume = button(advanced, "Resume graph upgrade", async function() {
    if (!expensive.checked) throw new Error("Select the expensive staged graph upgrade first")
    await submitGraph("graph/resume", graphResumeParameters(resumeOverrides.checked ? values() : {}, resumeOverrides.checked))
  })
  var embeddings = button(advanced, "Refresh embedding cache only", async function() {
    await submitGraph("graph/embeddings", values())
  })
  disable(embeddings, writeReason("embeddings"))
  var resumeReason = settings.resumeModelReason
  if (resumeReason) explainControl(resume, resumeReason + ". You can override the saved settings with the controls above.")
  submitButtons.push(upgrade, resume, embeddings)

  // Keep model and permission restrictions in effect after each job settles.
  function refreshSubmitControls() {
    submitButtons.forEach(control => { control.disabled = submitting || !!writeReason() })
    if (resumeReason && !resumeOverrides.checked) resume.disabled = true
    if (modelReason("embeddings")) embeddings.disabled = true
  }
  resumeOverrides.onchange = refreshSubmitControls
  refreshSubmitControls()
  refresh()
}

// A draft ID is local until the user confirms a start.
function newDiscoveryId() {
  var stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")
  var suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)), n => n.toString(16).padStart(2, "0")).join("")
  return "run-" + stamp + "-" + suffix
}

// Use the same scoped list for Discovery, Graph and the single-run Ontology view.
async function loadDiscoveryRuns(select, preferred, allowDraft, imported) {
  var token = StudioApi.token
  var session = StudioApi.mcpSession
  var result = await knowledgeRead("runs", {}, true)
  if (!result.ok) throw new Error(result.error)
  if (!select.isConnected || token !== StudioApi.token || session !== StudioApi.mcpSession) return
  select.replaceChildren()
  result.runs.forEach(function(item) {
    var label = item.runId + " · " + (item.incompleteReason ? "Incomplete" : human(item.status)) + " · " + date(item.started)
    el("option", label, select).value = item.runId
  })
  if (preferred && !result.runs.some(item => item.runId === preferred)) {
    if (imported && allowDraft) {
      result.draft = preferred
    } else {
      el("option", preferred + " · Unavailable", select).value = preferred
    }
  } else if (!result.runs.length && allowDraft && result.control) {
    result.draft = result.fixedId || newDiscoveryId()
  }
  if (result.draft) el("option", "New · " + result.draft, select).value = result.draft
  if (preferred) select.value = preferred
  if (!select.options.length) el("option", "No saved runs", select).value = ""
  select.disabled = !select.value
  select.dataset.discoveryRun = result.draft ? "draft" : "true"
  return result
}

// Keep the selected run independent of the action and its form.
function discoveryView(content, graphOnly, pane, refreshQueue) {
  var wiki = currentWiki
  var session = StudioApi.mcpSession
  var approved = !graphOnly && /^import\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/.exec(pane || "")
  var panel = el("div", undefined, content)
  panel.className = "discovery-panel"
  var toolbar = row(panel)
  toolbar.classList.add("discovery-toolbar")
  var sections = row(toolbar)
  sections.hidden = true
  var previous = /^run\/([A-Za-z0-9_-]+)$/.exec(pane || "")
  var run = field(toolbar, "Run", ["Loading runs…"])
  run.parentElement.className = "discovery-picker"
  run.disabled = true
  var saved
  var draft
  var generated
  var token = StudioApi.token
  var version = navigationVersion
  var attached = () => panel.isConnected && wiki === currentWiki && session === StudioApi.mcpSession &&
    version === navigationVersion && token === StudioApi.token
  var create = button(toolbar, "New run", newRun, "add")
  var remove = button(toolbar, "Delete run", deleteRun)
  create.hidden = remove.hidden = true
  var operations = {
    preview: ["Preview sources", "search"], start: ["Start discovery", "play"], status: ["Check status", "refresh"],
    query: ["Search findings", "search"], history: ["Load history", "clock"], policy: ["Check permissions", "lock"],
    refresh: ["Refresh evidence", "sync"], pause: ["Pause run", "clock"], resume: ["Resume run", "play"],
    cancel: ["Cancel run", "stop"], redirect: ["Change goal", "edit"], clarify: ["Respond to question", "edit"],
    correct: ["Save correction", "save"], review: ["Review correction", "check"], export: ["Download results", "download"]
  }
  var action = graphOnly ? "query" : "preview"
  var operation = field(toolbar, "Actions", [""])
  operation.parentElement.hidden = graphOnly
  operation.options[0].textContent = "More actions"
  var groups = {
    "Run controls": ["start", "pause", "resume", "cancel", "redirect", "refresh"],
    "Review": ["clarify", "correct", "review"],
    "Tools": ["policy", "export"]
  }
  Object.keys(groups).forEach(function(title) {
    var group = el("optgroup", undefined, operation)
    group.label = title
    groups[title].forEach(name => el("option", operations[name][0], group).value = name)
  })
  var form = el("section", undefined, panel)
  var inputs = el("div", undefined, form)
  var options = advancedOptions(form)
  var tuning = row(options)
  var advanced = field(options, "Additional parameters (JSON)", null, "{}")
  var actions = row(form)
  var submit = button(actions, "", () => dispatch(), "search")
  var status = el("p", "", panel)
  status.setAttribute("role", "status")
  var output = el("div", undefined, panel)
  var revision
  var fields = {}
  var pending = false
  var picked = approved ? [approved[1]] : null
  var preview
  var tabs = {}
  var sourceList
  var readFocus
  var info = el("p", "", toolbar)
  info.className = "muted discovery-run-info"
  info.setAttribute("role", "status")
  var receipt = el("p", "", toolbar)
  receipt.className = "discovery-run-info"
  receipt.setAttribute("role", "status")

  // Keep running work next to the run selector, above forms and findings.
  var live = el("div", undefined, panel)
  toolbar.after(live)
  var followed = new Map()
  var awaiting

  // The host checks eligibility again at dispatch, including expiry of a budget extension.
  function resumable(item) {
    return item?.resumable === true && (!item.extend || Date.now() < item.extend.deadline)
  }

  // Keep the destructive action unavailable for protected or unfinished runs.
  function runControls() {
    if (!saved) return
    var selected = saved.runs.find(item => item.runId === run.value)
    var reasons = {
      run_active: "Cancel or finish this run before deleting it.",
      run_linked: "This run is used by a configured integration or automation.",
      run_unsettled: "This run has an unsettled reservation.",
      publication_pending: "Finish publication before deleting this run."
    }
    create.hidden = graphOnly || !saved.control || !!saved.fixedId
    remove.hidden = graphOnly || !saved.control || !selected
    remove.disabled = !!selected?.blocked
    info.textContent = !remove.hidden && selected.blocked ? reasons[selected.blocked] : ""
    if (!run.value) info.textContent = "No saved runs. Start a run in Discovery to explore its findings."
    run.dataset.discoveryRun = draft ? "draft" : "true"
    Array.from(operation.options).forEach(function(option) {
      var name = option.value
      if (name === "resume") option.disabled = !saved.control || !resumable(selected)
      else if (name && name !== "policy") option.disabled = name === "start" ? !draft || !saved.control :
        !selected || name !== "export" && !saved.control
    })
    Object.keys(tabs).forEach(function(key) {
      if (key !== "preview") tabs[key].disabled = !selected
    })
    if (graphOnly) submit.disabled = !selected
    var profile = content.querySelector(".discovery-profile-status")
    var last = saved.runs[0]
    if (profile) profile.textContent = last ? "Last run · " + last.runId + " (" + last.status + ")" : "No runs yet"
    toolbar.classList.toggle("new-run", !create.hidden && remove.hidden)
  }

  // Discard all run-specific form state when changing the selection.
  function selectRun() {
    receipt.textContent = ""
    awaiting = undefined
    revision = undefined
    picked = approved && run.value === approved[2] ? [approved[1]] : null
    draft = saved.draft && run.value === saved.draft
    runControls()
    if (!graphOnly && followed.has(run.value)) return showRunning(run.value)
    if (graphOnly || draft || !run.value) {
      choose(graphOnly ? "query" : "preview")
      runControls()
    } else {
      openView("status")
    }
  }

  // Regenerating a draft never dispatches a read or a write.
  function newRun() {
    if (pending || !saved?.control) return
    if (saved.draft) Array.from(run.options).find(item => item.value === saved.draft)?.remove()
    generated = saved.draft = newDiscoveryId()
    el("option", "New · " + generated, run).value = generated
    run.value = generated
    selectRun()
  }

  // Confirm the exact checkpoint and reselect from a fresh inventory after deletion.
  async function deleteRun() {
    var item = saved?.runs.find(entry => entry.runId === run.value)
    if (pending || !item || item.blocked) return
    pending = true
    var controls = panel.querySelectorAll("button:enabled, select:enabled, input:enabled")
    controls.forEach(control => control.disabled = true)
    try {
      var accepted = await studioDialog("Delete run " + item.runId + " from " + wiki.name + "?", "", true, {
        label: "Delete run",
        message: "This permanently deletes findings, corrections and all snapshots for this run. Its ID stays reserved. Merged ontology objects, published pages, import approvals and downloads remain. This cannot be undone."
      })
      if (!accepted || !attached()) return
      receipt.textContent = "Deleting run…"
      var result = await request("delete", { runId: item.runId, revision: item.revision }, true, true)
      if (!attached()) return
      if (!result.ok) throw new Error("Run changed or is protected. Reopen Discovery and check its status.")
      output.replaceChildren()
      status.textContent = ""
      var next = await loadDiscoveryRuns(run, undefined, true)
      if (!attached()) return
      saved = next
      generated = saved.draft
    } catch (error) {
      if (attached()) receipt.textContent = result?.deleted ?
        "Run deleted. Reopen Discovery to reload saved runs." : error.message
      return
    } finally {
      controls.forEach(control => control.disabled = false)
      pending = false
    }
    selectRun()
    receipt.textContent = "Deleted " + item.runId + "."
  }

  // Keep the main action and selected tab aligned with the visible form.
  function showAction(name) {
    var entry = operations[name]
    // A draft has no findings or history, but Sources still returns from other actions.
    sections.hidden = graphOnly || (draft || !run.value) && action === "preview"
    submit.replaceChildren(svgIcon(entry[1]), document.createTextNode(entry[0]))
    submit.classList.toggle("primary", !["status", "history", "cancel"].includes(name))
    submit.classList.toggle("danger", name === "cancel")
    Object.keys(tabs).forEach(key => tabs[key].setAttribute("aria-pressed", String(key === (name === "start" ? "preview" : name))))
    operation.value = graphOnly || tabs[action] ? "" : action
  }

  // Any scope change invalidates the displayed estimate and its start shortcut.
  function clearPreview() {
    preview = undefined
    inputs.querySelectorAll(".discovery-estimate").forEach(node => node.remove())
    output.replaceChildren()
    status.textContent = ""
    if (action === "preview") showAction("preview")
  }

  // Keep model advice separate from the editable goal until the operator chooses to use it.
  function goalSuggestions(policy) {
    var models = policy.goalModels
    var goal = fields.goal
    var host = disclosure(inputs, "Goal suggestions")
    var controls = row(host)
    var model = field(controls, "Goal model", models.map(item => item.label))
    var suggest = button(controls, "Suggest goal", generate, "tokens")
    var hint = el("p", "One separate model call shares selected source IDs, kinds, domains, scope, tool names and write permissions. No page content or tool results are sent.", host)
    hint.className = "muted"
    var response = el("div", undefined, host)
    response.setAttribute("role", "status")
    var generation = 0

    // Invalidate responses even if a source is deselected and immediately reselected.
    function invalidate() {
      generation++
      response.replaceChildren()
      suggest.disabled = !picked?.length
    }
    model.onchange = invalidate

    // A suggestion cannot submit a run, change the exploration model or silently replace a draft.
    async function generate() {
      if (pending || suggest.disabled || !picked?.length) return
      var recipient = models[model.selectedIndex].recipient
      var ticket = ++generation
      var current = () => attached() && host.isConnected && generation === ticket && goal === fields.goal
      suggest.disabled = true
      response.textContent = "Generating a suggested goal…"
      try {
        var result = await request("suggestGoal", { sources: picked.slice(), recipient: recipient }, true)
        if (!current()) return
        response.replaceChildren()
        el("p", result.goal, response)
        if (policy.sources.some(source => picked.includes(source.id) && source.writes?.length)) {
          el("p", "Review the goal before starting. A nonblank goal allows approved automatic writes during the run.", response)
        }
        var actions = row(response)
        button(actions, "Use goal", function() {
          if (!current() || pending) return
          goal.value = result.goal
          goal.dispatchEvent(new Event("input", { bubbles: true }))
          invalidate()
          goal.focus()
        }, "check")
        button(actions, "Dismiss", invalidate, "cross")
        el("span", result.inputTokens + " input · " + result.outputTokens + " output tokens", actions).className = "muted"
      } catch (error) {
        if (current()) response.textContent = error.message
      } finally {
        if (current()) suggest.disabled = false
      }
    }
    return invalidate
  }

  // Decide what a goal should look for. Planning is one confirmed model call that receives only the goal.
  function focusEditor(host, policy) {
    if (!policy.exploration) return
    var box = disclosure(host, "What to look for")
    box.classList.add("discovery-focus")
    var mode = field(row(box), "Search plan", ["Plan from the goal when the run starts", "Use the relations below", "No plan"])
    var relations = el("textarea", undefined, el("label", "Relations (one per line)", box))
    relations.placeholder = "service dependsOn service\nservice ownedBy team"
    var cues = field(box, "Words that signal them (optional)")
    cues.placeholder = "depends on, owned by"
    var actions = row(box)
    var message = el("div", undefined, box)
    message.setAttribute("role", "status")
    var generation = 0

    function sync() {
      relations.parentElement.hidden = cues.parentElement.hidden = mode.selectedIndex !== 1
    }

    // An edited plan makes the displayed estimate and the assessment out of date.
    function changed() {
      generation++
      message.replaceChildren()
      sync()
      if (preview) clearPreview()
    }
    mode.onchange = relations.oninput = cues.oninput = changed

    // Read the form like the console does. Report the line that cannot be used.
    function value() {
      if (mode.selectedIndex === 2) return "none"
      if (!mode.selectedIndex) return fields.goal.value.trim() ? "auto" : undefined
      var rows = relations.value.split(/[\n,]/).map(line => line.trim()).filter(Boolean).map(function(line) {
        var words = line.split(/\s+/)
        var at = words.length === 3 ? 1 : words.findIndex((word, i) => i > 0 && /^[a-z]+[A-Z]/.test(word))
        if (at < 1 || at === words.length - 1) throw new Error("Write each relation as type relation type. Check “" + line + "”.")
        return { name: words[at], from: words.slice(0, at).join(" ").toLowerCase(), to: words.slice(at + 1).join(" ").toLowerCase() }
      })
      if (!rows.length) throw new Error("Enter at least one relation, or choose another search plan.")
      var signals = cues.value.split(",").map(cue => cue.trim()).filter(Boolean)
      return { entities: Array.from(new Set(rows.flatMap(r => [r.from, r.to]))), relations: rows,
        cues: signals.length ? signals : rows.map(r => r.name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase()) }
    }

    // Keep one request at a time and drop answers to an older question.
    async function ask(trigger, waiting, work) {
      if (pending || trigger.disabled) return
      var ticket = ++generation
      var current = () => attached() && box.isConnected && ticket === generation
      trigger.disabled = true
      message.className = ""
      message.textContent = waiting
      try {
        await work(current)
      } catch (error) {
        if (!current()) return
        message.className = "error"
        message.textContent = error.message
      } finally {
        trigger.disabled = false
      }
    }

    if (policy.goalModels?.length) {
      var planner = field(actions, "Planning model", policy.goalModels.map(item => item.label))
      var plan = button(actions, "Plan now", () => ask(plan, "Planning from the goal…", async function(current) {
        if (!fields.goal.value.trim()) throw new Error("Enter a goal first.")
        var result = await request("deriveFocus", { goal: fields.goal.value.trim(), recipient: policy.goalModels[planner.selectedIndex].recipient }, true)
        if (!current()) return
        mode.selectedIndex = 1
        relations.value = result.focus.relations.map(r => r.from + " " + r.name + " " + r.to).join("\n")
        cues.value = result.focus.cues.join(", ")
        changed()
        message.textContent = "Review the relations before starting. " + result.inputTokens + " input · " + result.outputTokens + " output tokens."
      }), "tokens")
    }
    var assess = button(actions, "Assess starting point", () => ask(assess, "Reading what the wiki already states…", async function(current) {
      var params = { sources: picked.slice(), goal: fields.goal.value.trim() }
      var focus = value()
      if (focus) params.focus = focus
      var result = await request("assess", params, false, false)
      if (!current()) return
      if (!result.ok) throw new Error(result.error === "wiki_source_required" ? "Choose a wiki source to assess." : human(result.error))
      message.replaceChildren()
      renderReadiness(result.readiness, message)
      if (result.unexplained.length) el("p", "Often mentioned, not yet an entry · " + result.unexplained.join(", "), message)
      if (result.partial || result.skipped) el("p", "Not every page was read" + (result.skipped ? " · " + result.skipped + " skipped" : "") + ".", message)
    }), "search")
    el("p", "Plan now sends only the goal to the model. The assessment reads local pages and calls no model.", box).className = "muted"
    sync()
    return value
  }

  // Show the reason next to the score, because the weights are only a rule of thumb.
  function renderReadiness(result, host) {
    if (!result || result.level === "unknown") {
      el("p", "No readable wiki pages to assess.", host)
      return
    }
    var levels = {
      recommended: "A starting ontology is recommended. This run can build one from the wiki, or you can import a reviewed one first.",
      helpful: "A starting ontology would help. The wiki states only part of what the goal needs.",
      not_needed: "No starting ontology is needed. The wiki already states most of it."
    }
    var line = row(host)
    var badge = el("span", "Need " + result.score + "/100", line)
    badge.className = "badge"
    if (result.level === "not_needed") badge.dataset.state = "completed"
    el("span", levels[result.level], line)
    var labels = { relations: "Goal relations already stated", names: "Recurring names that are entries", connections: "Entries linked to another entry" }
    var list = el("ul", undefined, host)
    result.parts.forEach(part => el("li", labels[part.name] + " · " + part.known + " of " + part.total, list))
    if (!result.focused) el("p", "Not compared with the goal. Plan now or enter relations for a goal-specific score.", host).className = "muted"
  }

  // Load only local profile metadata. Contact sources only on explicit preview or start.
  async function sourcePicker(host) {
    var token = StudioApi.token
    var version = navigationVersion
    var active = () => host.isConnected && wiki === currentWiki && session === StudioApi.mcpSession &&
      version === navigationVersion && token === StudioApi.token
    submit.disabled = true
    host.textContent = "Checking configured sources…"
    try {
      // Share the Studio request queue with the adjacent investigation list for offline reads only.
      var policy = await knowledgeRead("policy", {}, true)
      if (!active()) return
      if (!policy.ok) throw new Error(policy.error)
      host.replaceChildren()
      if (!policy.sources.length) {
        host.textContent = "No sources configured. Add a source to the Discovery profile and reopen this wiki."
        return
      }
      runControls()
      if (action === "start" && !policy.control) {
        host.textContent = "Discovery is read-only. Choose Sources to preview access."
        return
      }
      var boxes = []
      var invalidateGoal = policy.goalModels?.length ? goalSuggestions(policy) : null
      readFocus = focusEditor(inputs, policy)

      // Keep the goal label consistent with the currently selected tool permissions.
      function updateSelection() {
        picked = boxes.filter(b => b.checked).map(b => b.value)
        if (invalidateGoal) invalidateGoal()
        var writes = policy.sources.some(source => picked.includes(source.id) && source.writes?.length)
        fields.goal.parentElement.firstChild.nodeValue = writes ? "Goal (required for automatic writes)" : "Goal (optional)"
        submit.disabled = !picked.length
        if (!picked.length) status.textContent = "Choose a source to continue."
      }

      policy.sources.forEach(function(source) {
        var entry = el("div", undefined, host)
        var box = check(entry, source.id)
        box.value = source.id
        box.checked = picked === null || picked.includes(source.id)
        boxes.push(box)
        var kind = source.stagedSource ? "Staged source · " + source.stagedSource : source.wiki ? "Current wiki · " + source.wiki.scope : source.importSource ? "Studio import · " + source.importSource : source.document ? "Document" : "MCP"
        el("span", kind + " · " + source.domain, entry).className = "muted"
        if (source.writes?.length) el("p", "Automatic writes · " + source.writes.join(", ") + ". These tools are skipped when the goal is blank.", entry)
        if (source.restriction) el("span", human(source.restriction), entry).className = "badge"
        box.onchange = function() {
          clearPreview()
          updateSelection()
        }
      })
      updateSelection()
    } catch (error) {
      if (active()) host.textContent = "Cannot read the Discovery profile. Reopen Sources to retry. " + error.message
    }
  }

  // Group advanced selectors separately from the question and graph layer.
  function configure() {
    preview = undefined
    inputs.replaceChildren()
    tuning.replaceChildren()
    options.open = false
    advanced.value = "{}"
    fields = {}
    readFocus = undefined
    sourceList = undefined
    form.hidden = false
    submit.disabled = false
    status.className = ""
    status.textContent = ""
    output.replaceChildren()
    showAction(action)
    if (["preview", "start"].includes(action)) {
      el("h4", "Choose sources", inputs)
      el("p", action === "preview" ? "Find relationships and check their evidence. Preview lists available reads without running tools or changing the wiki." :
        "Start a new run with the selected sources.", inputs).className = "muted"
      if (draft && !saved.fixedId && (!approved || approved[2] !== saved.draft)) {
        var custom = field(tuning, "Custom run ID", null, saved.draft === generated ? "" : saved.draft)
        custom.placeholder = generated
        custom.maxLength = 64
        custom.oninput = function() {
          var id = custom.value.trim() || generated
          var option = run.selectedOptions[0]
          if (saved.runs.some(item => item.runId === id) || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) || /^(constructor|prototype)$/i.test(id)) {
            custom.setCustomValidity("Use a new ID of up to 64 letters, numbers, underscores or hyphens, starting with a letter or number.")
            return
          }
          custom.setCustomValidity("")
          saved.draft = option.value = id
          option.textContent = "New · " + id
        }
      }
      sourceList = el("div", undefined, inputs)
      sourceList.className = "discovery-sources"
      sourcePicker(sourceList)
    }
    if (run.value && !draft) {
      var selectedId = field(tuning, "Selected run ID", null, run.value)
      selectedId.readOnly = true
      selectedId.onfocus = () => selectedId.select()
    }
    var main = row(inputs)
    if (action === "refresh") fields.sources = field(main, "Source IDs (comma separated)")
    if (["preview", "start", "refresh", "redirect", "clarify"].includes(action)) {
      fields.goal = field(main, action === "clarify" ? "Additional context" : "Goal" + (action === "redirect" ? "" : " (optional)"))
      fields.goal.placeholder = "For example, trace invoice failures"
      if (action === "preview") fields.goal.oninput = clearPreview
    }
    if (["preview", "start", "refresh"].includes(action)) fields.introduction = field(tuning, "Introduction (local ranking only)")
    if (action === "clarify") {
      fields.defer = field(main, "Question", ["Answer", "Defer"])
      fields.goal.placeholder = "Supply the missing context"
      fields.defer.onchange = function() {
        fields.goal.parentElement.hidden = fields.defer.value === "Defer"
      }
    }
    if (["policy", "preview", "start", "redirect", "refresh"].includes(action) ||
        action === "resume" && !saved.runs.find(item => item.runId === run.value)?.extend) {
      fields.calls = field(action === "policy" ? main : tuning, "Maximum calls")
      fields.calls.placeholder = "Profile limit"
    }
    // Keep local scheduling separate from the model and MCP call budget.
    if (["preview", "start", "resume", "refresh"].includes(action)) {
      ;[
        ["wikiBatchRounds", "Local rounds per pass", 1000, 5000],
        ["wikiCheckpointRounds", "Local rounds per checkpoint", 32, 64]
      ].forEach(function(setting) {
        var input = field(tuning, setting[1])
        input.type = "number"
        input.min = 1
        input.max = setting[3]
        input.step = 1
        input.placeholder = "Default " + setting[2] + " · max " + setting[3]
        fields[setting[0]] = input
      })
    }
    if (action === "resume") {
      var selected = saved.runs.find(item => item.runId === run.value)
      if (selected?.extend) {
        var extension = selected.extend
        fields.calls = field(main, "New maximum calls", null, extension.minimum)
        fields.calls.type = "number"
        fields.calls.required = true
        fields.calls.min = extension.minimum
        fields.calls.max = extension.maximum
        el("p", "Increase the call limit to continue before " + new Date(extension.deadline).toLocaleTimeString() +
          ". Profile maximum · " + extension.maximum, inputs)
      } else fields.approval = field(main, "Approval ID (when required)")
    }
    if (action === "refresh") fields.incremental = field(main, "Refresh mode", ["Full", "Reuse current revisions"])
    if (action === "query") {
      fields.question = field(main, "Question")
      fields.question.placeholder = "What does invoice map to?"
      fields.layer = field(main, "Graph layer", ["all", "conceptual", "technical", "functional", "cross-source", "evidence", "uncertainty"])
      var labels = ["All findings", "Concepts", "Technical", "Workflows", "Across sources", "Evidence", "Uncertain claims"]
      Array.from(fields.layer.options).forEach((option, i) => option.textContent = labels[i])
      fields.evidence = field(tuning, "Observation ID")
      fields.predicate = field(tuning, "Predicate")
      if (!graphOnly) fields.workflow = field(tuning, "Workflow starting step")
      fields.domain = field(tuning, "Domain")
      fields.source = field(tuning, "Source")
      fields.subject = field(tuning, "Subject")
      fields.asOf = field(tuning, "As of (epoch ms)")
    }
    if (["correct", "review"].includes(action)) {
      fields.claim = field(main, "Claim ID")
      fields.reviewer = field(main, "Reviewer")
      fields.revision = field(tuning, "Review revision from history", null, revision || "")
      if (action === "correct") fields.value = field(main, "Corrected identifier")
      else fields.decision = field(main, "Decision", ["sustained", "dismissed"])
    }
    if (action === "export") {
      fields.format = field(main, "Format", ["json", "markdown", "graph", "jsonld", "rdf", "turtle"])
      var formats = ["JSON", "Markdown", "Graph (JSON)", "JSON-LD", "RDF (N-Triples)", "Turtle"]
      Array.from(fields.format.options).forEach((option, i) => option.textContent = formats[i])
      el("p", "Download documented findings to this device. Saved files remain available after access changes.", inputs).className = "muted"
    }
    form.classList.toggle("discovery-compact", ["status", "history"].includes(action))
  }

  // Follow one directed edge at a time through the same scoped query endpoint.
  function follow(claim, time) {
    choose("query")
    options.open = true
    fields.domain.value = claim.targetDomain || claim.domain
    fields.source.value = claim.targetSource || claim.source
    fields.subject.value = claim.object
    if (typeof time === "number") fields.asOf.value = String(time)
    dispatch()
  }

  // Show eligibility next to the exact source the user selected.
  function renderPreview(result) {
    if (action === "policy") {
      el("h4", "Up to " + result.maxCalls + " reads · " + result.seconds + " seconds · " + (result.control ? "Controls enabled" : "Read only"), output)
      if (result.exploration) el("p", "Exploration model · " + result.exploration, output)
      result.sources.forEach(function(source) {
        var scope = source.tools ? source.tools.join(", ") : source.wiki ? "Wiki pages" : source.templates + " configured templates"
        el("p", source.id + " · " + source.domain + " · " + (source.restriction || scope), output)
      })
      return
    }
    preview = result
    Array.from(sourceList.children).forEach(function(entry) {
      var id = entry.querySelector("input").value
      var inventory = result.inventory.find(item => item.source === id)
      if (!inventory) return
      var skipped = result.skipped.find(item => item.source === id)
      var label = skipped ? human(skipped.reason) : inventory.eligible + " eligible of " + inventory.inspected + " inspected"
      var count = el("span", label, entry)
      count.className = "badge discovery-estimate"
      if (inventory.eligible) count.dataset.state = "completed"
    })
    var report = el("div", undefined, inputs)
    report.className = "discovery-estimate"
    result.inventory.filter(item => item.files).forEach(function(item) {
      el("p", item.source + " · " + studioCount(item.files.length, "file") + " · revision " + item.revision.slice(0, 10), report)
      if (item.currentRevision !== item.revision) el("p", "A newer revision is available. Review it in Configure.", report)
      technical(item.files, report, "Selected files")
    })
    result.inventory.filter(item => item.methods).forEach(function(item) {
      if (item.methods.includes("adaptive")) {
        if (item.omitted.goal_required) {
          el("p", item.source + " · Skipped without a goal · " + item.writes.join(", "), report)
          if (!item.eligible) return
        }
        el("p", item.source + " · " + item.eligible + (item.eligible === 1 ? " authorized tool" : " authorized tools"), report)
        if (item.omitted.read_only_goal) el("p", "Skipped for read-only goal · " + item.omitted.read_only_goal, report)
        var granted = (item.writes || []).filter(name => result.eligible.includes(item.source + "/" + name))
        if (granted.length) el("p", "Automatic writes · " + granted.join(", "), report)
        return
      }
      el("p", studioCount(item.pages, "eligible page") + " · " + item.excluded + " excluded · " +
        studioCount(item.batches, "batch", "batches") + " · " + item.methods.join(", "), report)
    })
    if (result.goalRequired) {
      el("p", "Enter a goal and preview again. All available tools have automatic write access. For blank-goal discovery, select a read-only tool or add eligible wiki pages.", report).className = "error"
    } else if (!result.eligible.length) {
      el("p", "No approved reads. Check source permissions or review the imported page for this run.", report)
    } else {
      var total = result.maxCalls + (result.maxCalls === 1 ? " call" : " calls")
      var publication = result.publish ? "Documented findings may be published to the wiki." : "Markdown publication is off."
      el("p", "Up to " + total + " · " + result.seconds + " seconds. " + (result.control ? publication : "Read only."), report)
      if (result.control && draft) {
        showAction("start")
        if (result.requireApproval) el("p", "This run pauses for approval before reading.", report)
      } else if (result.control) {
        el("p", "Choose New run to start separately, or Refresh evidence to update the selected run.", report)
      }
    }
    if (result.focus) el("p", "Looks for " + result.focus.relations.map(r => r.from + " " + r.name + " " + r.to).join(", "), report)
    else if (result.focusPending) el("p", "Plans what to look for with the first model call.", report)
    if (result.modelRole) {
      el("p", result.exploration + " · Up to " + result.maxModelCalls + " model calls · " + result.maxTokens +
        " reserved tokens · " + (result.maxCostUsd === null ? "Cost unknown" : "Up to USD " + result.maxCostUsd), report)
    }
    var tools = disclosure(report, "Available reads and exclusions")
    result.eligible.forEach(name => el("div", name, tools))
    result.inventory.forEach(function(item) {
      Object.keys(item.omitted).forEach(reason => el("div", item.source + " · " + human(reason) + " · " + item.omitted[reason], tools))
    })
    result.skipped.forEach(item => el("div", item.source + " · " + human(item.reason), tools))
  }

  // Review the selected generation without carrying form values across runs or sessions.
  function reviewFindings(generation) {
    if (pending || !attached()) return
    var runId = run.value
    form.hidden = true
    output.replaceChildren()
    var host = el("section", undefined, output)
    host.className = "guided-review"
    var heading = row(host)
    withIcon(el("h3", "Review findings", heading), "check")
    button(heading, "Back to overview", () => openView("status"), "back")
    var message = el("p", "", host)
    message.setAttribute("role", "status")
    var assessment = el("p", "", host)
    assessment.className = "muted"
    var followUps = el("div", undefined, host)
    followUps.setAttribute("role", "status")
    var body = el("div", undefined, host)
    var category
    var budget = 5
    var visited = []
    var answers = 0
    var investigations = 0
    var remaining
    var reviewer = ""
    var busy = false
    var started = false
    var active = () => attached() && host.isConnected && run.value === runId

    // Reload after every decision so no second question can use an obsolete writer revision.
    async function loadQuestion() {
      if (busy || !active()) return
      busy = true
      body.replaceChildren()
      message.textContent = "Checking findings…"
      try {
        var result = await request("guided", { runId: runId, category: category, skip: visited }, false, true)
        if (!active()) return
        if (!result.ok) throw new Error(result.error)
        if (result.generation !== generation) throw new Error("Run changed. Reopen the overview.")
        message.textContent = ""
        assessment.textContent = result.summary
        remaining = result.counts
        if (!started) setup(result)
        else if (!result.item || visited.length >= budget) finish()
        else question(result.item)
      } catch (error) {
        if (!active()) return
        message.textContent = "Could not load findings. " + error.message
        button(body, "Retry", loadQuestion, "refresh")
      } finally {
        busy = false
      }
    }

    // Offer all pending questions or an explicit category, including previous opinions.
    function setup(result) {
      result.notices.forEach(note => el("p", note, body).className = "muted")
      if (!result.categories.length) {
        el("p", "No findings need review for this run.", body)
        return
      }
      el("p", "Review saved evidence offline. Running a follow-up requires separate confirmation. Skipping leaves a question open.", body)
      var summary = row(body)
      result.categories.forEach(name => el("span", name + " · " + result.counts[name], summary).className = "badge")
      var controls = row(body)
      var options = result.categories.slice()
      if (result.total) options.unshift("All pending")
      var filter = field(controls, "Review category", options)
      var size = field(controls, "Question limit", ["5", "10", "20"], String(budget))
      button(controls, "Start guided review", function() {
        category = filter.value === "All pending" ? undefined : filter.value
        budget = Number(size.value)
        started = true
        loadQuestion()
      }, "play")
    }

    // Explicitly separate session progress from durable decisions.
    function finish() {
      body.replaceChildren()
      message.textContent = "Review complete · " + answers + " saved · " + (visited.length - answers - investigations) +
        " skipped" + (investigations ? " · " + studioCount(investigations, "follow-up") : "")
      if (remaining.Investigations && category !== "Investigations") {
        el("p", "Choose Review more → Investigations to check follow-ups for this run.", body)
      }
      button(body, "Review more", function() {
        started = false
        category = undefined
        visited = []
        answers = 0
        investigations = 0
        loadQuestion()
      }, "refresh")
    }

    // Keep clips, competing evidence and the effect of the selected answer together.
    function question(item) {
      var progress = row(body)
      el("strong", "Question " + (visited.length + 1) + " of up to " + budget, progress)
      el("span", item.category, progress).className = "badge"
      el("span", item.related + " related claims" + (item.relevant ? " · Matches goal" : ""), progress).className = "muted"
      var title = el("h4", item.question, body)
      title.tabIndex = -1
      title.focus()
      el("strong", item.statement, body)
      el("p", item.source + (item.target ? " → " + item.target : "") + " · " + human(item.reason || item.state), body).className = "muted"
      item.evidence.forEach(function(ref) {
        var entry = el("div", undefined, body)
        entry.className = "guided-evidence"
        el("strong", (ref.counter ? "Counterevidence" : "Evidence") + " · " + ref.source +
          (ref.line ? " · Line " + ref.line : ""), entry)
        el("p", ref.excerpt || ref.statement || ref.id, entry)
      })
      if (item.moreEvidence) el("p", "Showing a sample. Open the full evidence before deciding.", body)
      if (typeof item.confidence === "number") el("p", "Estimated confidence · " + Math.round(100 * item.confidence) + "%", body)
      var inspect = button(body, "Inspect full evidence", inspectEvidence, "ontology")
      var evidence = el("div", undefined, body)
      evidence.setAttribute("role", "status")

      // Expand the original records in place so checking the evidence keeps the draft intact.
      async function inspectEvidence() {
        if (busy || !active() || inspect.disabled) return
        inspect.disabled = true
        evidence.textContent = "Loading evidence…"
        try {
          var detail = await request("query", { runId: runId, view: "ontology", browse: "detail", id: item.claim }, false, true)
          if (!active() || !evidence.isConnected) return
          if (!detail.ok) throw new Error(detail.error)
          if (detail.generations.at(-1)?.started !== generation) throw new Error("Run changed. Reopen Review findings.")
          evidence.replaceChildren()
          structuredResult(detail.evidence, evidence)
          button(evidence, "Open in ontology", () => navigate("Ontology", true, undefined, runId + "/" + item.claim), "ontology")
          inspect.hidden = true
        } catch (error) {
          if (active() && evidence.isConnected) evidence.textContent = "Evidence unavailable. " + error.message
        } finally {
          inspect.disabled = false
        }
      }
      el("p", item.detail, body)
      var controls = row(body)
      var choice
      var author
      var note
      var replacement
      var save
      if (item.actions.length) {
        choice = field(controls, "Your answer", ["Choose an answer"].concat(item.actions.map(a => a.label)))
        author = field(controls, "Reviewer", null, reviewer)
        note = field(controls, "Additional context (optional)")
        note.maxLength = 500
        replacement = field(controls, "Corrected identifier")
        var reason = field(controls, "Reason")
        reason.maxLength = 500
        if (item.category !== "Investigations") {
          el("p", "Reviewer names and notes may be visible to others. Leave out sensitive information.", body).className = "muted"
        }
      } else el("p", "Read-only. Saving requires write access and permission for this action.", body)
      var footer = row(body)
      if (choice) {
        save = button(footer, "Save and next", submitAnswer, "save")
        choice.onchange = function() {
          var action = item.actions[choice.selectedIndex - 1]
          var op = action?.operation
          author.parentElement.hidden = !op || op === "ontology.review" || op === "ontology.investigate"
          note.parentElement.hidden = op !== "discovery.feedback"
          reason.parentElement.hidden = op !== "ontology.curate"
          replacement.parentElement.hidden = op !== "discovery.correct"
          save.disabled = !op
        }
        choice.onchange()
      }
      button(footer, "Skip", () => advance(false), "move")
      button(footer, "End review", finish, "stop")

      // Never replay a mutation on retry. Only the next question is fetched again.
      function advance(savedAnswer) {
        if (!active() || busy) return
        visited.push(item.id)
        if (savedAnswer) answers++
        loadQuestion()
      }

      // Existing writers enforce attribution, scope, revision and proposal validity.
      async function submitAnswer() {
        var action = item.actions[choice.selectedIndex - 1]
        if (busy || !action || !active()) return
        var params = Object.assign({}, action.params)
        var discovery = action.operation.startsWith("discovery.")
        var online = action.operation === "ontology.investigate"
        reviewer = author.value.trim()
        if (discovery) params.reviewer = reviewer
        if (action.operation === "discovery.correct") params.value = replacement.value.trim()
        if (action.operation === "discovery.feedback") params.note = note.value.trim()
        if (action.operation === "ontology.curate") {
          params.author = reviewer
          params.note = reason.value.trim()
        }
        if (discovery && (!reviewer || params.value === "") || !discovery && (params.author === "" || params.note === "")) {
          message.textContent = "Complete the required fields before saving."
          return
        }
        var validId = value => /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value) && !/^(constructor|prototype)$/i.test(value)
        if (discovery && (!validId(reviewer) || params.value && !validId(params.value))) {
          message.textContent = "Use identifiers of up to 64 letters, numbers, underscores or hyphens, starting with a letter or number."
          return
        }
        busy = true
        var enabled = panel.querySelectorAll("input:enabled, select:enabled, button:enabled")
        enabled.forEach(control => control.disabled = true)
        var committed = false
        try {
          var prompt = online ? action.confirmation + " Run the targeted follow-up for “" + item.statement + "”?" :
            "Save “" + action.label + "” for " + runId + " in " + wiki.name + "?"
          if (!await askConfirmation(prompt) || !active()) return
          message.textContent = online ? "Running follow-up…" : "Saving decision…"
          var op = action.operation.split(".")[1]
          var result = discovery ? await request(op, params, true, true) :
            await StudioApi.wiki("knowledge/" + op, "POST", { params: params, confirm: true })
          if (!active()) return
          if (!result.ok) throw new Error(result.error)
          if (online) {
            el("p", result.followUp.message, followUps)
            if (result.followUp.status === "not_run") {
              message.textContent = "No investigation ran. The queue decision is unchanged."
              return
            }
            investigations++
            if (result.runId === runId && result.generation) generation = result.generation
          }
          committed = true
          // Studio serializes access to a wiki. Refresh the shared queue before requesting another view.
          if (refreshQueue) await refreshQueue()
          if (!active()) return
          if (discovery || online) {
            var inventory = await request("runs", {}, false, true)
            if (active() && inventory.ok) saved.runs = inventory.runs
          }
        } catch (error) {
          if (!active()) return
          if (online) {
            if (refreshQueue) refreshQueue()
            message.textContent = "Check Discovery and the investigation queue before retrying. " + error.message
            if (!committed) body.replaceChildren()
          } else if (committed) receipt.textContent = "Decision saved. Reload Discovery to refresh run controls."
          else message.textContent = error.message === "revision_conflict" ?
            "The review changed. Return to the overview and reopen Review findings." :
            "Check your answer and permissions. " + error.message
        } finally {
          busy = false
          enabled.forEach(control => control.disabled = false)
          if (active()) runControls()
        }
        if (committed) advance(!online)
      }
    }

    loadQuestion()
  }

  // Explain a context stop and list what the operator can change, with the most direct step first.
  function renderContextLimit(result) {
    var limit = result.contextLimit
    var box = el("section", undefined, output)
    box.className = "discovery-warning"
    withIcon(el("h4", limit.kind === "partial" ? "Some excerpts exceeded the context limit" : "Run stopped at the context limit", box), "info")
    el("p", limit.message, box)
    el("p", studioCount(result.observations, "observation") + " saved before " + (limit.kind === "partial" ? "the run finished." : "the stop."), box)
    el("strong", "What to do next", box)
    var steps = el("ol", undefined, box)
    limit.steps.forEach(step => el("li", step, steps))
    if (graphOnly || !saved.control || !wiki.discoveryManaged) return
    button(row(box), "Open Configure", function() {
      var editor = content.querySelector(".discovery-editor")
      if (!editor) return navigate("Discovery")
      if (!editor.open) editor.querySelector(".disclosure-toggle").click()
      editor.scrollIntoView({ block: "start" })
      editor.querySelector(".disclosure-toggle").focus()
    }, "edit")
  }

  // Keep the outcome and the next step visible before operational details.
  function renderRun(result) {
    var counts = result.counts || {}
    var header = row(output)
    var issue = result.incompleteReason
    var badge = withIcon(el("span", issue ? "Incomplete" : human(result.status), header), issue ? STATE_ICONS.failed : STATE_ICONS[result.status] || "clock")
    badge.className = "badge"
    badge.dataset.state = issue ? "failed" : result.status
    if (!graphOnly && result.status === "completed") {
      button(header, "Review findings", () => reviewFindings(result.generation), "check")
    }
    if (result.contextLimit) renderContextLimit(result)
    // Skipped excerpts can accompany a different stop, so report both.
    if (issue && (!result.contextLimit || result.contextLimit.kind === "partial" && issue !== "partial_extraction")) {
      var tips = {
        unapproved: "The model chose a tool outside the current list. Review the selected tools or try another model.",
        invalid_arguments: "The model supplied arguments the tool cannot accept. Review the tool schema or narrow the goal.",
        duplicate_call: "The model repeated a previous request. Try a more specific goal.",
        invalid_decision: "The model returned an invalid decision. Try another model.",
        response_limit: "A reply exceeded the size limit and was discarded. Narrow the goal to fewer items or fields, or request smaller pages.",
        claims_rejected: "No proposed relationships passed validation. Review the rejection reasons before reprocessing.",
        missing_explanation: "The model returned no findings and gave no explanation. Try reprocessing the saved evidence.",
        mcp_read_only: "The server rejected a write. Use a read-only goal and review the selected tools.",
        mcp_tool_error: "The tool reported an error. Check its inputs and server permissions.",
        unread_items: "Some listed items were not read. Narrow the goal to part of the list, or check the run token limit in Configure, then use New run."
      }
      // A deadline keeps its saved evidence, so report progress and the way to continue.
      if (issue === "deadline") {
        var review = result.exploration?.consolidation
        var canContinue = result.exploration?.canReprocess && saved.control && !graphOnly
        tips.deadline = "Time limit reached" + (review ? " · " + review.cursor + " of " + review.total + " excerpts reviewed" : "") + ". " +
          (canContinue ? "Use Reprocess saved evidence to continue with a new budget." : "Review the failed rounds below.")
      }
      el("p", tips[issue] || "Exploration stopped · " + human(issue) + ". Review the failed rounds below.", output).className = "error"
    }
    if (result.reason === "no_safe_tools" && result.exploration) {
      el("p", "No eligible pages or tools were scheduled. Choose New run and preview the sources. Tools with automatic write access require a goal.", output)
    }
    if (result.reason === "unchanged") {
      el("span", "Sources unchanged · No new investigative calls", header)
      button(output, "Open ontology", () => navigate("Ontology", true, undefined, result.runId), "ontology")
      return
    }
    var scope = result.sources ? result.sources.join(", ") : "All configured sources"
    el("span", scope + " · " + result.explored + " explored · " + result.reused + " reused · " + result.eligible + " eligible", header)
    if (result.family) {
      var reuse = result.family
      el("p", reuse.reused + " reused extractions · " + (reuse.unmatched || 0) + " unmatched · " +
        reuse.abstentions + " reused abstentions · " + (reuse.rejectedCandidates || 0) + " rejected candidates", output)
      el("p", reuse.reservedCalls + " calls reserved · " + result.modelCalls + " wiki model calls made", output)
    }
    if (result.familyDelta) technical(result.familyDelta, output, "Structural matches and unresolved mappings")
    var metrics = el("div", undefined, output)
    metrics.className = "metrics discovery-metrics"
    ;[[counts.documented || 0, "Documented"], [counts.candidate || 0, "Tentative"],
      [counts.disputed || 0, "Disputed"], [result.calls + " / " + result.limit, "Calls used"]].forEach(function(item) {
      var card = el("section", undefined, metrics)
      el("strong", item[0], card)
      el("span", item[1], card)
    })
    if (result.conflict) el("p", "Publication conflict. Review history and preserve local edits.", output).className = "error"
    if (result.uncertain) el("p", "Unsettled reservation. Check status before resuming.", output)
    if (result.passageCoverage) {
      var scan = result.passageCoverage
      el("p", "RFC scan · " + scan.examined + " of " + scan.total + " passages examined · " +
        scan.windows + " windows · " + scan.excluded + " excluded · " + scan.modelExamined +
        " examined by the model" + (scan.complete ? "" : " · Incomplete scan"), output)
    }
    if (result.focus) {
      var plan = disclosure(output, "Search plan and starting point")
      result.focusCoverage.relations.forEach(r => el("p", r.from + " " + r.name + " " + r.to + " · " + studioCount(r.links, "link"), plan))
      el("p", result.focusCoverage.entities.map(e => studioCount(e.found, e.name + " name", e.name + " names")).join(" · ") + " found by the model in this run", plan).className = "muted"
      if (result.readiness) renderReadiness(result.readiness, plan)
    } else if (result.exploration?.focusError) {
      el("p", "The goal was not planned · " + human(result.exploration.focusError) + ". The run continued without a search plan.", output)
    }
    if (result.exploration) {
      var details = result.exploration
      if (details.consolidation) {
        var phase = details.consolidation
        el("p", (phase.reprocess ? "Reprocessing" : "Consolidation") + " · " + phase.cursor + " of " +
          phase.total + " excerpts reviewed · " + phase.batches + (phase.batches === 1 ? " batch" : " batches") + " this generation", output)
      }
      if (details.claims) {
        var claims = details.claims
        el("p", "Claims · " + claims.proposed + " proposed · " + claims.accepted + " accepted · " + claims.rejected + " rejected", output)
        Object.keys(claims.reasons).forEach(function(reason) {
          el("p", human(reason) + " · " + claims.reasons[reason], output).className = "muted"
        })
      }
      ;(details.calls || []).filter(call => call.error === "response_limit" && call.maxResponseBytes).forEach(function(call) {
        el("p", call.source + "/" + call.name + " · Discarded " + call.receivedBytes.toLocaleString() +
          " bytes · Per-call limit " + call.maxResponseBytes.toLocaleString() + " bytes", output)
      })
      el("p", details.inspected + " of " + details.samples + " excerpts examined · " + result.modelCalls +
        " model calls" + (details.truncated ? " · Source sampling was truncated" : ""), output)
      ;(details.listCoverage || []).forEach(function(list) {
        el("p", list.source + " · " + list.read + " of " + list.total + (list.limited ? "+" : "") + " listed items read · " + list.field +
          (list.unread.length ? " · Not read: " + list.unread.join(", ") + (list.total - list.read > list.unread.length ? "…" : "") : ""), output)
      })
      var coverage = details.sampleCoverage
      if (coverage && details.samples) {
        var progress = coverage.complete ? "All saved excerpts examined" : coverage.remaining + " saved excerpts left"
        if (coverage.pendingReview && coverage.complete) progress += " · More extraction pending"
        if (coverage.pendingReview) progress += " · " + coverage.refreshesLeft + " refreshes available"
        el("p", progress, output)
      }
      if (details.gap) el("p", "Open question · " + details.gap, output)
    }
    if (result.gap) {
      var gap = el("div", undefined, output)
      gap.className = "discovery-gap"
      var label = result.exploration ? "Evidence gaps" : "Question " + result.gap.status
      var reasons = result.gap.reasons.filter(reason => reason !== "unresolved").map(reason => human(reason))
      if (reasons.length) label += " · " + reasons.join(", ")
      withIcon(el("strong", label, gap), "info")
      if (result.questions) result.questions.forEach(q => el("span", q, gap))
      if (!result.exploration && result.gap.status === "pending") button(gap, "Answer or defer", () => choose("clarify"), "edit")
    } else if (result.questions) {
      result.questions.forEach(q => el("p", q, output))
    }
    var next = row(output)
    if (result.exploration?.canReprocess && saved.control && !graphOnly) {
      button(next, "Reprocess saved evidence", () => dispatch(result.revision), "refresh")
    }
    if (result.approval) {
      el("span", "Awaiting approval for " + result.requested.join(", "), next)
      button(next, "Review and resume", function() {
        choose("resume")
        fields.approval.value = result.approval
        dispatch()
      }, "check").classList.add("primary")
    } else if (result.status === "paused" || result.status === "completed" &&
        resumable(saved.runs.find(item => item.runId === result.runId))) {
      button(next, "Resume run", () => choose("resume"), "play")
    } else if (result.status === "completed" && saved.control && !graphOnly) {
      el("p", issue ? "Review any external changes before starting a new run." :
        "This run is complete. Choose Refresh evidence to check for changes or New run to investigate another goal.", next)
    }
    if (result.observations) {
      button(next, "Open ontology", () => navigate("Ontology", true, undefined, result.runId), "ontology")
      button(next, "View evidence", () => openView("query", "evidence"), "graph").classList.add("primary")
      if (counts.candidate || counts.disputed || counts.stale) button(next, "Review uncertainty", () => openView("query", "uncertainty"), "search")
    }
    if (result.study) renderStudy(result)
    var usage = disclosure(output, "Run details and usage")
    el("p", human(result.reason || result.status) + " · " + result.failures + " failures · " + result.observations + " observations", usage)
    if (typeof result.verified === "number") el("p", result.verified + " documented at completion · " + result.remaining + " remaining", usage)
    el("p", (counts.stale || 0) + " stale · freshness window " + result.freshnessSeconds + " s", usage)
    if (result.budget) el("p", result.budget.received + " bytes received · " + result.budget.workload +
      " workload units · " + (result.callsPerFact === null ? "No current verified facts" : result.callsPerFact.toFixed(2) + " calls per current fact"), usage)
    if (result.budget?.role) {
      var used = result.budget
      el("p", "Model · " + used.role + " · " + used.childTokens + " tokens reserved · " +
        (used.inputTokens === undefined ? "Usage unavailable" : used.inputTokens + " input · " + used.outputTokens + " output") +
        (used.childCost === null ? " · Cost unknown" : " · USD " + used.childCost + " reserved") +
        (used.estimatedCostUsd === undefined ? "" : " · Estimated USD " + used.estimatedCostUsd), usage)
    }
    if (result.planning) el("p", "Planning · " + result.planning.status + " · " + result.planning.reserved + " tokens reserved", usage)
    if (result.skipped) result.skipped.forEach(item => el("p", item.source + " · " + human(item.reason), usage))
    // Reused files have no new investigation round.
    if (result.reusedPartial?.length) {
      result.reusedPartial.forEach(function(item) {
        el("p", item.source + "/" + item.file + " · partial coverage from a previous run", output)
      })
    }
    if (result.rounds?.length) {
      var rounds = disclosure(output, "Investigations and provisional gains")
      result.rounds.forEach(function(r) {
        el("p", r.source + "/" + (r.file || r.tool) + (r.truncated ? " · partial coverage" : "") + " · " + r.route + " · " + (r.ok ? "+" + r.gained + " −" + r.lost : "failed · " + human(r.error || "unavailable")), rounds)
      })
    }
  }

  // Show what the paths of a goal found, what the check removed and what is still open.
  function renderStudy(result) {
    var study = result.study
    var box = disclosure(output, "Paths explored and findings checked")
    el("p", studioCount(study.paths, "path") + " explored · " + studioCount(study.checked, "finding") + " checked · " +
      studioCount(study.setAside.length, "finding") + " set aside or corrected", box)
    if (study.callLimit) el("p", "The call limit ended this study early. Raise Calls in the profile, then start a new run.", output)
    if (study.failed > (study.cut || 0)) el("p", studioCount(study.failed - (study.cut || 0), "path") + " failed. Their excerpts were reviewed once, without this step.", box)
    if (study.cut) {
      el("p", studioCount(study.cut, "answer") + " did not fit the output limit. Raise Output tokens per call in the profile. Models that reason need more.",
        output)
    }
    if (study.proposed.length) el("p", "Relations added to the plan · " + study.proposed.join(", "), box)
    if (result.fit) {
      el("p", "Fit with what was known · " + studioCount(result.fit.knownNames, "known name") + " · " +
        studioCount(result.fit.newNames, "new name") + (result.fit.newClasses.length ? " · new classes " + result.fit.newClasses.join(", ") : ""), box)
    }
    study.gaps.forEach(g => el("p", "Open · " + g.from + " " + g.name + " " + g.to +
      (g.missing.length ? " · nothing stated for " + g.missing.join(", ") : " · nothing found"), box))
    var reasons = { notStated: "not stated", reversed: "stated the other way", turned: "direction corrected",
      notCurrent: "not current", generic: "not about a specific thing" }
    study.setAside.forEach(a => el("p", a.subject + " " + a.predicate + " " + a.object + " · " + (reasons[a.reason] || human(a.reason)), box))
  }

  // Keep the machine-readable receipt alongside the evidence trail.
  function render(result, params) {
    if (result.revision) revision = result.revision
    if (result.sources && typeof result.maxCalls === "number") renderPreview(result)
    if (typeof result.calls === "number") renderRun(result)
    if (result.steps) result.steps.forEach(function(step) {
      el("h3", step.subject, output)
      step.relations.forEach(r => el("p", r.predicate + " → " + r.value + " [" + r.evidence.join(", ") + "]", output))
    })
    if (result.intervals) {
      el("p", "Review revision " + result.revision, disclosure(output, "Revision details"))
      result.intervals.forEach(function(v) {
        var stats = v.claimDiagnostics
        el("p", new Date(v.generation).toISOString() + " → " + (v.until ? new Date(v.until).toISOString() : "current") +
          (stats ? " · " + stats.accepted + " accepted · " + stats.rejected + " rejected" : ""), output)
      })
      ;(result.feedback || []).forEach(function(f) {
        el("p", f.author + (f.authorBound ? " (bound)" : " (self-reported)") + " · " + f.claim +
          " · " + human(f.decision) + (f.note ? " · " + f.note : ""), output)
      })
      result.corrections.forEach(function(c) {
        var author = c.author + (c.authorBound ? " (bound)" : " (self-reported)")
        var reviewer = c.reviewer ? " by " + c.reviewer + (c.reviewerBound ? " (bound)" : " (self-reported)") : ""
        el("p", author + " · " + c.claim + " → " + c.value + " · " + c.status + reviewer, output)
      })
    }
    if (result.claims && result.claims.length === 0) el("p", "No matching claims.", output)
    if (result.claims) result.claims.forEach(function(c) {
      var edge = disclosure(output, "")
      edge.classList.add("discovery-edge")
      edge.open = params.layer === "evidence" || !!(fromOntology && fromOntology[2] === c.id)
      var title = edge.firstElementChild
      var label = el("span", c.subjectLabel || c.subject, title)
      var relation = c.predicate.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
      el("strong", " " + relation + " ", label)
      label.append(document.createTextNode(c.objectLabel || c.object))
      var state = el("span", c.state === "candidate" ? "Tentative" : human(c.state), title)
      state.className = "badge"
      state.dataset.state = c.state === "documented" ? "completed" : "running"
      var target = c.targetSource ? " → " + c.targetDomain + " / " + c.targetSource : ""
      var body = el("div", undefined, edge)
      el("p", c.domain + " / " + c.source + target + " · " + date(c.observed), body).className = "muted"
      if (c.reason) el("p", human(c.reason), body)
      if (c.kind) el("p", human(c.kind) + " · Confidence " + Math.round(c.confidence * 100) + "%", body)
      var ids = disclosure(body, "Evidence details")
      el("p", "Claim " + c.id, ids)
      el("p", "Predicate " + c.predicate, ids)
      el("p", "Evidence " + c.evidence.join(", "), ids)
      if (c.counterevidence?.length) el("p", "Counterevidence " + c.counterevidence.join(", "), ids)
      var links = row(body)
      ;(result.evidence || []).filter(o => c.evidence.includes(o.id))
        .forEach(function(o) {
          var citation = o.source + " / " + o.tool + (o.lineage ? " · " + o.lineage : "")
          if (o.excerpt) el("pre", o.excerpt, body)
          if (o.witness) {
            el("strong", stagedCitation(o.witness), body)
            stagedGitLink(links, o.witness.staged)
            el("pre", o.witness.excerpt, body)
          }
          if (o.passage) {
            citation = o.page + " · Line " + o.line + " · " + o.revision.slice(0, 10)
            button(links, "Open " + o.page, () => navigate("Pages", true, o.page), "pages")
            el("p", "Passage " + o.passage.passageId, ids)
            var excerpt = el("pre", "", body)
            excerpt.className = "discovery-citation"
            button(links, "Show line " + o.line, async function() {
              var page = await StudioApi.wiki("page?path=" + encodeURIComponent(o.page))
              if (!excerpt.isConnected || currentWiki !== wiki) return
              var text = page.content.slice(o.passage.charStart, o.passage.charEnd)
              var bytes = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text))
              var hash = Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("")
              excerpt.textContent = hash === o.passage.textHash ? text : "The cited line changed. Refresh this investigation."
            }, "pages")
          }
          if (o.staged) {
            citation = stagedCitation(o)
            stagedGitLink(links, o.staged)
            technical(o.staged, ids, "Staged passage")
          }
          if (o.imported) {
            el("p", "Imported revision " + o.imported.revision + " · reviewed by " + o.imported.reviewer + " (self-reported)", ids)
            citation = o.lineage + " · Line " + o.line + " · Reviewed by " + o.imported.reviewer + " (self-reported)"
            button(ids, "Inspect import job", () => jobDetail(o.imported.job), "jobs")
          }
          body.insertBefore(withIcon(el("div", citation), o.imported ? "pages" : "tokens"), ids)
        })
      ;(result.links || []).filter(link => link.claim === c.id || c.evidence.includes(link.evidence))
        .forEach(function(link) {
          var path = link.document.slice(4)
          var label = link.claim ? "Open summary" : "Open source"
          button(links, label, () => navigate("Pages", true, path), "pages").title = path
          el("p", label + " · " + path, ids)
        })
      if (!graphOnly && result.intervals) {
        button(links, "Correct claim", () => choose("correct", c.id))
        if (result.corrections.some(r => r.claim === c.id && r.status === "pending")) button(links, "Review correction", () => choose("review", c.id))
      }
      button(links, "Open in ontology", () => navigate("Ontology", true, undefined, params.runId + "/" + c.id + "/" + (params.asOf || "")), "ontology")
      button(links, "Explore " + c.object, () => follow(c, params.asOf), "graph")
    })
    if (result.more) button(output, "Next edges", function() {
      var page = JSON.parse(advanced.value)
      page.offset = (params.offset || 0) + result.claims.length
      advanced.value = JSON.stringify(page)
      dispatch()
    })
    var receipt = disclosure(output, "Operation receipt")
    structuredResult(result, receipt)
  }

  // Keep the run ID across views. Never carry advanced parameters between actions.
  function choose(name, claim, layer) {
    if (pending) return
    awaiting = undefined
    action = name
    configure()
    if (claim) fields.claim.value = claim
    if (layer) fields.layer.value = layer
  }

  // Discovery has its own durable reservation. Keep navigation and interrupts
  // independent of the ordinary serialized Studio request queue.
  function request(action, params, confirm, silent) {
    var path = "wikis/" + encodeURIComponent(wiki.id) + "/discovery/" + action
    return StudioApi.perform(path, "POST", { silent: silent }, signal =>
      StudioApi.send(path, "POST", { params: params, confirm: confirm }, signal))
  }

  // The form keeps its values, so a rejected start can be corrected and sent again.
  function showRunning(runId) {
    awaiting = runId
    form.hidden = true
    output.replaceChildren()
    status.className = "muted"
    status.textContent = "Running in the background. You can leave this page. Results open here when the run finishes."
  }

  // Add new runs to the picker without discarding a draft the operator is preparing.
  async function syncRuns() {
    var result = await knowledgeRead("runs", {}, true)
    if (!attached() || !result.ok) return
    saved.runs = result.runs
    result.runs.forEach(function(item) {
      var option = Array.from(run.options).find(entry => entry.value === item.runId)
      if (!option) {
        option = el("option", undefined, run)
        option.value = item.runId
      }
      option.textContent = item.runId + " · " + (item.incompleteReason ? "Incomplete" : human(item.status)) + " · " + date(item.started)
    })
    runControls()
  }

  // Show one job per run with its bars. Checkpoints and the log open in Activity details.
  function followJob(job, runId) {
    followed.set(runId, job.id)
    var card = el("section", undefined, live)
    card.className = "discovery-job"
    var heading = row(card)
    var title = withIcon(el("strong", "", heading), "jobs")
    var label = el("span", "", title)
    var phase = el("span", "", heading)
    phase.className = "badge"
    var bar = el("progress", undefined, card)
    bar.setAttribute("aria-label", "Discovery in progress")
    var meters = el("div", undefined, card)
    meters.className = "job-meters"
    var actions = row(card)
    button(actions, "View details", () => jobDetail(job.id), "info")
    var latest = job
    var listed = false
    var pause = button(actions, "Pause run", () => interrupt("pause"), "clock")
    var cancel = button(actions, "Cancel run", () => interrupt("cancel"), "stop")
    var note = el("span", "", actions)
    note.className = "muted"
    note.setAttribute("role", "status")

    // Confirm against the generation on screen. The engine rejects an older one.
    async function interrupt(name) {
      if (!await askConfirmation("Confirm " + name + " for " + runId + "?") || !attached() || !card.isConnected) return
      pause.disabled = cancel.disabled = true
      try {
        if (name === "cancel") {
          latest = await StudioApi.request("jobs/" + job.id + "/cancel", "POST", {})
        } else {
          var result = await request("pause", { runId: runId, generation: latest.progress.generation }, true, true)
          if (!result.ok) throw new Error(human(result.error))
        }
        note.textContent = name === "pause" ? "Pausing after the current call…" : "Cancelling…"
      } catch (error) {
        note.textContent = error.message
        update(latest)
      }
    }

    function update(next) {
      latest = next
      label.textContent = jobTitle({ operation: next.operation, params: { runId: runId } })
      phase.textContent = human(next.phase || next.status)
      phase.dataset.state = next.status
      var bars = jobMeters(next)
      renderJobMeters(meters, bars)
      bar.hidden = bars.some(meter => !meter.budget)
      var stopping = next.cancelRequested || next.progress && next.progress.status !== "running"
      cancel.disabled = !!stopping
      pause.disabled = !!stopping || !next.progress
      // The first checkpoint makes the run selectable elsewhere.
      if (next.progress && !listed) {
        listed = true
        syncRuns().catch(() => { listed = false })
      }
    }
    update(job)
    jobListeners.add({ id: job.id, host: card, update: update })
    job.finished.then(finished => settle(finished, runId, card)).catch(error => { if (attached()) receipt.textContent = error.message })
  }

  // Open the outcome only if the operator is still waiting for it on this run.
  async function settle(job, runId, card) {
    if (!attached()) return
    followed.delete(runId)
    var waiting = awaiting === runId && run.value === runId && !pending
    var result = job.result || {}
    if (waiting) card.remove()
    else {
      card.querySelectorAll("progress, .job-meters").forEach(node => node.remove())
      card.querySelector(".badge").textContent = human(job.status)
      card.querySelector(".badge").dataset.state = job.status
      var actions = card.lastElementChild
      actions.replaceChildren()
      button(actions, "View details", () => jobDetail(job.id), "info")
      if (job.progress) button(actions, "Open run", function() {
        if (pending) return
        card.remove()
        run.value = runId
        selectRun()
      }, "graph").classList.add("primary")
      button(actions, "Dismiss", () => card.remove(), "cross")
    }
    await syncRuns()
    if (!attached() || !waiting || awaiting !== runId || run.value !== runId || pending) return
    var known = saved.runs.some(item => item.runId === runId)
    if (job.status === "failed" || job.status === "unavailable") {
      // Nothing was reserved, so the same ID and the entered values can be used again.
      if (!known) {
        saved.draft = runId
        draft = true
        Array.from(run.options).find(item => item.value === runId).textContent = "New · " + runId
      }
      form.hidden = false
      awaiting = undefined
      runControls()
      status.className = "error"
      status.textContent = guidance[result.error] || job.warning || "Could not follow this run. See Activity for its outcome."
      return
    }
    // An unchanged refresh is not a checkpoint. Its receipt is the only record.
    if (result.reason === "unchanged") {
      choose("status")
      return render({ ...result, runId: runId }, { runId: runId })
    }
    openView("status")
  }

  // Reattach to running jobs after navigation or a page reload.
  async function reattach() {
    if (graphOnly) return
    var result = await StudioApi.background("jobs?wikiId=" + encodeURIComponent(wiki.id) + "&limit=20")
    if (!attached()) return
    result.items.filter(job => job.operation.startsWith("discovery.") && job.params?.runId && !terminalStates.includes(job.status))
      .forEach(function(job) {
        if (followed.has(job.params.runId)) return
        if (!jobPolls.has(job.id)) trackJob(job, wiki.id)
        job.finished = jobPolls.get(job.id)
        followJob(job, job.params.runId)
      })
  }

  // Download only the fresh, permission-filtered export returned to this view.
  function download(result, id) {
    var extensions = { markdown: "md", json: "json", graph: "graph.json", jsonld: "jsonld", rdf: "nt", turtle: "ttl" }
    var data = typeof result.data === "string" ? result.data : JSON.stringify(result.data, null, 2)
    var url = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }))
    var link = el("a", undefined, output)
    link.download = "discovery-" + id + "." + extensions[result.format]
    link.href = url
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    status.textContent = "Download requested for " + link.download
  }

  // Say what to do next for each known refusal, including one reported by a job.
  var guidance = {
    terminal_run: "This run cannot resume. Check its status, refresh completed evidence or choose New run.",
    lease_active: "The run is still processing a call. Check its status before resuming.",
    reprocess_unavailable: "No settled evidence is available. Check the run status and any pending calls.",
    revision_conflict: "The saved run changed. Check its status and try again.",
    goal_required: "Enter a goal before starting. All available tools have automatic write access.",
    run_missing: "Run unavailable. Select another saved run or choose New run.",
    run_deleted: "This run was deleted. Choose New run to start again.",
    already_started: "That ID is already in use or reserved. Choose New run or enter a different ID.",
    wiki_reindex_required: "Reindex this wiki in Maintenance, then preview again.",
    wiki_refresh_required: "Wiki evidence changed. Reindex and refresh the run.",
    scope_changed: "The profile changed. Choose a new run ID or restore the previous profile."
  }

  // Suppress stale completions and duplicate submissions, including during approval.
  async function dispatch(reprocessRevision) {
    if (pending || submit.disabled || !saved) return
    var reprocess = typeof reprocessRevision === "string"
    var invalid = form.querySelector("input:invalid")
    if (invalid) return invalid.reportValidity()
    pending = true
    var task = reprocess ? "refresh" : draft && action === "preview" && preview?.control && preview.eligible.length ? "start" : action
    var write = !["preview", "policy", "status", "history", "query", "export"].includes(task)
    var token = StudioApi.token
    var version = navigationVersion
    var active = () => panel.isConnected && wiki === currentWiki && session === StudioApi.mcpSession &&
      version === navigationVersion && token === StudioApi.token
    var elements = panel.querySelectorAll("input:enabled, select:enabled, button:enabled")
    elements.forEach(item => item.disabled = true)
    status.className = ""
    if (task === "preview") clearPreview()
    if (!reprocess) output.replaceChildren()
    try {
      var params = reprocess ? { reprocess: true, revision: reprocessRevision } : JSON.parse(advanced.value)
      if (!params || Array.isArray(params) || typeof params !== "object") throw new Error("Provide a JSON object.")
      params.runId = run.value.trim()
      if (task === "start") params.createOnly = true
      if (!params.runId && !["policy", "preview"].includes(task)) throw new Error("Select a saved run.")
      if (sourceList && !reprocess) {
        if (!picked?.length) throw new Error("Choose at least one source.")
        if ("sources" in params) throw new Error("Choose sources with the checkboxes and remove sources from the additional parameters.")
        params.sources = picked.slice()
      }
      Object.keys(reprocess ? {} : fields).forEach(function(key) {
        var value = fields[key].value
        if (task === "preview" && ["introduction", "wikiBatchRounds", "wikiCheckpointRounds"].includes(key)) return
        if (key === "goal" && fields.defer?.value === "Defer") return
        if (key === "layer") {
          if (value !== "all") params.layer = value
        } else if (key === "sources") {
          if (value.trim()) params.sources = value.split(",").map(id => id.trim())
        } else if (key === "defer") {
          if (value === "Defer") params.defer = true
        } else if (key === "incremental") params[key] = value !== "Full"
        else if (value.length) params[key] = ["calls", "asOf", "wikiBatchRounds", "wikiCheckpointRounds"].includes(key) ? Number(value) : value
      })
      // Additional parameters stay in charge when an operator writes the plan there.
      if (readFocus && ["preview", "start"].includes(task) && !("focus" in params)) {
        var focus = readFocus()
        if (focus) params.focus = focus
      }
      if (graphOnly && (params.workflow || params.instanceOf)) throw new Error("Use Discovery for workflow and membership queries.")
      if (task === "query" && !params.workflow && !params.instanceOf) params.view = "ontology"
      if (["correct", "review"].includes(task) && !params.revision) throw new Error("Open history to select a current claim.")
      if (write && writeReason()) throw new Error(writeReason())
      if (task === "resume" && !resumable(saved.runs.find(item => item.runId === run.value))) throw new Error("terminal_run")
      var scope = Array.isArray(params.sources) ? " using " + params.sources.join(", ") : ""
      var confirmation = reprocess ? "Reprocess saved evidence for " + params.runId + " in " + wiki.name +
        "? This starts a new generation with the approved model and a fresh budget. Model charges may apply. Existing findings are kept and no MCP tools are contacted." :
        operations[task][0] + " for " + params.runId + " in " + wiki.name + scope + "?"
      if (write && !await askConfirmation(confirmation)) {
        status.textContent = "Cancelled."
        return
      }
      if (!active()) return
      status.textContent = reprocess ? "Reprocessing saved evidence…" : task === "preview" ? "Checking available reads…" : write ? "Updating run…" : "Loading…"
      // These can take minutes. Submit a job and release the page.
      if (["start", "refresh", "resume"].includes(task)) {
        var job = await queue("discovery/" + task, { params: params, confirm: true, background: true })
        if (!active()) return
        if (task === "start") {
          saved.draft = undefined
          draft = false
          run.selectedOptions[0].textContent = params.runId + " · Running"
        }
        followJob(job, params.runId)
        showRunning(params.runId)
        return
      }
      var result = ["status", "history", "policy"].includes(task) ? await knowledgeRead(task, params, true) :
        await request(task, params, write, false)
      if (!active()) return
      if (!result.ok) throw new Error(result.error)
      var selected = saved.runs.find(item => item.runId === params.runId)
      if (write || task === "status" && selected && (selected.status !== result.status || selected.started !== result.generation)) {
        var updated = await loadDiscoveryRuns(run, params.runId, false)
        if (!active()) return
        saved = updated
        draft = false
      }
      if (write && typeof result.calls === "number") {
        action = "status"
        configure()
      }
      status.textContent = ""
      if (task === "query" && (params.question || params.workflow || params.instanceOf)) {
        status.textContent = result.answer === "unknown" ? "No supported answer for this query." : (result.answer || "").replace(/ \[[a-f0-9, ]+\]$/, "")
      }
      if (task === "export") download(result, params.runId)
      render(result, params)
      if (result.intervals && fromOntology) output.querySelector(".discovery-edge[data-open=true]")?.scrollIntoView({ block: "center" })
    } catch (error) {
      if (!active()) return
      status.className = "error"
      status.textContent = write && result?.ok ? "Run updated. Reopen Discovery to reload saved runs." :
        guidance[error.message] || error.message
    } finally {
      pending = false
      elements.forEach(item => item.disabled = false)
      if (active()) runControls()
    }
  }

  // Open a read view directly while keeping writes behind explicit confirmation.
  function openView(name, layer) {
    if (pending) return
    choose(name, null, layer)
    dispatch()
  }

  if (!graphOnly) {
    ;[["preview", "Sources", "tokens"], ["status", "Run overview", "stats"],
      ["query", "Findings", "graph"], ["history", "History", "clock"]].forEach(function(item) {
      tabs[item[0]] = button(sections, item[1], function() {
        if (item[0] === "preview") choose("preview")
        else openView(item[0])
      }, item[2])
    })
  }
  var fromOntology = /^history\/([A-Za-z0-9_-]+)\/([a-f0-9]{64})$/.exec(pane || "")
  operation.onchange = () => choose(operation.value || "preview")
  form.oninput = function() {
    if (action === "preview" && preview) clearPreview()
  }
  run.onchange = selectRun

  // Explicit links take precedence over the most recent saved run.
  async function initializeRuns() {
    form.hidden = true
    operation.disabled = true
    sections.querySelectorAll("button").forEach(control => control.disabled = true)
    status.textContent = "Loading runs…"
    try {
      var preferred = approved ? approved[2] : previous ? previous[1] : fromOntology ? fromOntology[1] : undefined
      saved = await loadDiscoveryRuns(run, preferred, !graphOnly, !!approved)
      if (!attached()) return
      generated = saved.draft
      operation.disabled = false
      sections.querySelectorAll("button").forEach(control => control.disabled = false)
      // Running jobs are optional context. Saved runs stay usable without them.
      try {
        await reattach()
      } catch (ignored) {}
      if (!attached()) return
      if (fromOntology && !graphOnly) {
        runControls()
        openView("history")
      } else {
        selectRun()
      }
    } catch (error) {
      if (!attached()) return
      status.textContent = "Cannot load saved runs. " + error.message
      button(status, "Retry", initializeRuns, "refresh")
    }
  }
  return initializeRuns()
}
