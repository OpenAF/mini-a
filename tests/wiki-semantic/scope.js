// Test composition across exact local spans, without any model or labelled corpus.
load("tests/wiki-semantic/context.js")

// A contrast licenses only the specific scoped edge with its full exception.
var mirror = "The broker SHOULD return the same labels in response to a SAVE command as it would have returned if the command name had been LOAD."
var caveat = "However, a broker MAY omit labels that require computation."
expect(mirror + " " + caveat, "SAVE", "shouldMirrorLabelsOf", "LOAD", caveat.slice(0, -1))
var display = "An agent MUST display the same public details for a READ action as it would have displayed if the action had been SHOW."
var omitted = "However, the agent MAY omit public details when access is restricted."
expect(display + " " + omitted, "READ", "mustMirrorPublicDetailsOf", "SHOW", omitted.slice(0, -1))
var cutoff = "After receiving a DRAIN signal, the receiver can skip events for channels with numbers greater than the specified last channel."
var constraint = "However, events that change state cannot be skipped."
var selection = cutoff + " " + constraint
expect(selection, "DRAIN receiver", "canSkipEventsAbove", "last channel", selection.slice(0, -1))
var queue = "A manager that has more than one open ticket MUST keep a queue of open tickets in the order received."
expect(queue, "multiple open tickets", "requiresOrderingBy", "order received", queue.slice(0, -1))

// Keep the anchor as well as the derived label and preserve original offsets.
var span = scan(selection)[0].statementSpan
if (span.subjectAnchor !== "DRAIN" || span.derivation !== "operationRole") throw "missing role anchor"
span = scan(queue)[0].statementSpan
if (span.subjectAnchor !== "open tickets" || span.derivation !== "moreThanOne") throw "missing quantifier anchor"

var negatives = [
  display.replace("displayed", "issued") + " " + omitted,
  display.replace("the action", "the result") + " " + omitted,
  display.replace("SHOW", "READ") + " " + omitted,
  mirror + " " + caveat.replace("broker", "node"),
  mirror + " " + caveat.replace("labels", "timestamps"),
  mirror + " " + caveat.replace("MAY", "MUST"),
  mirror.replace("SHOULD", "MAY") + " " + caveat,
  cutoff + " " + constraint.replace("events", "signals"),
  cutoff.replace("receiver", "sender") + " " + constraint,
  cutoff + " However, no events can be skipped.",
  queue.replace("open tickets", "closed tickets"),
  queue.replace("MUST", "MAY"),
  queue.slice(0, -1) + " unless overloaded.",
  "An order is cancelled by a customer if pending.",
  "A watcher monitors data only when active.",
  "A cub receives mail and never returns packages."
]
negatives.forEach(function(text) {
  if (scan(text).length) throw "unsupported scope " + text
})

// Use the cross-window harness after the single-posting checks.
load("tests/wiki-semantic/clauses.js")
var heading = "When creating a record for review, a clerk:\n\n"
var bullet = "*  MUST include the relevant attachments if the attachments were provided in the original file being reviewed."
var facts = scan("", heading, bullet)
if (facts.length !== 1) throw "list context " + JSON.stringify(facts)
var item = facts[0]
if (item.subjectLabel !== "original file review" || item.predicate !== "mustIncludeIfProvided" ||
    item.objectLabel !== "attachments" || item.statementSpan.subjectAnchor !== "original file" ||
    item.passage.passageId !== "b" || item.witness?.passage.passageId !== "a" ||
    item.statementSpan.textHash !== sha1(heading + bullet)) throw "invalid list provenance"
if (scan("", heading, bullet, true).length || scan("Fragment ", heading, bullet).length ||
    scan("", heading.replace("review", "audit"), bullet).length ||
    scan("", heading, bullet.replace("attachments were", "copies were")).length ||
    scan("", heading, bullet.replace("provided", "not provided")).length) throw "list context leak"
print("PASS scoped exceptions, order, cross-window conditions and literal anchors")
