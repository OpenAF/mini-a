// Confirm exact qualifiers, agency and order across soft wraps.
load("tests/wiki-semantic/context.js")
expect("A handler creates reports\nin the foreground.", "handler", "creates", "reports", "in the foreground")
expect("A reader computes checksums from the input.", "reader", "computes", "checksums", "from the input")
expect("Paths are listed in insertion order.", "Paths", "listedIn", "insertion order")
expect("Records are interpreted as commands.", "Records", "interpretedAs", "commands")
expect("A batch is a container for grouping events.", "batch", "type", "container", "for grouping events")
var delivery = "A requester is sent a response by the processor"
expect(delivery + ".", "processor", "sends", "response", delivery)
expect("A Queue is a list subclass for storing items.", "Queue", "subClassOf", "list")

// A time, exception or another predicate cannot stand in for the agent.
var unsupported = [
  "A visitor is given a badge by default.",
  "A client is sent a packet by the deadline.",
  "The reader derives labels from headers only when trusted.",
  "The monitor processes readings in batches except during shutdown.",
  "The device is in good working order.",
  "The broker is not part of a cluster.",
  "A worker may be allocated a slot by the scheduler."
]
unsupported.forEach(function(text) {
  if (scan(text).length) throw "unsupported inference " + text
})
print("PASS adjuncts, transfer agents, exclusions and exact source spans")
