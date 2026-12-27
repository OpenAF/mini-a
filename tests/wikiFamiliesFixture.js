// Only the disposable benchmark host grants access to this private directory.
load("js/wiki/mini-a-families.js")
var catalog = new MiniAFamilies(root + "/catalog", "fixture", function() { return true })
var seed
var pin

// Keep publication cost in the first additional wiki measurement.
function configureFamily(job, label) {
  if (label === "seed") {
    seed = catalog.session([], "fixture-v1", true)
    job.family = seed
  } else {
    if (!pin) pin = catalog.publish("manual", 1, seed.review(), [], seed.sources())
    job.family = catalog.session([pin], "fixture-v1")
  }
}
