// Run with oaf -f tests/wikiRfcDiscovery.js. These are abbreviated IETF-style fixtures.
global.__mini_a_ingest_lib_mode = true
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
load("js/wiki/mini-a-ingest.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

// Verify the public query and the exact passage evidence independently.
function expectRfc(value, message) {
  if (!value) throw new Error(message)
}

var home = String(io.createTempDir("wiki-rfc-"))
var root = home + "/wiki"
var src = home + "/input"
var wm
var text = [
  "\uFEFF", "Internet Engineering Task Force (IETF)       Editor", "Request for Comments: 9114",
  "Obsoletes: 1001, 1002,                  Editor", "           1003", "Updates: 1004",
  "", "                             HTTP/3", "", "Abstract", "",
  "   HTTP/3 relies on QUIC to provide confidentiality.",
  "   HTTP/3 uses QPACK to compress header fields.",
  "   HTTP/3 never uses UNSUPPORTED to compress data.",
  "   7.2.1.  FALSE_TOC",
  "7.2.  Frame Definitions", "7.2.1.  HEADERS",
  "7.2.1.1.  EXAMPLE", "7.2.2.  SETTINGS",
  "12.1.  Normative References", "   [HTTP]     RFC 9110,", "              DOI 10.17487/RFC9110.",
  "   [Invalid]  RFC 9111, DOI 10.17487/RFC2222.",
  "12.2.  Informative References", "   [Other]    RFC 9113, DOI 10.17487/RFC9113.",
  "Appendix A.  Example", "   [Ignored]  RFC 3333, DOI 10.17487/RFC3333."
].join("\n")
try {
  io.mkdir(src)
  io.mkdir(root)
  var parse = MiniADiscoveryAcquisition.rfcRows
  expectRfc(!parse(text, "rfc9111.txt").length && !parse(text, "example.txt").length, "identity mismatch")
  expectRfc(!parse(text + "\n~~~\n", "rfc9114.txt").length, "fenced example")
  var facts = parse(text, "rfc9114.txt")
  expectRfc(facts.length === 11, JSON.stringify(facts))
  expectRfc(facts.every(r => r.start >= 0 && r.end > r.start && text.slice(r.start, r.end).includes(r.object.replace(/^RFC/, ""))), "source ranges")
  io.writeFileString(src + "/rfc9114.txt", text)
  var result = new MiniAIngest({ usewiki: true, wikiaccess: "rw", wikiroot: root,
    ingestmode: "raw", ingestsource: src }, function() {}).run()
  expectRfc(result.ok, "ingest")
  var cfg = { root: root, access: "rw", wikiontology: true, wikiretrievalv2: true }
  wm = new MiniAWikiManager(cfg)
  expectRfc(wm.reindex().ok && wm.ontology("reconcile").ok, "reconcile")
  wm.close()
  wm = new MiniAWikiManager(cfg)
  var view = wm.ontology("query", { browse: "index" })
  expectRfc(view.ok && !view.partial && view.edges.length === facts.length, JSON.stringify(view))
  var triples = view.edges.map(e => [e.subject.label, e.predicate, e.object.label].join(" "))
  ;["RFC9114 obsoletes RFC1003", "RFC9114 updates RFC1004", "HTTP/3 definesFrame HEADERS",
    "RFC9114 normativelyReferences RFC9110", "RFC9114 informativelyReferences RFC9113",
    "HTTP/3 reliesOn QUIC", "HTTP/3 uses QPACK"].forEach(t => expectRfc(triples.includes(t), t))
  expectRfc(view.edges.every(e => e.state === "candidate") && wm.ontology("reconcile").writes === 0, "candidate state and idempotence")
  print("RFC discovery passed")
} finally {
  if (wm) wm.close()
  io.rm(home)
}
