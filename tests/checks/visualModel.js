// Check real OpenAF model initialization with and without a visual model in the environment.
for (var visual of ["", "(type: ollama, model: environment)"]) {
  runOpenAF("tests/visualModel.js", {
    OAF_JARGS: [getEnv("OAF_JARGS"), "-Djava.awt.headless=true"].filter(Boolean).join(" "),
    OAF_MODEL: '(type: openai, model: fixture, key: fixture, url: "https://fixture.invalid/v1")',
    OAF_LC_MODEL: "",
    OAF_VAL_MODEL: "",
    OAF_DECIDE_MODEL: "",
    OAF_VISUAL_MODEL: visual
  }, /Visual model tests passed/)
}
