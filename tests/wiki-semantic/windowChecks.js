// Exercise resumed cursors without a live provider or labelled benchmark content.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

var state = { queue: [], observations: [{}], exploration: {
  allPassages: true, seen: [0], samples: [{}, {}, {}, {}],
  consolidation: { total: 4, cursor: 1, batches: 1, reprocess: true }
} }

// Persist every transition through JSON as the coordinator does between calls.
function transition(result) {
  MiniADiscoveryExploration.accept(state, { adaptive: true }, result)
  state = JSON.parse(JSON.stringify(state))
  return state.exploration
}

for (var retry = 0; retry < 3; retry++) {
  var x = transition({ error: "output_limit" })
  if (!x.compactScan || x.seen.length !== 1 || state.queue.pop() !== "@explore") throw "lost retry"
}
if (x.consolidation.cursor !== 2 || x.consolidation.deferredPostings !== 1) throw "deferral"
x = transition({ visible: [2, 3], rows: [] })
if (!x.consolidation.retryDeferred || x.consolidation.cursor !== 1 ||
    x.seen.includes(1) || state.queue.pop() !== "@explore") throw "inflated coverage"
x = transition({ visible: [1], rows: [] })
if (x.consolidation.cursor !== 4 || x.consolidation.deferredPostings || x.seen.length !== 4 ||
    state.queue.length) throw "revisit"

state.exploration.consolidation = { total: 4, cursor: 1, reprocess: true }
state.exploration.batchRetries = 2
if (transition({ error: "unavailable" }).consolidation.cursor !== 1 || state.queue.length) throw "outage skipped"

// Check every candidate and exact source slice, including paragraph-local comments.
function scan(raw) {
  var rows = []
  var task = {
    scanSize: 1, rule: { name: "page" },
    source: { id: "local", domain: "wiki", wiki: { semantic: true, proseWindow: 1 } },
    page: { pageId: "p", revision: "r", path: "guide.md", title: "Guide", passageIds: ["a"] },
    wikiIndex: { wm: {}, pin: { catalog: { wikiId: "w", passages: {
      a: { charStart: 0, charEnd: raw.length, startLine: 1, textHash: sha1(raw) }
    } } } }
  }
  MiniADiscoveryExploration.wiki(task, raw, rows, now() + 2000, true)
  if (raw.includes("SECRET") && (task.samples.length || task.passageWindow.excluded !== 1)) throw "unexpected model sample"
  rows = rows.filter(row => row.statementSpan)
  rows.forEach(function(row) {
    var p = row.passage
    var q = row.statementSpan
    var text = raw.slice(p.charStart, p.charEnd)
    if (text.includes("SECRET") || p.textHash !== sha1(text) || q.charStart < p.charStart ||
        q.charEnd > p.charEnd || q.textHash !== sha1(raw.slice(q.charStart, q.charEnd))) throw "provenance"
  })
  return rows
}

var rows = scan("<!-- SECRET uses Dust. -->\n\nAt present only Cobalt supports wheels.\n\n" +
  "A relay is a device. It forwards letters and packages.\n\n" +
  "Ink MUST NOT be used with Brass.\n\nA Cub creates Eggs and stores Seeds.")
if (rows.length !== 7 || rows[0].statementSpan.qualifier !== "At present only" ||
    rows[2].subjectLabel !== "relay" || rows[4].subjectLabel !== "Brass" ||
    rows[4].predicate !== "forbids" || rows[4].objectLabel !== "Ink") throw "clause scope " + JSON.stringify(rows)
if (scan("If hot, Ink MUST NOT be used with Brass. Ink MUST NOT be used by Brass. " +
    "The symbol Z means failure except when disabled. Only Maple stores records if allowed. " +
    "A relay is a device.\n\n<!-- SECRET -->\n\nIt forwards mail.").length !== 1) throw "condition or comment"
if (scan("The code 8 (Ready) is enabled.\n\n| Code | Name |\n| 8 | Ready |\n| 9 | Missing |").length !== 1) {
  throw "table corroboration"
}
print("PASS: deferral, exact local spans, qualifiers, lists, negation, duplicate and comment isolation")
