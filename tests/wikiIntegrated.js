// Exercise a real ingestion, V2, WikiOps and offline Dream in an isolated Wiki.
load("js/wiki/mini-a-wikiops.js")
global.__mini_a_ingest_lib_mode = true
load("js/wiki/mini-a-ingest.js")
global.__mini_a_dreams_lib_mode = true
load("js/memory/mini-a-dreams.js")
var root = getEnv("INTEGRATION_ROOT")
var integratedOptions = { wikiroot: root, wikiaccess: "rw", usewiki: true, ingestsource: root + "-src",
  ingestmode: "normalize", usewikigraph: true, wikigraphsemantic: false, wikiontology: true,
  wikiontologyingest: true, wikiontologydream: true, wikiunifiedretrieval: true, wikidiscoverygaps: "review" }

// Fail on a missing optional result, even if the underlying operation succeeded.
function expect(value, info) {
  if (!value) throw new Error(JSON.stringify(info))
}

function ingest() {
  var result = new MiniAIngest(integratedOptions, function() {}).run()
  expect(result.ok && result.ontology && result.ontology.ok, [result.error, result.ontology, result.failed, result.status, result.reason, integratedOptions.wikiontology])
  return result.ontology
}

var first = ingest()
var repeated = ingest()
expect(first.statements === 8 && !repeated.writes, [first, repeated])
var ops = new MiniAWikiOps(integratedOptions)
var inquiry = "Is Bill a Document?"

function invoke(name, p) {
  return ops.execute(ops.spec(name, p || {}), { confirm: true })
}

var proof = invoke("wiki.answer", { question: inquiry })
expect(proof.status === "supported" && proof.citations.length === 4, proof)

// Exercise the shared writer against current evidence, stale revisions and rebuilds.
function editRelationship(decision, fields) {
  var snapshot = invoke("ontology.query").snapshot
  var result = invoke("ontology.curate", Object.assign({ snapshot: snapshot, decision: decision,
    author: "tester", note: "Reviewed the billing guide" }, fields))
  expect(result.ok, result)
  return result.id
}

// Use one simulated model extraction with a genuine page quote and real passage validation.
var graphReader = new MiniAWikiManager({ root: root, access: "rw", backend: "fs", skipBootstrap: true,
  wikiontology: true, wikiunifiedretrieval: true })
var savedGraph = graphReader._graph
try {
  graphReader._graph = {
    groundedRelations: function(page) {
      return [{ type: "REFERENCES", left: "Draft", right: "ledger", from: "a", to: "b",
        props: { page: page, method: "model", evidence: { quote: "Draft does not map to ledger" } } }]
    }
  }
  var candidates = graphReader.ontology("query", { browse: "suggestions" })
  var candidate = candidates.items.find(item => item.action === "adopt")
  expect(candidate && candidate.value.predicate === "references", candidates)
  var adopt = graphReader.ontology("curate", { decision: "approve", snapshot: candidates.snapshot,
    id: candidate.id, author: "Editor", note: "Verified manually" })
  var adopted = graphReader.ontology("query", { browse: "detail", id: adopt.id })
  expect(adopt.ok && adopted.claim.state === "manual" && adopted.claim.original.state === "candidate" &&
    adopted.evidence[0].method === "model", [adopt, adopted])
} finally {
  graphReader._graph = savedGraph
  graphReader.close()
}
expect(!invoke("ontology.query", { browse: "detail", id: adopt.id }).ok, "withdrawn candidate still visible")

var originalView = invoke("ontology.query")
var aliasEdge = originalView.edges.filter(e => e.predicate === "aliasOf")[0]
var originalId = aliasEdge.claim
var editRequest = { decision: "reject", snapshot: originalView.snapshot, id: originalId, author: "tester", note: "test" }
expect(!ops.execute(ops.spec("ontology.curate", editRequest), {}).ok, "confirmation required")
editRelationship("reject", { id: originalId })
expect(invoke("ontology.curate", editRequest).error === "revision_conflict", "stale snapshot")
expect(invoke("wiki.answer", { question: inquiry }).status !== "supported", "suppressed evidence")
var revision = invoke("ontology.status").local.revision
expect(invoke("ontology.restart", { revision: revision }).ok, "restart")
expect(invoke("ontology.query", { browse: "detail", id: originalId }).claim.state === "suppressed", "lost rejection")
editRelationship("restore", { id: originalId })
editRelationship("correct", { id: originalId, subject: "Bill", predicate: "aliasOf", object: "Other" })
var changed = invoke("ontology.query", { browse: "detail", id: originalId })
expect(changed.claim.original.object === aliasEdge.object.value && changed.claim.object === "Other" &&
  changed.history.length === 3 && changed.evidence.length, changed)
expect(invoke("wiki.answer", { question: inquiry }).status !== "supported", "correction borrowed citations")
editRelationship("restore", { id: originalId })
expect(invoke("wiki.answer", { question: inquiry }).status === "supported", "restore proof")
var manualId = editRelationship("add", { subject: "NewBill", predicate: "aliasOf", object: "Bill", anchor: originalId })
expect(invoke("ontology.query", { subject: "NewBill" }).edges[0].state === "manual", "manual alias")
editRelationship("reject", { id: manualId })
editRelationship("restore", { id: manualId })
expect(invoke("ontology.query", { browse: "detail", id: manualId }).history.length === 3, "manual history")

// Reversing the requested pair must preserve the direction of the documented statement.
var prerequisite = invoke("wiki.answer", { question: "What is required for INV12?" })
var relationship = invoke("wiki.answer", { question: "What is the relationship between Payment and INV12?" })
expect(prerequisite.status === "supported" && prerequisite.answer === "INV12 requires Payment [1]", prerequisite)
expect(relationship.status === "supported" && relationship.answer === prerequisite.answer, relationship)
var unrelated = invoke("wiki.answer", { question: "What is the relationship between Bill and Payment?" })
expect(!unrelated.claims.length && unrelated.status !== "supported", unrelated)

// A documented alias may extend a proof. A manual alias can only locate a related passage.
var indirect = { question: "What does Bill require?", reasoning: "both" }
var hinted = { question: "What does NewBill require?", reasoning: "both" }
var resolved = invoke("wiki.answer", indirect)
expect(resolved.status === "supported" && resolved.claims.length === 2 && resolved.citations.length === 2 &&
  resolved.routes.includes("documented-alias") && resolved.answer === "Bill aliasOf INV12 [1]\nINV12 requires Payment [2]", resolved)
expect(invoke("wiki.answer", { question: indirect.question }).status === "unknown", "reasoning opt-in")
var guided = invoke("wiki.answer", hinted)
expect(guided.status === "unknown" && !guided.claims.length && guided.guidance && guided.guidance.steps.length === 3 &&
  guided.citations[guided.guidance.relatedPassage - 1].excerpt.includes("INV12 requires Payment"), guided)
editRelationship("reject", { id: manualId })
expect(!invoke("wiki.answer", hinted).guidance, "suppressed alias")
var rollback = invoke("ontology.query", { browse: "diff", version: invoke("ontology.query", { browse: "versions" }).current - 1 })
expect(rollback.ok, rollback)
expect(invoke("ontology.curate", { decision: "rollback", version: rollback.version, snapshot: rollback.snapshot,
  diffToken: rollback.diffToken, author: "Reviewer", note: "Restore alias" }).ok, "rollback alias")
