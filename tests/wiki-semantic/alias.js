// A standalone graph can be used without the console's secret store.
// Use a synthetic model alias and avoid loading any provider.
load("js/wiki/mini-a-graph-options.js")
if (typeof _sec !== "undefined" || getEnv("OAF_LC_MODEL") || getEnv("OAF_DECIDE_MODEL")) {
  throw "run with no LC or decision configuration and no secret store"
}
var missing = MiniAGraphBuild.modelAdapters({ model: "unresolved-alias" })
if (missing.models.length || missing.decision) throw "unresolved model configured"
var valid = MiniAGraphBuild.modelAdapters({ model: { type: "ollama", model: "fixture" } })
if (valid.models.length !== 1 || valid.models[0].role !== "main") throw "lost inline descriptor"
print("PASS graph handles missing secret store and inline model")
