// Recheck every accepted RFC citation offline after tightening the validator.
// Only read disposable local benchmark checkpoints. No provider is contacted.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

var source = io.readFileJSON(getEnv("CHECKPOINT"))
var policy = { explorer: { role: "main", model: "fixture", inputTokens: 16384, outputTokens: 2048 } }
var samples = new Map(source.exploration.samples.map(s => [s.passage.passageId, s]))
var accepted = []
var rejected = []

// The recorded span, including its terminator, must recover the same relation.
// This is a validation replay, with no new proposals or novelty credit.
source.observations.filter(r => r.method === "exploration").forEach(function(row) {
  var sample = samples.get(row.passage.passageId)
  if (!sample || !row.statementSpan || sample.passage.textHash !== sha1(sample.excerpt)) throw "invalid source"
  var span = row.statementSpan
  var quoted = sample.excerpt.slice(span.charStart - sample.passage.charStart, span.charEnd - sample.passage.charStart)
  if (sha1(quoted) !== span.textHash) throw "changed quote"
  var verb = row.predicate === "type" ? "is" : row.predicate.replace(/[A-Z]/g, c => " " + c.toLowerCase())
  MiniADiscoveryModel.complete = function() {
    var claims = [[0, quoted.replace(/\s+/g, " "), verb, row.confidence]]
    return { input: 100, output: 100, content: JSON.stringify({ claims: claims }) }
  }
  var state = { observations: [], exploration: { allPassages: true, samples: [sample], consolidation: { cursor: 0 } } }
  var result = MiniADiscoveryExploration.decide({}, policy, {}, state, now() + 2000, __, {})
  var match = result.rows[0]
  if (!match) {
    if (result.claims.reasons.statement_mismatch !== 1) throw "unexpected rejection"
    rejected.push([row.page, row.subjectLabel, row.predicate, row.objectLabel, span.textHash])
    return
  }
  if (match.subjectLabel !== row.subjectLabel || match.predicate !== row.predicate ||
      match.objectLabel !== row.objectLabel || match.statementSpan.textHash !== span.textHash) throw "changed relation"
  accepted.push(span.textHash)
})
print("CHECK " + JSON.stringify({ accepted: accepted, rejected: rejected }))
