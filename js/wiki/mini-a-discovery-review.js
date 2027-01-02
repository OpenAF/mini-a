// Build the same bounded, offline review session for Studio, WikiMan and WikiOps.
var MiniADiscoveryReview = function(runner, cfg, p) {
  var categories = ["Corrections", "Disputes", "Possible matches", "Tentative relationships", "Other uncertainties",
    "Suggestions", "Entity identities", "Investigations", "Reviewed"]
  var skip = isDef(p.skip) ? p.skip : []
  if (!Object.keys(p).every(k => ["runId", "category", "skip"].includes(k)) ||
      isDef(p.category) && !categories.includes(p.category) || !isArray(skip) || skip.length > 20 ||
      !skip.every(id => isString(id) && /^[a-f0-9]{64}$/.test(id))) return { ok: false, error: "invalid_parameters" }

  // Read the active generation through Discovery's normal scope, retention and evidence checks.
  var run = MiniADiscovery.execute(Object.assign({}, cfg, { guidedReview: true }), "history", { runId: p.runId })
  if (!run.ok) return run
  var writable = cfg.access === "rw"
  var claims = new Map(run.claims.map(c => [c.id, c]))
  var evidence = new Map(run.observations.map(o => [o.id, o]))
  var feedback = new Map(run.feedback.map(f => [f.claim, f]))
  var corrections = new Map(run.corrections.map(c => [c.claim, c]))
  var counts = {}
  var questions = []
  var notices = []
  var degree = new Map()
  var focus = new Set(String(run.goal || "").toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 2))

  // Count incident claims within each source, including the destination of cross-source edges.
  function endpoints(c) {
    return [[c.source, c.subject], [c.targetSource || c.source, c.object]].map(pair => JSON.stringify(pair))
  }
  run.claims.forEach(function(c) {
    endpoints(c).forEach(key => degree.set(key, (degree.get(key) || 0) + 1))
  })

  // Keep the original direction visible even for unfamiliar predicates.
  function statement(c) {
    var relation = c.predicate.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
    return (c.subjectLabel || c.subject) + " → " + relation + " → " + (c.objectLabel || c.object)
  }

  // Phrase familiar relationships as direct questions without reversing their endpoints.
  function askAbout(c) {
    var left = "“" + (c.subjectLabel || c.subject) + "”"
    var right = "“" + (c.objectLabel || c.object) + "”"
    switch (c.predicate) {
    case "possibleMatch": return "Do " + left + " and " + right + " refer to the same entity?"
    case "aliasOf": return "Is " + left + " another name for " + right + "?"
    case "mapsTo": return "Does " + left + " map to " + right + "?"
    case "requires": return "Does " + left + " require " + right + "?"
    case "references": return "Does " + left + " reference " + right + "?"
    case "nextStep": return "Does " + right + " immediately follow " + left + "?"
    case "type": return "Is " + left + " an instance of " + right + "?"
    case "subClassOf": return "Is " + left + " a subclass of " + right + "?"
    default: return "Is this relationship correct in the stated direction?"
    }
  }

  // Score by urgency, evidence conflicts, focus terms and connectivity. Stable IDs break ties.
  function offer(category, key, claim, question, detail, priority, actions) {
    if (!claim) return
    var id = sha256(JSON.stringify([run.runId, run.generation, category, key]))
    counts[category] = (counts[category] || 0) + 1
    if (skip.includes(id) || (p.category ? p.category !== category : category === "Reviewed")) return
    var related = endpoints(claim).reduce((n, k) => n + degree.get(k) - 1, 0)
    var relevant = statement(claim).toLowerCase().split(/[^a-z0-9]+/).some(t => focus.has(t))
    var uncertainty = isNumber(claim.confidence) ? Math.round(5 * (1 - claim.confidence)) : 0
    var score = priority + Math.min(15, related) + (relevant ? 10 : 0) + (claim.counterevidence?.length ? 10 : 0) + uncertainty
    questions.push({ id: id, category: category, claim: claim.id, statement: statement(claim), source: claim.source,
      target: claim.targetSource, state: claim.state, reason: claim.reason, question: question, detail: detail,
      score: score, related: related, relevant: relevant, confidence: claim.confidence, actions: actions })
  }

  // A run opinion is separate from disputing a claim or changing the wiki-wide ontology.
  run.claims.forEach(function(c) {
    var correction = corrections.get(c.id)
    var base = { runId: run.runId, revision: run.revision, claim: c.id }
    if (correction?.status === "pending") {
      offer("Corrections", c.id, c, "Should the original claim stay disputed?",
        correction.author + (correction.authorBound ? "" : " (self-reported)") + " proposed “" + correction.value + "”. Sustaining the dispute does not establish a replacement.", 100,
        run.control ? ["sustained", "dismissed"].map(decision => ({
          label: decision === "sustained" ? "Sustain dispute" : "Dismiss correction", operation: "discovery.review",
          params: Object.assign({ decision: decision }, base) })) : [])
      return
    }
    if (c.state === "documented") return
    var category = c.state === "disputed" ? "Disputes" : c.predicate === "possibleMatch" ? "Possible matches" :
      c.state === "candidate" ? "Tentative relationships" : "Other uncertainties"
    var prior = feedback.get(c.id)
    var reviewed = prior && prior.state === c.state && prior.reason === c.reason
    var detail = "Feedback guides ontology suggestions and follow-ups while this evidence matches. Only source evidence can verify a claim."
    if (reviewed) detail = "Previous feedback · " + prior.author + (prior.authorBound ? "" : " (self-reported)") +
      " · " + prior.decision.replace(/_/g, " ") +
      (prior.note ? " · " + prior.note : "") + ". " + detail
    if (correction?.status === "sustained") detail = "Sustained dispute · proposed " + correction.value + ". " + detail
    var match = c.predicate === "possibleMatch"
    var actions = []
    if (run.control) {
      var answers = { agree: match ? "Same entity" : "I agree", disagree: match ? "Different entities" : "I disagree",
        needs_evidence: "More evidence needed", unsure: "I don’t know" }
      Object.keys(answers).forEach(function(decision) {
        actions.push({ label: answers[decision], operation: "discovery.feedback", params: Object.assign({ decision: decision }, base) })
      })
      actions.push({ label: "Propose corrected identifier", operation: "discovery.correct", params: base })
    }
    offer(reviewed ? "Reviewed" : category, c.id, c, askAbout(c), detail,
      c.state === "disputed" ? 75 : match ? 60 : 40, actions)
  })

  // Only join public, visible wiki objects through an explicit origin. Session-bound MCP runs stay isolated.
  function ontology(action, params) {
    return runner.execute(runner.spec("ontology." + action, params))
  }
  var wiki = !cfg.discoveryAuthorization && ontology("query", { browse: "guided", id: run.runId })
  if (!wiki) notices.push("This session uses forwarded credentials. Only the selected Discovery run is shown.")
  if (wiki && wiki.ok) {
    if (wiki.partial) notices.push("Some ontology sources are unavailable. Only visible findings are included.")
    run.impact.curated = wiki.curated
    var origins = new Map(wiki.origins)
    if (!origins.size) notices.push("No linked ontology claims for this run. Check Ontology sources to include it.")
    var effects = { adopt: "Adopt as manual assertion", reject: "Suppress relationship", add: "Add manual relationship" }

    // All wiki changes retain the exact proposal, identity group and snapshot checked by the writer.
    function curate(id, decision, label) {
      return { label: label, operation: "ontology.curate", params: { snapshot: wiki.snapshot, id: id, decision: decision } }
    }
    wiki.suggestions.forEach(function(item) {
      var detail = (item.page || item.source) + " · " + item.reason.replace(/_/g, " ") + ". This changes the wiki-wide ontology only."
      var decision = feedback.get(item.claim)?.decision
      if (decision) detail += " Your run feedback · " + decision.replace(/_/g, " ") + "."
      if (item.alternative) detail += " Compare with “" + statement(item.alternative) + "”."
      offer("Suggestions", item.id, claims.get(item.claim), effects[item.action] + " “" + statement(item.value) + "”?",
        detail, item.action === "reject" ? 80 : decision === "agree" ? 85 : 55, writable ? [curate(item.id, "approve", effects[item.action]),
          curate(item.id, "dismiss", "Dismiss suggestion only")] : [])
    })
    wiki.identities.forEach(function(item) {
      offer("Entity identities", item.id, claims.get(item.claim), "Does “" + item.name + "” mean the same entity on all these pages?",
        (item.conflicting ? "Conflicting definitions. " : "") + "Wiki-wide decision for " + item.pages.join(", "), 70,
        writable ? [curate(item.id, "merge", "Merge entities"), curate(item.id, "separate", "Keep separate")] : [])
    })
    if (origins.size) {
      var queue = ontology("gaps", { runId: run.runId })
      if (queue.ok) {
        if (queue.more) notices.push("Some investigations exceeded the run review limit.")
        queue.items.forEach(function(item) {
          if (!["pending", "approved"].includes(item.state) || !origins.has(item.claim)) return
          var ready = queue.calls && (item.state === "approved" || queue.mode === "auto")
          var choices = queue.calls && !ready ? ["approved", "deferred", "dismissed"] : ["deferred", "dismissed"]
          var labels = { approved: "Approve investigation", deferred: "Defer investigation", dismissed: "Dismiss investigation" }
          var actions = choices.map(decision => ({
            label: labels[decision], operation: "ontology.review", params: { id: item.id, revision: queue.revision, decision: decision } }))
          var detail = queue.calls ? "Maintenance run " + queue.runId + " · Up to " + queue.calls +
            (queue.calls === 1 ? " call." : " calls.") : "Online maintenance unavailable."
          if (ready) {
            detail += " Running this follow-up may contact authorized sources and models. Evidence may remain uncertain."
            actions.unshift({ label: "Run targeted follow-up", operation: "ontology.investigate", confirmation: detail,
              params: { id: item.id, revision: queue.revision, runId: run.runId } })
          } else detail += " Saving a queue decision makes no online calls."
          if (item.review) detail = "Feedback · " + item.review.replace(/_/g, " ") + ". " + detail
          var urgent = ["disagree", "needs_evidence"].includes(item.review)
          var priority = (urgent ? 90 : 35) + (ready ? 30 : 0)
          offer("Investigations", item.id + "/" + item.state, claims.get(origins.get(item.claim)),
            ready ? "Run a targeted follow-up for this relationship?" : "Should Mini-A investigate this relationship?",
            detail, priority, writable ? actions : [])
        })
      } else if (queue.error !== "disabled") notices.push("Investigations unavailable. Check the wiki index and permissions.")
    }
  } else if (wiki && wiki.error !== "disabled") notices.push("Ontology unavailable. Check the index and source settings.")

  // Return evidence only for the current question, including counterevidence and cross-source witnesses.
  questions.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  var item = questions[0]
  if (item) {
    var c = claims.get(item.claim)
    item.evidence = []
    ;[c.evidence, c.counterevidence || []].forEach(function(ids, side) {
      if (ids.length > 3) item.moreEvidence = true
      ids.slice(0, 3).forEach(function(id) {
        var o = evidence.get(id)
        if (!o) return
        ;[o, o.witness].forEach(function(ref) {
          if (!ref) return
          item.evidence.push({ id: id, counter: side === 1, source: ref.page || ref.staged?.path || ref.lineage || ref.source,
            line: ref.line, excerpt: ref.excerpt, statement: ref.subject && ref.object && ref.predicate ? statement(ref) : __ })
        })
      })
    })
  }
  // Keep the source assessment separate from the wiki's explicit, reversible decisions.
  var impact = run.impact
  var summary = "Discovery · " + impact.unresolved + " unresolved · " + impact.reviewed + " reviewed · " +
    impact.carried + " carried forward · " + impact.reopened + " reopened · " + impact.documented +
    " newly documented · " + impact.missing + " no longer observed"
  if (impact.curated) summary += " · Wiki ontology · " + impact.curated.manual + " manual · " + impact.curated.suppressed + " suppressed"
  return { ok: true, runId: run.runId, generation: run.generation, total: questions.length, counts: counts,
    impact: impact, summary: summary,
    categories: categories.filter(name => counts[name]), notices: notices, item: item }
}
