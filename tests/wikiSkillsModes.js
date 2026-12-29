// Real manager initialization and utility registration, with no external model.
load("mini-a.js")
load("js/core/mini-a-utils.js")
load("js/studio/wiki-studio-api.js")
var root = String(java.nio.file.Files.createTempDirectory("mini-a-test-mode-").toFile().getCanonicalPath())

function check(value, message) {
  if (!value) throw new Error(message)
}

try {
  io.writeFileString(root + "/demo.md", "---\ntype: skill\nname: demo\ndescription: Check a change\n---\n# Procedure\nReview {{args}}")
  ;["wiki", "both", "skills"].forEach(function(mode) {
    var agent = new MiniA()
    agent.fnI = function() {}
    agent._trace = function() {}
    var options = { wikiretrievalv2: true, wikiaccess: "ro", useshell: false }
    WikiStudio.skillTestArgs(mode, root).forEach(function(arg) {
      var index = arg.indexOf("=")
      var value = arg.substring(index + 1)
      options[arg.substring(0, index)] = /^(true|false)$/.test(value) ? toBoolean(value) : value
    })
    try {
      agent._normalizeWikiArgs(options)
      agent._initWiki(options)
      agent._initSkillWiki(options)
      agent._resetSkillRuntime(options)
      var tools = agent._createUtilsMcpConfig(options).options.fns
      check(isFunction(tools.wiki) === (mode !== "skills"), "wiki tool " + mode)
      check(isFunction(tools.skillwiki) === (mode !== "wiki"), "skillwiki tool " + mode)
      check(!tools.filesystemModify && !tools.filesystemQuery, "no unrelated utilities")
      if (mode === "both") check(agent._wikiManager === agent._skillWikiManager, "shared library")
      if (mode !== "wiki") {
        var found = tools.skillwiki({ operation: "context" })
        check(JSON.parse(found.content[0].text).skillCount === 1, JSON.stringify(found))
        check(agent._skillWikiManager._access === "ro", "read-only library")
      }
    } finally {
      agent._stopAgentResources()
    }
  })
  print("PASS all three test modes")
} finally {
  io.rm(root)
}