expect(invoke("wiki.answer", hinted).guidance, "restored alias")

// Exercise the WikiMan adapter, including cancellation before the shared write gate.
global.__mini_a_wikiman_lib_mode = true
load("js/session/mini-a-wikiman.js")
var answers = ["Statement", "INV12", "Tester", "Add alias"]
var choices = [0, 0, 1, 1]
var menu = new MiniAWikiMan(integratedOptions, {
  choose: function() { return choices.shift() },
  ask: function() { return answers.shift() },
  print: function() {}
})
menu.runOperation("ontology.curate", false)
expect(invoke("ontology.query", { subject: "Statement" }).edges[0].predicate === "aliasOf", "WikiMan add alias")
choices = [4, 1, 1]
answers = ["Organization", "Tester", "Add class"]
menu.runOperation("ontology.curate", false)
expect(invoke("ontology.query", { subject: "Organization" }).edges[0].subject.kind === "type", "WikiMan class")
// Check the identity review request without committing a change to this wiki.
choices = [7, 0, 1]
answers = ["Reviewer", "Different services"]
var identity = menu.curate({
  spec: function(id, query) {
    expect(id === "ontology.query" && query.browse === "identities", query)
    return query
  },
  execute: function() {
    return { ok: true, snapshot: "snapshot", total: 1,
      items: [{ id: "pair", name: "Service", decision: "auto", merged: true, pages: ["A.md", "B.md"] }] }
  }
})
expect(identity.id === "pair" && identity.snapshot === "snapshot" && identity.decision === "separate", identity)
choices = [8]
try {
  menu.runOperation("ontology.curate", false)
  expect(false, "Back should cancel")
} catch (error) {
  expect(error.message === "cancelled", error)
}
expect(menu.history.length === 2, "Back must not write")
choices = [3]
answers = [hinted.question]
menu.runOperation("wiki.answer", false)
expect(menu.history[2].result.guidance, "WikiMan guided answer")
choices = [6, 0, 1]
answers = ["Reviewer", "Preview only"]
var previewRollback = menu.curate(menu.runner())
expect(previewRollback.decision === "rollback" && previewRollback.diffToken && previewRollback.version > 0,
  "WikiMan rollback preview")

// Exercise typed vocabulary, inheritance, scoped advisory checks and reversible edits.
function addTerm(subject, predicate, object) {
  return editRelationship("add", { subject: subject, predicate: predicate, object: object })
}

// Inspect the same effective claim and diagnostics as Studio.
function termDetail(id) {
  return invoke("ontology.query", { browse: "detail", id: id }).claim
}

// Every rejected edit must leave the reviewed snapshot unchanged.
function blockedEdit(params, error) {
  var snapshot = invoke("ontology.query").snapshot
  var result = invoke("ontology.curate", Object.assign({ decision: "add", snapshot: snapshot, author: "Tester", note: "Check" }, params))
  expect(result.error === error && invoke("ontology.query").snapshot === snapshot, [error, result])
}

var entityId = addTerm("Supplier", "declaredAs", "entity")
var classId = addTerm("Supplier", "declaredAs", "class")
var propertyId = addTerm("supplies", "declaredAs", "predicate")
var vocabulary = invoke("ontology.query", { browse: "index" })
var terms = vocabulary.edges.filter(e => e.claim === entityId || e.claim === classId)
expect(terms.length === 2 && terms[0].subject.id !== terms[1].subject.id && vocabulary.predicates.includes("supplies"), terms)
blockedEdit({ subject: "requires", predicate: "declaredAs", object: "predicate" }, "reserved_predicate")
var parentId = addTerm("Supplier", "subClassOf", "Company")
blockedEdit({ subject: "Company", predicate: "subClassOf", object: "Supplier" }, "hierarchy_cycle")
editRelationship("reject", { id: parentId })
var reverseId = addTerm("Company", "subClassOf", "Supplier")
blockedEdit({ decision: "restore", id: parentId }, "hierarchy_cycle")
editRelationship("reject", { id: reverseId })
editRelationship("restore", { id: parentId })
addTerm("Acme", "type", "Supplier")
var supplied = addTerm("Acme", "supplies", "Widget")
var domainId = addTerm("supplies", "domainClass", "Company")
var rangeId = addTerm("supplies", "rangeClass", "Product")
expect(!termDetail(domainId).violations && termDetail(rangeId).violations[0].id === supplied, "inherited subject and missing object")
// Suggestions are derived reads. Only reviewed, current, server-selected edits can be applied.
function queue(browse) {
  var view = invoke("ontology.query", { browse: browse || "suggestions" })
  expect(view.ok, view)
  return view
}

var draft = queue()
var missingType = draft.items.find(item => item.reason === "object_type_missing" && item.basis.includes(supplied))
expect(missingType && missingType.value.subject === "Widget" && missingType.value.object === "Product", draft)
var approval = { snapshot: draft.snapshot, decision: "approve", id: missingType.id, author: "Editor", note: "Product catalog" }
expect(!ops.execute(ops.spec("ontology.curate", approval), {}).ok, "approval requires confirmation")
blockedEdit(Object.assign({}, approval, { object: "Injected" }), "invalid_params")
blockedEdit(Object.assign({}, approval, { id: "unknown" }), "suggestion_unavailable")
var dismissed = invoke("ontology.curate", Object.assign({}, approval, { decision: "dismiss" }))
expect(dismissed.ok && termDetail(supplied).violations.length === 1, dismissed)
expect(!queue().items.some(item => item.id === missingType.id), "dismissed proposal returned")
var hidden = queue("dismissed")
expect(hidden.items[0].dismissed.author === "Editor", hidden)
expect(invoke("ontology.curate", approval).error === "revision_conflict", "stale approval")
choices = [5, Math.min(10, queue().items.length), 0, 0, 1]
answers = ["Reviewer", "Reopen product classification"]
menu.runOperation("ontology.curate", false)
expect(!queue("dismissed").items.length, "WikiMan reopen")
var accepted = editRelationship("approve", { id: missingType.id })
var approved = invoke("ontology.query", { browse: "detail", id: accepted })
expect(approved.claim.state === "manual" && !approved.evidence.length &&
  approved.history[0].proposal.id === missingType.id && !queue().items.some(item => item.id === missingType.id), approved)

expect(!termDetail(supplied).violations, "resolved range")
blockedEdit({ decision: "reject", id: propertyId }, "predicate_in_use")
blockedEdit({ subject: "supplies", predicate: "maxCardinality", object: "01" }, "invalid_cardinality")
var limitId = addTerm("supplies", "maxCardinality", "1")
var excess = addTerm("Acme", "supplies", "Tool")
expect(termDetail(limitId).violations.length === 2, "cardinality violation")
var excessChoice = queue().items.find(item => item.reason === "cardinality_exceeded" && item.basis[0] === excess)
expect(excessChoice && excessChoice.action === "reject", "missing excess choice")
editRelationship("approve", { id: excessChoice.id })
expect(!termDetail(limitId).violations, "suppression clears violations")
expect(invoke("wiki.answer", { question: "Is Acme a Company?" }).status !== "supported", "manual membership is not proof")

