// Exercise transport persistence with fixture model credentials in the real environment.
var slots = {
  model: "OAF_MODEL",
  modellc: "OAF_LC_MODEL",
  modelval: "OAF_VAL_MODEL",
  modeldec: "OAF_DECIDE_MODEL",
  modelvisual: "OAF_VISUAL_MODEL"
}
var env = {}
Object.keys(slots).forEach(function(slot) {
  env[slots[slot]] = '(type: openai, model: fixture, url: "https://fixture.invalid/v1", key: ENV-' + slot + ')'
})
runOpenAF("tests/webAdvancedModelRestore.js", env, /Advanced environment model restore checks passed/)
