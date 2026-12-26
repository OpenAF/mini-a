// Test the entire posting boundary, not just the individual grammar helpers.
load("tests/wiki-semantic/context.js")

// A prerequisite restricts the agent. Possibility, permission and obligation are distinct.
var eligible = "Returned parcels that are sealed can be accepted by the warehouse, if it has a license"
;["can", "could", "MAY", "MUST", "SHOULD"].forEach(function(word) {
  var clause = eligible.replace("can", word)
  expect(clause + ".", "sealed returned parcels", word.toLowerCase() + "BeAcceptedBy", "warehouse", clause)
})
var purpose = "The policy does not prescribe a mechanism for tracking a shipment, but it states that a barcode could be used for this purpose"
expect(purpose + ".", "shipment tracking", "couldUse", "barcode", purpose)
var prefix = "A scanner that detects residue before the next sample MUST either quarantine the tray or delete each suspect entry"
var summary = "Quarantine or deletion of suspect entries is required."
var paired = prefix + ". " + summary
expect(paired, "residue before next sample", "requiresQuarantineOrDeletionOf", "suspect entries", prefix)
var group = "A depot that has more than one incoming box MUST store a list of incoming boxes in the order received"
expect(group + ".", "multiple incoming boxes", "requiresOrderingBy", "order received", group)

// Neither an unmatched restatement nor an unrelated condition can authorize an edge.
var invalid = [
  prefix + ".",
  prefix + ".\n\n" + summary,
  paired.replace("MUST", "SHOULD"),
  paired.replace("deletion", "removal"),
  paired.replace("suspect entries", "valid entries"),
  paired.replace("is required", "is not required"),
  paired + " Except when empty.",
  eligible.replace("can", "cannot") + ".",
  eligible.replace("if it", "unless it") + ".",
  eligible.replace("sealed", "not sealed") + ".",
  eligible.replace("it has", "it lacks") + ".",
  eligible.replace("warehouse", "warehouse or depot") + ".",
  purpose.replace("could", "could not") + ".",
  purpose.replace("this purpose", "a different purpose") + ".",
  group.replace("incoming boxes", "incoming crates") + ".",
  "A collector accepts samples only after payment.",
  "Parcels are dispatched by a courier unless recalled."
]
invalid.forEach(function(text) {
  if (scan(text).length) throw "unsupported inference " + text
})
print("PASS modal operators, agents, purpose, paired alternatives and plural agreement")