// Conflicting manual mappings offer both options and retain the untouched alternative.
var positive = addTerm("Acme", "mapsTo", "Ledger")
var negative = addTerm("Acme", "notMapsTo", "Ledger")
var alternatives = queue().items.filter(item => item.basis.includes(positive))
expect(alternatives.length === 2 && alternatives.every(item => item.reason === "contradiction"), alternatives)
editRelationship("approve", { id: alternatives.find(item => item.basis[0] === negative).id })
expect(termDetail(negative).state === "suppressed" && termDetail(positive).state === "manual", "approved wrong alternative")
expect(!queue().items.some(item => item.basis.includes(positive)), "resolved conflict")

var rivalId = addTerm("Acme", "mapsTo", "Inventory")
var rivalOptions = queue().items.filter(item => item.basis.includes(rivalId))
expect(rivalOptions.length === 2 && rivalOptions.every(item => item.reason === "competing_targets"), rivalOptions)
var firstPage = invoke("ontology.query", { browse: "suggestions", limit: 1 })
var secondPage = invoke("ontology.query", { browse: "suggestions", limit: 1, offset: 1 })
expect(firstPage.more && firstPage.snapshot === secondPage.snapshot &&
  firstPage.items[0].id !== secondPage.items[0].id, "review pagination")
editRelationship("reject", { id: rivalId })

// Curating a sibling must preserve independent proofs and exact source offsets in fallback excerpts.
var recoveryRoot = root + "-recovery"
io.mkdir(recoveryRoot)
var cargo = "# Cargo 🚢\r\nLaunch requires Pilot\r\nLaunch requires Paper\r\nLaunch requires VHF\r\nLaunch requires Paper\r\nGuide requires Pilot\r\n"
io.writeFileString(recoveryRoot + "/Cargo.md", cargo)
var recovery = new MiniAWikiManager({ root: recoveryRoot, backend: "fs", access: "rw", skipBootstrap: true,
  wikiontology: true, wikiunifiedretrieval: true })

// Use the original claim ID across correction and restoration.
function changeCargo(id, decision, value) {
  var snapshot = recovery.ontology("query").snapshot
  var result = recovery.ontology("curate", Object.assign({ snapshot: snapshot, id: id, decision: decision,
    author: "Reviewer", note: "Check cargo requirements" }, value || {}))
  expect(result.ok, result)
}

try {
  expect(recovery.reindex().ok && recovery.ontology("reconcile").ok, "cargo index")
  var cargoEdges = recovery.ontology("query", { browse: "index" }).edges
  var paper = cargoEdges.find(e => e.object.value === "Paper").claim
  var guide = cargoEdges.find(e => e.subject.value === "Guide").claim
  changeCargo(paper, "reject")
  changeCargo(guide, "correct", { subject: "Guide", predicate: "requires", object: "Ticket" })
  var forward = recovery.answer("What does Launch require?")
  expect(forward.status === "supported" && forward.citations.map(c => c.line).sort().join() === "2,4", forward)
  var inverse = recovery.answer("What requires Pilot?")
  expect(inverse.status === "supported" && inverse.citations.length === 1 && inverse.citations[0].line === 2, inverse)
  expect(recovery.answer("What requires Ticket?").status === "unknown", "manual replacement")
  var withdrawn = recovery.answer("What requires Paper?")
  expect(withdrawn.status === "unknown" && !JSON.stringify(withdrawn.citations).includes("Paper"), withdrawn)
  expect(recovery.retrieve("Launch", { wiki: "primary" }).evidence.some(e => e.content.includes("Paper")), "raw search")
  var cargoQuestion = "Which Launch records mention Pilot and VHF?"
  var excerptsCargo = recovery.answer(cargoQuestion)
  expect(excerptsCargo.status === "excerpts" && excerptsCargo.citations.length === 2, excerptsCargo)
  excerptsCargo.citations.forEach(function(c) {
    expect(cargo.substring(c.passage.charStart, c.passage.charEnd) === c.excerpt &&
      !/Paper|Guide/.test(c.excerpt) && cargo.substring(0, c.passage.charStart).split("\n").length === c.line, c)
  })
  // Rolling back a suppression must re-enable both proof and fallback, then remove both on redo.
  function cargoVersion(version) {
    var diff = recovery.ontology("query", { browse: "diff", version: version })
    expect(diff.ok && diff.changes.length, diff)
    var edit = { decision: "rollback", version: version, snapshot: diff.snapshot, diffToken: diff.diffToken,
      author: "Tester", note: "Check retired lines" }
    expect(recovery.ontology("curate", edit).ok, "cargo rollback")
  }
  cargoVersion(0)
  expect(recovery.answer("What requires Paper?").status === "supported", "rollback restores documentary proof")
  expect(JSON.stringify(recovery.answer(cargoQuestion).citations).includes("Paper"), "rollback restores excerpt")
  cargoVersion(2)
  expect(recovery.answer("What requires Paper?").status === "unknown" &&
    !JSON.stringify(recovery.answer(cargoQuestion).citations).includes("Paper"), "redo leaked retired text")
  changeCargo(paper, "restore")
  expect(recovery.answer("What requires Paper?").status === "supported", "restored proof")
  changeCargo(paper, "reject")
  var revision = recovery.ontology("status").local.revision
  expect(recovery.ontology("delete", { revision: revision }).ok, "delete projection")
  var unprojected = recovery.answer(cargoQuestion)
  expect(unprojected.status === "excerpts" && !/Paper|Guide/.test(JSON.stringify(unprojected.citations)), unprojected)

  // An identical declaration on another page is a distinct source and must stay visible.
  io.writeFileString(recoveryRoot + "/Archive.md", "# Archive\nLaunch requires Paper\n")
  expect(recovery.reindex().ok && recovery.ontology("reconcile").ok, "rebuild cargo")
  var scoped = recovery.answer("Which Launch records mention Paper?")
  expect(scoped.citations.some(c => c.page === "Archive.md" && c.excerpt.includes("Paper")) &&
    !scoped.citations.some(c => c.page === "Cargo.md" && c.excerpt.includes("Paper")), scoped)
  expect(recovery.answer("What requires Paper?").status === "ambiguous", "preserve source ambiguity")
} finally {
  recovery.close()
}

