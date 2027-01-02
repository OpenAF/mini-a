// Exercise a real index and graph with both visible and hidden text.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var root = String(io.createTempDir("discovery-comments-"))
var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: true,
  usewikigraph: true, wikiontology: true, wikiunifiedretrieval: true })

// Fail visibly even if a launcher swallows the JavaScript exit status.
function invoke(name, params) {
  var result = runner.execute(runner.spec(name, params || {}), { confirm: true })
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result
}

try {
  io.writeFileString(root + "/garden.md", "# Garden\n\n<!-- HiddenCanary requires Sunlight -->\n\n## Materials\n\n**Blackbird** uses twigs for nesting. Blackbird gathers straw.\n")
  io.writeFileString(root + "/blocked.md", "# Closed\n\n<!--\n\nSecretCanary requires Rain.\n\n-->\n")
  io.writeFileString(root + "/hidden.md", "<!-- marker -->\n\n<div hidden>\n\nHiddenCanary requires Sunlight.\n\n</div>")
  invoke("wiki.reindex")
  var cfg = runner.targetConfig()
  var initial = MiniADiscoveryProfile.manage(cfg, { action: "get" })
  initial.profile.publish = false
  initial.profile.sources[0].wiki.semantic = true
  MiniADiscoveryProfile.manage(cfg, { action: "save", profile: initial.profile, revision: initial.revision, confirm: true })
  var discovery = invoke("discovery.start", { runId: "comments" })
  var result = invoke("discovery.query", { runId: "comments", view: "ontology" })
  if (discovery.failures !== 2 || discovery.verified || !result.evidence.length ||
      /HiddenCanary|SecretCanary/.test(JSON.stringify(result)) ||
      result.claims.some(c => c.state !== "candidate")) throw new Error(JSON.stringify(discovery))
  var answer = invoke("wiki.answer", { question: "What does Blackbird use for nesting?" })
  if (answer.status !== "excerpts" || !answer.answer.includes("twigs") || answer.claims.length) throw new Error(JSON.stringify(answer))

  // An answer may borrow the current index pin, never a previous authorization or revision.
  io.rm(root + "/hidden.md")
  io.rm(root + "/blocked.md")
  invoke("wiki.reindex")
  invoke("discovery.start", { runId: "valid" })
  var sources = invoke("ontology.sources")
  invoke("ontology.saveSources", { pages: true, runs: ["valid"], revision: sources.revision })
  var prompt = { question: "What does Blackbird use for nesting?" }
  var fresh = invoke("wiki.answer", prompt)
  if (!fresh.leads || !fresh.leads.length || fresh.claims.length) throw new Error(JSON.stringify(fresh))
  io.writeFileString(root + "/garden.md", "# Garden\n\nNo nesting notes remain.\n")
  invoke("wiki.reindex")
  var changed = invoke("wiki.answer", prompt)
  if (changed.leads || changed.claims.length || !changed.partial || JSON.stringify(changed).includes("twigs")) {
    throw new Error(JSON.stringify(changed))
  }

  // Crowd out the concise answer with overlapping terminology and unrelated requirements.
  for (var i = 0; i < 7; i++) {
    io.writeFileString(root + "/manual-" + i + ".md", "# Skylark operation " + i +
      "\n\nSkylark operation log " + i + " is required for the audit. Skylark operation is recorded here.\n")
  }
  io.writeFileString(root + "/tools.md", "# Tools\n\n## Prerequisites\n\nSkylark requires a brass key.\n")
  io.writeFileString(root + "/other.md", "# Other\n\n## Prerequisites\n\nBoxcar requires a silver key.\n")
  io.writeFileString(root + "/parts.md", "# Parts\n\nSkylark manages Finch.\n")
  invoke("wiki.reindex")
  var need = invoke("wiki.answer", { question: "What is required for Skylark operation?" })
  var pair = invoke("wiki.answer", { question: "What is the relationship between Skylark and Finch?" })
  if (need.status !== "excerpts" || !need.citations[0].excerpt.includes("brass key") ||
      !need.answer.includes("brass key") || need.claims.length) throw new Error(JSON.stringify(need))
  if (pair.status !== "excerpts" || !pair.citations[0].excerpt.includes("Skylark manages Finch") ||
      !pair.answer.includes("Skylark manages Finch") || pair.claims.length) throw new Error(JSON.stringify(pair))
  print("Answer contracts passed")
} finally {
  io.rm(root)
}
