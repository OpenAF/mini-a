// Run with oaf -f tests/run.js -- webCitationReplay.
var MiniASources = browserLibrary("public/citations.js", "MiniASources")
var report = { citations: [{ number: 2, cited: true, page: "@docs/b.md" }] }

// Replay identical answers after serialization and confirm each keeps its own list.
var events = JSON.parse(JSON.stringify([
  { event: "final", message: "Same [2]", sources: report },
  { event: "final", message: "Same [2]", sources: { citations: [{ number: 2, cited: true, page: "next.md" }] } }
]))
var transcript = "\nSame [2]\n\nSame [2]\n"
var exported = MiniASources.exportText(transcript, events)
assert(exported.includes("- [2] @docs/b.md"), "Plain numbered locator survives copying")
assert(exported.indexOf("@docs/b.md") > 0 && exported.indexOf("next.md") > exported.lastIndexOf("Same"), "Exported lists")
assert(MiniASources.conversation(transcript, events, part => part).split("data-source-answer").length === 3, "Replay both answers")
assert(MiniASources.exportText(transcript, []) === transcript, "Legacy conversation")
print("PASS citation replay and export")
