// Compare completed refreshes. The record is informative and never blocks a refresh.
load("js/wiki/mini-a-wikiops.js")

var root = String(java.nio.file.Files.createTempDirectory("mini-a-ontology-history").toFile().getCanonicalPath())
var file = root + "/.mini-a-wiki-state/ontology-history.json"
var checks = 0

function expect(value, info) {
  if (!value) throw new Error("Failed: " + JSON.stringify(info).slice(0, 1200))
  checks++
}

function same(actual, wanted, label) {
  expect(JSON.stringify(actual) === JSON.stringify(wanted), [label, actual, wanted])
}

function run(operation, params, args) {
  var ops = new MiniAWikiOps(merge({ wikiroot: root, wikiaccess: "rw", wikiontology: true }, args))
  return ops.execute(ops.spec(operation, params || {}), { confirm: true })
}

function refresh() {
  expect(run("wiki.reindex").ok, "reindex")
  var result = run("ontology.reconcile")
  expect(result.ok && !result.pending, result)
  return result
}

function changes(params, args) {
  return run("ontology.model", Object.assign({ view: "changes" }, params), args)
}

function named(page) {
  return page.items.filter(i => i.kind === "instance").map(i => [i.change, i.label, i.from, i.to].filter(isDef).join(" ")).sort()
}

function table(name, kind, rows) {
  io.writeFileString(root + "/" + name, "# " + name.replace(".md", "") + "\n\n| " + kind + " | Purpose |\n|---|---|\n" +
    rows.map(row => "| " + row + " | Does work. |\n").join(""))
}

try {
  table("Systems.md", "Service", ["Billing", "Ledger"])
  table("Secret.md", "Service", ["Vault"])
  expect(run("wiki.reindex").ok, "first index")
  same(changes().refreshes, [], "nothing yet")
  same(refresh().history, { ok: true }, "baseline")
  var start = changes()
  expect(start.since > 0 && start.total === 0 && start.refreshes.length === 0, start)

  // An unchanged refresh writes nothing.
  var stamp = io.readFileString(file)
  expect(isUnDef(run("ontology.reconcile").history) && io.readFileString(file) === stamp, "idle refresh")

  // Added, removed and unchanged entries.
  table("Systems.md", "Service", ["Billing", "Reports"])
  refresh()
  same(named(changes()), ["added Reports", "removed Ledger"])
  same([changes().refreshes[0].removed >= 1, changes().refreshes[0].rulesChanged], [true, undefined])

  // Another class for the same name on the same page is a new type, and it can be opened.
  table("Systems.md", "Queue", ["Billing", "Reports"])
  refresh()
  var latest = changes()
  same(named(latest).slice(-2), ["retyped Billing service queue", "retyped Reports service queue"])
  var row = latest.items.find(i => i.change === "retyped")
  same(run("ontology.model", { view: "detail", id: row.id }).item.label, row.label)
  expect(latest.items[0].at >= latest.items[latest.items.length - 1].at && latest.refreshes.length === 2, latest.refreshes)
  same(named(changes({ search: "ledger" })), ["removed Ledger"])
  var paged = changes({ limit: 1 })
  expect(paged.items.length === 1 && paged.more && paged.total === latest.total, paged)
  same(changes({ limit: 501 }).error, "invalid_range")

  // Entries of a page stay hidden from a caller who may not read that page.
  io.rm(root + "/Secret.md")
  refresh()
  expect(named(changes()).includes("removed Vault"), changes())
  var narrow = changes({}, { fileallow: root + "/Systems.md," + root + "/.mini-a-wiki-state," + root + "/.mini-a-wiki-serving" })
  expect(!/Vault/.test(JSON.stringify(narrow)), narrow)

  // An upgrade that reads pages differently is marked.
  var saved = io.readFileJSON(file)
  saved.extractor = 1
  io.writeFileJSON(file, saved, "")
  table("Systems.md", "Queue", ["Billing"])
  refresh()
  same(changes().refreshes[0].rulesChanged, true)

  // A damaged record never fails a refresh. Comparison starts again.
  io.writeFileString(file, "{broken")
  same(changes().refreshes, [])
  table("Systems.md", "Queue", ["Billing", "Mail"])
  same(refresh().history, { ok: true })
  expect(changes().since > 0 && changes().total === 0, "new baseline")

  // The console lists changes and explains removed entries.
  table("Systems.md", "Queue", ["Mail"])
  refresh()
  global.__mini_a_wikiman_lib_mode = true
  load("mini-a-wikiman.js")
  var choices = ["Changes", "removed · Billing", "Back", "Back"]
  var shown = []
  new MiniAWikiMan({ wikiroot: root, wikiaccess: "ro", wikiontology: true }, {
    choose: function(label, options) {
      var pick = choices.shift()
      var found = options.findIndex(option => option.includes(pick))
      expect(found >= 0, [label, pick, options])
      return found
    }, ask: () => "", print: value => shown.push(isString(value) ? value : JSON.stringify(value)) })
    .browseModel(new MiniAWikiOps({ wikiroot: root, wikiaccess: "ro", wikiontology: true }))
  expect(!choices.length && /removed, 0 retyped/.test(shown.join("\n")) && /no longer in the model/.test(shown.join("\n")), shown)

  // Restarting keeps the record. Deleting the ontology removes it.
  expect(run("ontology.restart", { revision: run("ontology.status").local.revision }).ok && changes().refreshes.length === 1, "restart")
  expect(run("ontology.delete", { revision: run("ontology.status").local.revision }).ok && !io.fileExists(file), "delete")
  print("Ontology history: " + checks + " checks passed")
} finally {
  io.rm(root)
}