// Run the public read-only operation with a scripted primary model and real V2 passages.
var advisorRoot = root + "-advisor"
io.mkdir(advisorRoot)
var sourceText = "# Harbour 🚢\r\nThe Pilot navigates a Vessel.\r\nVessel requires Fuel\r\n"
io.writeFileString(advisorRoot + "/Ships.md", sourceText)
io.writeFileString(advisorRoot + "/Private.md", "ExcludedContent requires Secret\n")
var advisorArgs = { wikiroot: advisorRoot, wikiaccess: "rw", wikiontology: true }
var advisorRunner = new MiniAWikiOps(advisorArgs)
var advisorParams = { pages: ["Ships.md"], guidance: "Focus on maritime terminology." }
var advisorSpec = advisorRunner.spec("ontology.advise", advisorParams)
expect(advisorRunner.execute(advisorRunner.spec("wiki.reindex"), { confirm: true }).ok, "advisor index")
expect(advisorRunner.execute(advisorSpec).error === "advisor_disabled", "advisor opt-in")
advisorRunner = new MiniAWikiOps(Object.assign({}, advisorArgs, { wikiaccess: "ro", wikiontologyadvisor: true }))
var savedResolve = MiniADiscoveryModel.resolve
var savedComplete = MiniADiscoveryModel.complete
var advisorCalls = 0
var scenario = "normal"
try {
  MiniADiscoveryModel.resolve = function() {
    if (scenario !== "missing") return { descriptor: { role: "main", model: "fixture" } }
  }
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    var prompt = body.messages[1].content
    advisorCalls++
    expect(!prompt.includes("ExcludedContent") && prompt.includes(advisorParams.guidance), "advisor scope")
    if (scenario === "error") throw new Error("sensitive provider message")
    if (scenario === "malformed") return { content: "not JSON" }
    if (scenario === "changed") io.writeFileString(advisorRoot + "/Ships.md", "# Withdrawn\n")
    var quote = "The Pilot navigates a Vessel."

    // Supply independent valid and invalid proposals in the same response.
    function proposal(subject, predicate, object, text) {
      return { subject: subject, predicate: predicate, object: object, rationale: "Fixture",
        evidence: [{ id: 0, quote: text || quote }] }
    }
    return { input: 200, output: 100, content: JSON.stringify({ proposals: [
      proposal("Vessel", "declaredAs", "class"),
      proposal("Pilot", "subClassOf", "Vessel"),
      proposal("Vessel", "subClassOf", "Pilot"),
      proposal("Vessel", "declaredAs", "class"),
      proposal("Pilot", "references", "Vessel", "Pilot references Vessel"),
      proposal("Pilot", "requires", "Unknown"),
      proposal("Vessel", "requires", "Fuel", "Vessel requires Fuel"),
      proposal("Pilot", "execute", "Vessel"),
      proposal("Vessel", "declaredAs", "entity")
    ] }) }
  }
  var advice = advisorRunner.execute(advisorSpec)
  expect(advice.ok && advice.dryRun && advice.modelCalls === 1 && advice.proposals.length === 2, advice)
  expect(advice.rejected.map(r => r.reason).join() ===
    "hierarchy_cycle,existing_relationship,invalid_quote,missing_endpoint,existing_relationship,unknown_predicate,conflicting_relationship", advice)
  var cited = advice.proposals[0].evidence[0]
  expect(cited.passage.startLine === 2 && cited.passage.page === "Ships.md" &&
    sourceText.slice(cited.passage.charStart, cited.passage.charEnd) === cited.quote, cited)
  expect(advisorRunner.execute(advisorSpec).proposals[0].id === advice.proposals[0].id, "repeat identity")
  expect(!io.fileExists(advisorRoot + "/.mini-a-wiki-state/ontology-edits.json") &&
    !io.fileExists(advisorRoot + "/.mini-a-wiki-state/ontology.json"), "dry run wrote ontology")
  expect(!advisorRunner.execute(advisorRunner.spec("ontology.advise", { pages: ["Missing.md"] })).ok, "unknown page")
  expect(!advisorRunner.execute(advisorRunner.spec("ontology.advise", { apply: true })).ok, "apply bypass")
  expect(!advisorRunner.execute(advisorRunner.spec("ontology.advise", { dryRun: false })).ok, "dry run only")
  scenario = "missing"
  expect(advisorRunner.execute(advisorSpec).error === "advisor_model_required" && advisorCalls === 2, "unexpected model call")
  scenario = "malformed"
  expect(advisorRunner.execute(advisorSpec).error === "advisor_invalid_response", "invalid model output")
  scenario = "error"
  expect(advisorRunner.execute(advisorSpec).error === "advisor_model_failed", "provider failure")
  // Drive the terminal review flow with one generation, an edited acceptance and a dismissal.
  scenario = "normal"
  var advisorMenu = new MiniAWikiMan(Object.assign({}, advisorArgs, { wikiontologyadvisor: true }), menu.ui)
  var advisorWriter = advisorMenu.runner()
  advisorWriter.advisorSession = {}
  var pendingDraft = advisorWriter.execute(advisorSpec)
  var reviewSpec = advisorWriter.spec("ontology.curate", { snapshot: pendingDraft.snapshot,
    id: pendingDraft.proposals[0].id, decision: "acceptAdvice", author: "Editor", note: "Check proposal" })
  expect(!advisorWriter.execute(reviewSpec).ok, "approval requires confirmation")
  var replacement = advisorWriter.execute(advisorSpec)
  expect(replacement.ok && advisorWriter.execute(reviewSpec, { confirm: true }).error === "advisor_stale", "replaced draft")
  reviewSpec.params.snapshot = replacement.snapshot
  var pendingSession = advisorWriter.advisorSession.draft
  var expiry = pendingSession.expires
  pendingSession.expires = 0
  expect(advisorWriter.execute(reviewSpec, { confirm: true }).error === "advisor_stale", "expired draft")
  pendingSession.expires = expiry
  var invalidReview = advisorWriter.spec("ontology.curate", Object.assign({}, reviewSpec.params,
    { subject: "Fuel", object: "Fuel", predicate: "requires" }))
  expect(advisorWriter.execute(invalidReview, { confirm: true }).error === "invalid_relationship", "invalid amendment")
  choices = [1, 0, 1, 1, 0, 2, 1]
  answers = ["Ships.md", advisorParams.guidance, "12", "Watercraft", "declaredAs", "class",
    "Reviewer", "Better name", "Reviewer", "Invalid classification"]
  advisorMenu.runOperation("ontology.advise", false)
  var reviewed = advisorRunner.execute(advisorRunner.spec("ontology.query", { subject: "Watercraft" }))
  expect(reviewed.ok && reviewed.edges.length === 1 && reviewed.edges[0].state === "manual", reviewed)
  expect(advisorWriter.execute(reviewSpec, { confirm: true }).error === "advisor_stale", "concurrent edit")
  var history = advisorRunner.execute(advisorRunner.spec("ontology.query", { browse: "detail", id: reviewed.edges[0].claim }))
  expect(history.history[0].proposal.reason === "edited_advisor_proposal" && !history.evidence.length, history)
  var reviewedAgain = advisorRunner.execute(advisorSpec)
  expect(reviewedAgain.ok && reviewedAgain.proposals.length === 0, reviewedAgain)
  scenario = "changed"
  var staleAdvice = advisorRunner.execute(advisorSpec)
  expect(staleAdvice.error === "advisor_stale" && !staleAdvice.proposals && advisorCalls === 9, staleAdvice)

  // Force two disjoint batches and require a final cross-page classification.
  var fleetRoot = root + "-fleet"
  io.mkdir(fleetRoot)
  for (var n = 0; n < 25; n++) {
    io.writeFileString(fleetRoot + "/Fleet" + String(100 + n) + ".md", n === 24 ?
      "CargoShip transports supplies.\nA Vessel floats.\n" : "A Vessel floats.\n")
  }
  var fleet = new MiniAWikiOps({ wikiroot: fleetRoot, wikiaccess: "rw", wikiontology: true, wikiontologyadvisor: true })
  fleet.advisorSession = {}
  expect(fleet.execute(fleet.spec("wiki.reindex"), { confirm: true }).ok, "fleet index")
  var calls = 0
  MiniADiscoveryModel.resolve = function() {
    return { descriptor: { role: "main", model: "fixture", pricing: { input_per_million: 2, output_per_million: 4 } } }
  }
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    calls++
    var payload = JSON.parse(body.messages[1].content)
    var proposals = []
    if (payload.candidates) {
      expect(payload.candidates.length === 2, payload)
      proposals.push({ subject: "CargoShip", predicate: "subClassOf", object: "Vessel", rationale: "Compare categories",
        evidence: [{ id: 1, quote: "CargoShip transports supplies." }, { id: 0, quote: "A Vessel floats." }] })
    } else {
      proposals.push({ subject: "Vessel", predicate: "declaredAs", object: "class", rationale: "Common term",
        evidence: [{ id: 0, quote: "A Vessel floats." }] })
      if (payload.passages[0].text.includes("CargoShip")) {
        proposals.push({ subject: "CargoShip", predicate: "declaredAs", object: "class", rationale: "Specific term",
          evidence: [{ id: 0, quote: "CargoShip transports supplies." }] })
      }
    }
    return { input: 50, output: 20, content: JSON.stringify({ proposals: proposals }) }
  }
  var over = fleet.execute(fleet.spec("ontology.advise", { scope: "wiki", maxCalls: 2 }))
  expect(over.error === "advisor_call_limit" && calls === 0, over)
  var plan = fleet.execute(fleet.spec("ontology.advise", { scope: "wiki", maxCalls: 3 }))
  expect(plan.ok && plan.pages === 25 && plan.modelCalls === 3 && calls === 3 && plan.consolidated &&
    !plan.partial && plan.merged === 1 && plan.inputTokens === 150 && plan.outputTokens === 60 && plan.costMicros === 540, plan)
  expect(plan.proposals.length === 3 && plan.proposals.find(i => i.value.subject === "Vessel").evidence.length === 2 &&
    plan.proposals[2].requires.length === 2 && plan.proposals[2].edge.subject.kind === "type", plan)
  var approvalBatch = { decision: "acceptBatch", snapshot: plan.snapshot, author: "Reviewer", note: "Fleet taxonomy" }
  var fleetIds = plan.proposals.map(i => i.id).reverse()

  // Missing dependencies, spoofed IDs and duplicate IDs cannot commit a prefix.
  function batchReview(ids) {
    return fleet.execute(fleet.spec("ontology.curate", Object.assign({}, approvalBatch, { ids: ids })), { confirm: true })
  }
  expect(batchReview(fleetIds.slice(0, 2)).error === "advisor_dependency_required", "incomplete batch")
  expect(!batchReview(fleetIds.concat("bad")).ok && !batchReview(fleetIds.concat(fleetIds[0])).ok, "bad ID")
  expect(!io.fileExists(fleetRoot + "/.mini-a-wiki-state/ontology-edits.json"), "partial write")
  var applied = batchReview(fleetIds)
  expect(applied.ok && applied.ids.length === 3 && calls === 3, applied)
  var events = io.readFileJSON(fleetRoot + "/.mini-a-wiki-state/ontology-edits.json").events
  expect(events.length === 3 && events[2].value.predicate === "subClassOf" &&
    events.every(event => event.author === "Reviewer" && event.proposal), events)
  expect(!batchReview(fleetIds).ok, "batch replay")

  // Transaction boundaries exclude partial batches. Rollback itself is reversible.
  function fleetQuery(params) {
    return fleet.execute(fleet.spec("ontology.query", params))
  }
  function restoreVersion(diff, proof) {
    var request = { decision: "rollback", version: diff.version, snapshot: diff.snapshot, diffToken: proof || diff.diffToken,
      author: "Reviewer", note: "Check atomic rollback" }
    return fleet.execute(fleet.spec("ontology.curate", request), { confirm: true })
  }
  expect(fleet.execute(fleet.spec("ontology.reconcile"), { confirm: true }).ok, "reconcile for rollback")
  var versions = fleetQuery({ browse: "versions" })
  expect(versions.current === 3 && versions.items.length === 2 && versions.items[0].count === 3, versions)
  expect(fleetQuery({ browse: "diff", version: 1 }).error === "invalid_version", "split transaction")
  var undo = fleetQuery({ browse: "diff", version: 0 })
  expect(undo.ok && undo.changes.length === 3 && undo.changes.every(c => !c.after), undo)
  expect(restoreVersion(undo, "wrong").error === "revision_conflict", "tampered preview")
  expect(restoreVersion(undo).version === 4 && !fleetQuery({}).edges.length, "batch rollback")
  expect(restoreVersion(undo).error === "revision_conflict", "stale rollback")
  var redo = fleetQuery({ browse: "diff", version: 3 })
  expect(redo.ok && restoreVersion(redo).version === 5 && fleetQuery({}).edges.length === 3, redo)
  expect(fleetQuery({ browse: "versions", offset: 1, limit: 1 }).items[0].target === 0, "rollback audit")

  // The terminal preview and batch use the same host-owned dependency graph.
  var menuRoot = root + "-advisor-batch"
  io.mkdir(menuRoot)
  io.writeFileString(menuRoot + "/Routes.md", "Pilot navigates Vessel.\n")
  var batchMenu = new MiniAWikiMan({ wikiroot: menuRoot, wikiaccess: "rw", wikiontology: true,
    wikiontologyadvisor: true }, menu.ui)
  var setupRunner = batchMenu.runner()
  expect(setupRunner.execute(setupRunner.spec("wiki.reindex"), { confirm: true }).ok, "batch index")
  MiniADiscoveryModel.complete = function() {
    var basis = { evidence: [{ id: 0, quote: "Pilot navigates Vessel." }], rationale: "Consider this term." }
    return { input: 20, output: 30, content: JSON.stringify({ proposals: [
      Object.assign({ subject: "Pilot", predicate: "navigates", object: "Vessel" }, basis),
      Object.assign({ subject: "navigates", predicate: "declaredAs", object: "predicate" }, basis)
    ] }) }
  }
  choices = [1, 2, 3, 1]
  answers = ["*", "1", "", "8", "2", "Reviewer", "Check vocabulary"]
  batchMenu.runOperation("ontology.advise", false)
  var batchEvents = io.readFileJSON(menuRoot + "/.mini-a-wiki-state/ontology-edits.json").events
  expect(batchEvents.length === 2 && batchEvents[0].value.object === "predicate" &&
    batchEvents[1].value.predicate === "navigates" && !choices.length && !answers.length, batchEvents)

  // Resume a bounded refresh across independent readers without replaying unchanged pages.
  var cacheRoot = root + "-incremental"
  io.mkdir(cacheRoot)
  io.writeFileString(cacheRoot + "/One.md", "Vessel carries cargo.\n")
  io.writeFileString(cacheRoot + "/Two.md", "Pilot reads charts.\n")
  var cacheArgs = { wikiroot: cacheRoot, wikiaccess: "rw", wikiontology: true, wikiontologyadvisor: true,
    wikiontologydream: true, usewiki: true, dreamwikipolicy: "preserve", dreamwikimode: "apply" }
  var cachedRunner = new MiniAWikiOps(cacheArgs)
  cachedRunner.advisorSession = {}
  var cacheFile = cacheRoot + "/.mini-a-wiki-state/ontology-advisor.json"
  var recipient = "fixture-v1"
  var trace = []
  MiniADiscoveryModel.resolve = function() {
    return { descriptor: { role: "main", model: "fixture", recipient: recipient } }
  }
  MiniADiscoveryModel.complete = function(cfg, model, body) {
    var payload = JSON.parse(body.messages[1].content)
    var quote = payload.passages[0].text.trim()
    trace.push(payload.candidates ? "summary" : quote.split(" ")[0])
    var proposals = payload.candidates ? [] : [{ subject: quote.split(" ")[0], predicate: "declaredAs", object: "class",
      rationale: "Consider this class.", evidence: [{ id: 0, quote: quote }] }]
    return { input: 100, output: 40, content: JSON.stringify({ proposals: proposals }) }
  }

  // Every operation reopens the filesystem manager.
  function cachedOp(action, params) {
    return cachedRunner.execute(cachedRunner.spec(action, params || {}), { confirm: true })
  }
  expect(cachedOp("wiki.reindex").ok, "incremental index")
  var tokenLimited = cachedOp("ontology.incremental", { maxTokens: 10 })
  expect(tokenLimited.ok && tokenLimited.remaining === 2 && !trace.length && !io.fileExists(cacheFile), tokenLimited)
  expect(!cachedOp("ontology.incremental", { maxCalls: 0 }).ok, "invalid budget")
  expect(!cachedRunner.execute(cachedRunner.spec("ontology.incremental", {})).ok && !trace.length, "cache requires confirmation")
  var firstPass = cachedOp("ontology.incremental", { maxCalls: 1 })
  expect(firstPass.ok && firstPass.remaining === 1 && firstPass.stopReason === "maxCalls" && trace.join() === "Vessel", firstPass)
  var resumed = cachedOp("ontology.incremental")
  expect(resumed.ok && resumed.cacheHits === 1 && resumed.modelCalls === 2 && trace.join() === "Vessel,Pilot,summary", resumed)
  var unchanged = cachedOp("ontology.incremental")
  expect(unchanged.ok && unchanged.cacheHits === 3 && !unchanged.modelCalls && !unchanged.inputTokens && !unchanged.partial, unchanged)
  expect(!/carries cargo|reads charts/.test(io.readFileString(cacheFile)), "cache copied passages")
  io.writeFileString(cacheRoot + "/One.md", "Ship carries packages.\n")
  expect(cachedOp("wiki.reindex").ok, "changed index")
  var pending = cachedOp("ontology.pending")
  expect(pending.ok && pending.partial && pending.proposals.length === 1 && pending.proposals[0].value.subject === "Pilot" &&
    pending.proposals[0].evidence[0].passage.page === "Two.md" && trace.length === 3, pending)
  var delta = cachedOp("ontology.incremental")
  expect(delta.ok && delta.cacheHits === 1 && trace.join() === "Vessel,Pilot,summary,Ship,summary", delta)
  var cacheMenu = new MiniAWikiMan(cacheArgs, menu.ui)
  choices = [1, 4]
  answers = ["1", "32768", "120"]
  cacheMenu.runOperation("ontology.incremental", false)
  expect(!choices.length && !answers.length && trace.length === 5, "WikiMan reused cache")
  choices = [4]
  cacheMenu.runOperation("ontology.pending", false)
  expect(!choices.length && trace.length === 5, "WikiMan cached review")
  recipient = "fixture-v2"
  expect(cachedOp("ontology.pending").proposals.length === 0 && trace.length === 5, "provider isolation")

  // Dream stays explicitly opt-in. It publishes only a report and review candidates.
  function cacheDream(extra) {
    return new MiniADreams(Object.assign({}, cacheArgs, extra), function() {}).dreamWiki()
  }
  expect(!cacheDream({}).advisor && !cacheDream({ wikiontologyadvisordream: true, dreamwikidryrun: true }).advisor &&
    !cacheDream({ wikiontologyadvisordream: true, dreamwikillm: false }).advisor && trace.length === 5, "Dream consent")
  var refreshed = cacheDream({ wikiontologyadvisordream: true, dreamwikillm: true, wikiontologyadvisorcalls: 1 })
  expect(refreshed.advisor && refreshed.advisor.ok && refreshed.advisor.modelCalls === 1 && trace.length === 6 &&
    !JSON.stringify(refreshed.advisor).includes("Ship"), refreshed.advisor || refreshed.ontology)
  var savedDraft = cachedOp("ontology.pending")
  expect(savedDraft.ok && savedDraft.proposals.length === 1 && trace.length === 6 &&
    !io.fileExists(cacheRoot + "/.mini-a-wiki-state/ontology-edits.json"), savedDraft)
  var cacheDecision = cachedOp("ontology.curate", { snapshot: savedDraft.snapshot, id: savedDraft.proposals[0].id,
    decision: "acceptAdvice", author: "Reviewer", note: "Accept after Dream" })
  expect(cacheDecision.ok && !cachedOp("ontology.pending").proposals.length && trace.length === 6, cacheDecision)
} finally {
  MiniADiscoveryModel.resolve = savedResolve
  MiniADiscoveryModel.complete = savedComplete
}

