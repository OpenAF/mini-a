// Exercise the deployment lifecycle in an isolated home.
load("js/skills/mini-a-plugins.js")
load("js/skills/mini-a-vskills.js")
load("js/skills/mini-a-vskills-manager.js")

function assertVSkill(value, label) {
  if (!value) throw new Error(label)
}

var root = String(new java.io.File(io.createTempDir()).getCanonicalPath())
var manager = new MiniAPluginManager({ homedir: root, fileallow: [root] })
try {
  ;["codex", "claude", "opencode"].forEach(function(client) {
    ;["project", "user", "plugin"].forEach(function(scope) {
      var dir = scope === "user" ? root : root + "/" + client + "-" + scope
      var opts = { client: client, scope: scope, server: "library", prefix: "kb-" }
      if (scope !== "user") opts.root = dir
      function request(operation, extra) {
        return manager.vskills(Object.assign({ operation: operation }, opts, extra || {}))
      }

      var preview = request("install", { dryrun: true })
      var file = dir + "/" + preview.changed.find(name => name.endsWith(".md"))
      assertVSkill(!io.fileExists(file), "dry run")
      io.mkdir(dir)
      io.writeFileString(dir + "/config.toml", "preserve")
      request("install")
      var text = io.readFileString(file)
      assertVSkill(text.includes("registration library") && text.includes("kb-") && !text.includes("!`"), "binding")
      assertVSkill(client !== "claude" || text.includes("disable-model-invocation: true"), "explicit Claude")
      assertVSkill(client !== "opencode" || text.includes("<!-- vskills-input -->") && !text.includes("$ARGUMENTS"), "OpenCode")
      assertVSkill(!request("install").changed.length, "idempotent")
      assertVSkill(request("update", { server: "other", explicit: false }).changed.length, "update")
      var updated = io.readFileString(file)
      assertVSkill(updated.includes("registration other"), "upgrade")
      io.writeFileString(file, "mine")
      ;["update", "uninstall"].forEach(function(action) {
        var blocked = false
        try { request(action) } catch (error) { blocked = true }
        assertVSkill(blocked && io.readFileString(file) === "mine", "preserve edits")
      })
      io.writeFileString(file, updated)
      request("uninstall")
      assertVSkill(!request("uninstall").changed.length && !io.fileExists(file), "uninstall")
      assertVSkill(io.readFileString(dir + "/config.toml") === "preserve", "unrelated")
    })
    print("PASS " + client + " deployment")
  })

  // An unrelated existing command or symlink must never become managed.
  var linked = root + "/linked"
  var target = root + "/existing"
  io.mkdir(linked)
  io.mkdir(target + "/.opencode/commands")
  var command = target + "/.opencode/commands/vskills.md"
  io.writeFileString(command, "unmanaged")
  var nio = java.nio.file
  var link = nio.Paths.get(linked + "/.opencode")
  nio.Files.createSymbolicLink(link, nio.Paths.get(target + "/.opencode"))
  ;[target, linked].forEach(function(dir) {
    var reason = ""
    try {
      manager.vskills({ client: "opencode", operation: "install", root: dir })
    } catch (error) {
      reason = String(error)
    }
    assertVSkill(reason.includes(dir === target ? "Unmanaged" : "Linked"), "collision " + reason)
    assertVSkill(io.readFileString(command) === "unmanaged" && !io.fileExists(target + "/.opencode/plugins/vskills.js"), "preflight")
  })
  nio.Files.deleteIfExists(link)
  print("PASS unmanaged and linked destinations")
} finally {
  io.rm(root)
}
