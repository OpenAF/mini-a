// Run from the checkout with oaf -f examples/wiki-family.js.
// This example is for a trusted local operator with exclusive access to a private catalog.
load("js/wiki/mini-a-wikiops.js")
load("js/wiki/mini-a-families.js")

// Ask for canonical local directories. Never accept credentials or connection strings.
function chooseDirectory(label) {
  var name = ask(label + " (absolute directory, blank cancels): ").trim()
  if (!name.length) exit(0)
  var file = new java.io.File(name)
  if (!file.isAbsolute() || !file.isDirectory()) throw new Error("Choose an existing absolute directory")
  return String(file.getCanonicalPath())
}

// Keep shared artifacts out of both source inventory and wiki indexing.
function separate(a, b) {
  if (a === b || a.startsWith(b + "/") || b.startsWith(a + "/")) throw new Error("Choose independent directories")
}

var directory = chooseDirectory("Private catalog")
var wiki = chooseDirectory("Seed wiki")
var source = chooseDirectory("Markdown sources")
separate(directory, source)
separate(directory, wiki)
separate(wiki, source)
var scope = ask("Trust scope: ").trim()
var contract = ask("Processing contract revision: ").trim()
var name = ask("Family namespace: ").trim()
if (!scope || !contract || !/^[a-z][a-z0-9.-]{0,63}$/.test(name)) exit(0)
if (getEnv("MINIA_FAMILY_GRANTS")) throw new Error("Run the seed example separately from the consumer profile")
if (ask("Distill this folder with OAF_MODEL into the seed wiki and capture outputs for private review? Type yes: ") !== "yes") exit(0)

// Scope this grant to this one seed operation. No imports are allowed.
var approved = false
var catalog = new MiniAFamilies(directory, scope, function(action) {
  return action === "capture" || action === "publish" && approved
})
var runner = new MiniAWikiOps({ wikiroot: wiki, wikiaccess: "rw", ingestmode: "distill", ingestinclude: ".md/" })
runner.family = catalog.session([], contract, true)
var result = runner.execute(runner.spec("ingest.run", { source: source, section: "manual", dryrun: false }), { confirm: true })
if (!result.ok) throw new Error("Ingestion failed. Inspect wiki recovery before retrying.")

// A human reviews each transformation. The default is to exclude it.
var entries = runner.family.review()
var selected = {}
Object.keys(entries).sort().forEach(function(key) {
  print(JSON.stringify(entries[key], null, 2))
  if (ask("Share this output within " + scope + "? Type yes: ") === "yes") selected[key] = entries[key]
})
if (!Object.keys(selected).length) {
  print("Nothing selected. Existing unchanged sources use the local ledger.")
  exit(0)
}
approved = ask("Publish " + Object.keys(selected).length + " reviewed pages to " + directory + "? Type publish: ") === "publish"
if (approved) print("Authorized operators can now grant this digest: " + catalog.publish(name, 1, selected))