// Question ranking is local to natural-language answers. Reusing the reader
// must leave ordinary retrieval and explicit Lucene syntax alone.
var reader = new MiniAWikiManager({ root: root, access: "ro", backend: "fs", skipBootstrap: true,
  wikiontology: true, wikiunifiedretrieval: true })
try {
  var question = "Which record mentions Payment and INV12?"
  var options = { wiki: "primary", expandGraph: false, maxCandidates: 32, maxQueries: 16,
    maxInspected: 5, maxMillis: 2000, maxBytes: 12000, chunks: 5, tokens: 3000 }
  var initial = reader.retrieve(question, options)
  var engine = reader._retrievalV2
  var boosts = engine._answerBoosts
  var adjusted = 0
  engine._answerBoosts = function(fields) {
    adjusted++
    boosts.call(this, fields)
  }
  var excerpts = reader.answer(question)
  expect(excerpts.status === "excerpts" && excerpts.citations.some(c => c.excerpt.includes("Payment")), excerpts)
  var constrained = reader.answer(question, { applicability: { version: "999" } })
  expect(!constrained.citations.length && constrained.status === "unknown", constrained)
  expect(adjusted === 2, "expected two natural language reads")
  var syntax = 'prose:"INV12" AND prose:"Payment"'
  var explicit = reader.answer(syntax)
  var normal = reader.retrieve(syntax, options)
  expect(normal.evidence.length > 0 && JSON.stringify(explicit.citations.map(c => c.excerpt)) ===
    JSON.stringify(normal.evidence.map(e => e.content)), "explicit query changed")
  expect(JSON.stringify(initial.evidence) === JSON.stringify(reader.retrieve(question, options).evidence) &&
    adjusted === 2, "answer leaked into ordinary reads")
  expect(!reader.answer(hinted.question, { reasoning: "both", applicability: { version: "999" } }).guidance, "filtered lead")
  expect(reader.ontology("curate", previewRollback).error === "wiki_read_only", "read-only rollback")
  expect(!reader.answer(inquiry, { reasoning: "always" }).ok, "invalid mode")
} finally {
  reader.close()
}

