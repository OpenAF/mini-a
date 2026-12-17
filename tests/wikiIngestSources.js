// Run with oaf -f tests/wikiIngestSources.js from the Mini-A checkout.
var local = String(new java.io.File(".").getCanonicalPath())
loadLib(local + "/js/mini-a-paths.js")
__miniAPackageRoot = __miniAResolvePackageRoot(local)
global.__mini_a_ingest_lib_mode = true
loadLib(__miniAPath("js/wiki/mini-a-ingest.js"))
loadLib(__miniAPath("js/wiki/mini-a-wiki.js"))

function requireThat(value, detail) {
  if (!value) {
    printErr(detail)
    exit(1)
  }
}

// Both conversions must retain relative links without loading a second PDFBox.
var guide = __miniAIngestAsciiDoc("guide.adoc", "= Guide\n\nSee xref:other.adoc[Next].", function() {})
requireThat(guide.markdown.indexOf("[Next](other.adoc)") >= 0, "AsciiDoc cross-reference lost: " + guide.markdown)
var page = MiniAIngestOutbound.htmlToMarkdown('<meta charset="windows-1252"><h2>Café</h2><a href="other.adoc#intro">Next</a>')
requireThat(page.indexOf("## Café") >= 0 && page.indexOf("[Next](other.adoc#intro)") >= 0, "Webpage Markdown lost UTF-8 or relative links: " + page)
requireThat(typeof mdconvert === "undefined", "Ingestion loaded mdconvert")

// Reproduce the original extraction order in the same JVM.
var pdf = new Tika().extractFile("tests/fixtures/documents/sample.pdf")
requireThat(pdf.text.indexOf("Hello OpenAF PDF") >= 0, "PDF extraction failed after Markdown conversion")

var filters = __miniAIngestPatterns("['(^|/)drafts/' | '[.]bak$']")
requireThat(__miniAIngestExcluded("guides/drafts/setup.adoc", filters.patterns), "SLON regex did not match a nested path")
requireThat(!__miniAIngestExcluded("guides/release.adoc", filters.patterns), "Regex excluded an unrelated file")

