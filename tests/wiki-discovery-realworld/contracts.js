// Run from the checkout with oaf -f tests/wiki-discovery-realworld/contracts.js.
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

// Fail with the violated invariant even when the shell launcher suppresses exceptions.
function expect(value, message) {
  if (!value) throw new Error(message)
}

// A final model turn needs evidence, and must preserve authorized multi-source exploration.
function finalStep(tools, calls) {
  var policy = { calls: 6, explorer: { inputTokens: 4096, outputTokens: 512 }, exploration: {} }
  var x = { samples: [{ request: "prior", source: "a" }] }
  var state = { exploration: x, budget: { childTokens: 9216 }, observations: [], calls: calls }
  return MiniADiscoveryExploration.step(policy, state, { tools: tools }).rule.name
}

var root = String(io.createTempDir("discovery-contracts-"))
var wm
try {
  expect(finalStep([{ source: "a" }], 4) === "consolidate", "lost final extraction")
  expect(finalStep([{ source: "a" }], 3) === "explore", "premature consolidation")
  expect(finalStep([{ source: "b" }], 4) === "explore", "unsampled source omitted")
  expect(finalStep([{ source: "a", write: true }], 4) === "explore", "write plan changed")

  // More than twenty dangling nodes must not displace a published page.
  io.mkdir(root + "/group")
  io.writeFileString(root + "/group/other.md", "# Group")
  io.writeFileString(root + "/needle.md", "Object requires Dependency\n")
  var links = ["[section](#detail)", "[document](needle#doc)", "[other](group/other/)"]
  for (var i = 0; i < 30; i++) links.push("[missing](a-needle" + i + ".md)")
  io.writeFileString(root + "/links.md", links.join("\n"))
  var cfg = { root: root, access: "rw", usegraph: true, wikiontology: true, wikiretrievalv2: true }
  wm = new MiniAWikiManager(cfg)
  expect(wm.reindex().ok, "reindex")
  wm.graph("build", { strategy: "full", extraction: "structural", modelHelp: "off" })
  var pages = wm.graph("query", { query: "needle", pagesOnly: true })
  expect(pages.length === 1 && pages[0].id === "doc:needle.md", "page filter")
  expect(wm.graph("stats", {}).danglingLinks === 30, "fragment or extensionless target")
  expect(wm.ontology("reconcile").statements === 1, "declaration")
  wm.close()

  // Cold browsing must avoid complete validation but verify every cited range.
  wm = new MiniAWikiManager(cfg)
  var engine = wm._retrievalV2
  engine._validate = function() { throw new Error("unexpected full catalog read") }
  var view = wm.ontology("query", { browse: "index" })
  expect(view.ok && view.edges.length === 1, "cold query " + JSON.stringify(view))
  var lookup = engine.lookupPassage
  engine.lookupPassage = function(pin, id) {
    return Object.assign({}, lookup.call(engine, pin, id), { textHash: "wrong" })
  }
  expect(wm.ontology("query", { browse: "index" }).error === "invalid_passage", "bad passage accepted")
  engine.lookupPassage = lookup
  io.writeFileString(root + "/needle.md", "Changed content\n")
  expect(wm.ontology("query", { browse: "index" }).edges.length === 0, "stale evidence")
  print("Discovery contracts passed")
} catch (e) {
  printErr(String(e) + " " + e.stack)
  throw e
} finally {
  if (wm) wm.close()
  io.rm(root)
}
