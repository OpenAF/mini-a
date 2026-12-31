// Read who reports to whom from a small wiki with an organization chart and weekly reports.
// expected.json was written from the pages before the rules existed. Never change it to match the extractor.
load("js/wiki/mini-a-wikiops.js")
loadLib(__miniAPath("js/wiki/mini-a-wiki-ontology.js"))

var facts = MiniAOntologyFacts
var checks = 0
var home = "tests/wiki-discovery-org/"
var expected = io.readFileJSON(home + "expected.json")
var pages = {}
;["org", "reports", "services"].forEach(function(folder) {
  io.listFiles(home + folder).files.forEach(f => pages[folder + "/" + f.filename] = io.readFileString(f.filepath))
})

function expect(value, info) {
  if (!value) throw new Error("Failed: " + JSON.stringify(info).slice(0, 2000))
  checks++
}

function build(all, groups) {
  return MiniAOntologyModel.build({ claims: [], evidence: [], groups: groups || [], wiki: "org", pages: Object.keys(all).map(path => ({
    path: path, source: "page:" + path, facts: facts.extract(all[path], { path: path, metadata: {} }, {}) })) })
}

// The rules know nothing about people, so accept any predicate that joins the two names.
function pairs(model, predicate) {
  return Array.from(new Set(model.relations.filter(r => !["mentions", "references"].includes(r.predicate) && (!predicate || r.predicate === predicate))
    .map(r => r.subject.label + " > " + r.object.label))).sort()
}

function entries(model, name) {
  return model.instances.filter(i => i.label === name)
}

// Read what tables, nesting and plain sentences state. Nothing may be linked that the pages do not say.
var model = build(pages)
var truth = expected.reportsTo.map(p => p.join(" > "))
var found = pairs(model).filter(p => expected.people.includes(p.split(" > ")[0]))
var wrong = found.filter(p => !truth.includes(p))
expect(!wrong.length, wrong)
expect(found.length === 9, ["links without a model", found.length, truth.filter(p => !found.includes(p))])
expected.people.forEach(name => expect(entries(model, name).length <= 1, name))
expect(model.relations.filter(r => r.predicate === "mentions" && r.object.label === "Ana Silva").length >= 4, "weekly reports lead to their author")
expect(model.relations.filter(r => r.predicate === "reportsTo" && r.object.label === "Rita Moura").every(r => r.status === "structural"), "a table is firm")
expect(model.relations.filter(r => r.predicate === "childOf").every(r => r.status === "candidate"), "nesting is a suggestion")
expect(!model.issues.some(i => i.kind === "unrelated_classes"), model.issues)

// Sentences that deny, limit or only resemble a link state nothing.
var base = pages["org/teams.md"].replace("| Joao Reis | Sub-team Lead | Ana Silva |", "| Joao Reis | Sub-team Lead | |")
var plain = JSON.stringify(pairs(build({ "org/teams.md": base })))
expected.refused.forEach(text => expect(JSON.stringify(pairs(build({ "org/teams.md": base, "note.md": "# Note\n\nIntroduction.\n\n" + text + "\n" }))) === plain, text))

// The same reading works for things that are not people.
var parts = build({ "a/parts.md": "# Assemblies\n\n| Part | Mounted on |\n|---|---|\n| Rear Axle | Main Frame |\n| Main Frame | |\n| Brake Disc | Rear Axle |\n",
  "b/notes.md": "# Notes\n\nText.\n\nThe Brake Disc sits behind the Main Frame.\n" })
expect(pairs(parts, "mountedOn").join() === "Brake Disc > Rear Axle,Rear Axle > Main Frame", parts.relations)
expect(pairs(parts, "sitsBehind").join() === "Brake Disc > Main Frame", parts.relations)
expect(parts.instances.filter(i => i.label === "Brake Disc").length === 1, parts.instances)
var species = build({ "s.md": "# Taxa\n\n| Name | Parent |\n|---|---|\n| Quercus Robur | Genus Quercus |\n| Genus Quercus | Family Fagaceae |\n| Family Fagaceae | |\n" })
expect(pairs(species, "parent").length === 2, species.relations)

