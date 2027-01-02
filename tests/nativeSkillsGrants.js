// Test the grant ledger independently from the OpenAF dispatch and catalog tests.
load("js/skills/mini-a-mcp-skills.js")
loadLib(__miniAPath("js/skills/mini-a-native-skills.js"))
var root = String(java.nio.file.Files.createTempDirectory("mini-a-grants-").toFile().getCanonicalPath())
var previous = { manager: global.__wikiManager, server: global.__miniAMcpWiki }
var manager, other

function verify(ok, message) {
  if (!ok) throw new Error(message)
}

try {
  var text = "---\ntype: skill\nname: probe\ndescription: Check device\nrisk: low\n---\nCheck it."
  for (var i = 0; i < 129; i++) io.writeFileString(root + "/probe" + i + ".md", text)
  manager = new MiniAWikiManager({ root: root, backend: "fs", access: "ro", wikiretrievalv2: false })
  var info = { skills: [], restriction: { enabled: false } }
  global.__wikiManager = manager
  global.__miniAMcpWiki = info
  var count = 0
  var read = manager.read
  manager.read = function() {
    count++
    return read.apply(this, arguments)
  }
  MiniANativeSkills.direct(manager, {}, info)
  var source = info.skills[0]
  var ctx = Object.assign({ transport: "stdio", tools: ["open", "read", "search"], tool: "search" }, source.stdioContext)
  verify(count === 0, "Registration read pages")

  // The host binds a context around one synchronous invocation only.
  function hit(i) {
    return __miniASkillNormalize("primary", "probe" + i + ".md", { name: "probe", type: "skill", risk: "low" })
  }
  function issue(i) {
    return source.withSkillTool(ctx, () => info.directResults([hit(i)], "search")[0].skillUri)
  }
  var uri = issue(0)
  verify(isString(uri) && count === 1, "Grant should inspect a single page")
  var failed = false
  try {
    source.withSkillTool(ctx, () => { throw new Error("test tool failed") })
  } catch (e) {
    failed = true
  }
  verify(failed && !info.directResults([hit(1)], "search")[0].skillUri, "Leaked tool identity")

  // Denials must not open storage or consume a legitimate caller's grant.
  ;[{ session: "changed" }, { tenant: "changed" }, { scopes: ["new"] }, { tools: ["search", "read"] },
    { tools: ["search", "open"] }, { authenticated: false }, { principal: "changed" }].forEach(change => {
    verify(!source.resolveSkill(uri, Object.assign({}, ctx, change)), "Authority widened")
  })
  info.restriction.enabled = true
  verify(!source.resolveSkill(uri, ctx), "Restricted server")
  info.restriction.enabled = false
  verify(count === 1, "Denied requests reached storage")
  verify(source.resolveSkill(uri, ctx).catalog.length === 1, "Invalidated another session's grant")

  // Stop issuing at capacity without evicting valid URIs or dropping virtual results.
  for (var n = 1; n < 128; n++) verify(isString(issue(n)), "Early grant refusal")
  verify(!issue(128) && issue(0) === uri, "Capacity bound")
  other = new MiniAWikiManager({ root: root, backend: "fs", access: "ro", wikiretrievalv2: false })
  var selection = manager.resolveWikiSelection
  manager.resolveWikiSelection = () => ({ ok: true, targets: [{ manager: other }] })
  verify(!source.resolveSkill(uri, ctx), "Replaced mount")
  manager.resolveWikiSelection = selection
  verify(!source.resolveSkill(uri, ctx), "Withdrawn grant resurrected")
  print("PASS bounded registration, fail-closed dispatch, authorization before storage, quota and mount replacement")
} finally {
  if (manager) manager.close()
  if (other) other.close()
  global.__wikiManager = previous.manager
  global.__miniAMcpWiki = previous.server
  io.rm(root)
}