var gaps = invoke("ontology.gaps")
expect(gaps.items && gaps.items.length > 0, gaps)
var choice = { id: gaps.items[0].id, revision: gaps.revision, decision: "deferred" }
expect(invoke("ontology.review", choice).ok, "defer")
expect(!invoke("ontology.review", choice).ok, "duplicate")
var path = root + "/" + proof.citations[0].page
var before = io.readFileString(path)
io.writeFileString(path, before.replace(/INV12 requires Payment/g, "INV12 requires Deposit"))
expect(invoke("wiki.answer", { question: "What does INV12 require?" }).status !== "supported", "stale")
expect(!invoke("wiki.answer", hinted).guidance && invoke("wiki.answer", indirect).status !== "supported", "stale route")
expect(!invoke("ontology.query", { browse: "detail", id: manualId }).ok, "stale source exposed an anchored alias")
expect(!JSON.stringify(invoke("wiki.answer", { question: question })).includes("Payment"), "stale excerpt")
var dream = new MiniADreams(Object.assign({}, integratedOptions, { dreamwikipolicy: "preserve", dreamwikimode: "apply" }), function() {}).dreamWiki()
expect(invoke("ontology.query", { browse: "detail", id: manualId }).history.length === 3, "Dream lost curation")
expect(dream.ok && dream.ontology && dream.ontology.ok, [dream.reason, dream.ontology])
expect(io.readFileString(path) === before.replace(/INV12 requires Payment/g, "INV12 requires Deposit"), "protected")
var next = invoke("wiki.answer", { question: "What does INV12 require?" })
expect(next.status === "supported" && next.answer.indexOf("Deposit") >= 0, next)
// A stale, tampered or future derivative is never the authority.
var cache = root + "/.mini-a-wiki-state/ontology.json"
var original = io.readFileString(cache)
var edited = JSON.parse(original)
edited.pages[proof.citations[0].page].rows[0].statement.object = "Fake"
io.writeFileString(cache, JSON.stringify(edited))
expect(invoke("wiki.answer", { question: inquiry }).status === "unknown", "modified support")
edited.version = 9
var future = JSON.stringify(edited)
io.writeFileString(cache, future)
expect(!invoke("ontology.reconcile").ok && io.readFileString(cache) === future, "future state")
expect(invoke("wiki.answer", { question: inquiry }).partial, "fallback")
io.writeFileString(cache, original)
var disabled = new MiniAWikiOps({ wikiroot: root, wikiaccess: "rw" })
expect(!disabled.execute(disabled.spec("ontology.reconcile", {}), { confirm: true }).ok &&
  original === io.readFileString(cache), "rollback")
