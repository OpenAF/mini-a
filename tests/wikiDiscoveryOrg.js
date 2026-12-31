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

function pairs(model, predicate) {
  return model.relations.filter(r => r.predicate === predicate).map(r => r.subject.label + " > " + r.object.label).sort()
}

function people(model) {
  return model.instances.filter(i => i.classes.some(c => facts.personHeads.test(c.label)))
}

function same(actual, wanted, info) {
  expect(JSON.stringify(actual.slice().sort()) === JSON.stringify(wanted.slice().sort()), [info,
    { missing: wanted.filter(v => !actual.includes(v)), extra: actual.filter(v => !wanted.includes(v)) }])
}

// Every person is one entry and every stated link is present, with nothing else.
var model = build(pages)
same(people(model).map(i => i.label), expected.people, "people")
;["reportsTo", "memberOf", "leads"].forEach(name => same(pairs(model, name), expected[name].map(p => p.join(" > ")), name))
expect(people(model).find(i => i.label === "Ana Silva").sources.length > 1, "every page stays cited")
expect(model.relations.filter(r => r.predicate === "mentions" && r.object.label === "Ana Silva").length >= 4, "weekly reports lead to their author")
expect(model.relations.filter(r => r.predicate === "reportsTo" && r.object.label === "Rita Moura").every(r => r.status === "structural"), "a table is firm")
expect(!model.issues.some(i => i.kind === "unrelated_classes"), model.issues)

// Sentences that deny, limit or only resemble a reporting line state nothing.
var known = { "org/teams.md": pages["org/teams.md"] }
var before = JSON.stringify([pairs(build(known), "reportsTo"), pairs(build(known), "leads"), people(build(known)).length])
var wrong = expected.refused.filter(function(text) {
  // Keep the two known people, and remove the row that already links them.
  var base = pages["org/teams.md"].replace("| Joao Reis | Sub-team Lead | Ana Silva |", "| Joao Reis | Sub-team Lead | |")
  var plain = build({ "org/teams.md": base })
  var after = build({ "org/teams.md": base, "note.md": "# Note\n\nIntroduction.\n\n" + text + "\n" })
  return ["reportsTo", "leads", "memberOf"].some(p => JSON.stringify(pairs(plain, p)) !== JSON.stringify(pairs(after, p))) || people(plain).length !== people(after).length
})
expect(!wrong.length, wrong)
checks += expected.refused.length - 1

// The same full name joins across folders. Conflicting addresses, equal rows and a reviewer keep people apart.
var row = (name, email) => "# Staff\n\n| Name | Role | Email |\n|---|---|---|\n| " + name + " | Engineer | " + email + " |\n"
expect(people(build({ "a/x.md": row("Ana Silva", "ana@x.org"), "b/y.md": row("Ana Silva", "ANA@x.org") })).length === 1, "same address")
expect(people(build({ "a/x.md": row("Ana Silva", "ana@x.org"), "b/y.md": row("Ana Silva", "as@x.org") })).length === 2, "other address")
expect(people(build({ "a/x.md": row("Ana Silva", "") + "| Ana Silva | Tester | |\n" })).length === 2, "two rows")
var apart = [{ id: "g", name: "Ana Silva", decision: "separate", merged: false, sources: ["page:a/x.md", "page:b/y.md"] }]
expect(people(build({ "a/x.md": row("Ana Silva", ""), "b/y.md": row("Ana Silva", "") }, apart)).length === 2, "kept apart")
expect(people(build({ "a/x.md": row("Ana", ""), "b/y.md": row("Ana", "") })).length === 2, "given names stay apart")

// A given name is a question, never a link.
var short = build({ "org/teams.md": pages["org/teams.md"], "n.md": "# Note\n\nText.\n\nMarta Dias reports to Ana.\n" })
expect(!pairs(short, "reportsTo").includes("Marta Dias > Ana Silva"), "guessed a given name")
expect(short.issues.some(i => i.kind === "possible_same_person" && /Ana could be Ana Rocha, Ana Silva/.test(i.detail)), short.issues)

// Other column names, a team table and a former organization.
var pt = build({ "p.md": "# Organograma\n\n| Nome | Função | Reporta a | Equipa |\n|---|---|---|---|\n| Ana Silva | Líder | Rita Moura | Dados |\n" })
expect(pairs(pt, "reportsTo").join() === "Ana Silva > Rita Moura" && pairs(pt, "memberOf").join() === "Ana Silva > Dados", pt.relations)
var team = build({ "t.md": "# Groups\n\n| Team | Lead |\n|---|---|\n| Platform | Ana Silva |\n" })
expect(pairs(team, "leads").join() === "Ana Silva > Platform", team.relations)
expect(!build({ "o.md": pages["org/chart.md"].replace("# Organization", "# Previous organization") }).relations.some(r => r.predicate === "reportsTo"), "former chart")

// The citation covers the exact entry.
var chart = pages["org/chart.md"]
var line = facts.extract(chart, { path: "org/chart.md", metadata: {} }, {}).relations.find(r => r.from && r.from.n === "Ines Faria")
expect(chart.slice(line.a, line.b).trim() === "- Ines Faria", line)

// Long or hostile text stays fast.
var start = now()
;["Ana Silva and ".repeat(20000) + "report to x", "- Ana Silva (Team Lead)\n".repeat(5000), "leads ".repeat(50000), "A".repeat(50000) + " reports to B"].forEach(text =>
  { var at = now(); facts.extract("# Organization chart\n\n" + text + "\n", { path: "n.md", metadata: {} }, {}); if (now() - at > 2000) print(text.slice(0, 30) + " " + (now() - at)) })
expect(now() - start < 5000, now() - start)
print("Discovery organization: " + checks + " checks passed")
