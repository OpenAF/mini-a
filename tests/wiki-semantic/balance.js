// Scheduling must preserve whole samples, IDs across resumes and the exact fixed budget.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

var policy = { calls: 4, explorer: { inputTokens: 4096, outputTokens: 1024 }, exploration: { tokens: 20480 } }
var samples = []
for (var index = 0; index < 96; index++) {
  var text = index < 6 ? "A server stores records." : "Transfer limit " + index + ": " + "x".repeat(index)
  samples.push({ rfcScan: true, excerpt: text, passage: { passageId: index, textHash: sha1(text) } })
}

// The first step may assign fresh numeric references exactly once.
function beginScan(items) {
  var state = { budget: { childTokens: 0 }, calls: 0, exploration: { allPassages: true, samples: items, seen: [] } }
  var task = MiniADiscoveryExploration.step(policy, state, { tools: [] })
  if (task.tokens !== 5120 || state.exploration.consolidation.total !== 96) throw "budget or coverage"
  return state
}

var original = JSON.stringify(samples)
var first = beginScan(samples)
var arranged = first.exploration.samples
if (original !== JSON.stringify(samples) || arranged.some(s => s !== samples[s.passage.passageId]) ||
    new Set(arranged.map(s => s.passage.passageId)).size !== samples.length ||
    beginScan(samples).exploration.samples.some((s, i) => s !== arranged[i])) throw "changed or lost evidence"
for (var offset = 0; offset < 96; offset += 32) {
  if (!arranged.slice(offset, offset + 32).some(s => s.passage.passageId < 6)) throw "clustered evidence"
}

// Reopening an older, partially reviewed inventory must preserve even the old order.
var reopened = JSON.parse(JSON.stringify(first))
reopened.exploration.samples = samples
reopened.exploration.consolidation.cursor = 8
reopened.exploration.seen = [0, 1, 2, 3, 4, 5, 6, 7]
MiniADiscoveryExploration.step(policy, reopened, { tools: [] })
if (JSON.stringify(reopened.exploration.samples) !== original ||
    reopened.exploration.consolidation.cursor !== 8) throw "reassigned references"
print("PASS stable full-scan scheduling, duplicate text, budgets and prior checkpoints")
