// Exercise the provider boundary with the saved, ordered inventory.
load("tests/wiki-semantic/balance.js")

var calls = []
var rules = { explorer: { model: "fixture", role: "main", inputTokens: 16384, outputTokens: 2048 } }
var response = []

// The prompt must contain the entire original text, without hints or candidate triples.
MiniADiscoveryModel.complete = function(config, model, body) {
  var input = JSON.parse(body.messages[1].content)
  calls.push(input.evidence.map(function(entry) {
    if (Object.keys(entry).sort().join() !== "excerpt,id" || entry.excerpt !== inventory[entry.id].excerpt) {
      throw "evidence mismatch"
    }
    return entry.id
  }))
  return { input: 100, output: 100, content: JSON.stringify({ claims: response }) }
}

// Check every successful batch through the ordinary decision and acceptance API.
function advance(state) {
  var result = MiniADiscoveryExploration.decide({}, rules, {}, state, now() + 5000, __, {})
  MiniADiscoveryExploration.accept(state, { adaptive: true }, result)
  return result
}

var inventory = JSON.parse(original)
inventory.slice(0, 6).forEach(function(sample) {
  sample.excerpt = "A scanner uses sensors."
  sample.passage.textHash = sha1(sample.excerpt)
})
var current = { observations: [], queue: [], exploration: beginScan(inventory).exploration }
inventory = current.exploration.samples
advance(current)
if (calls[0].length !== 1 || calls[0][0] !== 0 || current.exploration.seen.length !== 1) throw "individual decision"
current = JSON.parse(JSON.stringify(current))
inventory = current.exploration.samples
advance(current)
if (calls[1].length !== 31 || calls[1][30] !== 31) throw "crossed the next boundary"
advance(current)
if (calls[2].length !== 1 || calls[2][0] !== 32) throw "expected the next single posting"
while (current.exploration.seen.length < inventory.length && calls.length <= inventory.length) advance(current)
if (calls.reduce((all, ids) => all.concat(ids), []).some((id, i) => id !== i) ||
    new Set(current.exploration.seen).size !== 96) throw "lost posting"

// A literal particle can be recovered only within the cited sentence. A
// shorthand subject cannot claim a page-wide fact about an unnamed field.
var evidence = "Rook relies on Clay. A loom is a machine. Each bus delivers crates. The field value consists of a code."
inventory = [{ source: "local", tool: "page", page: "rfc1.md", rfcScan: true, excerpt: evidence,
  passage: { pageId: "a", passageId: "b", charStart: 0, charEnd: evidence.length, textHash: sha1(evidence) } }]

// Use the same verifier for full and abbreviated forms.
function verify(claims) {
  response = claims
  return advance({ queue: [], observations: [], exploration: { allPassages: true, samples: inventory, seen: [],
    consolidation: { cursor: 0, batches: 0, total: 1 } } })
}
var valid = verify([[0, "Rook relies on Clay.", "relies", 0.9], [0, "A loom is a machine.", "is a", 0.9],
  [0, "Each bus delivers crates.", "delivers", 0.9]])
if (valid.rows.length !== 3 || valid.rows[0].predicate !== "reliesOn" ||
    valid.rows[1].predicate !== "type") throw "verb normalization"
var bad = verify([[0, "Rook relies Clay.", "relies", 0.9], [0, "Rook relies on Clay.", "depends", 0.9],
  [0, "The field value consists of a code.", "consists", 0.9]])
if (bad.rows.length || bad.claims.reasons.statement_mismatch !== 3) throw "unsupported grounded claim"
print("PASS individual review, restart, exact coverage and phrasal verbs")