expect(!invoke("ontology.reconcile", { applicability: {} }).ok, "partial refresh")
expect(invoke("wiki.answer", { question: inquiry }).status === "supported", "restore")
// Equal labels on two pages keep their distinct source identities.
var copy = root + "/Other.md"
io.writeFileString(copy, "# Other\n\nINV12 requires Permission\n")
expect(invoke("wiki.reindex").ok && invoke("ontology.reconcile").changed === 1, "new page")
var ambiguous = invoke("wiki.answer", { question: "What does INV12 require?" })
expect(invoke("wiki.answer", indirect).status !== "supported" && !invoke("wiki.answer", hinted).guidance, "ambiguous target")
expect(ambiguous.status === "ambiguous" && !ambiguous.claims.length, ambiguous)
expect(invoke("wiki.move", { from: "Other.md", to: "Elsewhere.md" }).ok, "move")
expect(invoke("wiki.reindex").ok && invoke("ontology.reconcile").removed === 1, "removed old path")
expect(invoke("wiki.delete", { path: "Elsewhere.md" }).ok, "delete")
expect(invoke("wiki.reindex").ok && invoke("ontology.reconcile").removed === 1, "remove deleted page")
expect(invoke("wiki.answer", { question: "What does INV12 require?" }).answer === next.answer, "source recovery")

// Keep the second subject visible even when the first dominates the lexical pool.
var manuals = root + "-manuals"
io.mkdir(manuals)
for (var index = 0; index < 10; index++) {
  io.writeFileString(manuals + "/Fan" + index + ".md", "# Turbine RPM calibration\n\nTurbine RPM calibration for unit " + index + ".\n")
}
io.writeFileString(manuals + "/Packing.md", "# Dispatch\n\nUse amber wrapping during transport.\n")
io.writeFileString(manuals + "/Desk.md", "# Desk\n\nConversation retention lasts nine days.\n")
io.writeFileString(manuals + "/Report.md", "# Report\n\nA dry run prints the report.\n")
io.writeFileString(manuals + "/Unrelated.md", "# Kiln\n\nA dry run measures ceramic shrinkage.\n")
io.writeFileString(manuals + "/Alignment.md", "# Alignment\n\nTo calculate spindle offset:\n\n```sh\nrun-cal --axis=z\n```\n")
var manualReader = new MiniAWikiManager({ root: manuals, access: "rw", backend: "fs", skipBootstrap: true,
  wikiontology: true, wikiunifiedretrieval: true })
