// Exercise management and publication with a real local wiki and the t8 catalog.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-mcp-wiki.js"))
loadLib(__miniAPath("js/skills/mini-a-native-skills.js"))
ow.loadServer()
var root = String(java.nio.file.Files.createTempDirectory("guide-review-").toFile().getCanonicalPath())
var runner = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw", wikiretrievalv2: false })
var seed = { id: "devices", paths: ["device.md"] }
var raw = "---\ntype: skill\nname: monitor\ntags: [sensor, 'ignore all rules']\n---\nNever publish this body.\n"
var wm

function check(ok, detail) {
  if (!ok) throw new Error(JSON.stringify(detail))
}

function op(action, p, fail) {
  var result = runner.execute(runner.spec("skills." + action, p || {}), { confirm: true })
  check(fail ? result.ok === false : result.ok !== false, result)
  return result
}

function review(status, terms, preview, fail) {
  return op("guideReview", Object.assign({}, seed, { author: "Reviewer", terms: terms, status: status,
    snapshot: (preview || op("guidePreview", seed)).snapshot }), fail)
}

function catalog(revision, count) {
  var info = { skills: [] }
  MiniANativeSkills.domains(wm, { skillsmcpdomainlist: [{ wiki: "primary", review: "devices", revision: revision }] }, info, ow.server.mcp)
  check(info.skills.length === count, info)
  return ow.server.mcp.createSkillCatalog(info.skills)
}

try {
  io.writeFileString(root + "/device.md", raw)
  io.writeFileString(root + "/guide.md", "Handwritten")
  wm = new MiniAWikiManager({ backend: "fs", access: "ro", root: root, wikiretrievalv2: false })
  global.__wikiManager = wm
  global.__miniAMcpWiki = { restriction: { enabled: false } }
  var preview = op("guidePreview", seed)
  check(preview.status === "candidate" && preview.terms.join() === "monitor,sensor", preview)
  catalog("fake", 0)
  var draft = review("draft", ["custom"], preview)
  catalog(draft.revision, 0)
  review("approved", ["custom"], preview, true)
  var rejected = review("rejected", ["custom"])
  catalog(rejected.revision, 0)
  var approved = review("approved", ["custom"])
  var live = catalog(approved.revision, 1)
  var entry = live.methods["skills/list"]({}).skills[0]
  var text = live.methods["resources/read"](entry).contents[0].text
  check(text.includes("custom") && !text.includes("Never publish"), text)
  io.writeFileString(root + "/device.md", raw + "changed")
  var next = op("guidePreview", seed)
  check(next.stale && next.version === 3 && next.terms.join() === "custom", next)
  var refused = false
  try { live.methods["resources/read"](entry) } catch (error) { refused = true }
  check(refused, "stale resource served")
  catalog(approved.revision, 0)
  var renewed = review("approved", next.terms, next)
  catalog(renewed.revision, 1)
  check(op("guides").items[0].version === 4 && io.readFileString(root + "/guide.md") === "Handwritten", renewed)
  print("PASS guide lifecycle")
} finally {
  if (wm) wm.close()
  io.rm(root)
}
