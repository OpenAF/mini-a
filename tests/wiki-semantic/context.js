// Test closed clauses, unrelated topics, false bridges and exact two-sentence citations.
load("tests/wiki-semantic/windowChecks.js")

// A qualified relationship must cover the original wording, including soft wraps.
function expect(raw, subject, predicate, object, qualifier) {
  var rows = scan(raw)
  if (rows.length !== 1) throw "candidate count " + JSON.stringify(rows)
  var row = rows[0]
  if (row.subjectLabel !== subject || row.predicate !== predicate || row.objectLabel !== object ||
      row.statementSpan.textHash !== sha1(raw) || row.statementSpan.qualifier !== qualifier) {
    throw "wrong interpretation " + JSON.stringify(row)
  }
}

var action = "When creating a BLUE package, a worker MUST supply the key as the package-id"
expect(action + ".", "BLUE", "requiresPackageId", "key", action)
var order = "A guard MUST NOT close processing on a device before checking the state"
expect(order + ".", "device", "mustCheckBeforeClosing", "state", order)
var topic = "This handbook covers legal issues specific to travel."
var pointer = 'General legal requirements are documented in "Passenger\n Rights".'
expect(topic + " " + pointer, "travel", "hasLegalRequirementsIn", "Passenger Rights", "General legal requirements")
var format = "The size of an ENTRY record is an unsigned 12-bit integer giving the length of the payload."
var bound = "The valid range of the length of the payload is 0 to 2^12-1."
expect(format + " " + bound, "ENTRY", "hasLengthWidth", "12-bit")
var input = "For example, a worker reads a local message of type READY from the queue."
var output = "Converting this message into a remote message of type START enables recovery."
expect(input + " " + output, "READY", "mapsTo", "START", "For example")

// An omission, unrelated sentence, different field or mismatched type must break the relation.
var invalid = [
  action.replace("MUST", "MAY") + ".",
  action + " unless hidden.",
  order + " except in emergencies.",
  topic + "\n\n" + pointer,
  topic + " Unrelated material. " + pointer,
  topic + " " + pointer.replace("legal", "financial"),
  format + " " + bound.replace("12", "13"),
  format + " " + bound.replace("payload", "address"),
  input + " " + output.replace("remote message", "remote event"),
  input + " " + output.replace("enables", "never enables"),
  "The package consists of a token followed by an optional signature.",
  "Node has three direct subclasses: Blue and Green.",
  "Node has two direct subclasses: Leaf and Leaf."
]
invalid.forEach(function(text) {
  if (scan(text).length) throw "unsafe inference " + text
})
print("PASS scoped actions, context, examples and counterexamples")
