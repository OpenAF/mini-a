// Keep ordinary family regression checks model-free and isolated from operator grants.
var env = { MINIA_FAMILY_GRANTS: "", OAF_MODEL: "", OAF_LC_MODEL: "", OAF_MINI_A_WIKI_LEXICAL: "" }
runOpenAF("tests/wikiFamilies.js", env, /Family checks passed [0-9]+/)
runOpenAF("tests/wikiFamiliesCommon.js", env, /Common vocabulary and directed pattern passed/)
