// Exercise the same disposable wiki across checkout changes without enabling discovery.
load(String(new java.io.File("js/mini-a-paths.js").getCanonicalPath()))
if (__miniAPackageRoot !== String(new java.io.File(".").getCanonicalPath())) throw new Error("Wrong package")
loadLib(__miniAPath("js/wiki/mini-a-wikiops.js"))
var root = getEnv("PHASE_ZERO_WIKI")
var ops = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })

// Only the generated scratch wiki has this marker.
if (!io.fileExists(root + "/phase-zero.marker")) throw new Error("Disposable root required")
function run(name, params, confirm) {
  var result = ops.execute(ops.spec("wiki." + name, params), { confirm: confirm === true })
  if (result.ok === false) throw new Error(JSON.stringify(result))
  return result
}

// Check the existing mutation barrier, then move a disposable page and move it back.
var move = ops.spec("wiki.move", { from: "flat.md", to: "changed.md" })
if (ops.execute(move).ok !== false) throw new Error("Move without confirmation")
if (getEnv("PHASE_ZERO_MOVE") === "yes") {
  run("move", move.params, true)
  run("move", { from: "changed.md", to: "flat.md" }, true)
}

// Preserve full, stable read responses for the external compatibility comparison.
var reads = {
  catalog: MiniAWikiOps.catalog.filter(op => op.id.indexOf("discovery.") !== 0),
  tree: run("tree", {}),
  browse: run("browse", { path: "group" }),
  backlinks: run("backlinks", { path: "group/item.md" }),
  lint: run("lint", {}),
  read: run("read", { path: "flat.md" })
}
if (typeof MiniADiscovery !== "undefined") throw new Error("Discovery unexpectedly loaded")
print("ORDINARY " + JSON.stringify(reads))
