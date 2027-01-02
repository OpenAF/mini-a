// The Python launcher creates a disposable bucket on a loopback-only MinIO container.
load("js/wiki/mini-a-wikiops.js")
load("js/wiki/mini-a-families.js")
var dir = String(io.createTempDir("mirror"))
var backend = MiniAWikiManager.prototype._makeS3Backend.call({ _auditRetrieval: function() {} }, {
  url: getEnv("FAMILY_URL"), accessKey: getEnv("FAMILY_USER"), secret: getEnv("FAMILY_PASS"),
  bucket: "family-tests", prefix: "shared/", region: "us-east-1" })
var permitted = true

// Detect lost conditional writes, including an endpoint silently ignoring If-None-Match.
function requireFamily(valid, label) {
  if (!valid) throw new Error(label)
}

try {
  backend.client.makeBucket(backend.bucket)
  var remote = new MiniAFamilies(backend, "test", function() { return true })
  var offline = new MiniAFamilies(dir, "test", function() { return permitted })
  var first = remote.publish("core", 1, { "definition:core/Table": "Rows" })
  requireFamily(remote.publish("core", 1, { "definition:core/Table": "Rows" }) === first, "lost retry")
  var denied = false
  try {
    remote.publish("core", 1, { "definition:core/Table": "Columns" })
  } catch (error) {
    denied = true
  }
  requireFamily(denied, "conflicting version accepted")
  var second = remote.publish("specialized", 1, {}, [first])
  requireFamily(remote.resolve([second]).entries["definition:core/Table"] === "Rows", "conditional write")
  requireFamily(remote.mirror([second], offline) === 2, "closure export")
  var session = offline.session([second], "test-v1")
  requireFamily(session.lookup("definition:core/Table") === "Rows", "offline resolution")
  permitted = false
  denied = false
  try {
    session.lookup("definition:core/Table")
  } catch (error) {
    denied = true
  }
  requireFamily(denied, "revocation")
  // A whole ontology reads back the same from S3, and a version can be found by name.
  permitted = true
  var kinds = MiniAOntologyImport.normalize({ classes: [{ id: "urn:x:asset", name: "Asset" }], entries: [], relations: [], rules: [] }).content
  var ontology = MiniAOntologyLayers.prepare({ name: "assets", version: 1, content: kinds, ancestors: [] }).entry
  var stored = remote.publish("assets", 1, { "ontology:assets": ontology })
  requireFamily(remote.find("assets", 1) === stored && isUnDef(remote.find("assets", 2)), "find by name and version")
  requireFamily(MiniAEmbeddings.canonical(remote.layers([stored])[0].entry) === MiniAEmbeddings.canonical(ontology), "ontology on S3")
  var packed = MiniAOntologyLayers.pack(remote.layers([stored]), [stored])
  requireFamily(MiniAOntologyLayers.install(packed.text, new MiniAFamilies(backend, "customer", () => true), packed.digest).applied, "release on S3")
  // Exercise the same host service used by CLI, Studio and the console.
  var root = dir + "/wiki"
  var local = dir + "/control"
  io.mkdir(root)
  io.mkdir(local)
  var grant = { root: String(new java.io.File(root).getCanonicalPath()), directory: local, scope: "test",
    contract: "test-v1", select: true, publish: true, pins: [first, second],
    s3: { url: getEnv("FAMILY_URL"), profile: "FIXTURE", bucket: "family-tests", prefix: "shared/", region: "us-east-1" } }
  io.writeFileJSON(getEnv("MINIA_FAMILY_GRANTS"), [grant])
  var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
  var selected = runner.execute(runner.spec("family.attach", { pins: [second], revision: 0 }), { confirm: true })
  requireFamily(selected.ok && selected.effective["definition:core/Table"] === "Rows", "host attach")
  var params = { name: "host", version: 1, parents: [second], manual: { "definition:app/name": "Example" } }
  params.digest = runner.execute(runner.spec("family.propose", params)).digest
  var published = runner.execute(runner.spec("family.publish", params), { confirm: true })
  requireFamily(published.ok && remote.resolve([published.pin]).entries["definition:app/name"] === "Example", "host publish")
  grant.pins = [second]
  io.writeFileJSON(getEnv("MINIA_FAMILY_GRANTS"), [grant])
  requireFamily(runner.execute(runner.spec("family.status", {})).unavailable === true, "parent revoked")
  print("WikiOps S3 attach, publication and revocation passed")
  print("Conditional S3 publish, retry, conflict, dependency mirror and offline revocation passed")
} catch (error) {
  print(String(error) + " " + error.stack)
  exit(1)
} finally {
  backend.close()
  io.rm(dir)
}
