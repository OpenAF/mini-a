// Exercise grammatical number, coordinated agents and event scope using the ordinary scanner.
load("tests/wiki-semantic/context.js")

var event = "When a sensor detects a fault, the monitor sends a warning"
expect(event + ".", "monitor", "sendsWhen", "warning", "When a sensor detects a fault")
expect("Widgets are subtypes of the control classes.", "Widgets", "subClassOf", "control classes")
expect("Routes are case-sensitive.", "Routes", "hasProperty", "case-sensitive")
expect("The stream maps to one input.", "stream", "mapsTo", "one input")
expect("A handler yields tokens.", "handler", "yields", "tokens")
expect("Handlers yield tokens.", "Handlers", "yields", "tokens")
expect("Tokens are yielded by handlers.", "handlers", "yields", "Tokens")
var degree = "A formatter automatically encodes text"
expect(degree + ".", "formatter", "encodes", "text", degree)

// The agent governs both passive verbs, with the same supporting span.
var passive = "Events are serialized and dispatched by the broker."
var rows = scan(passive)
if (rows.length !== 2 || rows.map(r => r.predicate).sort().join() !== "dispatches,serializes" ||
    rows.some(r => r.subjectLabel !== "broker" || r.objectLabel !== "Events" ||
      r.statementSpan.textHash !== sha1(passive))) throw "shared agent"

var invalid = [
  event.replace("a fault", "no fault") + ".",
  event + " unless disabled.",
  event + ". However, exceptions apply.",
  "Workers never parse files.",
  "A reader rarely consumes tokens.",
  "A stream maps to a table or a file.",
  "Objects are serialized by the broker during maintenance.",
  "Objects are parsed and discarded by the broker.",
  "A decoder does not implement a protocol."
]
invalid.forEach(function(text) {
  if (scan(text).length) throw "unsupported relation " + text
})

// An immediately preceding, separately pinned subtype can anchor a plural reference.
load("tests/wiki-semantic/clauses.js")
var group = "Readers are subclasses of Processors.\n"
var action = "They parse headers."
var linked = scan("", group, action)
if (linked.length !== 1 || linked[0].subjectLabel !== "Readers" || linked[0].predicate !== "parses" ||
    linked[0].objectLabel !== "headers" || linked[0].passage.passageId !== "a" ||
    linked[0].witness.passage.passageId !== "b" || linked[0].statementSpan.textHash !== sha1(group + action)) {
  throw "plural citation " + JSON.stringify(linked)
}
if (scan("", group, action, true).length || scan("", group, "It parses headers.").length ||
    scan("", group, "They parse headers except on failure.").length ||
    scan("", "Reader is a processor.\n", action).length) throw "unverified pronoun"
print("PASS plural definitions, passive coordination, inflection, modifiers and conditional scope")
