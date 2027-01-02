// Both routing and verification must preserve the complete quoted evidence.
load("tests/wiki-semantic/individual.js")

var sentence = "The gate restricts access (Section 4)."
var noisy = "The sensor rarely affects readings."
var partial = "The pool permits writes that pass validation."
var noun = "The server limits are configurable."
var raw = [sentence, noisy, partial, noun].join(" ")
inventory[0].excerpt = raw
inventory[0].passage.charEnd = raw.length
inventory[0].passage.textHash = sha1(raw)

var result = verify([[0, sentence, "restricts", 0.9], [0, noisy, "affects", 0.9], [0, partial, "permits", 0.9]])
var row = result.rows[0]
if (result.rows.length !== 1 || row.subjectLabel !== "gate" || row.objectLabel !== "access" ||
    row.predicate !== "restricts" || row.statementSpan.textHash !== sha1(sentence) ||
    result.claims.reasons.statement_mismatch !== 2) throw "incorrect lexical verification"
var wrong = verify([[0, "gate", "restricts", "access", 0.9], [0, noun, "limits", 0.9],
  [0, "The gate restricts access.", "restricts", 0.9]])
if (wrong.rows.length || wrong.claims.reasons.statement_mismatch !== 3) throw "unverified extension"

// Rank the terminal citation even in the middle of other postings.
// A second positive signal must still fit a separate reservation.
inventory = Array.from({ length: 96 }, function(_, index) {
  var text = "Buffer " + index
  return { rfcScan: true, excerpt: text, passage: { passageId: index, textHash: sha1(text) } }
})
inventory[45].excerpt = sentence
inventory[45].passage.textHash = sha1(sentence)
inventory[74].excerpt = "A reader preserves headers (Section 2)."
inventory[74].passage.textHash = sha1(inventory[74].excerpt)
var state = { observations: [], queue: [], exploration: beginScan(inventory).exploration }
inventory = state.exploration.samples
calls = []
response = []
advance(state)
advance(state)
advance(state)
if (calls[0].length !== 1 || calls[0][0] !== 0 || calls[1].length !== 31 ||
    calls[2].length !== 1 || calls[2][0] !== 32 ||
    [inventory[0], inventory[32]].map(s => s.passage.passageId).sort().join() !== "45,74") throw "reference scheduling"
print("PASS exact transitive quotes, rejection of partial evidence and citation scheduling")
