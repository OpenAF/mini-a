// Coverage of listed items, without a provider or a server.
// Run from the repository root with: oaf -f tests/wikiDiscoveryListing.js
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))

var failed = 0
var check = function(condition, label) {
  print((condition ? "PASS " : "FAIL ") + label)
  if (!condition) failed++
}

// oaf exits 0 on an uncaught error, so count it as a failure.
try {
  var L = MiniADiscoveryListing
  var fresh = goal => ({ goal: goal, exploration: {} })
  var note = (state, args, value, list) => L.note(state, { source: "s", name: "read", args: args, list: list },
    L.parse([isString(value) ? { text: value } : { json: value }]))
  var count = function(state) {
    var list = (L.report(state.exploration) || [])[0]
    return list && list.read + "/" + list.total
  }
  var boxes = { results: ["alpha", "beta", "gamma", "delta"].map(n => ({ box_name: n })) }

  var state = fresh("List all boxes and their parts")
  note(state, { q: "boxes" }, JSON.stringify(boxes))
  check(count(state) === "0/4", "a list that the goal asks for is tracked, also from JSON text")
  note(state, { q: "boxes again" }, { results: boxes.results.map(r => ({ box_name: r.box_name, kind: "box" })) })
  check(count(state) === "0/4", "listing again with a constant field reads nothing")
  note(state, { q: "boxes after delta" }, { results: [{ box_name: "epsilon" }, { box_name: "zeta" }] })
  check(count(state) === "0/6", "a further page extends the list")
  note(state, { q: "parts" }, { results: [["alpha", "lid"], ["alpha", "base"], ["beta", "lid"]].map(r => ({ box_name: r[0], part: r[1] })) })
  check(count(state) === "2/6", "one read covers every item in its reply")
  note(state, { q: "parts of GAMMA" }, { results: [] })
  check(count(state) === "3/6", "an item named in the arguments is read, even with an empty reply")
  note(state, { q: "parts of deltas" }, { results: [] })
  check(count(state) === "3/6", "part of a longer name is not the item")
  note(state, { q: "parts of delta" }, { results: [{ part: "x" }, { part: "y" }] })
  check(count(state) === "4/6" && L.report(state.exploration).length === 1, "a detail read does not start another list")
  note(state, { q: "summary" }, { results: [{ box_name: "epsilon", parts: "a, b" }, { box_name: "zeta", parts: "c" }] })
  check(count(state) === "6/6" && isUnDef(L.pending(state.exploration)), "one row per item with its own content is a read")

  state = fresh("Find suppliers")
  note(state, {}, { rows: [{ id: "a1" }, { id: "b2" }] })
  check(isUnDef(count(state)), "records that the goal does not name are not a list to cover")
  note(state, {}, { rows: [{ id: "a1" }, { id: "b2" }] }, "id")
  check(count(state) === "0/2", "the model can name the field")
  check(isUnDef(L.parse([{ text: "plain text" }])) && isUnDef(L.parse([{ json: { a: 1 } }])), "other replies are not lists")
  state = fresh("List all boxes")
  note(state, {}, { boxes: ["alpha", "beta"] })
  check(count(state) === "0/2", "a plain list of names works")
  var many = fresh("List all boxes")
  note(many, {}, { boxes: Array.from({ length: 2100 }, (v, i) => "n" + i) })
  check(L.report(many.exploration)[0].total === 2048 && L.report(many.exploration)[0].limited, "the list is bounded and says so")
} catch (e) {
  check(false, "unexpected error: " + e)
}
print(failed ? "FAILED " + failed : "ALL PASS")
if (failed) exit(1)
