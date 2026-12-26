// Test the same object boundaries in the compact and legacy RFC protocols.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

var sentence = "The crate consists of a lid (A), two sides and a base."
var transport = "The hub provides for storage through disks."
var valid = "The box consists of a single panel (Section 4)."
var indirect = "The gate determines who has access to records that contain personal data."
var raw = sentence + " " + transport + " " + indirect + " " + valid
var options = { explorer: { role: "main", model: "fixture", inputTokens: 8192, outputTokens: 1024 } }
var sample = { page: "rfc1.md", source: "local", tool: "page", rfcScan: true, excerpt: raw,
  passage: { pageId: "page", passageId: "a", charStart: 0, charEnd: raw.length, textHash: sha1(raw) } }

// Run one provider-free turn per protocol and check the exact retained span.
function verify(claims) {
  MiniADiscoveryModel.complete = function() {
    return { input: 100, output: 100, content: JSON.stringify({ claims: claims }) }
  }
  var state = { observations: [], exploration: { allPassages: true, samples: [sample], consolidation: { cursor: 0 } } }
  var result = MiniADiscoveryExploration.decide({}, options, {}, state, now() + 2000, __, {})
  if (result.claims.reasons.statement_mismatch !== 2 || result.rows.length !== 1 ||
      result.rows[0].objectLabel !== "single panel" || result.rows[0].statementSpan.textHash !== sha1(valid)) {
    throw "complement validation " + JSON.stringify(result.claims)
  }
}

verify([[0, indirect, "determines", 0.9], [0, "gate", "determines", "who has access to records", 0.9],
  [0, valid, "consists of", 0.9]])
verify([[0, sentence, "consists of", 0.9], [0, transport, "provides", 0.9], [0, valid, "consists of", 0.9]])
verify([[0, "crate", "consistsOf", "lid", 0.9], [0, "hub", "provides", "for storage through disks", 0.9],
  [0, "box", "consistsOf", "single panel", 0.9]])
print("PASS complete composition objects and prepositions")