try {
  expect(manualReader.reindex().ok && manualReader.ontology("reconcile").ok, "manuals")
  var compound = "How do I perform turbine RPM calibration and what wrapping is used during transport?"
  var answer = manualReader.answer(compound)
  expect(answer.citations.some(c => c.excerpt.includes("Turbine RPM")) &&
    answer.citations.some(c => c.excerpt.includes("amber wrapping")), answer)
  var separate = manualReader.answer("What wrapping is used during transport? How do I perform turbine RPM calibration?")
  expect(separate.citations[0].page === "Packing.md" && separate.citations[1].page.startsWith("Fan"), separate)
  expect(separate.citations.filter(c => c.page === "Packing.md").length === 1, "duplicate citation")
  var constrainedAnswer = manualReader.answer(compound, { applicability: { version: "999" } })
  expect(!constrainedAnswer.citations.length, constrainedAnswer)

  // An incomplete pair must not spend the one remaining query on just one side.
  var limited = manualReader.retrieve(compound, { wiki: "primary", __answerPassages: true,
    maxCandidates: 16, maxQueries: 2, expandGraph: false, maxGraphExpansion: 0 })
  expect(limited.budget.used.queries <= 2 && limited.budget.used.candidates <= 16 &&
    !limited.sources[0].routes.includes("answer-clause"), limited.budget)

  // Both clauses get the same number of searches. Even overlapping hits
  // spend candidate slots, but their stored passages are loaded only once.
  ;[3, 4, 5].forEach(function(maxQueries) {
    var result = manualReader.retrieve(compound, { wiki: "primary", __answerPassages: true,
      maxCandidates: 16, maxQueries: maxQueries, expandGraph: false, maxGraphExpansion: 0 })
    var used = result.budget.used
    expect(used.queries === (maxQueries < 5 ? 3 : 5), used)
    expect(result.sources[0].routes.includes("answer-clause") && used.candidates <= (maxQueries < 5 ? 16 : 10), used)
    expect(used.materializedPassages < used.candidates, used)
    expect(result.evidence.some(e => e.path === "Packing.md") && result.evidence.some(e => e.path.startsWith("Fan")), result.evidence)
  })
  // The actual command contains none of the terms from the lead-in.
  var single = "How do I calculate spindle offset?"
  var illustrated = manualReader.answer(single)
  var commands = illustrated.citations.filter(c => c.excerpt.includes("run-cal"))
  expect(commands.length === 1 && commands[0].page === "Alignment.md" && commands[0].line === 5, illustrated)
  var tight = manualReader.retrieve(single, { wiki: "primary", __answerPassages: true,
    maxCandidates: 16, maxQueries: 2, expandGraph: false, maxGraphExpansion: 0 })
  expect(tight.budget.used.queries <= 2 && !tight.evidence.some(e => e.content.includes("run-cal")), tight)
  expect(!manualReader.retrieve(single, { wiki: "primary" }).evidence.some(e => e.content.includes("run-cal")), "ordinary search")
  expect(!manualReader.answer(single, { applicability: { version: "999" } }).citations.length, "ineligible example")

  // Only the English answer route can bridge this wording. Preserve the
  // original stored passage and explicit syntax, including under tight caps.
  var conversation = "How long is a chat archived?"
  var desk = manualReader.answer(conversation)
  expect(desk.citations.some(c => c.page === "Desk.md" && c.excerpt.includes("nine days")), desk)
  expect(!manualReader.retrieve(conversation, { wiki: "primary" }).evidence.some(e => e.path === "Desk.md"), "ordinary search widened")
  expect(!manualReader.retrieve("prose:chat", { wiki: "primary", __answerPassages: true })
    .evidence.some(e => e.path === "Desk.md"), "explicit field widened")
  var oneQuery = manualReader.retrieve(conversation, { wiki: "primary", __answerPassages: true,
    maxQueries: 1, maxGraphExpansion: 0, expandGraph: false })
  expect(oneQuery.budget.used.queries <= 1 && !oneQuery.evidence.some(e => e.path === "Desk.md"), oneQuery)
  var manualEngine = manualReader._retrievalV2
  expect(manualEngine._answerAlternatives("chat chat modify remove").join(",") === "conversation,change", "bounded alternatives")
  expect(!manualEngine._answerAlternatives("chat conversation chat_id constructor").length, "duplicate or partial hint")

  // A phrase can reinforce a prose match. It cannot admit an unrelated page.
  var phraseQuestion = "Can I see the report without changing it?"
  var originalCueQuery = manualEngine._answerCueQuery
  var processedPhrases = []
  manualEngine._answerCueQuery = function(parsed, phrases, qb) {
    processedPhrases.push(phrases)
    return originalCueQuery.call(this, parsed, phrases, qb)
  }
  try {
    var reportAnswer = manualReader.answer(phraseQuestion)
    expect(reportAnswer.citations.some(c => c.page === "Report.md" && c.excerpt.includes("A dry run prints the report")), reportAnswer)
    expect(!reportAnswer.citations.some(c => c.page === "Unrelated.md"), reportAnswer)
    expect(processedPhrases.length > 0 && processedPhrases.every(p => p[0] === "dry run"), processedPhrases)
    expect(!manualReader.answer(phraseQuestion, { applicability: { version: "999" } }).citations.length, "ineligible phrase evidence")
    processedPhrases.length = 0
    manualReader.retrieve(phraseQuestion, { wiki: "primary" })
    manualReader.retrieve("prose:report without changing", { wiki: "primary", __answerPassages: true })
    expect(!processedPhrases.length, "ordinary search and field syntax skip phrase expansion")
  } finally {
    manualEngine._answerCueQuery = originalCueQuery
  }

  // The fifth slot can go to a strong supplementary match with the cue.
  // The preceding four citations, including two-page support, have priority.
  var cueBranch = { kind: "body", phrases: ["dry run"] }
  var cueHits = ["a", "b", "c", "d", "b", "e"].map(path => ({ path: path, text: "report", branches: [] }))
  cueHits[5].text = "A dry run prints the report."
  cueHits[5].branches.push({ branch: cueBranch, rank: 0 })
  manualEngine._answerCueSelection(cueHits, cueBranch)
  expect(cueHits[4].path === "b", "protect second supporting passage from the same page")
  cueHits[4].path = "f"
  manualEngine._answerCueSelection(cueHits, cueBranch)
  expect(cueHits.map(h => h.path).join(",") === "a,b,c,d,e,f", "admit grounded phrase match once")

  // Keep the first two hits, match whole title tokens and avoid duplicating evidence.
  var subjectHits = ["Other", "Also", "Gear guide", "Drive", "Drive", "Gear"]
    .map((title, i) => ({ page: { title: title }, branches: [{ rank: i === 5 ? 1 : i }] }))
  manualEngine._answerNamed(subjectHits, { names: ["gear"] })
  expect(subjectHits.map(h => h.page.title).join("/") === "Other/Also/Gear/Gear guide/Drive/Drive", "subject order")
  var manualPath = "parts/Wheel/README.md"
  subjectHits[5] = { page: { title: manualPath, path: manualPath }, branches: [{ rank: 0 }] }
  manualEngine._answerNamed(subjectHits, { names: ["wheel"] })
  expect(subjectHits[2].page.path === manualPath, "folder manual retains its path")

  // Only a weak last slot can give way to a source covering more of the question.
  var candidates = [0, 1, 2, 3, 4].map(i => ({ path: "p" + i, text: "shaft", branches: [] }))
  var alternative = { path: "detail", text: "shaft vibration", branches: [{}] }
  candidates.push(alternative)
  var branch = { text: "shaft vibration causes" }
  candidates[4].branches = [{}]
  manualReader._retrievalV2._answerCoverage(candidates, branch)
  expect(candidates[4].path === "p4", "independent support")
  candidates[4].branches = []
  manualReader._retrievalV2._answerCoverage(candidates, branch)
  expect(candidates[4] === alternative && candidates[5].path === "p4", "additional coverage")
  var duplicateHits = candidates.slice(0, 4).concat([candidates[5], alternative])
  duplicateHits[3] = duplicateHits[2]
  manualReader._retrievalV2._answerCoverage(duplicateHits, branch)
  expect(duplicateHits[5] === alternative, "leave duplicate suppression intact")
  duplicateHits.slice(0, 5).forEach(function(hit, index) {
    duplicateHits[index] = { path: "one", text: "shaft " + index, branches: [] }
  })
  manualReader._retrievalV2._answerCoverage(duplicateHits, branch)
  expect(duplicateHits[5] === alternative, "coherent single page")

  // One extra match alone cannot displace a supporting passage from the first source.
  var marginHits = ["rotor", "housing", "balance", "spindle", "rotor housing", "rotor housing balance"]
    .map((text, i) => ({ text: text, path: i === 4 ? "d0" : "d" + i, branches: i === 5 ? [{}] : [] }))
  manualEngine._answerCoverage(marginHits, { text: "rotor housing balance" })
  expect(marginHits[4].path === "d0", "preserve closely matched source")
  marginHits[4].path = "d4"
  manualEngine._answerCoverage(marginHits, { text: "rotor housing balance" })
  expect(marginHits[4].path === "d5", "allow gain over independent weak hit")
  io.writeFileString(manuals + "/Desk.md", "# Desk\n\nWithdrawn.\n")
  expect(!JSON.stringify(manualReader.answer(conversation)).includes("nine days"), "stale vocabulary hit")
  io.writeFileString(manuals + "/Report.md", "# Report\n\nWithdrawn.\n")
  expect(!JSON.stringify(manualReader.answer(phraseQuestion)).includes("A dry run prints the report"), "stale phrase evidence")

  io.writeFileString(manuals + "/Alignment.md", "# Alignment\n\nWithdrawn.\n")
  expect(!JSON.stringify(manualReader.answer(single)).includes("run-cal"), "stale example")

  io.writeFileString(manuals + "/Packing.md", "# Dispatch\n\nWithdrawn.\n")
  expect(!JSON.stringify(manualReader.answer(compound)).includes("amber wrapping"), "stale clause")
  expect(!JSON.stringify(manualReader.answer("What wrapping is used during transport? How do I perform turbine RPM calibration?"))
    .includes("amber wrapping"), "stale sentence")
} finally {
  manualReader.close()
}
print("INTEGRATION " + JSON.stringify({ first: first, repeat: repeated, dream: dream.ontology, gaps: gaps.items.length }))