var root = io.createTempDir("ingest_includes"), wiki = io.createTempDir("ingest_sources_wiki")
try {
  io.mkdir(root + "/parts")
  io.writeFileString(root + "/Guide #1.adoc", "= Guide One\n\ninclude::parts/shared.adoc[]\n")
  io.writeFileString(root + "/Guide 2.adoc", "= Guide Two\n\ninclude::parts/shared.adoc[]\n")
  io.writeFileString(root + "/other.md", "# Other\n\nUnrelated.\n")
  io.writeFileString(root + "/parts/shared.adoc", "[source,sh]\n----\ninclude::command.sh[]\n----\n")
  io.writeFileString(root + "/parts/command.sh", "first-command\n")

  var run = function(extra) {
    return new MiniAIngest(merge({
      ingestsource: root, wikiroot: wiki, usewiki: true, ingestmode: "normalize", ingestsection: "guides",
      ingestinclude: "guide,other", ingestsourceid: "docs",
      ingestlinkspec: { type: "s3", prefix: "original/" },
      ingestsourcelinks: '{"browser":"https://docs.example.test/files","prefix":"original","raw":true}'
    }, extra || {}), function() {}).run()
  }
  var result = run()
  requireThat(result.ok && result.written.length === 3, "Initial import failed " + stringify(result.failed))
  result = run()
  requireThat(result.ok && result.skipped_unchanged === 3, "Unchanged AsciiDoc import wrote pages")
  io.writeFileString(root + "/parts/command.sh", "second-command\n")
  result = run()
  requireThat(result.ok && result.written.length === 2 && result.skipped_unchanged === 1, "The changed include must update only its two parent pages")
  requireThat(io.readFileString(wiki + "/guides/guide-1.md").indexOf("second-command") >= 0, "Converted parent missed included text")
  result = run({ ingestexcluderegex: '["command[.]sh$"]' })
  requireThat(result.failed.length === 2 && io.readFileString(wiki + "/guides/guide-1.md").indexOf("second-command") >= 0, "Excluded required include replaced a parent page")

  var mappings = { docs: { artifacts: {} } }
  mappings.docs.artifacts["original/Guide #1.adoc"] = { type: "codeartifact", browser: "https://packages.example.test/repo",
    domain: "domain", repository: "repo", format: "maven", namespace: "org.test", package: "example", version: "1.0", asset: "package #1.pom" }
  var manager = new MiniAWikiManager({ root: wiki, access: "ro", wikiretrievalv2: true, wikisourcelinks: mappings })
  try {
    var page = manager.read("guides/guide-1.md")
    var original = "https://docs.example.test/files/Guide%20%231.adoc"
    requireThat(page.sourceUrl === "https://packages.example.test/repo/domain/repo/maven/org.test/example/1.0?asset=package%20%231.pom", "Artifact citation route is wrong")
    requireThat(page.originalUrl === original && page.rawUrl === original + "?raw=true", "Original path and download must preserve filename and encoding")
    var hits = manager.agenticSearch("second-command", { limit: 10 })
    requireThat(hits.results.some(function(hit) { return hit.path === page.path && hit.sourceUrl === page.sourceUrl && hit.rawUrl === page.rawUrl }), "Search citations differ from read")
    var evidence = manager._retrievalV2.retrieve("second-command", { chunks: 5 })
    requireThat(evidence.evidence.some(function(item) { return item.path === page.path && item.citation === page.sourceUrl }), "Evidence dropped the artifact citation")
  } finally { manager.close() }
  var restricted = new MiniAWikiManager({ root: wiki, access: "ro", suppressSourceLinks: true, wikisourcelinks: mappings })
  try { requireThat(isUnDef(restricted.read("guides/guide-1.md").sourceUrl), "Restricted manager emitted a source link") }
  finally { restricted.close() }
} finally {
  io.rm(root)
  io.rm(wiki)
}
// A recovered S3 delete must recheck the remote object after the staging folder is gone.
var listRemote = __miniAIngestRemote, pruneWiki = io.createTempDir("ingest_remote_prune")
var objects = { "keep.md": "# Keep\n\nKeep this page.", "gone.md": "# Gone\n\nRemove this page." }
__miniAIngestRemote = function(spec, options, visit) {
  Object.keys(objects).forEach(function(rel) {
    var bytes = new java.lang.String(objects[rel]).getBytes("UTF-8")
    visit(rel, bytes.length, function() { return { stream: new java.io.ByteArrayInputStream(bytes) } }, now() + 10000)
  })
}
try {
  var remoteRunner = function() {
    return new MiniAIngest({ ingestsource: "s3://test-bucket/docs/", wikiroot: pruneWiki, usewiki: true,
      ingestsection: "docs", wikiaccess: "rw", ingestmode: "normalize", ingestprune: true }, function() {})
  }
  requireThat(remoteRunner().run().written.length === 2, "S3 prune fixture did not import its initial pages")
  var original = objects["gone.md"]
  delete objects["gone.md"]
  var crash = remoteRunner()
  crash._applyJournal = function() { throw new Error("stop after preparing the prune journal") }
  var interrupted = crash.run()
  requireThat(!interrupted.ok && interrupted.planned_removals.length === 1, "The interrupted run did not prepare a delete")
  var recoveries = remoteRunner().manageRecovery("list").recoveries
  requireThat(recoveries.length === 1, "Expected a prepared prune recovery")
  objects["gone.md"] = original
  var blocked = remoteRunner().manageRecovery("resume", recoveries[0].id)
  requireThat(!blocked.ok && /reappeared/.test(blocked.error) && io.fileExists(pruneWiki + "/docs/gone.md"), "Recovery pruned a reappearing S3 object")
  delete objects["gone.md"]
  var resumed = remoteRunner().manageRecovery("resume", recoveries[0].id)
  requireThat(resumed.ok && !io.fileExists(pruneWiki + "/docs/gone.md"), "Recovery could not prune a confirmed absent S3 object " + resumed.error)
} finally {
  __miniAIngestRemote = listRemote
  io.rm(pruneWiki)
}
print("Wiki source ingestion and citation checks passed")
