// Build the same legacy Lucene index used by the transport fixture.
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
var fixture = getEnv("SKILL_FIXTURE")
if (!isString(fixture) || !io.fileExists(fixture + "/quartz000000.md")) throw new Error("Missing benchmark fixture")
var manager = new MiniAWikiManager({ backend: "fs", root: fixture, access: "rw", wikiretrievalv2: false })
try {
  var started = now()
  var count = Number(fixture.split("/").pop())
  if (fixture.endsWith("/100000") || getEnv("SKILL_BULK") === "true") {
    // Bulk-load this disposable fixture through searchdb to avoid 100,000 disk commits.
    if (!manager._ensureLucene()) throw new Error("Missing Lucene")
    var name = manager._luceneChName()
    $ch(name).create("searchdb", manager._luceneOptions())
    try {
      for (var i = 0; i < count; i += 1000) {
        var ids = []
        var docs = []
        for (var j = i; j < Math.min(count, i + 1000); j++) {
          var path = "quartz" + String(j).padStart(6, "0") + ".md"
          ids.push({ id: path })
          var raw = manager._backend.read(path)
          docs.push(typeof manager._lexicalDocument === "function" ? manager._lexicalDocument(path, raw, path) : { content: raw, payload: { path: path, title: path } })
        }
        ow.ch.__types.searchdb.setAll(name, ids, docs)
      }
      if ($ch(name).size() !== count) throw new Error("Incomplete index")
    } finally {
      manager._closeLucene(name)
    }
    manager._writeLexicalManifest()
  } else {
    var result = manager.reindex({ skipGraph: true })
    if (!result.ok) throw new Error(JSON.stringify(result))
  }
  print("INDEX=" + (now() - started))
} finally {
  manager.close()
}
