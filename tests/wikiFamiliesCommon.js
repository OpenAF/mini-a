// Retrospective extraction from independent local ontologies, preserving all pages and evidence.
load("js/wiki/mini-a-wikiops.js")
load("js/wiki/mini-a-families.js")
var root = String(io.createTempDir("family-wikis"))

// Take an authorized projection of each real indexed wiki. Only the class is shared by name.
function snapshot(name, dependency) {
  var dir = root + "/" + name
  io.mkdir(dir)
  var page = "# Widget\n\nWidget requires " + dependency + ".\n"
  io.writeFileString(dir + "/manual.md", page)
  var runner = new MiniAWikiOps({ wikiroot: dir, wikiaccess: "rw", wikiretrievalv2: true, wikiontology: true })

  // Use standard mutation gates for the fixture.
  function invoke(id, params) {
    var r = runner.execute(runner.spec(id, params || {}), { confirm: true })
    if (!r.ok) throw new Error(JSON.stringify(r))
    return r
  }

  invoke("wiki.reindex")
  invoke("ontology.reconcile")
  var q = invoke("ontology.query")
  invoke("ontology.curate", { snapshot: q.snapshot, decision: "add", subject: "Widget", predicate: "declaredAs",
    object: "class", author: "fixture", note: "approved vocabulary" })
  var before = invoke("ontology.query")
  var projection = MiniAFamilies.fromWiki(runner, "example")
  if (invoke("ontology.query").snapshot !== before.snapshot || io.readFileString(dir + "/manual.md") !== page) {
    throw new Error("Preview changed local knowledge")
  }
  return projection
}

try {
  var diff = MiniAFamilies.compare([snapshot("a", "Engine"), snapshot("b", "Motor")])
  if (Object.keys(diff.common).length !== 2 || /Engine|Motor|page:/.test(JSON.stringify(diff))) throw new Error(JSON.stringify(diff))
  print("Common vocabulary and directed pattern passed")
} catch (error) {
  print(String(error) + " " + error.stack)
  exit(1)
} finally {
  io.rm(root)
}
