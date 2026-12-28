// Exercise public-input consent, reviewer independence and structured replies offline.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var cfg = { access: "rw" }
var grant = { recipient: "B", author: "A", operation: "review", publicRelease: true }
var text = "Connect returns a handle"
var fact = { subject: "Connect", predicate: "returns", object: "handle", quote: text,
  passage: { revision: "v1", passageId: "a1", charStart: 10, charEnd: 10 + text.length, textHash: sha1(text) } }
var calls = 0
var reply = [true]
var models = MiniADiscoveryExploration.goalModels
var complete = MiniADiscoveryModel.complete

// Refusals must happen before any provider call.
function expectDenied(options, row) {
  var before = calls
  var refused = false
  try {
    MiniADiscovery.repositoryAssist(cfg, Object.assign({}, grant, options), [row])
  } catch (e) {
    refused = true
  }
  if (!refused || calls !== before) throw new Error("unsafe inference")
}

try {
  MiniADiscoveryExploration.goalModels = function() {
    return [{ role: "main", recipient: "A", model: "alpha" }, { role: "lc", recipient: "B", model: "beta" }]
  }
  MiniADiscoveryModel.complete = function() {
    calls++
    return { content: JSON.stringify({ rows: reply }) }
  }
  expectDenied({ publicRelease: false }, fact)
  expectDenied({ author: "B" }, fact)
  expectDenied({ recipient: "C" }, fact)
  expectDenied({}, Object.assign({}, fact, { quote: "Connect returns another handle" }))
  expectDenied({}, Object.assign({}, fact, { object: "unknown" }))
  var checked = MiniADiscovery.repositoryAssist(cfg, grant, [fact]).rows[0]
  if (!checked.supported || !checked.receipt) throw new Error("missing review")

  // A positive reviewer vote cannot remove an implicit condition.
  var fallback = { subject: "Connect", predicate: "uses", object: "port", quote: "Connect defaults to port 80" }
  if (MiniADiscovery.repositoryReviewReason(fallback) !== "conditional") throw new Error("dropped condition")
  grant.operation = "plan"
  reply = [{ project: "demo", terms: "path:*", symbols: "Connect()" }]
  var q = "Where does demo Connect?"
  var plan = MiniADiscovery.repositoryAssist(cfg, grant, [q]).rows[0]
  if (plan.question !== sha256(q) || plan.terms !== "path" || plan.symbols !== "Connect") throw new Error("unsafe plan")

  // Only release distinct, scoped excerpts. A vote cannot inject paths.
  grant.operation = "rank"
  var shared = "Connect uses a default timeout of 30 seconds."
  var item = { question: q, candidates: ["a", "b"].map(function(name) {
    var path = "repos/demo/" + name + ".md"
    return { path: path, revision: "v1", content: shared, passage: { wiki: "primary", page: path, wikiId: "test",
      generation: "g1", revision: "v1", passageId: name, charStart: 2, charEnd: 2 + shared.length } }
  }) }
  var stale = clone(item)
  stale.candidates[0].revision = "v2"
  expectDenied({}, stale)
  expectDenied({}, { question: q, candidates: [item.candidates[0], item.candidates[0]] })
  reply = [{ order: [1, 0], matches: [[1, 0, "30 seconds"], [0, 1, "wrong statement"]] }]
  var ranking = MiniADiscovery.repositoryAssist(cfg, grant, [item]).rows[0]
  var pairs = MiniADiscovery.repositoryEquivalents(item, ranking)
  if (ranking.equivalent.length !== 1 || pairs.length !== 1 || pairs[0].kind !== "shared-answer") throw new Error("equivalent evidence")
  ranking.equivalent = []
  if (MiniADiscovery.repositoryEquivalents(item, ranking)[0].kind !== "shared-line") throw new Error("local corroboration")
  item.candidates[1].passage.generation = "g2"
  if (MiniADiscovery.repositoryEquivalents(item, ranking).length) throw new Error("cross-generation match")
  reply = [{ order: [0, 2] }]
  var rejected = false
  try {
    MiniADiscovery.repositoryAssist(cfg, grant, [item])
  } catch (e) {
    rejected = true
  }
  if (!rejected) throw new Error("accepted out-of-range rank")
  // The operator can inspect the precise slice before authorizing a request.
  var excerpt = MiniADiscovery.repositoryRankExcerpt
  var longText = "filler ".repeat(170) + "LaunchService --retryLimit=9"
  var probe = "Which --retryLimit value does LaunchService use?"
  if (excerpt(longText, probe, false).includes("--retryLimit")) throw new Error("changed prefix mode")
  var selected = excerpt(longText, probe, true)
  if (selected.length > 700 || !longText.includes(selected) || !selected.includes("--retryLimit")) throw new Error("missing flag window")
  if (excerpt("a".repeat(699) + "😀", probe, false).length !== 699) throw new Error("split emoji")
  if (excerpt(longText, "unknown", true) !== longText.substring(0, 700)) throw new Error("unsupported window shift")
  // Prefer code behavior over an equally matching prose introduction.
  var codeText = "key processing\n" + "padding ".repeat(120) + "for (const char *ptr = key; *ptr; ptr++)"
  var focused = excerpt(codeText, "How does the key processing loop terminate?", true, 18, true)
  if (focused.length > 544 || !focused.includes("ptr++")) throw new Error("missed loop window")
  var escaped = "padding ".repeat(120) + "case '\\r':"
  if (!excerpt(escaped, "Which carriage-return escape?", true, 18, true).includes("case")) throw new Error("missed escape branch")
  if (excerpt("a".repeat(543) + "😀", probe, false, 18, true).length !== 543) throw new Error("expanded split emoji")
  print("PASS repository model assistance")
} finally {
  MiniADiscoveryExploration.goalModels = models
  MiniADiscoveryModel.complete = complete
}
