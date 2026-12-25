// Test passage-backed prose extraction independently of models and the benchmark corpus.
load("js/core/mini-a-common.js")
load("js/wiki/mini-a-wiki.js")
var root = String(io.createTempDir("ontology-prose-"))
var wm

// Check the public API, including reopening from the on-disk projection.
function assertProse(ok, message) {
  if (!ok) throw new Error(JSON.stringify(message))
}

try {
  var text = [
    "---", "title: Garden", "Example is a Fiction.", "---", "",
    "A Bluejay is a songbird that inhabits forests. Finch uses twigs for nesting. See [field guide](https://example.org/).", "",
    "<!--", "Mist uses Water.", "-->", "",
    "~~~", "Box requires Tape.", "~~~", "",
    "There is a bird in the garden. It uses moss.", "",
    "Willow does not require sand. Cedar requires no fertilizer.", "",
    "Orchid requires\nfiltered light for growth.", "",
    "    Script requires Power.", "",
    "~~~", "<value>", "~~~", "",
    "Robin provides two ways to escape.", "",
    "Dove is a subtype of Bird", "", "Hen is an alias of Chicken", "",
    "The river otter uses [fresh water](https://example.org/habitat) for swimming.", "",
    "**Blue Whale** requires plankton. The `Nest` stores eggs.", "",
    "See <code>Bird uses nets.</code> for syntax.", "",
    "A [Robin](./species.md) is a songbird.", "",
    "`Bee uses nectar`.", "", "[Crow uses leaves](./story).", "",
    "The injured bird never uses twigs. While Finch uses seeds for food, Raven sleeps.", "",
    "Dolphin uses [Guide to Water](./guide).", "",
    "![Falcon uses sticks](./bird.png)", "",
    "The sentence continues across multiple lines with",
    "control when possible.", ""
  ].join("\r\n")
  var cfg = { root: root, access: "rw", wikiontology: true, wikiretrievalv2: true }
  io.writeFileString(root + "/garden.md", text)
  io.writeFileString(root + "/hidden.md", "<div hidden>\n\nLoon uses branches.\n\n</div>")
  wm = new MiniAWikiManager(cfg)
  assertProse(wm.reindex().ok, "reindex")
  var run = wm.ontology("reconcile")
  assertProse(run.ok && run.statements === 0 && run.proseCandidates === 7, run)
  assertProse(wm.ontology("reconcile").writes === 0, "non-idempotent")
  wm.close()
  // Earlier versions stored no parser revision. Upgrade unchanged pages once.
  var file = root + "/.mini-a-wiki-state/ontology.json"
  var saved = io.readFileJSON(file)
  delete saved.pages["garden.md"].proseVersion
  saved.pages["garden.md"].prose = []
  io.writeFileJSON(file, saved)
  wm = new MiniAWikiManager(cfg)
  assertProse(wm.ontology("reconcile").changed === 1, "migration")
  assertProse(wm.ontology("reconcile").writes === 0, "repeated migration")
  // Only explicit inventory views get the longer validation window.
  var acquire = wm._retrievalV2.acquire
  var windowMs
  wm._retrievalV2.acquire = function(deadline) {
    windowMs = deadline - now()
    return acquire.apply(this, arguments)
  }
  var view = wm.ontology("query", { browse: "index" })
  assertProse(windowMs > 2000 && windowMs <= 5000, windowMs)
  wm.ontology("query", { browse: "identities" })
  assertProse(windowMs > 2000 && windowMs <= 5000, windowMs)
  assertProse(view.ok && view.edges.length === 7, view)
  var actual = view.edges.map(e => [e.subject.label, e.predicate, e.object.label].join(" ")).sort()
  assertProse(actual.join("|") === "Blue Whale requires plankton|Bluejay type songbird|Finch uses twigs|Nest stores eggs|Orchid requires filtered light|Robin type songbird|river otter uses fresh water", actual)
  view.edges.forEach(function(edge) {
    assertProse(edge.state === "candidate", edge)
    var detail = wm.ontology("query", { browse: "detail", id: edge.claim })
    assertProse(windowMs > 0 && windowMs <= 2000, windowMs)
    var ref = detail.evidence[0].passage
    var quote = text.slice(ref.charStart, ref.charEnd)
    assertProse(ref.textHash === sha1(quote) && quote.includes(edge.subject.label) && quote.includes(edge.object.label), quote)
  })
  io.writeFileString(root + "/garden.md", "Edited\n")
  assertProse(wm.ontology("query", { browse: "index" }).edges.length === 0, "stale")
  // HTML examples in fenced blocks must neither suppress the guide nor supply claims.
  var guide = [
    "---", "title: Search", "---", "", "Search requires Catalog", "",
    "````html", "<script src='/example'></script>", "```", "Fake requires Access", "````", "",
    "~~~", "<!-- example -->", "Example uses secrets.", "~~~", "",
    "| `-c <code>` | Execute code |", "", "Search uses filters."
  ].join("\r\n")
  io.writeFileString(root + "/guide.md", guide)
  io.writeFileString(root + "/script.md", "```html\n<script></script>\n```\n<script>\n\nHidden requires Key\n\n</script>")
  assertProse(wm.reindex().ok, "reindex examples")
  var refresh = wm.ontology("reconcile")
  assertProse(refresh.ok && refresh.statements === 1 && refresh.proseCandidates === 1, refresh)
  var examples = wm.ontology("query", { browse: "index" })
  assertProse(examples.ok && examples.edges.length === 2 &&
    examples.edges.every(e => e.subject.value === "Search"), examples)
  print("Prose contracts passed")
} catch (e) {
  printErr(String(e) + " " + e.stack)
  throw e
} finally {
  if (wm) wm.close()
  io.rm(root)
}
