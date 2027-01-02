(function() {
  load("mini-a.js")
  load("js/core/mini-a-subtask.js")
  var assert = function(actual, expected, message) { ow.test.assert(actual, expected, message) }
  var throws = function(fn) { var caught = false; try { fn() } catch(e) { caught = true }; assert(caught, true, "Must fail closed") }
  var task = function(id, dependencies, writes) { return { id: id, objective: "Return ready", dependencies: dependencies || [], resources: { reads: [], writes: writes || [] }, criteria: [{ id: "ready", requirement: "Return ready", method: "answer", assertion: { equals: "ready" } }] } }
  var fixture = function(fn) {
    var a = new MiniA()
    a.fnI = function() {}; a._recordRunEvent = function() {}; a._checkpointRun = function() {}
    a._execution = new MiniAExecution(); a._executionLock = genUUID(); a._lastStartArgs = { goal: "Return ready", orchestration: "auto" }
    a._runtime = { context: [] }; a._agentState = {}
    var m = new SubtaskManager(a._lastStartArgs, { parentAgent: a, maxConcurrent: 3 })
    a._subtaskManager = m
    m._startWatchdog = function() {}; m._startLocalSubtask = function() {}
    try { fn(a, m) } finally { m.destroy() }
  }
  // The proxy can return a wiki read as an object or JSON inside an MCP text block.
  exports.testWikiReviewPreservesLineRanges = function() {
    fixture(function(a) {
      var path = "@personal/architecture.md"
      var lines = Array(574).fill("An unrelated observation about planning and control.")
      lines[415] = "Helpers share the original budget."
      lines[478] = "Keep one writer for changes."
      lines[502] = "Score each component separately."
      var answer = "Helpers share the original budget. Keep one writer for changes. Score each component separately. " + path
      var ranges = [[1, 160], [161, 280], [281, 400], [401, 500], [501, 574], [80, 145], [195, 275], [280, 320], [450, 490]]
      ranges.forEach(function(range, index) {
        var body = lines.slice(range[0] - 1, range[1]).join("\n")
        var result = { path: path, body: body, raw: body, lineStart: range[0], lineEnd: range[1], linesTotal: lines.length }
        a._rememberExecutionRead("proxy:mini-a-utils", "wiki", { operation: "read", path: path },
          { content: [{ type: "text", text: index % 2 ? result : stringify(result, __, "") }] })
      })
      var passages = a._executionSourcePassages(answer, []).map(entry => jsonParse(entry))
      assert(passages.length <= 8, true, "Review stays bounded")
      ;[416, 479, 503].forEach(function(line) {
        assert(passages.some(function(p) {
          return p.locator.lineStart <= line && p.locator.lineEnd >= line && p.excerpt.indexOf(lines[line - 1]) >= 0
        }), true, "Missing source line " + line)
      })
      assert(passages.some(p => p.excerpt.indexOf("[object Object]") >= 0 || p.excerpt.indexOf('"raw"') >= 0), false, "Only page text is ranked")
    })
  }

  // A cited passage can have more than one relevant section even after later reads.
  exports.testCitedReviewKeepsSupportingLines = function() {
    fixture(function(a) {
      a._citations = new MiniACitations("auto")
      var path = "@personal/architecture.md"
      var lines = Array(100).fill("Background information about planning, reflection, control, and memory.")
      lines[15] = "Helpers share their budget."
      lines[50] = "Independent research, parallel tasks, coordination and delegated actions."
      lines[78] = "Third, evaluation."
      lines[80] = "Score each part."
      var read = { path: path, lineStart: 401, lineEnd: 500, body: lines.join("\n") }
      a._citations.add(read, true)
      a._rememberExecutionRead("built-in", "wiki", { operation: "read", path: path }, read)
      for (var i = 1; i <= 9; i++) {
        a._rememberExecutionRead("built-in", "wiki", { operation: "read", path: path },
          { body: lines[0], lineStart: i, lineEnd: i })
      }

      var answer = "Independent research, parallel tasks, coordination and delegated actions. Helpers share a budget. Evaluate each component. [1] " + path
      var entries = a._executionSourcePassages(answer, [])
      var first = jsonParse(entries[0])
      assert(entries.length <= 8 && entries.join("").length <= 24000, true, "Review budget remains bounded")
      assert(first.complete, false, "Partial excerpt does not claim full coverage")
      assert(first.supportingLines.some(item => item.line === 416 && item.text === lines[15]), true, "Original budget line survives later reads")
      assert(first.supportingLines.some(item => item.line === 481 && item.text === lines[80]), true, "Evaluation retains its explanation")
      assert(a._executionCitedRanges("~~~\nExample [1]\n~~~").size, 0, "Code blocks cannot prioritize a source")
    })
  }

  // The parent's answer can unblock a queue only through the failed research contract.
  exports.testParentReadRepairsFailedPrerequisite = function() {
    fixture(function(a, m) {
      var locate = task("locate")
      locate.mode = "research"
      var ids = m.submitExecutionBatch([locate, task("summarize", ["locate"])], a._execution.state.revision)
      var child = ids[1]
      m._processQueue()
      var t = a._execution.state.tasks.locate
      m._claimTerminal(m.subtasks[ids[0]], "failed", Date.now(), "Required skill unavailable")
      var propose = function(answer) {
        return a._considerFinalCandidate(answer, a._lastStartArgs, a._runtime)
      }
      assert(propose("ready"), false, "No parent evidence yet")
      a._rememberExecutionRead("built-in", "wiki", { operation: "read", path: "guide.md" }, { body: "ready" })
      assert(propose("wrong"), false, "The original assertion remains mandatory")
      assert(m.subtasks[child].status, "pending", "Rejected evidence keeps dependent queued")
      assert(propose("ready"), false, "The new child must still finish")
      assert(t.acceptance, "accepted", "Parent satisfied the prerequisite")
      assert(t.completedBy, "parent", "Completion is attributed to the parent")
      assert(t.answer, "ready", "The dependent receives the checked deliverable")
      assert(m.subtasks[child].status, "running", "Dependency release starts the queued worker")
      m._completeSubtask(m.subtasks[child], "fixture", "ready", {}, { execution: { outcome: "succeeded" } })
      assert(propose("ready"), true, "Normal final review resumes")
    })
  }

  // A cosmetic rewrite must not buy another four idle turns on the same dependency.
  exports.testRepeatedDependencyRejectionRecoversEarly = function() {
    fixture(function(a) {
      a._execution.put(task("locate", [], ["output.md"]))
      a._execution.finish("locate", "failed", [])
      a._execution.put(task("summarize", ["locate"]))
      a._execution.state.tasks.summarize.owner = "queued"
      a._rememberExecutionRead("built-in", "wiki", { operation: "read" }, { body: "ready" })
      var attempt = function(answer, step) {
        assert(a._considerFinalCandidate(answer, a._lastStartArgs, a._runtime), false, "Queued child blocks completion")
        a._executionStep(a._runtime, step)
      }
      attempt("first", 1)
      a._rememberExecutionRead("built-in", "wiki", { operation: "read" }, { body: "more" })
      attempt("second", 2)
      assert(a._execution.state.recoveries, 0, "New evidence breaks the rejection streak")
      attempt("ready", 3)
      assert(a._execution.state.recoveries, 1, "Second unchanged rejection requests a new strategy")
      assert(a._execution.state.tasks.locate.acceptance, "pending", "Parent read cannot satisfy a failed write task")
      assert(a._runtime.context.join("\n").indexOf("[OBS RECOVERY]") >= 0, true, "Recovery guidance reaches the executor")
      attempt("unchanged", 4)
      attempt("unchanged again", 5)
      assert(a._execution.state.outcome, "blocked", "Repeated failures exhaust the same recovery budget")
    })
  }

  // Distinct check failures should each receive a chance to change the answer.
  exports.testRejectionStreakTracksReason = function() {
    fixture(function(a) {
      var reason = "Missing first requirement"
      a._executionFinal = function() {
        a._autoFinalCheck = { reason: reason, checks: [{ outcome: "unmet", reason: reason }] }
        return false
      }
      a._considerFinalCandidate("Draft", a._lastStartArgs, a._runtime)
      reason = "Missing second requirement"
      a._considerFinalCandidate("Improved draft", a._lastStartArgs, a._runtime)
      assert(a._runtime.repeatedFinalBlocker, false, "The reason changed")
      a._considerFinalCandidate("Reworded draft", a._lastStartArgs, a._runtime)
      assert(a._runtime.repeatedFinalBlocker, true, "Unchanged rejection triggers recovery")
    })
  }

  // Acceptance keeps original passages through unrelated status traffic.
  exports.testSourcePassagesSurvivePolling = function() { fixture(function(a) {
    var proof = "Lean checked the formal proof steps marked by the agents."
    var permissions = "The coding agent created a temporary file without setting permissions."
    var answer = "<svg><text>Lean checked proof steps and an analyzer caught insecure temporary file permissions.</text></svg> @personal/proof.md @personal/analysis.md"
    var checks = [{ id: "sources", method: "semantic", requirement: "Support the proof and temporary file claims with both wiki notes" }]
    var record = function(path, text) {
      a._rememberExecutionRead("proxy:mini-a-utils", "wiki", { operation: "read", path: path },
        { content: [{ type: "text", text: stringify({ content: text, lineStart: 1 }, __, "") }] })
    }
    record("@personal/proof.md", proof)
    record("@personal/analysis.md", "Unrelated opening.\n".repeat(155))
    for (var i = 0; i < 70; i++) {
      a._trace("tool_result", { name: "subtask-status", params: { subtaskId: String(i) }, result: { status: "running" } })
      a._runtime.context.push("[OBS subtask-status] " + i)
    }
    var reviewed = []
    a._lastStartArgs.acceptancereview = true
    a._runtime.toolsUsed = { wiki: true }
    a._supervisedClientFactory = function() { return { promptJSONWithStats: function(prompt) {
      reviewed.push(prompt)
      var input = jsonParse(prompt.substring(prompt.indexOf("\n") + 1))
      var complete = prompt.indexOf(proof) >= 0 && prompt.indexOf(permissions) >= 0
      return { response: { checks: [{ id: input.criteria[0].id, outcome: complete ? "met" : "insufficient_evidence", reason: "Missing permissions passage" }] }, stats: {} }
    } } }
    assert(a._executionSourcePassages(answer, checks).join("").indexOf(proof) >= 0, true, "Proof passage survives polling")
    assert(a._considerFinalCandidate(answer, a._lastStartArgs, a._runtime), false, "Missing source cannot pass")
    assert(a._considerFinalCandidate("Cosmetic rewrite", a._lastStartArgs, a._runtime), false, "Unchanged source does not trigger review")
    assert(reviewed.length, 1, "Status and rewrite did not trigger a second review")
    record("@personal/analysis.md", "Unrelated opening.\n".repeat(155) + permissions)
    assert(a._considerFinalCandidate("Another rewrite", a._lastStartArgs, a._runtime), true, "New evidence repairs acceptance")
    assert(a._latestAnswerCandidate, answer, "The original SVG is retained")
    assert(reviewed.length, 2, "The new passage triggers one review")
  }) }

  // An unavailable citation produces a partial result without repeated semantic review.
  exports.testMissingSourceRepairStopsWithOriginalCandidate = function() { fixture(function(a) {
    var args = { goal: "Return a cited finding", delegationmaxrepairs: 2, format: "md" }
    var reviews = 0
    a._executionFinal = function() {
      reviews++
      a._autoFinalCheck = { reason: "Missing evidence from wiki page", checks: [{ outcome: "insufficient_evidence", reason: "Missing wiki passage" }] }
      return false
    }
    a._considerFinalCandidate("Original diagram", args, a._runtime)
    a._considerFinalCandidate("First rewrite", args, a._runtime)
    assert(a._partialSynthesisReady, false, "One repair remains")
    a._considerFinalCandidate("Second rewrite", args, a._runtime)
    assert(a._partialSynthesisReady, true, "Bounded repair ends when no source changes")
    assert(reviews, 1, "No additional reviewer requests")
    var partial = a._executionPartialAnswer("Evidence unavailable", args)
    assert(/Original diagram/.test(partial) && /Missing evidence from wiki page/.test(partial), true, "Partial response retains the diagram and blocker")
  }) }

  // MCP eligibility comes from the effective tool's metadata, including for cache hits.
  exports.testReadEvidenceUsesActualMcpContract = function() { fixture(function(a) {
    var client = { callTool: function(name) { return { structuredContent: { rows: [{ value: name + "-marker" }] } } } }
    a._invokeMcpTool("external", client, { name: "lookup", annotations: { readOnlyHint: true } }, {})
    a._invokeMcpTool("external", client, { name: "mixed", annotations: { readOnlyHint: true }, metadata: { destructiveHint: true } }, {})
    a._invokeMcpTool("external", client, { name: "unknown" }, {})
    a._invokeMcpTool("external", { callTool: function() { return { isError: true, content: [{ text: "failed-marker" }] } } },
      { name: "failed", annotations: { readOnlyHint: true } }, {})
    var evidence = a._executionSourcePassages("lookup-marker").join("")
    assert(evidence.indexOf("lookup-marker") >= 0, true, "Structured rows retained from read-only tool")
    assert(/mixed-marker|unknown-marker|failed-marker/.test(evidence), false, "Ambiguous or failed results excluded")
    assert(MiniA._wikiReadOperation("move"), false, "Writing wiki operations stay outside research")
    assert(MiniA._wikiReadOperation("read"), true, "Wiki read is classified by operation")
    a._researchOnly = true
    var wiki = { name: "wiki" }
    var read = a._invokeMcpTool("proxy:mini-a-utils", client, wiki, { operation: "read", path: "@personal/proof.md" })
    assert(isDef(read.structuredContent), true, "Research can use the built-in wiki read through the proxy")
    assert(a._invokeMcpTool("proxy:mini-a-utils", client, wiki, { operation: "write" }).blocked, true, "Research cannot invoke the mixed tool's write operation")
    assert(a._invokeMcpTool("external", client, wiki, { operation: "read" }).blocked, true, "An unrelated tool with the same name needs its own metadata")
  }) }

  // Large stored results remain reviewable while their run-owned file is available.
  exports.testReadEvidenceFromSpilledResult = function() { fixture(function(a) {
    var passage = "The amber marker establishes the observed outcome."
    var result = { content: "a".repeat(270000) + "\n" + passage, lineStart: 1 }
    var serialized = stringify(result, __, "")
    var path = String(java.nio.file.Files.createTempFile("mini-a-evidence-fixture-", ".json").toAbsolutePath())
    try {
      io.writeFileString(path, serialized)
      a._registerOwnedResultFile(path)
      a._rememberExecutionRead("proxy:mini-a-utils", "wiki", { operation: "read", path: "@personal/large.md" },
        result, { path: path, hash: sha256(serialized), format: "json" })
      var evidence = a._executionSourcePassages(passage).join("")
      assert(evidence.indexOf(passage) >= 0, true, "Passage survives the inline storage bound")
      io.rm(path)
      evidence = a._executionSourcePassages(passage).join("")
      assert(evidence.indexOf(passage), -1, "Expired file cannot provide a missing passage")
    } finally { if (io.fileExists(path)) io.rm(path) }
  }) }

  // New evidence must release dependency-blocked queues without accepting descendants.
  exports.testRepairFinishedDependency = function() { fixture(function(a, m) {
    a._execution.put(task("upstream"))
    a._execution.put(task("downstream", ["upstream"]))
    var upstream = a._execution.state.tasks.upstream
    upstream.answer = "ready"
    a._execution.finish("upstream", "partial", [])
    var evidence = ["first"], calls = 0, queued = 0
    a._executionEvidence = function() { return evidence }
    a._executionCheck = function() {
      calls++
      return [{ id: "ready", outcome: evidence[0] === "new evidence" ? "met" : "insufficient_evidence" }]
    }
    m._processQueue = function() { queued++ }
    a._executionReconcileFinished()
    a._executionReconcileFinished()
    assert(calls, 1, "Unchanged evidence does not repeat review")
    evidence = ["new evidence"]
    a._executionReconcileFinished()
    assert(upstream.acceptance, "accepted", "New evidence repairs upstream acceptance")
    assert(a._execution.ready("downstream"), true, "Queued descendant becomes eligible")
    assert(a._execution.state.tasks.downstream.acceptance, "pending", "Descendant still requires its own work")
    assert(queued > 0, true, "Queue is advanced")
  }) }
  // Review results cannot certify a task revised while the reviewer was running.
  exports.testDependencyRepairRejectsStaleReview = function() { fixture(function(a) {
    a._execution.put(task("repair"))
    a._execution.state.tasks.repair.answer = "ready"
    a._execution.finish("repair", "partial", [])
    a._executionCheck = function() {
      var revised = task("repair")
      revised.objective = "Revised requirement"
      a._execution.put(revised)
      return [{ id: "ready", outcome: "met" }]
    }
    a._executionReconcileFinished()
    assert(a._execution.state.tasks.repair.acceptance, "pending", "Stale repair cannot accept revised task")
  }) }
  // A retained draft is explicitly unverified and keeps the precise blocker.
  exports.testPartialDraftRetention = function() { fixture(function(a) {
    a._latestAnswerCandidate = "Useful complete answer"
    a._autoFinalCheck = { reason: "Required tasks: t5" }
    var answer = a._executionPartialAnswer("No verified progress", { format: "md" })
    assert(answer.indexOf("Useful complete answer") >= 0, true, "Draft survives stop")
    assert(answer.endsWith("Execution stopped: No verified progress. Required tasks: t5"), true, "Distinct stop and review reasons survive")
    var sameReason = a._executionPartialAnswer(a._autoFinalCheck.reason, { format: "raw" })
    assert(sameReason.split("Required tasks: t5").length, 2, "An identical stop and review reason appears once")
    assert(answer.indexOf("Unverified") >= 0, true, "Draft is not presented as accepted")
    assert(a._executionPartialAnswer("Stopped", { format: "json" }), "Useful complete answer", "Structured answer is not wrapped in prose")
  }) }
  // An automatic summary has its own acceptance check while the parent answers the user's goal.
  exports.testAutoSummaryAcceptanceStaysWithChild = function() { fixture(function(a, m) {
    var observation = "outcome: partial\nstopReasons: source-unavailable,candidate-budget,graph-budget"
    var args = { goal: "Draw a comparison chart", acceptancereview: true }
    var chart = "Comparison chart based on the subsequent web searches"
    var summary = "The search was partial. Some sources were unavailable and two search budgets were reached."
    var childAnswer = "Unsupported figures"
    var parentReviews = 0
    var historyResults = []
    a._historyVm = {
      contextVirtualization: true,
      contextVirtualizationShadow: true,
      upsertContextSource: function(kind, id, entry) { historyResults.push(entry.result) }
    }
    a._executionCheck = function(spec, answer) {
      if (answer === chart) {
        parentReviews++
        assert(spec.criteria.length, 1, "The parent receives only its own criterion")
        assert(spec.criteria[0].requirement.indexOf(args.goal) >= 0, true, "Parent review uses the chart goal")
        assert(spec.criteria[0].requirement.indexOf("2-5 sentences"), -1, "Summary instructions stay with the child")
      }
      return spec.criteria.map(function(c) {
        return { id: c.id, outcome: answer === chart || answer === summary ? "met" : "unmet" }
      })
    }
    m.waitForActive = function(id) {
      var child = m.subtasks[id]
      assert(m._executionTask(child).required, false, "Automatic summaries are optional")
      m._completeSubtask(child, "fixture", childAnswer, {}, { execution: { outcome: "succeeded" } })
      return m.result(id)
    }
    assert(a._summarizeToolObservation(args, "proxy-dispatch", observation), observation, "A rejected summary preserves the original tool output")
    a._executionStep(a._runtime, 1)
    assert(a._runtime.context.join("\n").indexOf(childAnswer), -1, "Rejected summary is not republished as evidence")
    a._runtime.partialEvidence = [observation]
    assert(a._executionPartialAnswer("Stopped", { format: "md" }).indexOf(observation) >= 0, true, "Partial results preserve the original search evidence")
    a._execution = new MiniAExecution({}, a._execution.snapshot())
    assert(a._considerFinalCandidate(chart, args, a._runtime), true, "A rejected summary cannot block the chart")
    assert(parentReviews, 1, "The parent's acceptance review still runs")
    childAnswer = summary
    assert(a._summarizeToolObservation(args, "proxy-dispatch", observation), "[auto-delegated summary] " + summary, "An accepted summary replaces the tool observation")
    assert(historyResults, [summary], "Only the accepted summary enters retrievable history")
    var explicit = m.submit("Return a required report", {}, { task: { required: false } })
    assert(m._executionTask(m.subtasks[explicit]).required, true, "Explicit delegation still enforces the deliverable")
  }) }
  // Completion candidates never publish acceptance before authoritative finalization.
  exports.testCompletionCandidateAcceptance = function() { fixture(function(a) {
    var events = []
    a._answerAttemptStatus = function(status) { events.push(status) }
    a._execution.put(task("required"))
    a._execution.state.tasks.required.status = "running"
    a._execution.state.tasks.required.owner = "worker"
    assert(a._considerFinalCandidate("Useful deliverable", { goal: "Return ready" }, a._runtime), false, "Unsettled work rejects final")
    assert(a._latestAnswerCandidate, "Useful deliverable", "Rejected deliverable retained")
    assert(events.indexOf("accepted"), -1, "No premature accepted event")
    assert(a._considerFinalCandidate("", {}, a._runtime), false, "Empty response cannot replace draft")
    assert(a._latestAnswerCandidate, "Useful deliverable", "Empty response preserves draft")
  }) }
  // Console status keeps the child identity and its local acceptance outcome.
  exports.testDelegatedPartialAnswerConsoleStatus = function() {
    var agent = new MiniA(), messages = []
    var display = function(icon, message) { messages.push(message) }
    agent.defaultInteractionFn("answer_attempt", '[subtask:abcd1234] {"status":"partial","reason":"Evidence unavailable"}', display)
    agent.defaultInteractionFn("answer_attempt", '{"status":"accepted"}', display)
    assert(messages, ["[subtask:abcd1234] Partial answer: Evidence unavailable", "Answer accepted"], "Only an accepted answer gets the accepted label")
  }
  // Automatic read-only work gets bounded, targeted repair with unchanged criteria.
  exports.testAutomaticDeliverableRepairBounded = function() { fixture(function(a, m) {
    var id = m.submitAndRun("Return ready", {}, { task: task("repair-worker") })
    var t = a._execution.state.tasks["repair-worker"]
    t.auto_generated = true
    for (var attempt = 0; attempt < 3; attempt++) {
      m._completeSubtask(m.subtasks[id], "fixture", "wrong", {}, { execution: { outcome: "succeeded" } })
      if (attempt < 2) {
        assert(m.subtasks[id].status, "pending", "Repair returns to existing queue")
        assert(t.repairs, attempt + 1, "Repair counter persists on task")
        assert(m.subtasks[id].args.modellock, "main", "Repair escalates to main model")
        m.start(id)
      }
    }
    assert(m.subtasks[id].status, "completed", "Repair limit terminates")
    assert(t.acceptance, "rejected", "Repair never weakens criteria")
    assert(t.repairs, 2, "Exactly two repairs")
  }) }
  // Research capability restrictions are enforced before any provider tool dispatch.
  exports.testResearchWorkerCannotInvokeUnknownTools = function() { fixture(function(a) {
    a._researchOnly = true
    var result = a._invokeMcpTool("fixture", {}, { name: "unknown-action" }, {}, {}, {})
    assert(result.blocked, true, "Unknown tool is blocked before dispatch")
    assert(result.error.indexOf("read-only") >= 0, true, "Capability blocker is actionable")
  }) }
  // Parent takeover is one bounded, tool-free completion checked against the original contract.
  exports.testResearchParentTakeover = function() { fixture(function(a, m) {
    a._execution.put(task("takeover"))
    var t = a._execution.state.tasks.takeover
    t.mode = "research"
    t.auto_generated = true
    t.answer = "wrong"
    a._execution.finish(t.id, "partial", [])
    var calls = 0
    a._orchestrationPlannerFactory = function() { return { promptJSONWithStats: function() {
      calls++
      return { response: { answer: "ready" }, stats: { tokens: { total: 10 } } }
    } } }
    a._executionTakeover()
    a._executionTakeover()
    assert(calls, 1, "Parent takeover runs once")
    assert(t.acceptance, "accepted", "Original assertion accepts corrected deliverable")
    assert(t.completedBy, "parent", "Ownership history records parent completion")
    assert(t.takeoverAttempted, true, "Checkpoint state retains takeover limit")
  }) }
  // Native callbacks count consecutive failures rather than all failures in the run.
  exports.testSuccessfulNativeToolBreaksErrorStreak = function() { fixture(function(a) {
    var runtime = { context: [], errorHistory: [], earlyStopThreshold: 3 }
    a._registerRuntimeError(runtime, { category: "validation", message: "invalid parameters" })
    a._registerRuntimeError(runtime, { category: "validation", message: "invalid parameters" })
    a._registerRuntimeSuccess(runtime)
    a._registerRuntimeError(runtime, { category: "validation", message: "invalid parameters" })
    assert(runtime.consecutiveErrors, 1, "Success resets native callback error streak")
    assert(runtime.errorHistory.length, 3, "Diagnostic trail is preserved")
    assert(runtime.earlyStopTriggered === true, false, "Separated errors cannot trigger the consecutive guard")
  }) }
  // Built-in read tools retain their capability contracts through prompt shaping.
  exports.testResearchBuiltInReadContracts = function() { fixture(function(a) {
    loadLib("js/core/mini-a-utils.js")
    var metadata = MiniUtilsTool.getMetadataByFn()
    var readTools = ["skillwiki", "filesystemQuery", "markdownFiles"]
    readTools.forEach(function(name) {
      assert(a._toolExecutionHints(a._slimToolMetaForProfile(metadata[name], "minimal")).readOnly, true, name + " is available to research workers")
    })
    assert(a._toolExecutionHints(metadata.filesystemModify).readOnly, false, "Write tool remains restricted")
    var cfg = a._createUtilsMcpConfig({ useutils: true })
    assert(a._toolExecutionHints(cfg.options.fnsMeta.markdownFiles).readOnly, true, "Documentation description override retains read-only contract")
  }) }
  // Early termination retains collected evidence even before a synthesis draft exists.
  exports.testPartialWithoutDraftRetainsEvidence = function() { fixture(function(a) {
    a._runtime.partialEvidence = ["web-search:\nVerified source excerpt"]
    assert(a._executionPartialAnswer("tool errors", { format: "md" }).indexOf("Verified source excerpt") >= 0, true, "Source excerpts survive early stop")
    a._execution.put(task("retained"))
    a._execution.state.tasks.retained.answer = "Returned worker deliverable"
    var answer = a._executionPartialAnswer("tool errors", { format: "md" })
    assert(answer.indexOf("Returned worker deliverable") >= 0, true, "Returned deliverables survive early stop")
    assert(answer.indexOf("Unverified partial result") >= 0, true, "Evidence is not presented as accepted synthesis")
  }) }
  // Persistent summaries describe acceptance and blockers independently of log retention.
  exports.testPersistentSubagentProgress = function() { fixture(function(a, m) {
    var id = m.submit("Return ready", {}, { task: task("progress") })
    var progress = m.progress()
    assert(progress[0].status, "queued", "Unstarted workers are visible")
    m.start(id)
    m._completeSubtask(m.subtasks[id], "fixture", "ready", {}, { execution: { outcome: "succeeded" } })
    assert(m.progress()[0].status, "accepted", "Completion reflects acceptance")
    assert(m.progress()[0].taskId, "progress", "Assigned task remains identifiable")
  }) }
  // Legacy explicit read-only goals receive enforced research scopes and can overlap.
  exports.testLegacyReadOnlyDelegationParallel = function() { fixture(function(a, m) {
    var one = m.submitAndRun("Read-only: explain stack", {})
    var two = m.submitAndRun("Read-only: explain queue", {})
    assert(m.runningCount, 2, "Independent research workers overlap")
    assert(m._executionTask(m.subtasks[one]).mode, "research", "Read-only intent is enforced")
    assert(m._buildChildArgs(m.subtasks[two]).useshell, false, "Research scope disables shell")
  }) }
  // Child cleanup must not destroy MCP clients borrowed from its parent.
  exports.testBorrowedMcpCleanup = function() { fixture(function(a) {
    var sharedDestroyed = 0, ownedDestroyed = 0
    var shared = { destroy: function() { sharedDestroyed++ } }
    a._mcpConnections = { shared: shared, owned: { destroy: function() { ownedDestroyed++ } } }
    a._borrowedMcpConnections = { shared: shared }
    a._stopAgentResources()
    assert(sharedDestroyed, 0, "Borrowed parent client survives child cleanup")
    assert(ownedDestroyed, 1, "Owned client still closes")
  }) }
  // Reproduce independent research, inadequate deliverables, bounded repairs, takeover and synthesis together.
  exports.testDelegationIncidentRecovery = function() { fixture(function(a, m) {
    var ids = ["codex", "claude", "opencode"].map(function(name) {
      var spec = task(name)
      spec.mode = "research"
      var id = m.submitAndRun("Read-only: " + name, {}, { task: spec })
      a._execution.state.tasks[name].auto_generated = true
      return id
    })
    assert(m.runningCount, 3, "All independent platform workers overlap")
    m._completeSubtask(m.subtasks[ids[1]], "fixture", "ready", {}, { execution: { outcome: "succeeded" } })
    ;[ids[0], ids[2]].forEach(function(id) {
      for (var attempt = 0; attempt < 3; attempt++) {
        m._completeSubtask(m.subtasks[id], "fixture", attempt === 0 ? "I will write the guide" : "Wrong platform guide", {}, { execution: { outcome: "succeeded" } })
        if (attempt < 2) m.start(id)
      }
    })
    a._orchestrationPlannerFactory = function() { return { promptJSONWithStats: function() { return { response: { answer: "ready" }, stats: {} } } } }
    a._executionTakeover()
    assert(Object.keys(a._execution.state.tasks).every(function(id) { return a._execution.state.tasks[id].acceptance === "accepted" }), true, "Only checked repairs release synthesis")
    assert(a._considerFinalCandidate("ready", { goal: "Return ready", format: "md" }, a._runtime), true, "One final synthesis accepted")
    var saved = a._execution.snapshot()
    assert(saved.tasks.codex.repairs, 2, "Durable state retains repair count")
    assert(saved.tasks.opencode.takeoverAttempted, true, "Durable state retains takeover limit")
    assert(new MiniAExecution({}, saved).state.tasks.codex.completedBy, "parent", "Resume retains ownership history")
  }) }
  // Malformed review retries once, then stays blocked for identical inputs.
  exports.testInvalidReviewRetryBounded = function() { fixture(function(a) {
    var calls = 0
    a._supervisedClientFactory = function() { return { promptJSONWithStats: function() { calls++; return { response: {}, stats: {} } } } }
    var spec = { objective: "Return a guide", criteria: [{ id: "guide", method: "semantic", requirement: "Actual guide" }] }
    a._executionCheck(spec, "guide", [], "succeeded", false)
    a._executionCheck(spec, "guide", [], "succeeded", false)
    assert(calls, 2, "Invalid reviewer output is retried exactly once")
    var restored = a._execution.snapshot()
    a._execution = new MiniAExecution({}, restored)
    a._executionCheck(spec, "guide", [], "succeeded", false)
    assert(calls, 2, "Restart does not reset invalid review allowance")
  }) }
  // Repeated unavailable capabilities stop dispatch while leaving alternative tools available.
  exports.testCapabilityFailureStopsEquivalentCalls = function() { fixture(function(a) {
    var calls = 0
    a._computeToolCacheSettings = function() { return { enabled: false } }
    a._registerToolCacheClient = function() { return 1 }
    a._isCircuitOpen = function() { return false }
    a._recordCircuitSuccess = function() {}
    a._logToolUsage = function() {}
    a._withExponentialBackoff = function(fn) { return fn() }
    var client = { callTool: function() { calls++; return { error: "[ERROR] skill-search-unavailable: incompatible-generation, source-unavailable", retryable: false } } }
    var info = { name: "source-read", metadata: { readOnlyHint: true } }
    a._invokeMcpTool("fixture", client, info, {}, {}, {})
    a._invokeMcpTool("fixture", client, info, {}, {}, {})
    assert(a._invokeMcpTool("fixture", client, info, {}, {}, {}).blocked, true, "Third equivalent call is blocked")
    assert(calls, 2, "Unavailable capability is not invoked repeatedly")
  }) }
  // A resumed repair keeps its count, feedback, model escalation and enforced mode.
  exports.testRepairResumePreservesContract = function() { fixture(function(a, m) {
    var spec = task("resume-repair")
    spec.mode = "research"
    a._execution.put(spec)
    var taskState = a._execution.state.tasks[spec.id]
    taskState.auto_generated = true
    taskState.repairs = 2
    taskState.answer = "Incomplete prior answer"
    taskState.checks = [{ id: "ready", outcome: "unmet", reason: "Missing deliverable" }]
    m._restoreExecutionTasks()
    var restored = m.subtasks[a._execution.state.tasks[spec.id].owner]
    assert(a._execution.state.tasks[spec.id].repairs, 2, "Resume does not reset repair allowance")
    assert(a._execution.state.tasks[spec.id].mode, "research", "Mode survives restore")
    assert(restored.args.modellock, "main", "Repair escalation survives restore")
    assert(restored.metadata.repairFeedback.previousAnswer, "Incomplete prior answer", "Repair has original findings")
  }) }
  // Exhausted delegation publishes useful partial synthesis once rather than generating repeated equivalent finals.
  exports.testExhaustedDelegationKeepsPartialSynthesis = function() { fixture(function(a, m) {
    var id = m.submitAndRun("Return ready", {}, { task: task("blocked-guide") })
    m._completeSubtask(m.subtasks[id], "fixture", "wrong", {}, { execution: { outcome: "succeeded" } })
    assert(a._considerFinalCandidate("Useful verified findings; one guide is missing.", { goal: "Return ready", format: "md" }, a._runtime), false, "Missing guide is not accepted")
    assert(a._partialSynthesisReady, true, "Settled blocked work allows one partial publication")
    var result = a._executionPartialAnswer(a._autoFinalCheck.reason, { format: "md" })
    assert(result.indexOf("Useful verified findings") >= 0, true, "Partial preserves actual answer")
    assert(result.indexOf("blocked-guide") >= 0, true, "Partial identifies unresolved deliverable")
  }) }
  // Long deliverables remain retrievable after context previews and checkpoint reload.
  exports.testDelegationResultPagination = function() { fixture(function(a) {
    a._execution.put(task("long-guide"))
    a._execution.state.tasks["long-guide"].answer = "x".repeat(9000) + "retained-tail"
    var config = a._createDelegationMcpConfig({ orchestration: "auto", usedelegation: true })
    var result = config.options.fns["execution-task"]({ action: "result", taskId: "long-guide", offset: 9000, maxChars: 100 })
    var page = jsonParse(result.content[0].text)
    assert(page.answer, "retained-tail", "Tail is not silently truncated")
    assert(page.hasMore, false, "Last page is marked complete")
    a._execution = new MiniAExecution({}, a._execution.snapshot())
    result = config.options.fns["execution-task"]({ action: "result", taskId: "long-guide", offset: 9000 })
    assert(jsonParse(result.content[0].text).answer, "retained-tail", "Checkpoint retains full deliverable")
  }) }
  exports.testParentWaitsWithoutModelTurnsAndResumesAfterChild = function() { fixture(function(a, m) {
    var id = m.submitAndRun("Return ready", {}, { task: task("wait-child") })
    a._runtime.successfulActionDetected = true
    for (var i = 0; i < 6; i++) assert(a._executionStep(a._runtime, 1), "wait", "Active child parks the executor before model dispatch")
    assert(a._execution.state.recoveries, 0, "Waiting does not consume recovery attempts")
    assert(a._execution.state.budget.spent, 0, "Waiting consumes no tokens")
    m._completeSubtask(m.subtasks[id], "fixture", "ready", {}, { execution: { outcome: "succeeded" } })
    assert(a._execution.state.tasks["wait-child"].acceptance, "accepted", "Child result is accepted")
    assert(a._executionStep(a._runtime, 1), true, "Parent resumes to integrate the accepted result")
    assert(a._runtime.executionWaiting, false, "Waiting state clears")
    var results = a._runtime.context.filter(function(line) { return line.indexOf("[OBS DELEGATION RESULT]") === 0 })
    assert(results.length, 1, "Settled child result is injected into the parent prompt")
    assert(results[0].indexOf('"result":"ready"') >= 0, true, "Parent receives actual child evidence")
    a._executionStep(a._runtime, 1)
    assert(a._runtime.context.filter(function(line) { return line.indexOf("[OBS DELEGATION RESULT]") === 0 }).length, 1, "Repeated checks do not duplicate result context")
  }) }
  exports.testWaitingStillHonorsElapsedBudget = function() { fixture(function(a, m) {
    m.submitAndRun("Return ready", {}, { task: task("wait-budget") })
    a._execution.state.budget.timeCap = 1
    a._execution.state.budget.elapsed = 2
    assert(a._executionStep(a._runtime, 1), false, "Expired elapsed budget exits the wait")
    assert(a._execution.state.outcome, "partial", "Budget exhaustion cannot claim success")
  }) }
  exports.testDynamicSelectionRetainsCoordinationTools = function() { fixture(function(a) {
    a._useTools = a._useToolsMain = a._useToolsLC = a._use_lc = true
    a._oaf_model = a._oaf_lc_model = { type: "ollama", model: "fixture" }
    var connection = md5("mini-a-mcp-proxy")
    a.mcpTools = ["result_head", "proxy-dispatch", "subtask-status", "execution-task", "bash"].map(function(name) { return { name: name, inputSchema: { type: "object" } } })
    a.mcpToolNames = a.mcpTools.map(function(t) { return t.name })
    a.mcpToolToConnection = {}; a._mcpConnections = {}; a._mcpConnections[connection] = {}
    a.mcpToolNames.forEach(function(name) { a.mcpToolToConnection[name] = connection })
    a._selectMcpToolsDynamically = function() { return ["result_head"] }
    a._applySystemInstructions = function() {}
    a._createBareLlmInstance = function() {
      var conversation = []
      return {
        tools: [],
        getGPT: function() { return { getConversation: function() { return conversation }, setConversation: function(c) { conversation = c } } },
        withMcpTools: function(client, names) { this.tools = names; return this },
        withInstructions: function() { return this }
      }
    }
    a.llm = a._createBareLlmInstance(); a.lc_llm = a._createBareLlmInstance()
    a._registerMcpToolsForGoal({ goal: "Read report", mcpdynamic: true, mcpproxy: true, mcpproxynative: true })
    ;[a.llm, a.lc_llm].forEach(function(client) {
      assert(client.tools.sort(), ["execution-task", "proxy-dispatch", "result_head", "subtask-status"], "Both tiers retain configured controls without adding unrelated tools")
      assert(client.__miniAProxyDispatchRegistered, true, "Proxy marker reflects actual registration")
    })
    a._selectMcpToolsDynamically = function() { return [] }
    a._registerMcpToolsForGoal({ goal: "And the next five days?", mcpdynamic: true, mcpproxy: true, mcpproxynative: true })
    ;[a.llm, a.lc_llm].forEach(function(client) {
      assert(client.tools.sort(), ["execution-task", "proxy-dispatch", "result_head", "subtask-status"], "An empty follow-up selection preserves configured transport, spill-reader and coordination tools")
      assert(client.__miniAProxyDispatchRegistered, true, "Proxy remains registered after an empty selection")
    })
  }) }
  exports.testConversationCopyPreservesNativeToolArguments = function() { fixture(function(a) {
    var original = [{role:"assistant",content:"",tool_calls:[{id:"weather",function:{name:"proxy-dispatch",arguments:{action:"call",arguments:{location:"Braga"}}}}]},
      {role:"tool",tool_call_id:"weather",tool_name:"proxy-dispatch",content:"weather evidence"}]
    var copied, exports = 0, imports = 0
    var source = {__type:"ollama",getConversation:function(){return original},exportConversation:function(){exports++; return [{role:"assistant",toolCalls:[]}]}}
    var target = {__type:"ollama",setConversation:function(value){copied=value},importConversation:function(){imports++}}
    var client = function(gpt) {return {getGPT:function(){return gpt}}}
    assert(a._copyConversationBetweenLlms(client(source),client(target)),true,"Same-provider copy succeeds")
    assert(copied,original,"Native tool arguments, IDs and results remain exact")
    copied[0].tool_calls[0].function.arguments.arguments.location="Lisbon"
    assert(original[0].tool_calls[0].function.arguments.arguments.location,"Braga","Copied history does not alias the source")
    assert(exports,0,"Same-provider copy bypasses neutral conversion")
    target.__type="openai"
    assert(a._copyConversationBetweenLlms(client(source),client(target)),true,"Cross-provider copy still succeeds")
    assert(exports,1,"Cross-provider copy exports neutral history")
    assert(imports,1,"Cross-provider copy imports neutral history")
  }) }
  exports.testUndispatchedNativeCallsHaveSpecificBoundedRecovery = function() { fixture(function(a) {
    a.mcpToolNames = ["proxy-dispatch", "result_head"]
    var payload = { response: { content: "", events: [{ message: { tool_calls: [{ function: { name: "subtask-status", arguments: { subtaskId: "child" } } }] } }] } }
    assert(a._handleUndispatchedToolResponse(a._runtime, payload, 1), true, "Streaming tool envelope is recognized")
    assert(a._runtime.context[0].indexOf("proxy-dispatch") >= 0, true, "Recovery explains the available transport")
    assert(a._runtime.earlyStopTriggered, __, "First response is recoverable")
    a._handleUndispatchedToolResponse(a._runtime, payload, 2)
    a._handleUndispatchedToolResponse(a._runtime, payload, 3)
    assert(a._runtime.earlyStopTriggered, true, "Repeated undispatched calls are bounded")
    assert(a._runtime.earlyStopReason.indexOf("subtask-status") >= 0, true, "Final reason names the failed tool")
    a._runtime.modelToolCallDetected = true
    assert(a._handleUndispatchedToolResponse(a._runtime, payload, 4), false, "Already executed native calls are never replayed or diagnosed as unexecuted")
    a._runtime.modelToolCallDetected = false
    assert(a._handleUndispatchedToolResponse(a._runtime, { response: { action: "final", answer: "ready" } }, 4), false, "Normal answers remain unchanged")
  }) }
  exports.testProgressDeduplicatesAndBoundsRecovery = function() {
    var e = new MiniAExecution()
    assert(e.observe("tool", "read", "digest"), true, "New evidence progresses")
    assert(e.observe("tool", "read", "digest"), false, "Repeated successful reads do not progress")
    assert(e.tick(), "progress", "Evidence recognized")
    for (var i = 0; i < 3; i++) assert(e.tick(), "continue", "Allow active steps")
    assert(e.tick(), "recover", "Change strategy after four steps")
    for (var i = 0; i < 10; i++) assert(e.tick(true), "wait", "Waiting consumes no stagnation allowance")
    for (var i = 0; i < 4; i++) e.tick()
    for (var i = 0; i < 3; i++) e.tick()
    assert(e.tick(), "blocked", "Two recoveries bound an unchanged blocker")
  }
  exports.testDecisionAcceptanceAndFallback = function() { fixture(function(a) {
    var calls = 0, mode = "met"
    a._lastStartArgs = { goal: "Explain the documentation", orchestration: "auto", usedecide: true }
    a._runtime.toolsUsed = { readFile: 1 }
    a._runtime.executionReadEvidence = ["Documentation content"]
    a._decision = { _config: { type: "test", model: "test" }, bounded: function() { return { decide: function(state, questions) {
      calls++
      return { response: { answers: { v0: { type: "choice", value: mode }, e0: { type: "choice", value: "e0" } } }, stats: {} }
    } } } }
    var criterion = [{ id: "complete", method: "semantic", requirement: "Explain the documentation" }]
    var spec = { objective: a._lastStartArgs.goal, criteria: criterion }
    var checks = a._executionDecisionAcceptance(spec, "An explanation", ["[OBS 1] Documentation content"], criterion)
    assert(checks[0].outcome, "met", "Supported read-only result uses decision")
    a._executionDecisionAcceptance(spec, "An explanation", ["[OBS 1] Documentation content"], criterion)
    assert(calls, 1, "Unchanged decision is cached")
    mode = "insufficient"
    assert(a._executionDecisionAcceptance(spec, "Another answer", ["[OBS 1] Documentation content"], criterion), __, "Insufficient evidence falls back")
    a._runtime.executionReadEvidence = ["[TRUNCATED]"]
    assert(a._executionDecisionAcceptance(spec, "Another answer", ["[OBS 1] [TRUNCATED]"], criterion), __, "Truncated evidence is ineligible")
    a._runtime.toolsUsed = { shell: 1 }
    assert(a._executionDecisionAcceptance(spec, "Another answer", ["[OBS 1] Documentation content"], criterion), __, "Unknown or mutating tools are ineligible")
  }) }
  exports.testAcceptanceDecisionRequestHasValidSingleEvidenceChoice = function() { fixture(function(a) {
    a._lastStartArgs = { goal: "Explain the documentation", orchestration: "auto", usedecide: true }
    a._runtime.toolsUsed = { read: 1 }; a._runtime.executionReadEvidence = ["Documentation content"]
    a._decision = { _config: { type: "ollama", model: "fixture" } }
    a._orchestrationDecision = function(operation, args, state, questions, validate) {
      ow.loadAI()
      ow.ai.__decision.request(state, questions, {}, "fixture", "ollama")
      assert(Object.keys(questions.e0.criteria).length, 2, "One evidence item still has a valid abstention choice")
      var answers = { v0: { type: "choice", value: "met" }, e0: { type: "choice", value: "none" } }
      assert(validate(answers), true, "Abstention is a valid response")
      return answers
    }
    var criteria = [{ id: "complete", method: "semantic", requirement: "Explain the documentation" }]
    assert(a._executionDecisionAcceptance({ objective: a._lastStartArgs.goal }, "An explanation", [], criteria), __, "No-evidence choice falls back")
  }) }
  exports.testDecisionGateBudgetAndFailedCache = function() { fixture(function(a) {
    var calls = 0
    a._decision = { _config: { type: "test", model: "test" }, bounded: function() { return { decide: function() { calls++; throw new Error("failure") } } } }
    var args = { usedecide: true }, q = { x: { type: "boolean", instructions: "test" } }
    a._orchestrationDecision("test", args, { v: 1 }, q)
    a._orchestrationDecision("test", args, { v: 1 }, q)
    assert(calls, 1, "A failed identical decision is not retried")
    a._orchestrationDecision("test", args, { v: 2 }, q)
    a._orchestrationDecision("test", args, { v: 3 }, q)
    assert(calls, 2, "Two failures disable the optional decisions")
    a._orchestrationGateState = __
    a._execution = new MiniAExecution({ tokens: 100 })
    a._orchestrationDecision("test", args, { v: 4 }, q)
    assert(calls, 2, "Budget admission avoids dispatch")
  }) }
  exports.testBoundedDecisionUsesFinalizationReserve = function() { fixture(function(a) {
    var receivedTimeout, calls = 0
    a._execution = new MiniAExecution({ tokens: 10000 })
    a._execution.state.budget.spent = 8000
    a._decision = new MiniADecision({ modeldec: { type: "fixture", model: "fixture", timeout: 2000 }, supportsBoundedRequests: true,
      clientFactory: function(config) { receivedTimeout = config.timeout; return {
        getCapabilities: function() { return {} },
        decideWithStats: function() { calls++; return { response: { answers: { x: { type: "boolean", value: true } } }, stats: { tokens: { total: 23 } } } }
      } } })
    var q = { x: { type: "boolean", instructions: "test" } }, args = { usedecide: true }
    assert(a._orchestrationDecision("normal", args, {}, q), __, "Normal work cannot use reserve")
    var result = a._orchestrationDecision("acceptance", args, {}, q, function(v) { return v.x.value === true }, true)
    assert(result.x.value, true, "Acceptance may use reserve")
    assert(receivedTimeout, 2000, "Shorter configured timeout is preserved")
    assert(calls, 1, "Only admitted request reaches provider")
    assert(a._execution.state.budget.spent, 8023, "Provider usage is settled once")
  }) }
  exports.testBudgetReservationAndSettlement = function() {
    var time = 0, e = new MiniAExecution({ tokens: 10000, time: 100, clock: function() { return time } })
    var id = e.reserve(6000, "child")
    throws(function() { e.reserve(3000, "other") })
    assert(e.available(true), 4000, "Integration reserve remains available")
    e.settle(id, 2000, false)
    assert(e.available(false), 6500, "Unused child allocation reclaimed")
    assert(e.settle(id, 5000), false, "Duplicate settlement cannot charge twice")
    time = 101
    throws(function() { e.reserve(1) })
  }
  exports.testDependencyAcceptanceAndInvalidation = function() {
    var e = new MiniAExecution()
    e.put(task("a")); e.put(task("b", ["a"]))
    assert(e.ready("b"), false, "Execution alone is not acceptance")
    e.finish("a", "partial", [{ id: "ready", outcome: "met" }])
    assert(e.ready("b"), false, "Partial work does not unblock")
    e.finish("a", "succeeded", [{ id: "ready", outcome: "met" }])
    assert(e.ready("b"), true, "Accepted predecessor unblocks")
    e.finish("b", "succeeded", [{ id: "ready", outcome: "met" }])
    e.put(task("a"))
    assert(e.state.tasks.b.acceptance, "pending", "Revision invalidates downstream evidence")
    var weak = task("a"); weak.criteria = []
    throws(function() { e.put(weak) })
    throws(function() { e.put(task("a", ["b"])) })
    assert(e.state.tasks.a.dependencies.length, 0, "Rejected cycle is atomic")
  }
  exports.testResourceScopesAndUnknownOwnership = function() {
    var e = new MiniAExecution()
    e.put(task("a", [], ["/repo/src"])); e.put(task("b", [], ["/repo/src/a.js"])); e.put(task("c", [], ["/repo/docs"]))
    e.state.tasks.a.status = "running"
    assert(e.canStart("b"), false, "Parent path overlaps child path")
    assert(e.canStart("c"), true, "Independent writes parallelize")
    e.state.tasks.a.status = "unknown"
    assert(e.canStart("b"), false, "Unknown remote outcomes retain resource ownership")
  }
  exports.testQueueSkipsBlockedDependencies = function() { fixture(function(a, m) {
    var first = m.submit("Return ready", {}, { task: task("a", [], ["/a"]) })
    var second = m.submit("Return ready", {}, { task: task("b", ["a"], ["/b"]) })
    var third = m.submit("Return ready", {}, { task: task("c", [], ["/c"]) })
    m._processQueue()
    assert(m.subtasks[first].status, "running", "Prerequisite starts")
    assert(m.subtasks[second].status, "pending", "Dependent waits without queue spin")
    assert(m.subtasks[third].status, "running", "Independent work starts")
    m._completeSubtask(m.subtasks[first], "test", "ready", {}, { execution: { outcome: "succeeded" } })
    m._processQueue()
    assert(m.subtasks[second].status, "running", "Accepted result releases dependency")
  }) }
  exports.testDecisionRanksOnlyReadyTies = function() { fixture(function(a, m) {
    a._lastStartArgs.usedecide = true; m.maxConcurrent = 1
    var first = m.submit("First", {}, { task: task("first", [], ["/first"]) })
    var second = m.submit("Second", {}, { task: task("second", [], ["/second"]) })
    a._orchestrationDecision = function() { return { task_0: { type: "score", level: 0 }, task_1: { type: "score", level: 2 } } }
    m._processQueue()
    assert(m.subtasks[second].status, "running", "Decision can rank equally ready tasks")
    assert(m.subtasks[first].status, "pending", "Remaining task waits for a slot")
  }) }
  exports.testDecisionQueueRankingDiscardedOnRevision = function() { fixture(function(a, m) {
    a._lastStartArgs.usedecide = true
    m.submit("First", {}, { task: task("first", [], ["/first"]) })
    m.submit("Second", {}, { task: task("second", [], ["/second"]) })
    a._orchestrationDecision = function() {
      a._execution.state.revision++
      return { task_0: { type: "score", level: 0 }, task_1: { type: "score", level: 2 } }
    }
    assert(Object.keys(m._decisionQueueRanks()).length, 0, "Stale ranking cannot be applied")
  }) }
  exports.testAutomaticBatchIsAtomic = function() { fixture(function(a, m) {
    a._execution.state.decomposition = { status: "planning" }
    var one = task("one", [], ["/repo/a"]), two = task("two", ["one"], ["/repo/b"])
    var ids = m.submitExecutionBatch([two, one], a._execution.state.revision)
    assert(ids.length, 2, "Forward dependency graph is registered")
    assert(a._execution.state.tasks.two.owner, ids[0], "Pending task has its owner")
    assert(m.subtasks[ids[0]].args.modelstrategy, "default", "Generated work does not automatically enable supervised strategy")
    m._processQueue()
    assert(m.subtasks[ids[0]].status, "pending", "Dependent waits for acceptance")
    assert(m.subtasks[ids[1]].status, "running", "Ready task starts")
  }) }
  exports.testAutomaticBatchRejectsCyclesAndDuplicates = function() { fixture(function(a, m) {
    a._execution.state.decomposition = { status: "planning" }
    throws(function() { m.submitExecutionBatch([task("a", ["b"]), task("b", ["a"])], 0) })
    assert(Object.keys(a._execution.state.tasks).length, 0, "Rejected graph leaves no tasks")
    assert(m.pendingQueue.length, 0, "Rejected graph leaves no queued work")
    throws(function() { m.submitExecutionBatch([task("a"), task("a")], 0) })
    assert(Object.keys(a._execution.state.tasks).length, 0, "Duplicate IDs leave no tasks")
  }) }
  exports.testAutomaticBatchRollsBackSubmissionFailure = function() { fixture(function(a, m) {
    a._execution.state.decomposition = { status: "attempted" }
    var submit = m.submit, calls = 0
    m.submit = function() { if (++calls === 2) throw new Error("injected submission failure"); return submit.apply(this, arguments) }
    throws(function() { m.submitExecutionBatch([task("a"), task("b", ["a"])], 0) })
    assert(Object.keys(a._execution.state.tasks).length, 0, "Failed submission rolls back the whole graph")
    assert(m.pendingQueue.length, 0, "Failed submission leaves no queued task")
    assert(Object.keys(m.subtasks).length, 0, "Failed submission removes staged subtask")
    assert(a._execution.state.decomposition.status, "attempted", "The one-attempt marker is retained")
  }) }
  exports.testAutomaticBatchResumeDoesNotReplayRunningTask = function() { fixture(function(a, m) {
    a._execution.state.decomposition = { status: "planning" }
    var ids = m.submitExecutionBatch([task("one"), task("two", ["one"])], a._execution.state.revision)
    m._processQueue()
    var saved = a._execution.snapshot()
    assert(m.subtasks[ids[0]].status, "running", "First task was handed off")
    a._execution = new MiniAExecution({}, saved)
    var resumed = new SubtaskManager(a._lastStartArgs, { parentAgent: a, maxConcurrent: 3 })
    resumed._startWatchdog = function() {}; resumed._startLocalSubtask = function() {}
    try {
      a._subtaskManager = resumed
      resumed._restoreExecutionTasks()
      assert(a._execution.state.tasks.one.status, "unknown", "Running task requires reconciliation")
      assert(a._execution.state.tasks.two.status, "pending", "Undispatched dependent remains pending")
      assert(resumed.pendingQueue.length, 1, "Only the undispatched task is requeued")
      resumed._processQueue()
      assert(resumed.subtasks[resumed.pendingQueue[0]].taskId, "two", "Dependent cannot bypass unknown prerequisite")
    } finally { resumed.destroy(); a._subtaskManager = m }
  }) }
  exports.testAutomaticDecompositionStagesAndFallsBack = function() { fixture(function(a, m) {
    var calls = 0, decisions = 0, goal = "Create a report and update the project files"
    a._oaf_model = { type: "fixture", model: "main" }
    a._decision = { _config: { type: "fixture", model: "decision" } }
    a._assessGoalComplexity = function() { return { level: "complex", signals: [] } }
    a._orchestrationDecision = function() { decisions++; return { useful: { type: "boolean", value: true } } }
    a._orchestrationPlannerFactory = function() { return { promptJSONWithStats: function() {
      calls++
      var first = task("first", [], ["/report"]), second = task("second", ["first"], ["/project"])
      first.covers = ["goal"]; second.covers = []
      return { response: { tasks: [first, second] }, stats: { tokens: { total: 5 } } }
    } } }
    var args = { goal: goal, usedecide: true, usedelegation: true, modelstrategy: "default" }
    assert(a._tryAutomaticDecomposition(merge(args, { goal: "Explain how to create a report and update files" })), __, "Question bypasses decomposition")
    var result = a._tryAutomaticDecomposition(args)
    assert(result.ids.length, 2, "Decision and main planner create a batch")
    assert(a._execution.state.decomposition.status, "scheduled", "Scheduled marker is durable state")
    assert(a._tryAutomaticDecomposition(args), __, "Unchanged goal is not planned twice")
    assert(decisions, 1, "One decision attempt")
    assert(calls, 1, "One main planning call")
    assert(a._execution.state.budget.spent, 5, "Planning usage enters aggregate accounting")
  }) }
  exports.testAutomaticDecompositionInvalidProposalLeavesNoTasks = function() { fixture(function(a, m) {
    a._oaf_model = { type: "fixture", model: "main" }; a._decision = { _config: { type: "fixture", model: "decision" } }
    a._assessGoalComplexity = function() { return { level: "complex", signals: [] } }
    a._orchestrationDecision = function() { return { useful: { type: "boolean", value: true } } }
    a._orchestrationPlannerFactory = function() { return { promptJSONWithStats: function() {
      var first = task("first", ["second"]), second = task("second", ["first"])
      first.covers = ["goal"]; second.covers = []
      return { response: { tasks: [first, second] }, stats: {} }
    } } }
    var args = { goal: "Create a report and update the project", usedecide: true, usedelegation: true, modelstrategy: "default" }
    assert(a._tryAutomaticDecomposition(args), __, "Cycle falls back")
    assert(Object.keys(a._execution.state.tasks).length, 0, "No partial graph")
    assert(m.pendingQueue.length, 0, "No queued tasks")
    assert(a._execution.state.decomposition.status, "attempted", "Attempt remains recorded")
  }) }
  exports.testAutomaticDecompositionGuardsAndBudget = function() { fixture(function(a, m) {
    var calls = 0
    a._oaf_model = { type: "fixture", model: "main" }; a._decision = { _config: { type: "fixture", model: "decision" } }
    a._assessGoalComplexity = function() { return { level: "complex", signals: [] } }
    a._orchestrationDecision = function() { calls++; return { useful: { type: "boolean", value: true } } }
    a._orchestrationPlannerFactory = function() { throw new Error("Planner must not be started") }
    var args = { goal: "Create a report and update the project", usedecide: true, usedelegation: true, modelstrategy: "default" }
    assert(a._tryAutomaticDecomposition(merge(args, { usedelegation: false })), __, "Delegation opt-out wins")
    assert(a._tryAutomaticDecomposition(merge(args, { usedecide: false })), __, "Decision opt-out wins")
    assert(a._tryAutomaticDecomposition(merge(args, { _delegationDepth: 1 })), __, "Child cannot recursively decompose")
    m.remoteDelegation = true
    assert(a._tryAutomaticDecomposition(args), __, "Unnegotiated remote workers cannot run generated work")
    m.remoteDelegation = false
    assert(calls, 0, "Ineligible runs make no decision calls")
    a._execution = new MiniAExecution({ tokens: 100 })
    assert(a._tryAutomaticDecomposition(args), __, "Insufficient planning budget falls back")
    assert(Object.keys(a._execution.state.tasks).length, 0, "No tasks are registered on budget failure")
  }) }
  exports.testAutomaticDecompositionRequiresGoalCoverage = function() { fixture(function(a, m) {
    a._oaf_model = { type: "fixture", model: "main" }; a._decision = { _config: { type: "fixture", model: "decision" } }
    a._assessGoalComplexity = function() { return { level: "complex", signals: [] } }
    a._orchestrationDecision = function() { return { useful: { type: "boolean", value: true } } }
    a._orchestrationPlannerFactory = function() { return { promptJSONWithStats: function() {
      var first = task("first"), second = task("second"); first.covers = []; second.covers = []
      return { response: { tasks: [first, second] }, stats: {} }
    } } }
    var args = { goal: "Create a report and update the project", usedecide: true, usedelegation: true, modelstrategy: "default" }
    assert(a._tryAutomaticDecomposition(args), __, "Missing root coverage falls back")
    assert(Object.keys(a._execution.state.tasks).length, 0, "Root coverage failure leaves graph unchanged")
  }) }
  exports.testRemoteAutomaticDecompositionRequiresComputeOnlyGraph = function() { fixture(function(a, m) {
    a._oaf_model = { type: "fixture", model: "main" }; a._decision = { _config: { type: "fixture", model: "decision" } }
    a._assessGoalComplexity = function() { return { level: "complex", signals: [] } }
    a._orchestrationDecision = function() { return { useful: { type: "boolean", value: true } } }
    a._skillHandoffForGoal = function() { return [] }
    m.remoteDelegation = true; m.workers = ["http://worker.invalid"]
    m._workerProfiles[m.workers[0]] = { status: "ok", capabilities: ["run-goal", "compute-only-v1", "prepared-context-v1", "task-outcome-v1"] }
    var writes = true
    a._orchestrationPlannerFactory = function() { return { promptJSONWithStats: function() {
      var first = task("first", [], writes ? ["/forbidden"] : []), second = task("second", ["first"], [])
      first.covers = ["goal"]; second.covers = []
      return { response: { tasks: [first, second] }, stats: {} }
    } } }
    var args = { goal: "Create calculations and combine the results", usedecide: true, usedelegation: true, modelstrategy: "default" }
    assert(a._tryAutomaticDecomposition(args), __, "A remote graph requesting resources is rejected")
    assert(m.pendingQueue.length, 0, "No remote resource access is scheduled")
    writes = false; args.goal += " again"
    var result = a._tryAutomaticDecomposition(args)
    assert(result.ids.length, 2, "A supported compute-only graph is scheduled")
    var req = m._buildWorkerRequirements(m.subtasks[result.ids[0]], {})
    assert(req.requiresComputeOnly, true, "Generated task requires the negotiated worker contract")
  }) }
  exports.testCappedRemoteDecompositionRequiresBudgetCapability = function() { fixture(function(a, m) {
    a._execution = new MiniAExecution({ tokens: 10000 })
    a._decision = { _config: { type: "fixture", model: "decision" } }
    a._assessGoalComplexity = function() { return { level: "complex", signals: [] } }
    var decisions = 0; a._orchestrationDecision = function() { decisions++; return __ }
    m.remoteDelegation = true; m.workers = ["http://worker.invalid"]
    m._workerProfiles[m.workers[0]] = { status: "ok", capabilities: ["run-goal", "compute-only-v1", "prepared-context-v1", "task-outcome-v1"] }
    var args = { goal: "Create calculations and combine the results", usedecide: true, usedelegation: true, modelstrategy: "default" }
    assert(a._tryAutomaticDecomposition(args), __, "Capped run skips a worker without budget enforcement")
    assert(decisions, 0, "Capability rejection precedes planning")
  }) }
  exports.testRemoteScopedFilePreflightAndResume = function() { fixture(function(a, m) {
    var root = String(java.nio.file.Files.createTempDirectory("mini-a-preflight-").toFile().getCanonicalPath())
    var read = root + "/read", write = root + "/write"
    io.mkdir(read); io.mkdir(write)
    try {
      var args = { goal: "Update a report", apitoken: "fixture-token", useutils: true, usestdutils: true, usetools: true, readwrite: true, utilsroot: root, fileallow: [root] }
      m.parentArgs.apitoken = args.apitoken
      a._lastStartArgs = args; a._configureFileAccess(args); a._initPolicyRuntime({ policy: { shell: "deny" } }); a._utilsToolNames = ["read", "apply_patch"]
      m.remoteDelegation = true; m.workers = ["http://worker.invalid"]
      m._workerProfiles[m.workers[0]] = { status: "ok", workerInstanceId: "instance-1", capabilities: ["scoped-files-v1", "task-outcome-v1", "prepared-context-v1"] }
      var calls = 0
      m._remoteRequest = function(url, path, scope) { calls++; assert(path, "/execution-scope", "Preflight uses the worker endpoint"); assert(scope.policies[0].shell, "deny", "Parent policy is transmitted"); return { ok: true, workerInstanceId: "instance-1" } }
      var first = task("first", [], [write]), second = task("second", ["first"], [])
      first.resources.reads = [read]
      var prepared = a._prepareRemoteScopedTasks(args, [first, second])
      assert(calls, 1, "Only file-bearing task needs preflight")
      assert(prepared[0].allowedWorkers[0].instance, "instance-1", "Task is pinned to the verified instance")
      a._execution.state.decomposition = { status: "attempted" }
      var ids = m.submitExecutionBatch(prepared, a._execution.state.revision)
      assert(m.subtasks[ids[0]].metadata.remoteScope.root, root, "Contract reaches the subtask")
      var saved = a._execution.snapshot(); a._execution = new MiniAExecution({}, saved)
      var resumed = new SubtaskManager(args, { parentAgent: a }); resumed._startWatchdog = function() {}; resumed._startLocalSubtask = function() {}
      try {
        a._subtaskManager = resumed; resumed._restoreExecutionTasks()
        assert(a._execution.state.tasks.first.auto_remote_scope.root, root, "Contract persists through resume")
        assert(resumed.subtasks[a._execution.state.tasks.first.owner].metadata.allowedWorkers[0].instance, "instance-1", "Worker pin persists through resume")
      } finally { resumed.destroy(); a._subtaskManager = m }
      m._remoteRequest = function() { return { ok: true, workerInstanceId: "other" } }
      var failed = false; try { a._prepareRemoteScopedTasks(args, [first, second]) } catch(e) { failed = true }
      assert(failed, true, "Changed worker instance cannot authorize the contract")
    } finally { io.rm(root) }
  }) }
  exports.testAutomaticDecompositionPlannerFailureIsNotRetried = function() { fixture(function(a, m) {
    var calls = 0
    a._oaf_model = { type: "fixture", model: "main" }; a._decision = { _config: { type: "fixture", model: "decision" } }
    a._assessGoalComplexity = function() { return { level: "complex", signals: [] } }
    a._orchestrationDecision = function() { return { useful: { type: "boolean", value: true } } }
    a._orchestrationPlannerFactory = function() { return { promptJSONWithStats: function() { calls++; throw new Error("fixture failure") } } }
    var args = { goal: "Create a report and update the project", usedecide: true, usedelegation: true, modelstrategy: "default" }
    assert(a._tryAutomaticDecomposition(args), __, "Planner failure falls back")
    assert(a._tryAutomaticDecomposition(args), __, "Unchanged failed attempt is not repeated")
    assert(calls, 1, "Only one planner request is made")
    assert(Object.keys(a._execution.state.tasks).length, 0, "Failure leaves no graph")
  }) }
  exports.testChildPartialAndAcceptance = function() { fixture(function(a, m) {
    var id = m.submitAndRun("Return ready", {}, { task: task("a") })
    m._completeSubtask(m.subtasks[id], "test", "ready", {}, { execution: { outcome: "partial" } })
    assert(m.result(id).outcome, "partial", "Child exhaustion preserved")
    assert(m.result(id).acceptance, "pending", "Child return not automatically accepted")
    assert(m.status(id).status, "completed", "Legacy execution status retained")
  }) }
  exports.testDeterministicAcceptanceReusesAssertions = function() { fixture(function(a, m) {
    var id = m.submitAndRun("Return ready", {}, { task: task("a") })
    m._completeSubtask(m.subtasks[id], "test", "wrong", {}, { execution: { outcome: "succeeded" } })
    assert(m.result(id).acceptance, "rejected", "Claimed success fails actual answer assertion")
    assert(m.result(id).outcome, "partial", "Rejected success reported partial")
  }) }
  exports.testUnknownWorkerCannotEnforceCap = function() { fixture(function(a, m) {
    assert(m._isWorkerProfileCompatible({ status: "ok", capabilities: ["run-goal"] }, { requiresBudget: true }), false, "Legacy worker excluded for capped work")
    assert(m._isWorkerProfileCompatible({ status: "ok", capabilities: ["run-goal", "execution-budget-v1"] }, { requiresBudget: true }), true, "Capable worker allowed")
    assert(m._isWorkerProfileCompatible({ status: "ok", capabilities: ["run-goal", "task-outcome-v1", "prepared-context-v1"] }, { requiresComputeOnly: true }), false, "Legacy worker cannot run generated task")
    assert(m._isWorkerProfileCompatible({ status: "ok", capabilities: ["run-goal", "task-outcome-v1", "prepared-context-v1", "compute-only-v1"] }, { requiresComputeOnly: true }), true, "Worker must explicitly support confinement")
  }) }
  exports.testProviderAccountingAndAdmission = function() { fixture(function(a) {
    a._execution = new MiniAExecution({ tokens: 5000 })
    var calls = 0
    var client = a._instrumentStartupLlm({ promptJSONWithStats: function() { calls++; return { response: "ready", stats: { tokens: { total: 3500 } } } } }, "main")
    client.promptJSONWithStats("hello")
    assert(a._execution.state.budget.spent, 3500, "Provider usage preferred")
    throws(function() { client.promptJSONWithStats("hello") })
    assert(calls, 1, "Exhausted budget prevents new provider request")
  }) }
  exports.testCheckpointUnknownTasksNotResubmitted = function() { fixture(function(a, m) {
    a._execution.put(task("a", [], ["/repo"]))
    a._execution.state.tasks.a.status = "running"
    var snapshot = a._execution.snapshot()
    a._execution = new MiniAExecution({}, snapshot)
    m._restoreExecutionTasks()
    assert(a._execution.state.tasks.a.status, "unknown", "Resume reconciles instead of repeating mutations")
    assert(m.pendingQueue.length, 0, "No duplicate submission")
  }) }
  exports.testManualModeHasNoNewAdmission = function() { fixture(function(a, m) {
    a._execution = __
    var id = m.submitAndRun("Return ready", {})
    m._completeSubtask(m.subtasks[id], "test", "ready", {}, {})
    assert(m.result(id).answer, "ready", "Manual answer shape preserved")
    assert(m.result(id).error, __, "Manual completion unchanged")
  }) }
  exports.testArtifactFreshnessInvalidatesDependents = function() { fixture(function(a) {
    var path = String(java.nio.file.Files.createTempFile("mini-a-evidence-", ".json"))
    try {
      io.writeFileString(path, '{"ok":true}')
      var t = task("artifact")
      t.criteria = [{ id: "ok", requirement: "ok is true", method: "artifact", path: path, format: "json", assertion: { path: "ok", equals: true } }]
      a._execution.put(t); a._execution.put(task("dependent", ["artifact"]))
      var checks = a._executionCheck(t, "done", [], "succeeded")
      assert(checks[0].outcome, "met", "Existing bounded artifact reader and assertion certify the file")
      a._execution.finish("artifact", "succeeded", checks)
      var timestamp = new java.io.File(path).lastModified()
      io.writeFileString(path, '{"ok":null}')
      new java.io.File(path).setLastModified(timestamp)
      a._executionRefresh()
      assert(a._execution.state.tasks.artifact.acceptance, "pending", "Same-size edit with preserved mtime invalidates acceptance")
      assert(a._execution.ready("dependent"), false, "Dependent cannot use stale artifact")
    } finally { io.rm(path) }
  }) }
  exports.testSelectiveReviewAndBatchedParentPlan = function() { fixture(function(a) {
    var calls = 0
    a._supervisedClientFactory = function() { return { promptJSONWithStats: function(prompt) {
      calls++
      var input = af.fromJson(prompt.substring(prompt.indexOf("\n") + 1))
      return { response: { checks: input.criteria.map(function(c) { return { id: c.id, outcome: "met" } }) }, stats: { tokens: { total: 20 } } }
    } } }
    assert(a._executionFinal("ready", { goal: "Return ready" }), true, "Simple response requires no reviewer")
    assert(calls, 0, "No unnecessary semantic call")
    a._execution.put(task("parent-work"))
    assert(a._executionFinal("ready", { goal: "Return ready", useplanning: true }), true, "Parent work can satisfy plan criteria")
    assert(calls, 0, "Root review is opt-in; deterministic criteria do not require review")
    assert(a._execution.state.tasks["parent-work"].acceptance, "accepted", "Plan step acceptance verified")
    assert(a._executionFinal("ready", { goal: "Return ready", useplanning: true }), true, "Same final result reuses acceptance")
    assert(calls, 0, "Unchanged final result is not reviewed twice")
  }) }
  exports.testFailedEnqueueRetainsOriginalSnapshot = function() { fixture(function(a) {
    var root = io.createTempFile("mini-a-enqueue-retry-", ".home")
    io.rm(root); io.mkdir(root)
    a._getMiniAHomeDir = function() { return "" }
    a._memoryConfig = { enabled: true }; a._memoryScope = "session"
    a._runtime = { toolsUsed: { read: 2 }, context: [] }
    a._lastRunOutcome = { status: "succeeded", answerPreview: "original answer" }
    a._runMemoryOutcomeRecorded = true
    a._persistWorkingMemory = a._persistSessionMemory = a._autoPromoteSessionToGlobal = function() {}
    try {
      a._finalizeRunMemory({ memoryreflect: true, goal: "original goal" }, { reflect: true })
      assert(a._runMemoryFinalized, false, "Failed enqueue is not finalized")
      assert(a._pendingReflectionJob.snapshot.goal, "original goal", "Original snapshot is retained")
      a._getMiniAHomeDir = function() { return root }
      a._lastRunOutcome.answerPreview = "changed"
      a._finalizeRunMemory({ memoryreflect: true, goal: "different" })
      assert(a._runMemoryFinalized, true, "Retry finalizes after durable enqueue")
      var files = io.listFiles(root + "/reflection-queue").files.filter(function(f) { return /\.json$/.test(f.filename) })
      assert(io.readFileJSON(files[0].canonicalPath).snapshot.outcome.answerPreview, "original answer", "Retry persists original data")
    } finally { io.rm(root) }
  }) }
  exports.testBackgroundFinalizationQueuesWithoutModelCall = function() { fixture(function(a) {
    var queued = 0, called = 0
    a._memoryConfig = { enabled: true }
    a._runMemoryOutcomeRecorded = true
    a._enqueueReflection = function() { queued++ }
    a._reflectRunMemory = function() { called++ }
    a._persistWorkingMemory = a._persistSessionMemory = a._autoPromoteSessionToGlobal = function() {}
    a._finalizeRunMemory({ memoryreflect: true }, { reflect: true })
    assert(queued, 1, "Default finalization queues reflection")
    assert(called, 0, "Default finalization does not wait for model")
    a._runMemoryFinalized = false
    a._finalizeRunMemory({ memoryreflect: true, memoryreflectmode: "sync" }, { reflect: true })
    assert(called, 1, "Synchronous compatibility mode remains available")
  }) }
  // A one-shot run can defer reflection only when its required stores survive exit.
  exports.testOneShotReflectionRequiresReplayableStores = function() { fixture(function(a) {
    var root = io.createTempFile("mini-a-one-shot-reflection-", ".home")
    io.rm(root)
    var prefix = "reflection-test-" + genUUID()
    var sessionFile = stringify({ name: prefix + "-session", type: "file", options: { file: root + "/session.json" } }, __, "")
    var simple = stringify({ name: prefix + "-simple", type: "simple" }, __, "")
    var mvs = stringify({ name: prefix + "-mvs", type: "mvs" }, __, "")
    var fileMvs = stringify({ name: prefix + "-file-mvs", type: "mvs", options: { file: root + "/memory.mvs" } }, __, "")
    var temporary = stringify({ name: prefix + "-tmp", type: "file", options: { file: root + "/temp.json", tmp: true } }, __, "")
    var globalFile = root + "/global.json"
    var queueRoot = root + "/reflection-queue"
    var countJobs = function() {
      if (!io.fileExists(queueRoot)) return 0
      return io.listFiles(queueRoot).files.filter(function(f) { return /^[a-f0-9]{64}\.json$/.test(f.filename) }).length
    }
    a._getMiniAHomeDir = function() { return root }
    a._oneShotCli = true
    var reflected = 0
    a._reflectRunMemory = function() { reflected++ }
    var run = function(overrides, queued, label) {
      var args = merge({ usememory: true, memoryreflect: true }, overrides)
      a._initWorkingMemory(args, {})
      a._runtime = { toolsUsed: { read: 2 } }
      a._lastRunOutcome = { status: "succeeded", answerPreview: "ready" }
      a._runMemoryOutcomeRecorded = true
      var before = countJobs()
      a._finalizeRunMemory(args, { reflect: true })
      assert(countJobs() - before, queued, label)
    }
    try {
      run({}, 0, "In-process memory")
      run({ memoryscope: "global", memorych: simple }, 0, "Named simple channel")
      run({ memoryscope: "global", memorych: mvs }, 0, "MVS without a file")
      run({ memoryscope: "global", memorych: temporary }, 0, "Temporary file channel")
      run({ memoryscope: "global", memorych: "(type: missing-test-channel)" }, 0, "Channel initialization failure")
      var reused = stringify({ name: prefix + "-simple", type: "file", options: { file: globalFile } }, __, "")
      run({ memoryscope: "global", memorych: reused }, 0, "Existing simple channel takes precedence over the requested file channel")
      run({ memoryscope: "both", memorych: globalFile, memorysessionch: simple }, 0, "Persistent global with an ephemeral session")
      run({ memoryscope: "both", memorysessionch: sessionFile }, 0, "Persistent session with an ephemeral global store")
      assert(reflected, 0, "Skipped background jobs do not invoke reflection synchronously")
      run({ memoryscope: "session", memorysessionch: sessionFile }, 1, "Only the durable session is required")
      run({ memoryscope: "global", memorych: fileMvs }, 1, "File-backed MVS can be reopened")
      run({ memoryscope: "global", memorych: globalFile }, 1, "Native file path shorthand")
      run({ memoryscope: "both", memorych: globalFile }, 1, "Both scopes share the durable global channel")
      run({ memoryscope: "both", memorych: globalFile, memorysessionch: sessionFile }, 1, "Both stores are durable")
      run({ memoryreflectmode: "sync" }, 0, "Explicit synchronous reflection queues nothing")
      assert(reflected, 1, "Explicit synchronous reflection still runs")
      a._oneShotCli = false
      run({}, 1, "A long-lived owner can still queue in-process reflection")
    } finally {
      $ch().list().filter(function(name) {
        return name.indexOf(prefix + "-") === 0 || name === "_mini_a_memory_channel"
      }).forEach(function(name) { $ch(name).destroy() })
      io.rm(root)
    }
  }) }
  exports.testQueuedReflectionRetriesPreparedResponse = function() { fixture(function(a) {
    var root = io.createTempFile("mini-a-reflection-replay-", ".home")
    io.rm(root); io.mkdir(root)
    a._getMiniAHomeDir = function() { return root }
    a._memoryConfig = { enabled: true }; a._memoryScope = "session"
    var args = { memoryreflect: true }, requests = 0, writes = 0
    var Queue = require("js/memory/mini-a-reflection-queue.js").MiniAReflectionQueue
    var q = new Queue(root + "/reflection-queue")
    var id = q.enqueue(a._reflectionDestination(args), { runId: "run", sessionId: "session", scope: "session" })
    var factory = function() {
      return { _sessionMemoryId: "session", _memoryScope: "session",
        _reflectRunMemory: function() { requests++; this._reflectionPersistCandidates({ accepted: [], rejected: 0 }); throw new Error("Interrupted after prepare") },
        _applyReflectionEntries: function() { writes++; return true },
        _persistSessionMemory: function() {}, _persistWorkingMemory: function() {}, _autoPromoteSessionToGlobal: function() {} }
    }
    try {
      a._consumeReflectionJob(args, now() + 1, factory)
      a._consumeReflectionJob(args, now() + 1, factory)
      assert(requests, 1, "Prepared replay avoids a second model call")
      assert(writes, 1, "Prepared response is applied on retry")
      assert(io.readFileJSON(q._path(id)).status, "completed", "Job completes only after prepared writes")
    } finally { io.rm(root) }
  }) }
  exports.testReflectionQueueBoundsRetainedJobs = function() {
    var Queue = require("js/memory/mini-a-reflection-queue.js").MiniAReflectionQueue
    var root = io.createTempFile("mini-a-reflection-bound-", ".queue")
    io.rm(root)
    var q = new Queue(root)
    q.maxJobs = 2
    try {
      var first = q.enqueue("destination", { runId: "first" })
      q.enqueue("destination", { runId: "second" })
      throws(function() { q.enqueue("destination", { runId: "third" }) })
      assert(q.enqueue("destination", { runId: "first" }), first, "Existing jobs remain idempotent at capacity")
      var claim = q.claim("destination", now() + 1)
      q.finish(claim, true)
      q.enqueue("destination", { runId: "third" })
      assert(io.fileExists(q._path(claim.id)), false, "Reclaim terminal jobs first")
      assert(io.listFiles(root).files.filter(function(f) { return /\.json$/.test(f.filename) }).length, 2, "Queue stays bounded")
    } finally { io.rm(root) }
  }
  // Exercise maintenance against real queue files and an isolated memory channel.
  exports.testReflectionQueueMaintenanceJob = function() {
    var home = io.createTempFile("mini-a-reflection-maintenance-", ".home")
    io.rm(home)
    var root = home + "/reflection-queue"
    var Queue = require("js/memory/mini-a-reflection-queue.js").MiniAReflectionQueue
    var jobFile = String(new java.io.File("utils/reflectionQueue.yaml").getCanonicalPath())
    var execute = new Function("args", "print", "getEnv", io.readFileYAML(jobFile).jobs[0].exec)
    var oldJobFile = ow.loadOJob().__file
    var oldReflectionLlm = MiniA.prototype._getReflectionLlm
    var name = "reflection-maintenance-" + genUUID()
    var memory = home + "/memory.json"
    var definition = stringify({ type: "file", name: name, options: { file: memory } }, __, "")
    var config = { homedir: home, memoryscope: "session", memorysessionch: definition }
    // Capture the job's JSON output without depending on oJob's log formatting.
    var run = function(params) {
      var result
      execute(merge(config, params), function(text) { result = jsonParse(text) }, function() { return __ })
      return result
    }
    try {
      ow.oJob.__file = jobFile
      assert(run({}).summary.total, 0, "Default action audits an absent queue")
      assert(io.fileExists(home), false, "Audit does not create directories")
      var queue = new Queue(root)
      var destination = MiniA.prototype._reflectionDestination.call({ _memoryScope: "session" }, config)
      var stamp = now()
      var ids = ["1", "2", "3", "4", "5", "6"].map(function(digit) { return digit.repeat(64) })
      var value = "Keep the original procedure in the session that produced it."
      ids.forEach(function(id, index) {
        var job = { version: 1, id: id, destination: index === 3 ? sha256("other") : destination,
          created: stamp - 1000, attempts: 0, status: "pending",
          snapshot: { runId: "run-" + index, sessionId: "original-session", scope: "session" } }
        if (index === 0 || index === 4) {
          job.status = "running"
          job.attempts = index === 0 ? 3 : 1
          job.leaseUntil = index === 0 ? stamp - 1 : stamp + 300000
          job.owner = "fixture"
        }
        if (index === 1 || index === 2) {
          job.prepared = { accepted: [{ kind: "procedure", value: value, key: "procedure:fixture", tags: [] }], rejected: 0 }
        }
        if (index === 5) job.status = "completed"
        queue._write(job)
      })
      var invalid = "7".repeat(64)
      io.writeFileString(queue._path(invalid) + ".invalid", "invalid fixture")
      var terminal = new java.io.File(queue._path(ids[5]))
      assert(terminal.setLastModified(stamp - 40 * 86400000), true, "Set terminal retention timestamp")

      var audit = run({ details: true })
      assert(audit.summary.statuses, { running: 2, pending: 3, completed: 1, invalid: 1 }, "Audit counts terminal, pending and invalid entries")
      assert(audit.summary.expiredLeases, 1, "Audit detects the expired lease")
      assert(audit.summary.matched, 5, "Audit matches the supplied destination")
      assert(stringify(audit).indexOf(value) < 0, true, "Audit hides reflection candidates")

      var preview = run({ action: "prune" })
      assert(preview.candidates.map(function(row) { return row.id }), [ids[5]], "Default retention selects only old terminal jobs")
      assert(io.fileExists(root + "/archive"), false, "Preview creates no archive directory")
      var drained = run({ action: "drain", maxjobs: 1 })
      assert(drained.workAttempts, 1, "Drain stops at the work limit")
      assert(drained.modelConfigured, false, "Prepared replay does not require a model")
      assert(io.readFileJSON(queue._path(ids[0])).status, "failed", "Exhausted expired lease becomes terminal")
      assert(io.readFileJSON(queue._path(ids[1])).status, "completed", "Prepared job completes")
      assert(io.readFileJSON(queue._path(ids[2])).status, "pending", "Other matching work waits for another run")
      assert(io.readFileJSON(queue._path(ids[3])).attempts, 0, "Unmatched destination is left pending")
      assert(io.readFileString(memory).indexOf("original-session") >= 0, true, "Reflection is stored in its original session")

      var archive = run({ action: "prune", ids: [ids[2], ids[4], ids[5]], apply: true })
      assert(archive.archived, [ids[2], ids[5]], "Explicit prune archives pending and terminal jobs")
      assert(archive.skipped, [ids[4]], "Active lease is protected even when selected")
      assert(io.fileExists(archive.archive + "/" + ids[2] + ".json"), true, "Archive preserves job files for recovery")
      assert(io.fileExists(queue._path(ids[2])), false, "Archived jobs release queue capacity")

      // The producer already admitted this snapshot with a lower tool threshold.
      var lowToolId = queue.enqueue(destination, { runId: "low-tool-run", sessionId: "original-session", scope: "session",
        goal: "Fixture", toolsUsed: {}, outcome: { status: "succeeded", answerPreview: "Ready" } })
      var requests = 0
      MiniA.prototype._getReflectionLlm = function() {
        return { promptJSONWithStats: function() {
          requests++
          return { response: [], stats: {} }
        } }
      }
      run({ action: "drain", maxjobs: 1, memoryreflectmodel: { type: "openai", model: "fixture" } })
      assert(requests, 1, "The batch processes admitted snapshots regardless of tool count")
      assert(io.readFileJSON(queue._path(lowToolId)).status, "completed", "Unprepared job completes after reflection")
    } finally {
      MiniA.prototype._getReflectionLlm = oldReflectionLlm
      ow.oJob.__file = oldJobFile
      if ($ch().list().indexOf(name) >= 0) $ch(name).destroy()
      io.rm(home)
    }
  }
  exports.testReflectionOwnerReusesLiveMemory = function() { fixture(function(a) {
    a._agentState = {}
    a._initWorkingMemory({ usememory: true, memoryscope: "session", memorysessionid: "original-session" }, {})
    var snapshot = { runId: "original", sessionId: "original-session", scope: "session", outcome: { status: "succeeded" } }
    var owner = a._createReflectionOwner({ usememory: true }, snapshot)
    assert(owner._sessionMemoryManager === a._sessionMemoryManager, true, "Live in-memory destination is shared")
    assert(owner._reflectionUnavailable === true, false, "Live destination is available")
    snapshot.sessionId = "missing-session"
    var missing = a._createReflectionOwner({ usememory: true }, snapshot)
    assert(missing._reflectionUnavailable, true, "Unavailable in-memory destination is deferred")
  }) }
  // Deferred jobs must yield to runnable jobs and remain eligible on a later pass.
  exports.testReflectionDrainSkipsDeferredJobs = function() { fixture(function(a) {
    var root = io.createTempFile("mini-a-reflection-drain-", ".home")
    io.rm(root)
    a._getMiniAHomeDir = function() { return root }
    var args = { usememory: true, memoryreflect: true, memoryscope: "session", memorysessionid: "live" }
    a._initWorkingMemory(args, {})
    var Queue = require("js/memory/mini-a-reflection-queue.js").MiniAReflectionQueue
    var queue = new Queue(root + "/reflection-queue")
    var destination = a._reflectionDestination(args)
    var runIds = ["one", "two", "three", "four"].sort(function(x, y) {
      return sha256(destination + ":" + x) < sha256(destination + ":" + y) ? -1 : 1
    })
    var visits = []
    var owners = []
    var deferredJobs = {}
    // Use real owners and stores while stubbing the reflection result.
    var createOwner = function(snapshot) {
      visits.push(snapshot.runId)
      var owner = a._createReflectionOwner(args, snapshot)
      owners.push(owner)
      owner._reflectRunMemory = function() { return snapshot.runId !== runIds[1] }
      return owner
    }
    try {
      var ids = runIds.map(function(runId, index) {
        return queue.enqueue(destination, { runId: runId, sessionId: index === 0 ? "gone" : "live", scope: "session" })
      })
      var before = now() + 1
      assert(a._consumeReflectionJob(args, before, createOwner, deferredJobs), true, "Runnable job is reached after two deferrals")
      assert(visits, runIds.slice(0, 3), "A call processes only one runnable job")
      assert(a._consumeReflectionJob(args, before, createOwner, deferredJobs), true, "Next call reaches the remaining runnable job")
      assert(a._consumeReflectionJob(args, before, createOwner, deferredJobs), false, "Drain stops after considering every job")
      assert(visits, runIds, "Each job is visited once in this pass")
      assert(owners.some(function(owner) { return MiniA._activeInstances.indexOf(owner) >= 0 }), false, "Temporary owners are released")
      var jobs = ids.map(function(id) { return io.readFileJSON(queue._path(id)) })
      assert(jobs.map(function(job) { return job.status }), ["pending", "pending", "completed", "completed"], "Deferrals stay queued")
      assert(jobs.map(function(job) { return job.attempts }), [0, 0, 1, 1], "Deferrals preserve retry budgets")
      a._initWorkingMemory(merge(args, { memorysessionid: "gone" }), {})
      assert(a._consumeReflectionJob(args, before, createOwner), true, "A new pass can resume a deferred job")
      assert(io.readFileJSON(queue._path(ids[0])).status, "completed", "Previously unavailable session can be reflected")
    } finally { io.rm(root) }
  }) }
  exports.testReflectionQueueClaimsAndRetries = function() {
    var Queue = require("js/memory/mini-a-reflection-queue.js").MiniAReflectionQueue
    var root = io.createTempFile("mini-a-reflection-", ".queue")
    io.rm(root)
    var q = new Queue(root)
    try {
      var id = q.enqueue("scope-a", { runId: "run-1" })
      assert(q.enqueue("scope-a", { runId: "run-1" }), id, "Enqueue is idempotent")
      assert(isUnDef(q.claim("scope-b", now() + 1)), true, "Other destinations cannot claim")
      var claim = q.claim("scope-a", now() + 1)
      assert(claim.attempts, 1, "First claim increments attempt")
      q.defer(claim)
      claim = q.claim("scope-a", now() + 1)
      assert(claim.attempts, 1, "Deferred configuration does not consume retry allowance")
      assert(isUnDef(q.claim("scope-a", now() + 1)), true, "Live lease cannot be claimed twice")
      assert(q.finish(merge(claim, { owner: "wrong" }), true), false, "Wrong owner cannot finish")
      assert(q.prepare(claim, { accepted: [], rejected: 0 }), true, "Validated candidates persist before writes")
      q.finish(claim, false)
      claim = q.claim("scope-a", now() + 1)
      assert(isArray(claim.prepared.accepted), true, "Retry reuses prepared response without another inference")
      assert(claim.attempts, 2, "Failed attempt is retried")
      q.finish(claim, true)
      assert(isUnDef(q.claim("scope-a", now() + 1)), true, "Completed job is not replayed")
    } finally { io.rm(root) }
  }
  exports.testReflectionQueueRecoversExpiredClaims = function() {
    var Queue = require("js/memory/mini-a-reflection-queue.js").MiniAReflectionQueue
    var root = io.createTempFile("mini-a-reflection-", ".queue")
    io.rm(root)
    var q = new Queue(root)
    try {
      io.writeFileString(root + "/" + sha256("corrupt") + ".json", "broken json")
      var id = q.enqueue("scope", { runId: "expired-run" })
      var old = q.claim("scope", now() + 1)
      var job = io.readFileJSON(q._path(id))
      job.leaseUntil = now() - 1
      q._write(job)
      assert(q.finish(old, true), false, "Expired worker cannot finish")
      var current = q.claim("scope", now() + 1)
      assert(current.attempts, 2, "Expired claim is recovered")
      assert(q.finish(old, true), false, "Replaced worker cannot finish")
      q.finish(current, false)
      current = q.claim("scope", now() + 1)
      q.finish(current, false)
      assert(isUnDef(q.claim("scope", now() + 1)), true, "Retry limit stops repeated failures")
      assert(io.readFileJSON(q._path(id)).status, "failed", "Failed job remains inspectable")
    } finally { io.rm(root) }
  }
  exports.testPersistentMemoryLockIsReentrantAndDefers = function() { fixture(function(a) {
    var root = io.createTempFile("mini-a-memory-lock-", ".home")
    io.rm(root); io.mkdir(root)
    a._getMiniAHomeDir = function() { return root }
    var args = { usememory: true, memorych: "(type: file, options: (file: '/tmp/unused-fixture.json'))" }
    try {
      assert(a._withMemoryProcessLock(args, true, function() {
        return a._withMemoryProcessLock(args, true, function() { return "nested" })
      }), "nested", "Same-thread nested memory initialization is reentrant")
      var file = new java.io.RandomAccessFile(root + "/reflection-queue/memory.lock", "rw")
      var held = file.getChannel().lock()
      try {
        assert(a._withMemoryProcessLock(args, false, function() { throw new Error("Must defer") }), false, "External lock prevents background processing")
      } finally { held.release(); file.close() }
      assert(a._withMemoryProcessLock(args, false, function() { return true }), true, "Released store can be acquired")
    } finally { io.rm(root) }
  }) }
  exports.testPersistentMemoryAvailableToDelegatedThread = function() { fixture(function(a) {
    var root = io.createTempFile("mini-a-delegated-memory-", ".tmp")
    io.rm(root); io.mkdir(root)
    var args = { memorymd: true }, child = new MiniA(), acquired = false, failure
    a._getMiniAHomeDir = child._getMiniAHomeDir = function() { return root }
    child._initWorkingMemoryUnlocked = function() {
      assert(String(global.__miniAMemoryProcessOwner.get()), "true", "Loading holds the process lock")
    }
    child._persistWorkingMemoryNowUnlocked = child._persistSessionMemoryNowUnlocked = function() {
      assert(String(global.__miniAMemoryProcessOwner.get()), "true", "Persistence holds the process lock")
    }
    a.startUnlocked = function() {
      var delegated = new java.lang.Thread(new JavaAdapter(java.lang.Runnable, { run: function() {
        try {
          acquired = child._withMemoryProcessLock(args, false, function() { return true })
          if (acquired) {
            child._initWorkingMemory(args, {})
            child._persistWorkingMemoryNow("test")
            child._persistSessionMemoryNow("test")
          }
        } catch(e) { failure = String(e) }
      } }))
      delegated.start(); delegated.join(5000)
      assert(delegated.isAlive(), false, "Delegated memory work completes during the parent run")
      return "done"
    }
    try {
      assert(a.start(args), "done", "Parent completes")
      assert(failure, __, "Child memory operations succeed")
      assert(acquired, true, "Parent does not retain the process lock during execution")
      assert(a._withMemoryProcessLock(args, false, function() { return true }), true, "Memory operations release the lock")
    } finally { io.rm(root) }
  }) }
  exports.testSchemaRequestsRespectAggregateBudgets = function() { fixture(function(a) {
    var calls = 0
    var client = a._instrumentStartupLlm({ jsonSchemaPromptWithStats: function() {
      calls++
      return { response: { answer: "ready" }, stats: { tokens: { total: 100 } } }
    } }, "main")
    a._execution = new MiniAExecution({ tokens: 10 })
    throws(function() { client.jsonSchemaPromptWithStats("hello", {}) })
    assert(calls, 0, "Token admission rejects schema requests before dispatch")
    a._execution = new MiniAExecution({ tokens: 5000 })
    client.jsonSchemaPromptWithStats("hello", {})
    assert(a._execution.state.budget.spent, 100, "Schema usage is settled")
    assert(Object.keys(a._execution.state.budget.reservations).length, 0, "Schema reservation is released")
    a._execution.state.budget.timeCap = 1
    a._execution.state.budget.elapsed = 2
    throws(function() { client.jsonSchemaPromptWithStats("hello", {}) })
    assert(calls, 1, "Elapsed-time admission rejects schema requests before dispatch")
  }) }
  exports.testReflectionDefersDuringForegroundRun = function() { fixture(function(a) {
    var entered = new java.util.concurrent.CountDownLatch(1)
    var release = new java.util.concurrent.CountDownLatch(1)
    var consumed = false
    a.startUnlocked = function() { entered.countDown(); release.await(5, java.util.concurrent.TimeUnit.SECONDS); return "done" }
    a._consumeReflectionJobUnlocked = function() { consumed = true; return true }
    var foreground = new java.lang.Thread(new JavaAdapter(java.lang.Runnable, { run: function() { a.start({}) } }))
    foreground.start()
    try {
      assert(entered.await(5, java.util.concurrent.TimeUnit.SECONDS), true, "Foreground starts")
      assert(a._consumeReflectionJob({}, now(), function() {}), false, "Reflection defers while foreground owns memory")
      assert(consumed, false, "Deferred reflection never claims a job")
      assert(a._reflectionQueueBusy, true, "Scheduler can distinguish contention from an empty queue")
    } finally { release.countDown(); foreground.join(5000) }
    assert(a._consumeReflectionJob({}, now(), function() {}), true, "Idle process can consume reflection")
  }) }
  exports.testReflectionSchedulerUsesIsolatedOwner = function() { fixture(function(a) {
    var signal = new java.util.concurrent.CountDownLatch(1), seen = {}, visits = 0
    a._memoryConfig = { enabled: true }
    a._consumeReflectionJob = function(args, before, factory) {
      visits++
      seen.goal = args.goal; seen.before = before
      seen.owner = factory({ sessionId: "original" })
      signal.countDown()
      return visits < 3
    }
    a._createReflectionOwner = function(args, snapshot) { return snapshot.sessionId }
    assert(a._scheduleReflectionQueue({ memoryreflect: true, goal: "original goal" }, 123), true, "Worker scheduled")
    assert(signal.await(5, java.util.concurrent.TimeUnit.SECONDS), true, "Worker executes consumer")
    global.__miniAReflectionThread.join(1000)
    assert(seen.owner, "original", "Scheduler supplies isolated owner factory")
    assert(visits, 3, "Persistent worker drains until no eligible job remains")
    assert(seen.before, 123, "Scheduler preserves enqueue cutoff")
    assert(a._scheduleReflectionQueue({ memoryreflect: false }, 123), false, "Disabled reflection cannot start worker")
  }) }
  exports.testReflectionSchedulerRetriesBusyMemory = function() { fixture(function(a) {
    var attempts = 0
    a._memoryConfig = { enabled: true }
    a._consumeReflectionJob = function() {
      attempts++
      a._reflectionQueueBusy = attempts < 2
      return false
    }
    assert(a._scheduleReflectionQueue({ memoryreflect: true }, 10), true, "Idle worker scheduled")
    global.__miniAReflectionThread.join(2000)
    assert(attempts, 2, "Worker retries contention without another foreground run")
    assert(global.__miniAReflectionAdmission.get(), false, "Empty queue releases worker")
  }) }
  exports.testReflectionSchedulerRetainsOtherSessionRequests = function() { fixture(function(a) {
    var entered = new java.util.concurrent.CountDownLatch(1)
    var release = new java.util.concurrent.CountDownLatch(1)
    var secondDone = new java.util.concurrent.CountDownLatch(1)
    a._memoryConfig = { enabled: true }
    a._consumeReflectionJob = function() { entered.countDown(); release.await(5, java.util.concurrent.TimeUnit.SECONDS); return false }
    var second = new MiniA(), secondCutoff
    second._memoryConfig = { enabled: true }
    second._consumeReflectionJob = function(args, before) { secondCutoff = before; secondDone.countDown(); return false }
    try {
      assert(a._scheduleReflectionQueue({ memoryreflect: true }, 10), true, "First session starts worker")
      assert(entered.await(5, java.util.concurrent.TimeUnit.SECONDS), true, "First consumer is active")
      assert(second._scheduleReflectionQueue({ memoryreflect: true }, 20), true, "Other session request is retained")
      second._scheduleReflectionQueue({ memoryreflect: true }, 30)
      release.countDown()
      assert(secondDone.await(5, java.util.concurrent.TimeUnit.SECONDS), true, "Existing worker services other session")
      global.__miniAReflectionThread.join(1000)
      assert(secondCutoff, 30, "Coalesced request retains latest cutoff")
      assert(global.__miniAReflectionAdmission.get(), false, "Worker releases admission after all requests")
    } finally { release.countDown(); second._stopAgentResources() }
  }) }
  exports.testQueuedReflectionReplayDoesNotRewriteMemory = function() { fixture(function(a) {
    a._agentState = {}
    var args = { usememory: true, memoryscope: "session", memorysessionid: "original-session" }
    a._initWorkingMemory(args, {})
    var opts = { event: "reflection", bypassRunCap: true, reflectionJob: "job-1" }
    var first = a._memoryWrite({ kind: "procedure", key: "stable", value: "Use the verified procedure for repeat work." }, args, opts)
    var second = a._memoryWrite({ kind: "procedure", key: "stable", value: "A replay must not overwrite the original result." }, args, opts)
    assert(first.ok, true, "Initial reflection entry writes")
    assert(second.replayed, true, "Replay is detected by original job provenance")
    assert(a._sessionMemoryManager.getSectionEntries("decisions").filter(function(e) { return e.key === "stable" })[0].value,
      "Use the verified procedure for repeat work.", "Replay preserves original entry")
  }) }
  exports.testReflectionOwnerPreservesOriginalSession = function() { fixture(function(a) {
    a._oaf_model = { type: "openai", model: "fixture", key: "not-persisted" }
    a._memoryScope = "session"
    var snapshot = { runId: "original", sessionId: "original-session", scope: "session", outcome: { status: "succeeded" }, toolsUsed: { read: 2 }, context: [], errorHistory: [] }
    var owner = a._createReflectionOwner({ usememory: true, memoryscope: "both", memorysessionid: "new-session" }, snapshot)
    assert(owner._sessionMemoryId, "original-session", "Worker uses original session")
    assert(owner._memoryScope, "session", "Worker uses original scope")
    assert(owner._id, "original", "Worker retains original run provenance")
    owner._oaf_model.model = "changed"
    assert(a._oaf_model.model, "fixture", "Worker model config is detached")
    assert(isUnDef(owner._reflectLlm), true, "Worker creates its own model client")
  }) }
  exports.testReusedAgentGetsDistinctReflectionRunIds = function() { fixture(function(a) {
    a._agentState = {}
    a._initWorkingMemory({ usememory: true, memoryscope: "session", memorysessionid: "same-session" }, {})
    var first = a._reflectionSnapshot({ goal: "same goal" })
    a._initWorkingMemory({ usememory: true, memoryscope: "session", memorysessionid: "same-session" }, {})
    var second = a._reflectionSnapshot({ goal: "same goal" })
    assert(first.runId !== second.runId, true, "Repeated goals on reused agent enqueue distinct jobs")
    assert(first.sessionId, second.sessionId, "Conversation identity remains stable")
  }) }
  exports.testProxyReadOnlyArgumentRepair = function() { fixture(function(a) {
    var cfg = a._createUtilsMcpConfig({ useutils: true })
    var proxy = a._createMcpProxyConfig([cfg], {})
    var dispatch = proxy.options.fns["proxy-dispatch"]
    var input = { operation: "list" }
    assert(dispatch(input).action, "list", "Read-only operation alias repairs missing action")
    assert(isUnDef(input.action), true, "Repair does not mutate caller input")
    assert(dispatch({ action: "status", operation: "list" }).action, "status", "Explicit action wins")
    assert(isString(dispatch({ operation: "call" }).error), true, "Call aliases are not inferred")
    var strict = a._createMcpProxyConfig([cfg], { proxyargrepair: false })
    assert(isString(strict.options.fns["proxy-dispatch"]({ operation: "list" }).error), true, "Opt-out preserves validation failure")
  }) }
  exports.testReflectionSnapshotIsBoundedAndDetached = function() { fixture(function(a) {
    a._runtime = { toolsUsed: { read: 2 }, context: ["[ACT 1] read", "private unrelated context"], errorHistory: [] }
    a._lastRunOutcome = { status: "succeeded", answerPreview: "ready" }
    var snapshot = a._reflectionSnapshot({ goal: "Read a result", model: { key: "credential" } })
    a._runtime.toolsUsed.read = 9
    a._lastRunOutcome.answerPreview = "changed"
    assert(snapshot.toolsUsed.read, 2, "Snapshot detaches tool counters")
    assert(snapshot.outcome.answerPreview, "ready", "Snapshot preserves original outcome")
    assert(snapshot.context.length, 1, "Only bounded action context is retained")
    assert(isUnDef(snapshot.model), true, "Model credentials are excluded")
  }) }
  exports.testBoundAnswerFinalAcceptanceAvoidsModelAndInvalidates = function() { fixture(function(a) {
    var calls = 0, value = [1, 2]
    var evidence = { e: { value: value, complete: true, fingerprint: sha256(stringify(value, __, "")) } }
    var args = { goal: "Return count", useplanning: true }
    a._supervisedClientFactory = function() { calls++; throw new Error("Review unavailable") }
    a.setAcceptanceContract({ goal: args.goal, bindings: [{ name: "count", evidence: "e", transform: "length" }] }, function() { return evidence })
    assert(a._executionFinal('{"count":2}', args), true, "Complete trusted contract accepts without semantic review")
    assert(calls, 0, "No model request for deterministic final acceptance")
    evidence.e.complete = false
    assert(a._executionFinal('{"count":2}', args), false, "Changed coverage invalidates cached acceptance")
    assert(calls, 1, "Incomplete coverage falls back to validation")
  }) }
  exports.testTrustedAnswerContractRequiresExactGoalAndAnswer = function() { fixture(function(a) {
    var value = [1, 2], evidence = { e: { value: value, complete: true, fingerprint: sha256(stringify(value, __, "")) } }
    a.setAcceptanceContract({ goal: "Return count", bindings: [{ name: "count", evidence: "e", transform: "length" }] }, function() { return evidence })
    assert(a._executionBoundCriteria('{"count":2}', { goal: "Return count" }).length, 1, "Trusted exact contract covers answer")
    assert(isUnDef(a._executionBoundCriteria('{"count":2}', { goal: "Different goal" })), true, "Goal mismatch retains semantic review")
    assert(isUnDef(a._executionBoundCriteria('{"count":2} extra claims', { goal: "Return count" })), true, "Extra claims retain semantic review")
    evidence.e.complete = false
    assert(isUnDef(a._executionBoundCriteria('{"count":2}', { goal: "Return count" })), true, "Incomplete evidence invalidates contract")
  }) }
  exports.testAnswerBindingsUseCompleteRecordedEvidence = function() { fixture(function(a) {
    var value = { items: [1, 2, 3] }
    var evidence = { e1: { value: value, complete: true, fingerprint: sha256(stringify(value, __, "")) } }
    var bindings = [{ name: "count", evidence: "e1", path: "items", transform: "length" }]
    assert(af.fromJson(a._executionRenderBindings(bindings, evidence)).count, 3, "Length is derived from recorded evidence")
    bindings[0].transform = "sum"
    assert(af.fromJson(a._executionRenderBindings(bindings, evidence)).count, 6, "Allowlisted sum is evaluated")
    bindings[0].transform = "execute"
    assert(isUnDef(a._executionRenderBindings(bindings, evidence)), true, "Unknown transforms cannot execute")
    bindings[0].transform = "identity"
    evidence.e1.complete = false
    assert(isUnDef(a._executionRenderBindings(bindings, evidence)), true, "Incomplete evidence falls back")
    evidence.e1.complete = true
    value.items.push(4)
    assert(isUnDef(a._executionRenderBindings(bindings, evidence)), true, "Changed evidence invalidates binding")
  }) }
  exports.testDeterministicEvaluationRequiresCompleteCoverage = function() { fixture(function(a) {
    var criteria = [{ id: "a", method: "answer" }]
    assert(a._executionEvaluateChecks(criteria, [{ id: "a", outcome: "met" }]).outcome, "accepted", "Complete deterministic checks pass")
    assert(a._executionEvaluateChecks(criteria, []).outcome, "undetermined", "Missing checks require review")
    assert(a._executionEvaluateChecks([], []).outcome, "undetermined", "Empty coverage cannot certify acceptance")
    assert(a._executionEvaluateChecks(criteria, [{ id: "a", outcome: "unmet" }]).outcome, "rejected", "Failed deterministic checks reject")
    assert(a._executionEvaluateChecks([{ id: "a", method: "semantic" }], [{ id: "a", outcome: "met" }]).outcome, "undetermined", "Semantic verdict is not deterministic proof")
    assert(a._executionEvaluateChecks(criteria.concat(criteria), [{ id: "a", outcome: "met" }]).outcome, "undetermined", "Duplicate criterion IDs cannot establish coverage")
  }) }
  exports.testFailedDeterministicCheckSkipsReview = function() { fixture(function(a) {
    var calls = 0
    a._supervisedClientFactory = function() { calls++; throw new Error("Unexpected review") }
    var task = { objective: "Return ready", criteria: [
      { id: "answer", method: "answer", assertion: { equals: "ready" } },
      { id: "semantic", method: "semantic", requirement: "Return ready" }
    ] }
    var checks = a._executionCheck(task, "wrong", [], "succeeded")
    assert(checks[0].outcome, "unmet", "Actual answer assertion fails")
    assert(calls, 0, "Failed deterministic criterion avoids model review")
    assert(checks.length, 2, "Skipped semantic criterion remains represented")
    assert(checks[1].outcome, "insufficient_evidence", "Skipped review cannot certify acceptance")
  }) }
  exports.testAcceptanceTimeoutAndProgress = function() { fixture(function(a) {
    var configs = [], events = [], messages = []
    a._oaf_model = { type: "openai", timeout: 900000 }
    a.fnI = function(level, message) { messages.push(message) }
    a._trace = function(kind, payload) { events.push({ kind: kind, payload: payload }) }
    a._supervisedClientFactory = function(config) {
      configs.push(config)
      return { promptJSONWithStats: function() { throw new Error("Transport timed out") } }
    }
    var spec = { objective: "Return ready", criteria: [{ id: "review", method: "semantic", requirement: "Return ready" }] }
    var checks = a._executionCheck(spec, "ready", [], "succeeded")
    assert(configs[0].timeout, 30000, "Acceptance transport has a thirty-second cap")
    assert(a._oaf_model.timeout, 900000, "Main model configuration is unchanged")
    assert(checks[0].outcome, "insufficient_evidence", "A timeout cannot certify acceptance")
    assert(messages.some(function(m) { return m.indexOf("Reviewing task acceptance") >= 0 }), true, "Review start is visible")
    assert(events.some(function(e) { return e.payload.operation === "acceptance_review" && e.payload.phase === "finish" && e.payload.succeeded === false }), true, "Failed review timing is recorded")
    a._oaf_model.timeout = 1200
    a._executionCheck(spec, "ready", [], "succeeded")
    assert(configs[1].timeout, 1200, "Shorter caller timeout remains authoritative")
  }) }
  exports.testTimingCannotInterruptCleanup = function() { fixture(function(a) {
    a._lastStartArgs.debug = true
    a._trace = function() { throw new Error("Trace unavailable") }
    a.fnI = function() { throw new Error("Output unavailable") }
    assert(a._timeExecution("cleanup", function() { return "closed" }), "closed", "Diagnostics preserve the operation's result")
    var failure = new Error("Original failure"), caught
    try { a._timeExecution("cleanup", function() { throw failure }) } catch(e) { caught = e }
    assert(caught === failure, true, "Diagnostics preserve the original failure")
  }) }
  exports.testAutomaticCleanupRecordsStagesOnce = function() { fixture(function(a) {
    var destroyed = 0, closed = 0, stages = []
    a._traceFn = function(kind, payload) {
      if (kind === "execution_timing" && payload.phase === "finish") stages.push(payload.operation)
    }
    a._mcpConnections = { test: { destroy: function() { destroyed++ } } }
    a._wikiManager = { close: function() { closed++ } }
    a._stopAgentResources()
    a._stopAgentResources()
    assert(destroyed, 1, "Timed MCP teardown remains once-only")
    assert(closed, 1, "Timed wiki teardown remains once-only")
    assert(stages.indexOf("mcp_cleanup") >= 0, true, "MCP cleanup has a timing event")
    assert(stages.indexOf("wiki_cleanup") >= 0, true, "Wiki cleanup has a timing event")
  }) }
  exports.testAcceptanceCacheTracksEvidence = function() { fixture(function(a) {
    var calls = 0, evidence = ["first result"]
    a._executionEvidence = function() { return evidence }
    a._supervisedClientFactory = function() { return { promptJSONWithStats: function(prompt) {
      calls++
      var input = af.fromJson(prompt.substring(prompt.indexOf("\n") + 1))
      return { response: { checks: input.criteria.map(function(c) { return { id: c.id, outcome: "met" } }) } }
    } } }
    var args = { goal: "Return ready", useplanning: true, acceptancereview: true }
    assert(a._executionFinal("ready", args), true, "Initial evidence reviewed")
    assert(a._executionFinal("ready", args), true, "Unchanged evidence reuses verdict")
    assert(calls, 1, "No repeated review for identical evidence")
    evidence = ["changed result"]
    assert(a._executionFinal("ready", args), true, "Changed evidence reviewed")
    assert(calls, 2, "Evidence change invalidates cached verdict even without ledger progress")
  }) }
  exports.testInFlightReviewCannotAcceptRevisedTask = function() { fixture(function(a) {
    a._execution.put(task("changing"))
    a._supervisedClientFactory = function() { return { promptJSONWithStats: function(prompt) {
      var revised = task("changing")
      revised.objective = "Return ready using the revised approach"
      a._execution.put(revised)
      var input = af.fromJson(prompt.substring(prompt.indexOf("\n") + 1))
      return { response: { checks: input.criteria.map(function(c) { return { id: c.id, outcome: "met" } }) } }
    } } }
    assert(a._executionFinal("ready", { goal: "Return ready", useplanning: true, acceptancereview: true }), false, "Review for old revision cannot certify new revision")
    assert(a._execution.state.tasks.changing.acceptance, "pending", "Revised task remains pending")
    assert(a._autoFinalCheck, __, "Stale verdict is not cached")
  }) }
  exports.testArtifactHashingOutsideLockAndDeduplicated = function() { fixture(function(a) {
    var original = MiniASupervised.prototype.fingerprint, hashes = 0, locked = false
    var sync = a._executionSync
    a._executionSync = function(fn) { return sync.call(a, function(e) { locked = true; try { return fn(e) } finally { locked = false } }) }
    ;["one", "two"].forEach(function(id) {
      var t = task(id)
      t.criteria = [{ id: "file", method: "artifact", requirement: "File is current", path: "/shared", assertion: { equals: "ready" } }]
      a._execution.put(t)
      a._execution.finish(id, "succeeded", [{ id: "file", outcome: "met", path: "/shared", evidence: "current" }])
    })
    MiniASupervised.prototype.fingerprint = function() {
      assert(locked, false, "File hashing never holds the execution monitor")
      hashes++
      return { fingerprint: "current" }
    }
    try {
      a._executionRefresh()
      assert(hashes, 1, "Shared path is hashed once per refresh")
      MiniASupervised.prototype.fingerprint = function() {
        var revised = clone(a._execution.state.tasks.one)
        revised.objective = "Revised approach"
        a._execution.put(revised)
        a._execution.finish("one", "succeeded", [{ id: "file", outcome: "met", path: "/shared", evidence: "changed" }])
        return { fingerprint: "changed" }
      }
      a._executionRefresh()
      assert(a._execution.state.tasks.one.acceptance, "accepted", "Old fingerprint cannot invalidate a replacement task")
      assert(a._execution.state.tasks.two.acceptance, "pending", "Unchanged revision with stale evidence is invalidated")
    } finally { MiniASupervised.prototype.fingerprint = original }
  }) }
  exports.testInvalidReviewCannotCertifyChild = function() { fixture(function(a, m) {
    a._supervisedClientFactory = function() { return { promptJSONWithStats: function() { return { response: { checks: [] }, stats: {} } } } }
    var t = task("a"); t.criteria = [{ id: "proof", requirement: "Actually execute the task", method: "semantic" }]
    var id = m.submitAndRun("Perform work", {}, { task: t })
    m._completeSubtask(m.subtasks[id], "test", "Done", {}, { execution: { outcome: "succeeded" } })
    assert(m.result(id).acceptance, "pending", "Missing reviewer check is insufficient evidence")
  }) }
  exports.testLiveTasksAreNotMistakenForResumedTasks = function() { fixture(function(a, m) {
    var id = m.submitAndRun("Return ready", {}, { task: task("live") })
    m._restoreExecutionTasks()
    assert(a._execution.state.tasks.live.status, "running", "Reconciliation only touches prior executions")
    assert(m.list()[0].acceptance, "pending", "Status view includes acceptance")
    assert(a._executionParentBusy("shell"), true, "Parent unknown writes serialize against child readers")
    assert(a._executionParentBusy("subtask-status"), false, "Coordination remains available")
  }) }
  exports.testUnknownUsageRetainsReservation = function() { fixture(function(a, m) {
    a._execution = new MiniAExecution({ tokens: 10000 })
    var id = m.submitAndRun("Return ready", {}, { task: task("a") })
    var allocation = m.subtasks[id].allocation
    assert(isDef(a._execution.state.budget.reservations[allocation]), true, "Child allocation reserved")
    m._failRemoteOutcomeUnknown(m.subtasks[id], "test", "lost response")
    assert(a._execution.state.tasks.a.status, "unknown", "Ambiguous outcome retains ownership")
    assert(isDef(a._execution.state.budget.reservations[allocation]), true, "Ambiguous usage cannot create more budget")
  }) }
  exports.testWorkerSubmissionRecoveryUsesReceipt = function() { fixture(function(a, m) {
    a._execution.put(task("a")); var t = a._execution.state.tasks.a
    t.status = "running"; t.remote = { url: "https://worker", submissionId: "receipt", instance: "instance" }
    var paths = []
    m._remoteRequest = function(url, path, payload) {
      paths.push(path)
      return path === "/submission/status" ? { workerInstanceId: "instance", taskId: "existing" } : { status: "completed", result: { answer: "ready", outcome: "succeeded" } }
    }
    m._restoreExecutionTasks()
    assert(paths, ["/submission/status", "/result"], "Only observes existing submission")
    assert(t.acceptance, "accepted", "Recovered result is checked before acceptance")
  }) }
  exports.testLedgerBounds = function() {
    var e = new MiniAExecution()
    for (var i = 0; i < 600; i++) e.observe("tool", "read", "digest" + i)
    assert(e.state.evidence.length, 128, "Evidence remains bounded")
    assert(Object.keys(e.state.seen).length, 512, "Deduplication remains bounded")
    var saved = e.snapshot(); saved.budget.reservations.bad = { tokens: -1 }
    throws(function() { new MiniAExecution({}, saved) })
  }
  exports.testNativeContinuationBudgetBoundsSingleStep = function() { fixture(function(a) {
    a._execution = new MiniAExecution({ tokens: 3500 })
    var calls = 0, model = { conversation: [] }
    model.rawPrompt = function() { calls++; return calls < 20 ? model.rawPrompt([]) : "ready" }
    var client = a._instrumentStartupLlm({ getGPT: function() { return { model: model, getConversation: function() { return model.conversation } } }, promptWithStats: function() {
      return { response: model.rawPrompt("hello"), stats: { tokens: { total: 20 } } }
    } }, "main")
    throws(function() { client.promptWithStats("hello") })
    assert(calls < 4, true, "Native continuation loop cannot bypass admission within a single main step")
    assert(a._execution.state.budget.estimated > 0, true, "Unreported intermediate native usage labeled estimated")
  }) }
  exports.testConcurrentBudgetReservations = function() { fixture(function(a) {
    a._execution = new MiniAExecution({ tokens: 10000 })
    var allocations = pForEach([1, 2, 3, 4, 5, 6, 7, 8], function() {
      try { return a._executionSync(function(e) { return e.reserve(3000, "child") }) } catch(e) { return "rejected" }
    })
    assert(allocations.filter(function(id) { return id !== "rejected" }).length, 2, "Concurrent children cannot oversubscribe the ledger")
  }) }
  exports.testRequiredAndUnknownTasksCannotBeDropped = function() {
    var e = new MiniAExecution(), t = task("a")
    e.put(t)
    var optional = clone(t); optional.required = false
    throws(function() { e.put(optional) })
    e.state.tasks.a.status = "unknown"
    throws(function() { e.put(t) })
    assert(e.state.tasks.a.status, "unknown", "Revising approach cannot erase unresolved side effects")
  }
  exports.testExecutionEvalMetrics = function() {
    load("js/core/mini-a-eval.js")
    var e = new MiniAExecution()
    e.put(task("a")); e.state.outcome = "partial"; e.state.budget.spent = 99
    var metrics = new MiniAEval()._normalizeMetrics({}, 20, { execution: e.snapshot() })
    assert(metrics.verified_completion, 0, "Incomplete answers are not counted as verified completion")
    assert(metrics.unaccepted_tasks, 1, "Unaccepted work visible to evaluation")
    assert(metrics.aggregate_tokens, 99, "Tree usage reported separately from shared process counters")
  }
  exports.testRealExecutorWaitsThenIntegratesChildAnswer = function() {
    var agent = new MiniA(), requests = 0, waits = 0, childId, manager
    agent.fnI = function() {}
    var args = { goal: "Return ready", raw: true, format: "raw", maxsteps: 2, maxtotalsteps: 3,
      orchestration: "auto", useplanning: false, evidencegate: false, usememory: false,
      usedecide: false, llmcomplexity: false, useskills: false, useutils: false,
      usetools: true, usejsontool: false, usestream: true }
    try {
      agent.init(args)
      agent._use_lc = false
      agent._executionBoundCriteria = function() { return task("root").criteria }
      agent._tryAutomaticDecomposition = function() {
        manager = new SubtaskManager(args, { parentAgent: agent })
        agent._subtaskManager = manager
        manager._startWatchdog = function() {}; manager._startLocalSubtask = function() {}
        childId = manager.submitAndRun("Return ready", {}, { task: task("integration-child") })
      }
      var executionStep = agent._executionStep
      agent._executionStep = function(runtime, step) {
        var result = executionStep.call(agent, runtime, step)
        if (result === "wait") {
          waits++
          assert(requests, 0, "No provider call while child owns resources")
          manager._completeSubtask(manager.subtasks[childId], "fixture", "ready", {}, { execution: { outcome: "succeeded" } })
        }
        return result
      }
      agent._supportsPromptStreamWithStatsCompat = function() { return true }
      agent._prepareContextInvocation = function(llm, prompt) { return prompt }
      agent._promptStreamWithStatsCompat = function() {
        requests++
        assert(agent._runtime.context.join("\n").indexOf('"result":"ready"') >= 0, true, "Integration call sees child answer")
        agent._useToolsActual = true; agent._runtime.modelToolCallDetected = true
        return { response: "ready", stats: {} }
      }
      assert(agent.start(merge({}, args)), "ready", "Executor returns integrated answer instead of generic partial fallback")
      assert(waits, 1, "Runtime performed a wait")
      assert(requests, 1, "Only the integration provider call was needed")
      assert(agent._execution.state.outcome, "succeeded", "Integration passed acceptance")
    } finally { agent._stopAgentResources() }
  }
  exports.testAutomaticNativeFinalThroughRealExecutor = function() {
    var agent = new MiniA(), requests = 0
    agent.fnI = function() {}
    var args = { goal: "Return ready", raw: true, format: "raw", maxsteps: 2, maxtotalsteps: 3,
      orchestration: "auto", useplanning: false, evidencegate: false, usememory: false,
      usedecide: false, llmcomplexity: false, useskills: false, useutils: false,
      usetools: true, usejsontool: false, usestream: true }
    try {
      agent.init(args)
      agent._use_lc = false
      agent._supportsPromptStreamWithStatsCompat = function() { return true }
      agent._prepareContextInvocation = function(llm, prompt) { return prompt }
      agent._promptStreamWithStatsCompat = function() {
        requests++; agent._useToolsActual = true; agent._runtime.modelToolCallDetected = true
        return { response: 'ready', stats: {} }
      }
      assert(agent.start(merge({}, args)), "ready", "Automatic result uses the real native executor and finalization")
      assert(agent._execution.state.outcome, "succeeded", "Simple native output accepted")
      assert(requests, 1, "Simple response incurs no extra executor calls")
    } finally { agent._stopAgentResources() }
  }
  exports.testDurableExecutionCheckpointAndResume = function() {
    var root = String(java.nio.file.Files.createTempDirectory("mini-a-execution-run-")), a = new MiniA()
    a.fnI = function() {}
    var args = { goal: "Return ready", orchestration: "auto", durable: true, runid: "fixture", runroot: root }
    try {
      a._beginRun(args)
      var client = a._instrumentStartupLlm({ promptWithStats: function() {
        var admitted = io.readFileJSON(root + "/fixture/state.json")
        assert(Object.keys(admitted.execution.budget.reservations).length, 1, "Durable reservation is written before provider dispatch")
        return { response: "ready", stats: { tokens: { total: 20 } } }
      } }, "main")
      client.promptWithStats("hello")
      assert(io.readFileJSON(root + "/fixture/state.json").execution.budget.spent, 20, "Durable usage reconciled after provider return")
      a._execution.put(task("a")); a._execution.state.tasks.a.status = "running"
      a._execution.state.outcome = "partial"
      a._checkpointRun("fixture")
      var saved = io.readFileJSON(root + "/fixture/state.json")
      assert(saved.execution.tasks.a.criteria[0].requirement, "Return ready", "Authoritative contract is not a truncated diagnostic snapshot")
      a._beginRun({ goal: "Return ready", orchestration: "auto", resumerun: "fixture", runroot: root })
      assert(a._execution.state.outcome, "running", "Resume can continue a partial run")
      assert(a._execution.state.tasks.a.status, "running", "Prior task identity remains available for reconciliation")
    } finally {
      var remove = function(file) { var children = file.isDirectory() ? file.listFiles() : null; for (var i = 0; children !== null && i < children.length; i++) remove(children[i]); file.delete() }
      remove(new java.io.File(root))
    }
  }
  exports.testAutomaticModeReusesProtectedContractAcceptance = function() { fixture(function(a) {
    a._supervised = { accepted: true }
    a._agentState.plan = { steps: [{ id: "S1", title: "Inspect report" }] }
    a._executionImportPlan()
    assert(Object.keys(a._execution.state.tasks).length, 0, "Protected contract steps do not create duplicate unverified task criteria")
    assert(a._executionFinal("ready", { goal: "Return ready", modelstrategy: "supervised" }), true, "Existing supervised verifier remains authoritative")
    a._supervised.accepted = false; a._autoFinalCheck = __
    assert(a._executionFinal("ready", { goal: "Return ready", modelstrategy: "supervised" }), false, "Unaccepted protected contract cannot complete")
  }) }
  exports.testPlanHierarchyAndNumericStepCompatibility = function() { fixture(function(a) {
    a._agentState.plan = { version: 3, steps: [{ id: 1, task: "Inspect input" }, { id: 2, task: "Write result", dependencies: [1] }] }
    a._executionImportPlan()
    assert(a._execution.state.tasks["1"].objective, "Inspect input", "Existing numeric simple-plan IDs and task labels are normalized")
    assert(a._execution.state.tasks["2"].dependencies, ["1"], "Explicit numeric dependencies preserved")
    a._execution = new MiniAExecution()
    a._agentState.plan = { steps: [{ id: "phase", children: [{ id: "a", title: "Inspect" }] }, { id: "b", title: "Write", dependencies: ["phase"] }] }
    a._executionImportPlan()
    assert(a._execution.state.tasks.a.dependencies, [], "Hierarchy does not create parent prerequisites")
    assert(a._execution.state.tasks.b.dependencies, ["a"], "Explicit phase prerequisite expands to its leaf work")
  }) }
  exports.testNativeLoopStagnationReturnsToPlanner = function() { fixture(function(a) {
    var calls = 0, model = { conversation: [] }
    model.rawPrompt = function() { calls++; return calls < 20 ? model.rawPrompt([]) : "ready" }
    var client = a._instrumentStartupLlm({ getGPT: function() { return { model: model, getConversation: function() { return [] } } }, promptWithStats: function() { return { response: model.rawPrompt("hello"), stats: {} } } }, "main")
    throws(function() { client.promptWithStats("hello") })
    assert(calls, 4, "An uncapped native loop also yields after four unchanged rounds")
    assert(a._execution.state.recoveries, 1, "Recovery reuses the shared progress policy")
    assert(a._execution.state.outcome, "running", "First stagnation returns control for a changed strategy")
  }) }
  exports.testNativeEvidenceUsesExistingConversation = function() { fixture(function(a) {
    a._getActiveConversationLLM = function() { return { getGPT: function() { return { getConversation: function() { return [
      { role: "user", content: "Unproven claim" },
      { role: "assistant", tool_calls: [{ function: { name: "filesystemQuery", arguments: '{"path":"output.json"}' } }] },
      { role: "tool", content: '{"content":"{\\"total\\":15}"}' }
    ] } } } } }
    var evidence = a._executionEvidence().join("\n")
    assert(evidence.indexOf("filesystemQuery") >= 0, true, "Native tool identity retained without duplicating results")
    assert(evidence.indexOf("total") >= 0, true, "Native returned content is available to the reviewer")
    assert(evidence.indexOf("Unproven claim"), -1, "User prose is not substituted for execution proof")
  }) }
  exports.testAutomaticEvidenceGateUsesNativeObservations = function() { fixture(function(a) {
    assert(a._hasEvidenceForStep(a._runtime, "final report", "medium"), false, "No proof means unsupported")
    a._execution.observe("tool", "filesystemQuery", "returned-content-digest")
    assert(a._hasEvidenceForStep(a._runtime, "final report", "medium"), true, "Native evidence works without synthetic context markers")
    a._execution = __
    assert(a._hasEvidenceForStep(a._runtime, "final report", "medium"), false, "Manual gate behavior preserved")
  }) }
  exports.testStartupModelUsageRetainedAtRunStart = function() { fixture(function(a) {
    a._executionActive = false
    var args = { goal: "Return ready", orchestration: "auto", runmaxtokens: 5000 }
    a._prepareExecution(args)
    var client = a._instrumentStartupLlm({ promptWithStats: function() { return { response: "ready", stats: { tokens: { total: 20 } } } } }, "main")
    client.promptWithStats("classify goal")
    a._beginRun(args)
    assert(a._execution.state.budget.spent, 20, "Startup classification work is included, not discarded when the loop begins")
    assert(a._execution.state.budget.cap, 5000, "Startup and executor use the same allocation")
  }) }
  exports.testDelegationEvalIgnoresPreviousProcessTotals = function() {
    load("js/core/mini-a-eval.js")
    var total = 9, owned = 0, manager
    var evaluator = new MiniAEval({ agentFactory: function() { return {
      init: function() { total = 0; manager = "new-manager" },
      start: function() { total = 2; owned = 2; return "ready" },
      getMetrics: function() { return { delegation: { total: total, owned_total: owned, manager_id: manager } } }
    } } })
    var result = evaluator.runScenario({ name: "ownership", goal: "Return ready", expected: { contains: "ready", metrics: { delegated_tasks: 2 } } })
    assert(result.success, true, "Previous scenario process totals cannot produce negative delegated-task metrics")
  }
  exports.testMalformedTaskAssertionsFailBeforeSubmission = function() { fixture(function(a, m) {
    var spec = task("bad")
    spec.criteria[0].assertion = "answer == ready"
    throws(function() { m.submit("Return ready", {}, { task: spec }) })
    assert(m.pendingQueue.length, 0, "Malformed criteria cannot leave an unfulfillable queued task")
    assert(Object.keys(a._execution.state.tasks).length, 0, "Contract rejection is atomic")
    spec = task("numeric"); spec.criteria[0].assertion = { equals: 19 }
    throws(function() { m.submit("Return 19", {}, { task: spec }) })
    spec.criteria[0].format = "json"
    var id = m.submitAndRun("Return 19", {}, { task: spec })
    m._completeSubtask(m.subtasks[id], "fixture", "19", {}, { execution: { outcome: "succeeded" } })
    assert(m.result(id).acceptance, "accepted", "Explicit JSON parsing permits a numeric response criterion")
  }) }
  exports.testProgressIgnoresVolatileResultMetadata = function() { fixture(function(a) {
    a._lastStartArgs.goal = "Read report contents"
    var event = function(time) { return { name: "filesystemQuery", params: { path: "report.json" }, result: { routeUsed: "direct", timing: time,
      rawResult: { content: [{ type: "text", text: stringify({ path: "report.json", content: "same report", lastModified: time }) }] } } } }
    a._trace("tool_result", event(1)); a._trace("tool_result", event(2))
    assert(a._execution.state.progress, 1, "Changed timing or mtime alone is not new evidence")
    a._trace("tool_result", { name: "proxy-dispatch", params: { tool: "subtask-status", arguments: {} }, result: { status: "running" } })
    assert(a._execution.state.progress, 1, "Proxy coordination also leaves progress unchanged")
  }) }
  // A prior conversation can provide evidence. Re-reading the active goal's tool exchanges cannot.
  exports.testHistoryProgressUsesEarlierEvidence = function() { fixture(function(a) {
    var root = io.createTempDir()
    try {
      a._lastStartArgs.goal = "Return report contents"
      var vm = a._initHistoryVm({ historyvm: true, contextvirtualization: true, conversation: root + "/conversation.json" })
      var prior = vm.captureAssistantMessage("Earlier verified report contents")
      a._executionHistoryStart = vm.captureUserMessage("Return report contents").seq
      var failed = vm.captureToolExchange("read", { path: "report.txt" }, { error: "Path outside of allowed root" })
      var priorObject = vm.objects[prior.seq - 1]
      var failedObject = vm.objects[failed.seq - 1]
      a._trace("tool_result", { name: "history_get", params: { id: priorObject.id }, result: vm.get(priorObject.id) })
      assert(a._execution.state.progress, 1, "Archived source from before the goal counts")
      a._trace("tool_result", { name: "history_get", params: { id: failedObject.id }, result: vm.get(failedObject.id) })
      var replay = vm.readContext(failedObject.handle, { offset: 10, limit: 250 })
      a._trace("tool_result", { name: "proxy-dispatch", params: { action: "call", tool: "context_expand", arguments: { id: failedObject.handle } }, result: {
        resultFormat: "toon", content: [{ type: "text", text: af.toTOON(replay) }]
      } })
      assert(a._execution.state.progress, 1, "Rereading failed results through either history tool makes no progress")
    } finally {
      io.rm(root)
    }
  }) }
  // Failed reads and changing lookup metadata leave the existing recovery limit in control.
  exports.testRejectedDelegationRecoveryStopsWithoutNewEvidence = function() { fixture(function(a, m) {
    a._lastStartArgs.goal = "Return report contents"
    var child = m.submitAndRun("Return ready", {}, { task: task("report") })
    m._completeSubtask(m.subtasks[child], "fixture", "Found a source reference", {}, { execution: { outcome: "succeeded" } })
    assert(m.result(child).acceptance, "rejected", "Child settled with incomplete evidence")
    assert(m.runningCount, 0, "Parent is no longer waiting for the child")

    for (var step = 1; step <= 12; step++) {
      a._trace("tool_result", { name: "proxy-dispatch", params: { action: "search", query: "report " + step }, result: { results: ["read"], count: step } })
      a._trace("tool_result", { name: "proxy-dispatch", params: { action: "call", tool: "history_search", arguments: { query: "report " + step } }, result: { retrieval: { calls: step } } })
      var result = { totalOperations: 1, completed: 1, results: [{ success: false, operation: "read", error: "Path outside of allowed root: report-" + step }] }
      a._trace("tool_result", { name: "proxy-dispatch", params: { action: "call", tool: "filesystemBatch" }, result: {
        resultFormat: "toon", content: [{ type: "text", text: af.toTOON(result) }]
      } })
      assert(a._executionStep(a._runtime, step), step < 12, "Only meaningful evidence can extend recovery")
    }
    assert(a._execution.state.outcome, "blocked", "Parent exits the recovery loop")
    var partial = a._executionPartialAnswer(a._execution.state.reason, { format: "md" })
    assert(partial.indexOf("Found a source reference") >= 0, true, "Partial response keeps the child's findings")
  }) }
  // The utility MCP reports failed batches while mixed batches keep their successful reads.
  exports.testFilesystemBatchFailureAccounting = function() { fixture(function(a) {
    var root = io.createTempDir(), outside = io.createTempFile("mini-a-batch-outside-", ".txt")
    try {
      io.writeFileString(root + "/report.txt", "report contents")
      a._lastStartArgs.goal = "Return report contents"
      var batch = a._createUtilsMcpConfig({ useutils: true, utilsroot: root }).options.fns.filesystemBatch
      var denied = { type: "read", params: { path: outside } }
      var result = batch({ operations: [denied] })
      assert(result.error.indexOf("Path outside of allowed root") >= 0, true, "All-failed batch exposes the access error")
      assert(result.retryable, false, "Route recovery does not replay an all-failed batch")
      assert(JSON.parse(result.content[0].text).results[0].success, false, "Individual operation result survives")
      assert(a._execution.state.progress, 0, "Denied file access makes no progress")

      var read = { type: "read", params: { path: "report.txt" } }
      var mixed = batch({ operations: [denied, read] })
      assert(isDef(mixed.error), false, "Mixed batch returns its data")
      var entries = JSON.parse(mixed.content[0].text)
      assert(entries.results.map(function(entry) { return entry.success }), [false, true], "Both operation outcomes are preserved")
      assert(a._execution.state.progress, 1, "Successful read advances progress")
      batch({ operations: [{ type: "read", params: { path: outside + "-other" } }, read] })
      assert(a._execution.state.progress, 1, "Changing a denied result adds no progress")
    } finally {
      io.rm(root)
      io.rm(outside)
    }
  }) }
  exports.testToolModeRecoveryRetainsAcceptedResults = function() { fixture(function(a) {
    var t = task("done"); a._execution.put(t)
    a._execution.state.tasks.done.answer = "ready"
    a._execution.finish("done", "succeeded", [{ id: "ready", outcome: "met" }])
    a._hasToolInterfaceForModel = function() { return false }
    var rebuilt = false
    a._restoreNoToolsModels = function() { rebuilt = true }
    a._fallbackFromToolCallingFailure(a._runtime, { stepLabel: 1, useLowCost: false, reason: "native parser failed" })
    assert(rebuilt, true, "Existing action-mode recovery is reused")
    assert(a._runtime.context.join("\n").indexOf("ready") >= 0, true, "Accepted child output survives discarding native conversation")
    assert(a._runtime.context.join("\n").indexOf("RETAINED EVIDENCE") >= 0, true, "Recovery context explicitly labels retained observations")
  }) }
  exports.testExplicitChildCapsAndUnknownRetryAllowance = function() { fixture(function(a, m) {
    a._execution = new MiniAExecution({ tokens: 60000, time: 60000 })
    var id = m.submitAndRun("Return ready", { runmaxtokens: 3000, runmaxtimems: 5000 }, { task: task("capped") })
    assert(m.subtasks[id].args.runmaxtokens, 3000, "Parent allocation preserves a smaller caller-selected child cap")
    assert(m.subtasks[id].args.runmaxtimems <= 5000, true, "Caller-selected child deadline remains a ceiling")
    assert(m._failOrRetrySubtask(m.subtasks[id], "fixture", "Startup outcome unavailable"), "failed", "Unsettled capped allowance cannot be replayed as a fresh full allowance")
    assert(Object.keys(a._execution.state.budget.reservations).length, 1, "Unknown usage retains its allocation")
  }) }

  exports.testGeminiRecordedExecutorStreams = function() {
    var recorded = [["{\"thought", "\":\"Provide information about who built me.\",\"action\":\"final\",\"answer\":\"I was built as", " an AI assistant within the Mini-A agent framework, utilizing OpenAF and associated toolings.\"}", ""], ["{\"thought\":\"Calculate 2+2\",\"action\":\"final\",\"", "answer\":\"2 + 2 = 4\"}", ""]]
    recorded.concat([[JSON.stringify({action:"final", answer:'A "quote"\nOlá 😀'})], ['{"ans','wer":"\\u0041\\nB","action":"final"}']]).forEach(function(chunks) {
      var expected = JSON.parse(chunks.join("")).answer
      ;[true, false, "empty", "native"].forEach(function(streaming) {
        var a = new MiniA(), visible = "", calls = 0
        var args = { goal: "Return an answer", raw: true, format: "raw", maxsteps: 1,
          useplanning: false, evidencegate: false, usememory: false, usedecide: false,
          llmcomplexity: false, useskills: false, useutils: false, usetools: false,
          usejsontool: false, usestream: streaming !== false, __interaction_source: "mini-a-con" }
        a.fnI = function(event, text) { if (event === "stream") visible += text }
        try {
          a.init(args); a._use_lc = false; a._noJsonPrompt = true
          a._prepareContextInvocation = function(llm, prompt) { return prompt }
          a.llm.promptWithStats = function() { calls++; return {response: chunks.join(""), stats:{}} }
          a.llm.promptStreamWithStats = function() {}
          a._promptStreamWithStatsCompat = function(llm, prompt, jsonFlag, onDelta) {
            calls++; assert(jsonFlag, false, "Gemini workaround remains active")
            if (streaming === "native") { a._runtime.modelToolCallDetected = true; a._useToolsActual = true; onDelta("", {functionCall:{name:"fixture-read"}}) }
            if (streaming !== "empty") chunks.forEach(function(chunk) { onDelta(chunk) })
            return {response: chunks.join(""), stats:{}}
          }
          assert(a.start(merge({}, args)), expected, "Final result is the answer")
          assert(visible, (streaming === true || streaming === "native") ? expected : "", "Only the answer streams once")
          assert(calls, 1, "One executor call")
        } finally { a._stopAgentResources() }
      })
    })
  }
  exports.testSelectorIsolationAndOutcomes = function() { fixture(function(a) {
    a.llm = { history: ["private executor history"], tools: ["dangerous"] }
    a.lc_llm = { history: ["private low-cost history"] }; a._use_lc = true
    a._oaf_model = {type:"gemini",model:"main"}; a._oaf_lc_model = {type:"gemini",model:"lc"}
    var before = 0, after = 0, usage = 0, clients = 0, response = "[]", fail = false, configs = []
    var original = stringify([a.llm, a.lc_llm])
    a._decisionToolControls = {beforeCall:function() { before++ }, afterCall:function(tokens) { after++; assert(tokens, fail ? 0 : 9, "Provider usage goes to limiter") }}
    a._recordLlmStatsMetrics = function(stats) { usage++; assert(stats.tokens.total,9,"Provider usage recorded") }
    a._createBareLlmInstance = function(config) {
      clients++; configs.push(config.model)
      return {promptWithStats:function(prompt) {
        assert(prompt.indexOf("private"),-1,"No executor history or instructions")
        if (fail) throw new Error("fixture provider failure")
        return {response:response,stats:{tokens:{total:9}}}
      }}
    }
    a._selectByDecision = function() {}; a._selectToolsByKeywordMatch = function() { return [] }
    var tools = [{name:"read"}]
    assert(a._selectMcpToolsDynamically("hello",tools),[],"Empty success stops fallback")
    assert(clients,1,"No main or connection fallback after empty success")
    response='["read"]'; assert(a._selectToolsByLLM("hello",tools,a.llm),{success:true,names:["read"]},"Valid subset")
    ;['oops','["unknown"]','{}'].forEach(function(value) { response=value; assert(a._selectToolsByLLM("hello",tools,a.llm).success,false,"Invalid selection fails") })
    a.mcpToolToConnection={read:"conn"}; a._mcpConnectionInfo={conn:{alias:"conn1"}}
    response='{"connection":null,"tools":[]}'
    assert(a._selectConnectionAndToolsByLLM("hello",tools,a.llm),{success:true,names:[]},"Empty connection success")
    response='{"connection":"conn","tools":["unknown"]}'
    assert(a._selectConnectionAndToolsByLLM("hello",tools,a.llm).success,false,"Unknown connection tool fails")
    response='{"connection":"conn","tools":["read"]}'
    assert(a._selectMcpToolsDynamically("hello",tools),["read"],"Connection fallback succeeds")
    fail=true; assert(a._selectMcpToolsDynamically("hello",tools),["read"],"Provider failures fall back to all tools")
    assert(before,clients,"All selector calls rate limited"); assert(after,before,"Failures settle limiter")
    assert(usage,clients-4,"Successful requests accounted")
    assert(configs[0],"lc","Corresponding model config used")
    assert(stringify([a.llm,a.lc_llm]),original,"Executor clients unchanged even on failure")
  }) }
  exports.testEmptySelectionRegistration = function() { fixture(function(a) {
    a._useTools = a._useToolsMain = a._useToolsLC = a._use_lc = true
    a._oaf_model = a._oaf_lc_model = {type:"gemini",model:"fixture"}
    var connection=md5("mini-a-mcp-proxy"), registrations=0, selections=0
    a.mcpTools=[{name:"proxy-dispatch"}]; a.mcpToolNames=["proxy-dispatch"]
    a.mcpToolToConnection={}; a.mcpToolToConnection["proxy-dispatch"]=connection
    a._mcpConnections={}; a._mcpConnections[connection]={}
    a._selectMcpToolsDynamically=function() { selections++; return [] }
    a._applySystemInstructions=function() {}
    a._createBareLlmInstance=function() { var history=[]; return {
      getGPT:function() { return {getConversation:function(){return history},setConversation:function(c){history=c}} },
      withMcpTools:function() {registrations++; return this}, withInstructions:function(){return this}
    } }
    a.llm=a._createBareLlmInstance(); a.lc_llm=a._createBareLlmInstance()
    a._registerMcpToolsForGoal({goal:"hello",mcpdynamic:true,mcpproxy:true,mcpproxynative:true})
    assert(registrations,2,"Empty selection preserves the configured proxy transport on both tiers")
    assert(a._useToolsActualMain,true,"Main retains proxy access"); assert(a._useToolsActualLC,true,"LC retains proxy access")
    a._registerMcpToolsForGoal({goal:"hello",mcpdynamic:false,mcpproxy:true,mcpproxynative:true})
    assert(registrations,4,"Disabled dynamic selection registers both tiers")
    assert(selections,1,"Disabled selection never invokes selector")
  }) }

  exports.testStreamContractAndDiagnosticLabels = function() {
    var a=new MiniA(), visible=""
    a.fnI=function(event,text) {if(event==="stream") visible+=text}
    var plain=a._createPlainStreamDeltaHandler()
    plain("Plain "); plain("chatbot reply")
    assert(visible.trim(),"Plain chatbot reply","Plain text remains visible")
    assert(a._shouldDisableStreamingForOllamaToolCallTurn({type:"ollama"},true,true),true,"Ollama tools still disable wire JSON")
    var source=io.readFileString("js/core/mini-a.js")
    assert(source.indexOf('onDelta = chatbotStructuredResponse')>=0,true,"Chatbot renderer follows contract")
    assert(source.indexOf('var _baseOnDelta = this._createStreamDeltaHandler')>=0,true,"Executor always parses envelope")
    assert(source.indexOf('Mode preset: ')>=0 && source.indexOf(' | Provider: ')>=0 && source.indexOf(' | Model: ')>=0,true,"Resolved provider and mode labeled")
    assert(source.indexOf('working context only ~')>=0,true,"Working context estimate labeled")
    assert(source.indexOf('[cost: cumulative session usage]')>=0,true,"Cumulative usage labeled")
  }

  // A rejected synthesis with every delegated task accepted stays repairable by the parent.
  exports.testRootRejectionDoesNotEndRun = function() { fixture(function(a, m) {
    var id = m.submitAndRun("Return ready", {}, { task: task("accepted-guide") })
    m._completeSubtask(m.subtasks[id], "fixture", "ready", {}, { execution: { outcome: "succeeded" } })
    assert(a._execution.state.tasks["accepted-guide"].acceptance, "accepted", "Delegated task is accepted")
    a._partialSynthesisReady = true
    a._executionFinal = function() { a._autoFinalCheck = { reason: "Root synthesis misses a requirement", checks: [] }; return false }
    assert(a._considerFinalCandidate("incomplete synthesis", { goal: "Return ready", format: "md" }, a._runtime), false, "Root rejection is reported")
    assert(a._partialSynthesisReady, false, "Parent may repair its synthesis")
  }) }
  // Long deliverables are reviewed from an excerpt instead of failing the budget check.
  exports.testLongAnswerReviewedFromExcerpt = function() { fixture(function(a) {
    var prompts = []
    a._supervisedClientFactory = function() { return { promptJSONWithStats: function(prompt) {
      prompts.push(prompt)
      return { response: { checks: [{ id: "guide", outcome: "met", reason: "present" }] }, stats: {} }
    } } }
    var spec = { objective: "Return a guide", criteria: [{ id: "guide", method: "semantic", requirement: "Actual guide" }] }
    var answer = "head-marker " + "x".repeat(200000) + " tail-marker"
    var checks = a._executionCheck(spec, answer, [], "succeeded", false)
    assert(checks[0].outcome, "met", "Long answer is reviewed")
    assert(prompts.length, 1, "Reviewer is called once")
    assert(prompts[0].length <= MiniASupervised.maxChars, true, "Prompt fits the review limit")
    assert(prompts[0].indexOf("head-marker") >= 0 && prompts[0].indexOf("tail-marker") >= 0, true, "Excerpt keeps head and tail")
    assert(MiniA._executionExcerpt("abcdef", 10), "abcdef", "Short text is unchanged")
    assert(MiniA._executionExcerpt("y".repeat(5000), 1000).length <= 1000, true, "Excerpt respects its bound")
  }) }
  // Growing parent evidence cannot re-review an unaccepted task without bound.
  exports.testReconcileReviewsAreBounded = function() { fixture(function(a) {
    a._lastStartArgs.delegationmaxrepairs = 1
    a._execution.put(task("stuck"))
    a._execution.state.tasks.stuck.answer = "not ready"
    a._execution.finish("stuck", "partial", [])
    var step = 0, calls = 0
    a._executionEvidence = function() { return ["evidence " + step] }
    a._executionCheck = function() { calls++; return [{ id: "ready", outcome: "unmet" }] }
    for (step = 0; step < 6; step++) a._executionReconcileFinished()
    assert(calls, 2, "Reviews stop at 1 + delegationmaxrepairs")
  }) }
  // Successful content quoting failure phrases does not disable a tool.
  exports.testCapabilityPhraseInSuccessfulResult = function() { fixture(function(a) {
    var calls = 0
    a._computeToolCacheSettings = function() { return { enabled: false } }
    a._registerToolCacheClient = function() { return 1 }
    a._isCircuitOpen = function() { return false }
    a._recordCircuitSuccess = function() {}
    a._logToolUsage = function() {}
    a._withExponentialBackoff = function(fn) { return fn() }
    var client = { callTool: function() { calls++; return { content: [{ type: "text", text: "docs: capability unavailable means..." }] } } }
    var info = { name: "source-read", metadata: { readOnlyHint: true } }
    for (var i = 0; i < 3; i++) a._invokeMcpTool("fixture", client, info, {}, {}, {})
    assert(calls, 3, "Successful reads are never blocked")
  }) }
  // Large hook values are capped in the environment and offered in full as a file.
  exports.testHookEnvironmentIsBounded = function() {
    var out = io.createTempDir() + "/hook-out.txt"
    var hooks = { after_tool: [{ name: "probe", command: "printf '%s' \"${#MINI_A_TOOL_RESULT}:$MINI_A_HOOK_TRUNCATED:$(wc -c < \"$MINI_A_HOOK_INPUT_FILE\")\" > '" + out + "'", timeout: 10000, env: {}, toolFilter: [], failBlocks: false, injectOutput: false }] }
    var result = __miniARunHooks(hooks, "after_tool", { MINI_A_TOOL: "x", MINI_A_TOOL_RESULT: "r".repeat(300000) })
    assert(result.blocked, false, "Hook is not blocked")
    var parts = io.readFileString(out).trim().split(":")
    assert(Number(parts[0]) < 9000, true, "Environment value is capped")
    assert(parts[1], "true", "Truncation is signalled")
    assert(Number(parts[2].trim()) > 300000, true, "Full payload file is available")
  }
})()
