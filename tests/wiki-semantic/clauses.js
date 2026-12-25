// Exercise adjacent postings independently of the indexer's choice of cut points.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

// The second posting is in a newly opened window. No previous in-memory context exists.
function scan(prefix, left, right, corrupt) {
  var rows = []
  var raw = prefix + left + right
  var offset = prefix.length + left.length
  var passages = {
    a: { charStart: prefix.length, charEnd: offset, startLine: 1, textHash: corrupt ? "invalid" : sha1(left) },
    b: { charStart: offset, charEnd: raw.length, startLine: 2, textHash: sha1(right) }
  }
  var task = {
    scanStart: 1, scanSize: 1, rule: { name: "page" },
    source: { id: "local", domain: "wiki", wiki: { semantic: true, proseWindow: 1 } },
    page: { pageId: "p", revision: "r", path: "guide.md", title: "Guide", passageIds: ["a", "b"] },
    wikiIndex: { wm: {}, pin: { catalog: { wikiId: "w", passages: passages } } }
  }
  MiniADiscoveryExploration.wiki(task, raw, rows, now() + 2000, true)
  return rows
}

var left = "Oak is a broker.\n"
var right = "It stores Keys."
var rows = scan("", left, right)
var row = rows[0]
if (rows.length !== 1 || row.subjectLabel !== "Oak" || row.objectLabel !== "Keys" ||
    row.passage.passageId !== "a" || row.witness.passage.passageId !== "b" ||
    row.statementSpan.charStart !== 0 || row.statementSpan.charEnd !== (left + right).length ||
    row.statementSpan.textHash !== sha1(left + right)) throw "invalid provenance " + JSON.stringify(rows)

// A gap, stale digest, code fence, condition or exception must not license the relation.
if (scan("Perhaps ", left, right).length || scan("", left, right, true).length ||
    scan("```\n", left, right).length || scan("", left, "It stores Keys unless disabled.").length ||
    scan("", left, right + " However, exceptions apply.").length) throw "unsupported inference"
print("PASS: adjacent postings and witness checks")
