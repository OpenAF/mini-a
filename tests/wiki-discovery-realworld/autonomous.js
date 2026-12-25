// Run the actual executor with no scripted provider, scoring rules or answer keys.
load("mini-a.js")
loadLib(__miniAPath("js/core/mini-a-eval.js"))
var home = getEnv("AGENT_HOME")
var args = {
  model: getEnv("OAF_MODEL"), modellock: "main", maxsteps: 4, maxcontext: 16384,
  usewiki: true, wikiaccess: "ro", wikiroot: getEnv("WIKI_ROOT"), usewikigraph: true,
  wikiretrievalv2: true, wikiunifiedretrieval: true, wikiontology: true,
  useshell: false, usetools: false, useutils: false, usememory: false, usedecide: false,
  useplanning: false, usestream: false, usejsontool: true, usejsonschema: "off",
  raw: true, homedir: home, outfile: home + "/answer.txt"
}
var result = new MiniAEval().runScenario({ goal: getEnv("QUESTION") }, args)
print("AGENT " + JSON.stringify({ answer: result.answer, error: result.error, steps: result.metrics.total_steps,
  calls: result.metrics.llm_calls, ms: result.metrics.elapsed_ms }))
