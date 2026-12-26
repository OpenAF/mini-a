// Feed a fixed inventory through the normal reservation and verification path.
load("tests/wiki-semantic/balance.js")

var rules = { explorer: { model: "fixture", role: "lc", inputTokens: 4096, outputTokens: 1024 } }
var requests = []

// Never shrink evidence or loosen the reservation to recover from a cutoff.
MiniADiscoveryModel.complete = function(config, model, body) {
  if (body.max_tokens !== 1024 || af.fromString2Bytes(JSON.stringify(body)).length + 128 > 4096) throw "budget"
  requests.push({ prompt: body.messages[0].content, input: JSON.parse(body.messages[1].content) })
  return { input: 90, output: 5, content: '{"claims":[]}' }
}

// Send an ordinary single posting, a retry, an enumerated posting and a mixed group.
function decide(cursor, retries, prefix) {
  // Use one direct verb that qualifies for an individual decision.
  var inventory = JSON.parse(original)
  inventory[0].excerpt = (prefix || "") + "A server receives messages."
  inventory[0].passage.textHash = sha1(inventory[0].excerpt)
  var state = beginScan(inventory)
  var x = state.exploration
  state.observations = []
  state.queue = []
  x.batchRetries = retries
  x.consolidation.cursor = cursor
  var result = MiniADiscoveryExploration.decide({}, rules, {}, state, now() + 5000, __, {})
  var request = requests.pop()
  if (result.rows.length || request.input.evidence.some(e => e.excerpt !== x.samples[e.id].excerpt ||
      Object.keys(e).sort().join() !== "excerpt,id")) throw "unverified proposal or changed evidence"
  return request
}

var plain = decide(0, 0)
var retry = decide(0, 1)
var list = decide(0, 0, "1.  ")
var mixed = decide(1, 0)
if (plain.input.evidence.length !== 1 || mixed.input.evidence.length <= 1 ||
    JSON.stringify(plain.input) !== JSON.stringify(retry.input) || plain.prompt === retry.prompt ||
    retry.prompt !== list.prompt || list.prompt !== mixed.prompt) throw "wrong prompt path"
print("PASS single, list, retry and mixed prompts preserve grants and whole excerpts")
