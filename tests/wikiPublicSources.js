// Run from the repository root with oaf -f tests/wikiPublicSources.js.
// Compact adaptations of OurAirports, Kubernetes, Python, RFC 9114 and Swagger Petstore.
global.__mini_a_ingest_lib_mode = true
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
load("js/wiki/mini-a-ingest.js")
var home = String(io.createTempDir("wiki-public-"))
var root = home + "/wiki"
var src = home + "/source"
var wm

// Fail with a recognizable message on runtimes that swallow script exit codes.
function expect(value, message) {
  if (!value) throw new Error(message)
}

// Use real ingestion including hashing, ownership, indexing and link rewriting.
function ingest(legacy) {
  var ing = new MiniAIngest({ usewiki: true, wikiaccess: "rw", wikiroot: root, ingestsource: src,
    ingestmode: "raw", usewikigraph: true, ingesturlroots: { "/docs/controllers/": "" } }, function() {})
  if (legacy) ing._readOafpSource = function() { return "# regions\n\n```json\n[]\n```" }
  return ing.run()
}

try {
  io.mkdir(src)
  io.mkdir(root)
  var csv = "\uFEFFid,code,name,iso_country\r\n001,PT-03,\"Braga, District\",PT\r\n002,PT-04,\"Bragança \"\"Norte\"\"\nDistrict\",PT\r\n"
  io.writeFileString(src + "/regions.csv", csv)
  var first = ingest(true)
  var dir = root + "/" + first.section
  var path = dir + "/regions.md"
  expect(io.readFileString(path).includes("[]"), "legacy fixture")
  expect(ingest().written.length === 1, "migrate unchanged bytes")
  var rows = JSON.parse(io.readFileString(path).split("```json")[1].split("```")[0])
  expect(rows.length === 2 && rows[0].id === "001" && rows[0].name === "Braga, District" &&
    rows[1].name === 'Bragança "Norte"\nDistrict', "quoted UTF-8 fields")
  expect(ingest().skipped_unchanged === 1, "idempotent CSV")
  csv += "003,PT-13,Porto,PT\r\n"
  io.writeFileString(src + "/regions.csv", csv)
  expect(ingest().written.length === 1, "changed CSV")
  var saved = io.readFileString(path)
  io.writeFileString(src + "/regions.csv", csv + '004,"broken')
  expect(ingest().failed.length === 1 && io.readFileString(path) === saved, "preserve previous page")
  io.writeFileString(src + "/regions.csv", csv)

  // Common exports have an unnamed index, repeated headers or uneven rows.
  var reader = new MiniAIngest({}, function() {})
  function records(text) {
    return JSON.stringify(reader._csvRecords(text, "sample.csv"))
  }
  expect(records(",name,v\n0,a,1\n") === '[{"column_1":"0","name":"a","v":"1"}]', "unnamed index column")
  expect(records("name,name,name_2\na,b,c\n") === '[{"name":"a","name_3":"b","name_2":"c"}]', "repeated header")
  expect(records("a,b\n1\n1,2,3\n") === '[{"a":"1","b":""},{"a":"1","b":"2","column_3":"3"}]', "uneven rows")
  expect(records("__proto__,b\n1,2\n") === '[{"column_1":"1","b":"2"}]', "unsafe header")
  io.writeFileString(src + "/export.csv", ",name,v\n0,Ada,1\n")
  var exported = ingest()
  expect(!exported.failed.length && io.readFileString(dir + "/export.md").includes('"name": "Ada"'), "default pandas export")
  io.rm(src + "/export.csv")
  io.writeFileString(src + "/countries.json", '[{"code":"PT","name":"Portugal"}]')
  io.writeFileString(src + "/deployment.md", "# Deployment\n\n[Self](/docs/controllers/deployment/#rollout)")
  io.writeFileString(src + "/replicaset.md", "# ReplicaSet\n\n[Deployment](/docs/controllers/deployment/#rollout)")
  io.writeFileString(src + "/stdlib.md", "# str.title()\n\nThe algorithm uses a simple definition.\n\nTitleCase uses Unicode.")
  io.writeFileString(src + "/http.txt", "HTTP/3 uses QUIC.")
  var schema = { "$ref": "#/components/schemas/Pet" }
  var media = { content: { "application/json": { schema: schema } } }
  io.writeFileString(src + "/petstore.json", JSON.stringify({ openapi: "3.0.4",
    paths: { "/pet": { post: { operationId: "addPet", requestBody: media, responses: { "200": media } } } },
    components: { schemas: { Pet: { properties: { category: { "$ref": "#/components/schemas/Category" },
      unknown: { "$ref": "#/components/schemas/Missing" } } }, Category: {} } } }))
  expect(ingest().ok, "mixed ingestion")
  expect(io.readFileString(dir + "/replicaset.md").includes("(deployment.md#rollout)"), "fragment")
  expect(io.readFileString(dir + "/deployment.md").includes("(#rollout)"), "self reference")
  reader = new MiniAIngest({ ingesturlroots: { "/docs/": "" } }, function() {})
  var ambiguous = "[test](/docs/job/)"
  expect(reader._rewriteSourceLinks({}, { rel: "a.md" }, "a.md", ambiguous,
    { "job.md": "job.md", "job/index.md": "job/index.md" }, {}) === ambiguous, "ambiguous slug")
  var cfg = { root: root, access: "rw", usegraph: true, wikiontology: true, wikiretrievalv2: true }
  wm = new MiniAWikiManager(cfg)
  expect(wm.reindex().ok, "reindex")
  var links = wm._graph._state.edges.filter(e => e.type === "LINKS_TO")
  expect(links.some(e => e.from.endsWith("/replicaset.md") && e.to.endsWith("/deployment.md")) &&
    !links.some(e => e.from === e.to), "graph endpoints")
  expect(wm.ontology("reconcile").ok && wm.ontology("reconcile").writes === 0, "stable projection")
  wm.close()
  wm = new MiniAWikiManager(cfg)
  expect(wm.search("Braga", {}).some(h => h.path.endsWith("regions.md")), "reopened search")
  var view = wm.ontology("query", { browse: "index" })
  var facts = view.edges.map(e => [e.subject.label, e.predicate, e.object.label].join(" ")).join("\n")
  ;["addPet implementsOperation POST /pet", "POST /pet requestSchema Pet", "POST /pet hasResponse 200",
    "POST /pet 200 responseSchema Pet", "Pet referencesSchema Category", "code=PT hasName Portugal",
    "id=001 hasCode PT-03"].forEach(function(fact) { expect(facts.includes(fact), fact + "\n" + facts) })
  expect(!/Missing|algorithm uses/i.test(facts), "unsupported relation")
  var pages = io.readFileJSON(root + "/.mini-a-wiki-state/ontology.json").pages
  expect(pages[first.section + "/stdlib.md"].prose.some(row => row.support.context === "str.title()"), "heading")
  expect(pages[first.section + "/petstore.md"].prose.some(row => row.support.context === "/paths/~1pet/post/operationId"), "provenance")
  print("Public source contracts passed")
} finally {
  if (wm) wm.close()
  io.rm(home)
}