// The same full name joins across folders. Conflicting addresses, equal rows and a reviewer keep people apart.
var staff = m => entries(m, "Ana Silva").concat(entries(m, "Ana"))
var row = (name, email) => "# Staff\n\n## Engineers\n\n| Name | Role | Email |\n|---|---|---|\n| " + name + " | Engineer | " + email + " |\n"
expect(staff(build({ "a/x.md": row("Ana Silva", "ana@x.org"), "b/y.md": row("Ana Silva", "ANA@x.org") })).length === 1, "same address")
expect(staff(build({ "a/x.md": row("Ana Silva", "ana@x.org"), "b/y.md": row("Ana Silva", "as@x.org") })).length === 2, "other address")
expect(staff(build({ "a/x.md": row("Ana Silva", "") + "| Ana Silva | Tester | |\n" })).length === 2, "two rows")
var apart = [{ id: "g", name: "Ana Silva", decision: "separate", merged: false, sources: ["page:a/x.md", "page:b/y.md"] }]
expect(staff(build({ "a/x.md": row("Ana Silva", ""), "b/y.md": row("Ana Silva", "") }, apart)).length === 2, "kept apart")
expect(staff(build({ "a/x.md": row("Ana", ""), "b/y.md": row("Ana", "") })).length === 2, "given names stay apart")

// A shortened name is a question, never a link.
var short = build({ "org/teams.md": pages["org/teams.md"] + "| Marta Reis | Engineer | Ana | Storage |\n" })
expect(!pairs(short).includes("Marta Reis > Ana Silva"), "guessed a shortened name")
expect(short.issues.some(i => i.kind === "possible_same_entry" && /Ana could be Ana Rocha, Ana Silva/.test(i.detail)), short.issues)
expect(!build({ "o.md": pages["org/teams.md"], "c.md": pages["org/chart.md"].replace("# Organization", "# Previous organization") }).relations.some(r => r.predicate === "childOf"), "former chart")

// Typed relations keep types of several words. A row without a clear relation is refused.
loadLib(__miniAPath("js/wiki/mini-a-discovery.js"))
var typed = MiniADiscoveryFocus.parse("cloud service dependsOn cloud service, team owns service")
expect(JSON.stringify(typed.entities) === '["cloud service","team","service"]' && typed.relations[0].name === "dependsOn" && typed.cues[0] === "depends on", typed)
;["nonsense", "a b", "team owns cloud service", "page <b> page", ""].forEach(function(text) {
  var refused = false
  try {
    MiniADiscoveryFocus.parse(text)
  } catch (e) {
    refused = e.discoveryCode === "invalid_focus"
  }
  expect(refused, text)
})

// A starting ontology is needed when names recur without an entry, and not when the pages explain them.
var focus = MiniADiscoveryFocus.normalize({ entities: ["person"], relations: [{ name: "reportsTo", from: "person", to: "person" }], cues: ["reports to"] })
var read = all => Object.keys(all).map(path => ({ path: path, source: "page:" + path, facts: facts.extract(all[path], { path: path, metadata: {} }, {}) }))
var only = {}
Object.keys(pages).filter(p => p.startsWith("reports/")).forEach(p => only[p] = pages[p])
var full = MiniADiscoveryFocus.assess(focus, MiniADiscoveryFocus.learn(read(pages)))
var bare = MiniADiscoveryFocus.assess(focus, MiniADiscoveryFocus.learn(read(only)))
var imported = MiniADiscoveryFocus.assess(focus, MiniADiscoveryFocus.learn(read(only), { names: expected.people, links: expected.reportsTo.map(p => [p[0], "reportsTo", p[1]]) }))
expect(bare.level === "recommended" && full.score < bare.score && imported.level === "not_needed", [full, bare, imported])
expect(MiniADiscoveryFocus.assess(focus, MiniADiscoveryFocus.learn([])).level === "unknown", "empty wiki")
print("Need for a starting ontology · reports only " + bare.score + " · with organization pages " + full.score + " · with an import " + imported.score)

// Long or hostile text stays fast.
var start = now()
;["Ana Silva and ".repeat(20000) + "report to x", "- Ana Silva (Team Lead)\n".repeat(5000), "leads ".repeat(50000), "A".repeat(50000) + " reports to B"].forEach(text =>
  { var at = now(); facts.extract("# Organization chart\n\n" + text + "\n", { path: "n.md", metadata: {} }, {}); if (now() - at > 2000) print(text.slice(0, 30) + " " + (now() - at)) })
expect(now() - start < 5000, now() - start)
print("Discovery organization: " + checks + " checks passed")
