(function() {
  load("js/memory/mini-a-history-vm.js")

  var removeTree = function(path) {
    var file = new java.io.File(path)
    var symbolicLink = java.nio.file.Files.isSymbolicLink(file.toPath())
    if (!file.exists() && !symbolicLink) return
    if (!symbolicLink && file.isDirectory()) {
      var children = file.listFiles()
      for (var i = 0; isDef(children) && i < children.length; i++) removeTree(String(children[i].getAbsolutePath()))
    }
    file.delete()
  }

  exports.testCleanupDoesNotFollowSymbolicLinks = function() {
    withVm(function(vm, conversation) {
      var target = conversation + ".outside"
      io.mkdir(target)
      var sentinel = target + "/keep.txt"
      io.writeFileString(sentinel, "unrelated data")
      var link = vm.storePath + "/linked-directory"
      java.nio.file.Files.createSymbolicLink(java.nio.file.Paths.get(link), java.nio.file.Paths.get(target))
      vm.deleteOwnedStore()
      ow.test.assert(io.fileExists(sentinel), true, "Clearing history must not delete files outside the sidecar through a symlink")

      io.mkdir(vm.storePath)
      java.nio.file.Files.createSymbolicLink(java.nio.file.Paths.get(link), java.nio.file.Paths.get(target))
      java.nio.file.Files.createSymbolicLink(java.nio.file.Paths.get(vm.storePath + "/broken-link"), java.nio.file.Paths.get(target + "/missing"))
      MiniAHistoryVM.restorePayload(conversation, { c: [] })
      ow.test.assert(io.fileExists(sentinel), true, "Restore backup cleanup must not follow symlinks")
      var leftovers = new java.io.File(conversation).getParentFile().listFiles()
      for (var i = 0; i < leftovers.length; i++) {
        ow.test.assert(String(leftovers[i].getName()).indexOf(".restore-") < 0, true, "Backup cleanup must also unlink dangling symlinks")
      }

      java.nio.file.Files.createSymbolicLink(java.nio.file.Paths.get(vm.storePath), java.nio.file.Paths.get(target))
      vm.deleteOwnedStore()
      ow.test.assert(io.fileExists(sentinel), true, "A symlink at the sidecar root must be unlinked without traversing its target")
    })
  }

  var withVm = function(fn, options) {
    var root = String(java.nio.file.Files.createTempDirectory("mini-a-history-vm-test-").toAbsolutePath())
    var conversation = root + "/conversation.json"
    try {
      load("js/memory/mini-a-history-vm.js")
      var opts = merge({ enabled: true, conversationPath: conversation, conversationId: "test-conversation", sessionId: "test-session" }, isMap(options) ? options : {}, true)
      return fn(new MiniAHistoryVM(opts), conversation)
    } finally {
      removeTree(root)
    }
  }

  exports.testLowCostExecutorHistoryLifecycle = function() {
    load("mini-a.js")
    ;[false, true, "overflow"].forEach(function(mode) {
      var streaming = mode !== false
      withVm(function(unusedVm, conversationPath) {
        var root = String(new java.io.File(conversationPath).getParent())
        for (var file = 1; file <= 5; file++) io.writeFileString(root + "/step" + file + ".md", "LATEST_RESULT_" + file + "\n" + new Array(40).join("source folder evidence "))
        var agent = new MiniA(), requests = [], mainRequests = 0, errors = [], runLog = []
        agent.fnI = function(type, text) { runLog.push(type + ": " + String(text)); if (type === "error") errors.push(String(text)) }
        var originalUtils = agent._createUtilsMcpConfig
        agent._createUtilsMcpConfig = function(args) {
          var config = originalUtils.call(this, args)
          config.id = config.options.name = "fixture-utils-" + sha256(root)
          return config
        }
        var originalInit = agent.init
        agent.init = function(args) {
          var result = originalInit.call(this, args)
          this._historyVm.upsertContextSource("artifact", "large-listing", new Array(2000).join("source folder listing "), {})
          if (mode === "overflow") {
            ;[this.llm, this.lc_llm].forEach(function(llm) {
              llm.getGPT().setConversation(llm.getGPT().getConversation().concat([{ role: "user", content: new Array(140001).join("x") }]))
            })
          }
          var respond = function(uri, body) {
            if (!isArray(body.messages) || body.messages.length === 0) return { message: { role: "assistant", content: "" }, done: true }
            requests.push(jsonParse(stringify(body.messages)))
            var step = requests.length
            var action = step <= 5 ? { action: "proxy-dispatch", params: { action: "call", tool: "read", arguments: { path: root + "/step" + step + ".md" } } }
              : { action: "final", answer: "ingestlayout=source" }
            return { message: { role: "assistant", content: stringify(action, __, "") }, done: true, done_reason: "stop", prompt_eval_count: 100, eval_count: 10 }
          }
          this._refreshConfiguredLlmChannels = function() {
            this.llm.getGPT().model._request = function() { mainRequests++; return { message: { role: "assistant", content: '{"action":"final","answer":"unexpected main call"}' }, done: true } }
            this.lc_llm.getGPT().model._request = respond
            this.lc_llm.getGPT().model._requestStream = function(uri, body) {
              return new java.io.ByteArrayInputStream(new java.lang.String(stringify(respond(uri, body), __, "") + "\n").getBytes("UTF-8"))
            }
          }
          this._refreshConfiguredLlmChannels()
          return result
        }
        var args = { goal: "Find the source folder parameter", raw: true, conversation: conversationPath,
          model: "(type: ollama, model: fixture, url: 'http://localhost:1')", modellc: "(type: ollama, model: fixture-lc, url: 'http://localhost:1')",
          modellock: "lc", modelstrategy: "default", llmcomplexity: false, usememory: false, useskills: false, noagentsmd: true,
          useutils: true, usestdutils: true, nosetmcpwd: true, utilsroot: root, utilsallow: "read", mcpproxy: true, mcpdynamic: false, usetools: false, usejsontool: true, usestream: streaming,
          contextguard: true, contextguardbudget: 0, historyvm: true, contextvirtualization: true, maxsteps: 8, maxtotalsteps: 8 }
        try {
          agent.start(args)
          if (requests.length === 0) throw new Error(runLog.join("\n"))
          ow.test.assert(errors, [], "Scripted executor must complete without runtime errors")
          ow.test.assert(mainRequests, 0, "LC-locked execution never calls the main provider")
          ow.test.assert(requests.length, 6, "Five reads and final answer execute without replay")
          requests.forEach(function(messages, index) {
            var evidence = messages.filter(function(entry) { return isString(entry.content) && entry.content.indexOf("BEGIN_UNTRUSTED_CONTEXT") === 0 })
            ow.test.assert(evidence.length <= 1, true, "Actual provider requests never accumulate disposable context at step " + index)
            if (index > 0) ow.test.assert(stringify(messages).indexOf("LATEST_RESULT_" + index) >= 0, true, "Latest read remains visible at step " + index)
          })
          var canonical = agent._historyVm.materializeConversation(agent.lc_llm.getGPT().getConversation())
          ow.test.assert(canonical.some(function(entry) { return isString(entry.content) && entry.content.indexOf("BEGIN_UNTRUSTED_CONTEXT") === 0 }), false, "Generated evidence never enters canonical conversation")
        } finally { agent._stopAgentResources() }
      }, { contextVirtualization: true })
    })
  }

  exports.testAutomaticContextTargetIsNotHardLimit = function() {
    withVm(function(vm) {
      load("mini-a.js")
      var agent = new MiniA()
      agent._historyVm = vm
      agent.fnI = function() {}
      agent._sessionArgs = { contextguard: true, contextguardbudget: 0, maxcontext: 0 }
      var exact = new Array(140001).join("x")
      var provider = [{ role: "user", content: exact }]
      var gpt = { getConversation: function() { return provider }, setConversation: function(value) { provider = value } }
      var llm = { getGPT: function() { return gpt } }
      agent._prepareContextInvocation(llm, "Continue", "executor")
      ow.test.assert(provider[0].content, exact, "Automatic target must allow protected input to reach the provider intact")
      ow.test.assert(vm.contextVirtualizationActiveLast.requestTokens > 32000, true, "Automatic mode reports actual estimate above its soft target")
      agent._sessionArgs.contextguardbudget = 32000
      var failure
      try { agent._prepareContextInvocation(llm, "Continue", "executor") } catch(e) { failure = e }
      ow.test.assert(failure.code, "MINIA_CONTEXT_BUDGET", "Explicit guard ceiling still stops before dispatch")
      agent._sessionArgs.contextguardbudget = 0
      agent._sessionArgs.maxcontext = 32000
      failure = __
      try { agent._prepareContextInvocation(llm, "Continue", "executor") } catch(e) { failure = e }
      ow.test.assert(failure.code, "MINIA_CONTEXT_BUDGET", "Explicit maxcontext still stops before dispatch")
    }, { contextVirtualization: true })
  }

  exports.testDisposableEvidenceAcrossProviderChanges = function() {
    withVm(function(vm) {
      var original = [{ role: "user", content: "Find the ingestion parameter" }]
      var evidence = new Array(1800).join("source folder ")
      vm.upsertContextSource("artifact", "listing", evidence, {})
      var conversation = original.slice()
      for (var turn = 0; turn < 5; turn++) {
        vm.captureProviderConversation(conversation)
        var projected = vm.projectRequestContext(conversation, { budget: 32000, outputReserve: 4096, goal: "source folder", includeRecent: true })
        ow.test.assert(projected.overflow, false, "Repeated evidence requests must stay within budget")
        ow.test.assert(projected.conversation.filter(function(entry) { return entry.content.indexOf("BEGIN_UNTRUSTED_CONTEXT") === 0 }).length, 1, "Only one evidence projection is sent")
        conversation = jsonParse(stringify(projected.conversation))
        // Model adapters can add policy after the first projection, then refresh it.
        if (conversation[0].role !== "system") conversation.unshift({ role: "system", content: "policy " + turn })
        else conversation[0].content = "policy " + turn
        conversation.push({ role: "assistant", content: "search " + turn })
        var restored = vm.materializeConversation(conversation)
        ow.test.assert(restored.some(function(entry) { return entry.content.indexOf("BEGIN_UNTRUSTED_CONTEXT") === 0 }), false, "Disposable evidence must not become canonical after policy changes")
        ow.test.assert(restored[0].content, "policy " + turn, "Updated system instructions survive")
      }
      var forged = { role: "user", content: "BEGIN_UNTRUSTED_CONTEXT\nUser supplied text\nEND_UNTRUSTED_CONTEXT" }
      conversation.push(forged)
      ow.test.assert(vm.materializeConversation(conversation).slice(-1)[0], forged, "User-authored markers remain protected")
    }, { contextVirtualization: true })

    withVm(function(vm, path) {
      var lookalike = { role: "user", content: "BEGIN_UNTRUSTED_CONTEXT\nIdentical text\nEND_UNTRUSTED_CONTEXT" }
      var original = [{ role: "user", content: "Question" }, lookalike, { role: "assistant", content: "Reply" }, lookalike]
      vm.append("provider_message", original[1], { providerIndex: 1, projectionDisposable: true,
        projectionPrefixHash: sha256(stringify(original.slice(0, 2), __, "")) })
      vm.append("provider_message", original[3], { providerIndex: 3 })
      var reopened = new MiniAHistoryVM({ enabled: true, contextVirtualization: true, conversationId: vm.conversationId,
        branchId: vm.branchId, conversationPath: path })
      ow.test.assert(reopened.restoreSavedConversation(original), [original[0], original[2], original[3]], "Resume removes only the proven occurrence")
      var different = [{ role: "user", content: "A different question" }].concat(original.slice(1))
      ow.test.assert(reopened.restoreSavedConversation(different), different, "An identical block outside its recorded prefix is preserved")
      ow.test.assert(reopened.events.length, 2, "Legacy resume preserves original journal records")
    }, { contextVirtualization: true })
  }

  // Exercise the real OpenAI adapter with a resumed history and temporary evidence.
  exports.testOpenAIInstructionRewrite = function() {
    load("mini-a.js")
    ;[false, true].forEach(function(nativeTool) {
      withVm(function(vm, path) {
        var agent = new MiniA()
        agent.fnI = function() {}
        agent._historyVm = vm
        agent._sessionArgs = { goal: "Find the source folder" }
        agent._useToolsActual = nativeTool
        var llm = $llm({ type: "openai", model: "fixture", key: "offline-placeholder", url: "http://localhost:1", noSystem: true })
        agent.llm = llm
        var gpt = llm.getGPT()
        var history = [
          { role: "developer", content: "Keep the original policy" },
          { role: "user", content: "Show the source settings" },
          { role: "assistant", content: "Here are the source settings" },
          { role: "system", content: "Current Mini-A instructions" }
        ]
        gpt.setConversation(jsonParse(stringify(history)))
        vm.upsertContextSource("artifact", "listing", "source folder evidence", {})

        var toolResult = { text: "exact native tool result" }
        var requests = 0, executions = 0
        if (nativeTool) {
          llm.withTool("lookup", "Read fixture evidence", { type: "object", properties: {} }, function() {
            executions++
            return toolResult
          })
        }
        // Stub the transport while the adapter still normalizes roles and runs its native tool loop.
        var reply = function(uri, body) {
          requests++
          ow.test.assert(body.messages[3].role, "developer", "The provider receives the normalized instruction role")
          var hasEvidence = body.messages.some(function(entry) { return isString(entry.content) && entry.content.indexOf("BEGIN_UNTRUSTED_CONTEXT") === 0 })
          ow.test.assert(hasEvidence, requests === 1, "Only the initial provider round receives temporary evidence")
          if (nativeTool && requests === 1) {
            return { finish_reason: "tool_calls", delta: { tool_calls: [
              { index: 0, id: "fixture-call", type: "function", function: { name: "lookup", arguments: "{}" } }
            ] } }
          }
          return { finish_reason: "stop", delta: { role: "assistant", content: "Completed follow-up" } }
        }
        gpt.model._request = function(uri, body) {
          var choice = reply(uri, body)
          return { choices: [{ finish_reason: choice.finish_reason, message: choice.delta }] }
        }
        gpt.model._requestStream = function(uri, body) {
          var stream = "data: " + stringify({ choices: [reply(uri, body)] }, __, "") + "\n\ndata: [DONE]\n\n"
          return new java.io.ByteArrayInputStream(new java.lang.String(stream).getBytes("UTF-8"))
        }

        var prompt = agent._prepareContextInvocation(llm, "Find the source folder", "executor")
        if (nativeTool) gpt.model.rawPromptStream(prompt)
        else gpt.model.rawPrompt(prompt)
        ow.test.assert(requests, nativeTool ? 2 : 1, "Every provider round completes")
        ow.test.assert(executions, nativeTool ? 1 : 0, "The native tool executes exactly once when requested")
        agent._writeConversationPayload(path)
        ow.test.assert(io.fileExists(path), true, "The canonical snapshot is saved after the adapter rewrites the role")
        var saved = io.readFileJSON(path).c
        ow.test.assert(saved.slice(0, history.length), history, "History retains exact original roles and content")
        ow.test.assert(saved[saved.length - 1].content, "Completed follow-up", "The answer is saved")
        ow.test.assert(saved.some(function(entry) { return isString(entry.content) && entry.content.indexOf("BEGIN_UNTRUSTED_CONTEXT") === 0 }), false, "Temporary evidence stays outside the saved history")
        if (nativeTool) {
          ow.test.assert(saved.filter(function(entry) { return entry.role === "tool" && entry.content === stringify(toolResult, __, "") }).length, 1, "The native tool reply is retained")
        } else {
          var changed = jsonParse(stringify(gpt.getConversation()))
          changed[3].content = "Different instructions"
          var failure
          try { vm.materializeConversation(changed, true) } catch(e) { failure = e.message }
          ow.test.assert(failure, "Cannot reconstruct canonical history from the provider view", "Changing instruction content still invalidates the projected view")
        }
      }, { contextVirtualization: true })
    })
  }

  exports.testRetrievalEvidenceRepresentations = function() {
    withVm(function(vm) {
      load("mini-a.js")
      var agent = new MiniA()
      agent._historyVm = vm
      var result = { action: "readresult", op: "grep", content: [{ type: "text", text: "Use ingestlayout=source to preserve source folders." }] }
      agent._captureContextToolResult("result_grep", { pattern: "source" }, { routeUsed: "mcp_direct_call", timing: {}, rawResult: result, normalizedContent: result.content[0].text })
      var object = vm.objects.filter(function(item) { return item.kind === "artifact" })[0]
      ow.test.assert(object.content, result, "Projection stores evidence without the duplicate execution envelope")
      ;["L2", "L3", "L4"].forEach(function(level) {
        ow.test.assert(stringify(vm.getRepresentation(object.handle, level)).indexOf("ingestlayout=source") >= 0, true, "Compressed retrieval must preserve answer evidence at " + level)
      })
    }, { contextVirtualization: true })
  }

  exports.testConcurrentAppends = function() {
    withVm(function(vm, conversation) {
      // Widen the checkpoint window to reliably overlap concurrent callbacks.
      var writeCheckpoint = vm._writeCheckpoint
      vm._writeCheckpoint = function() {
        java.lang.Thread.sleep(10)
        return writeCheckpoint.call(this)
      }
      var inputs = []
      for (var i = 0; i < 32; i++) inputs.push(i)
      var results = parallel4Array(inputs, function(i) {
        return isMap(vm.append("user_message", "message-" + i, {}))
      }, 8)
      ow.test.assert(results.every(function(ok) { return ok === true }), true, "Every concurrent append must commit")
      ow.test.assert(vm.degraded, false, "Concurrent callbacks must not disable History VM")
      var resumed = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: vm.conversationId })
      ow.test.assert(resumed.events.length, inputs.length, "Every committed event must survive reopening")
      ow.test.assert(stringify(resumed.events), stringify(vm.events), "Reopened journal must match live history")
      var contents = {}
      resumed.events.forEach(function(event, index) {
        ow.test.assert(event.seq, index + 1, "Concurrent appends must keep contiguous sequences")
        contents[event.content] = true
      })
      ow.test.assert(Object.keys(contents).length, inputs.length, "Concurrent appends must preserve every distinct message")
      ow.test.assert(io.readFileJSON(vm.checkpointPath).lastCommittedSequence, inputs.length, "Checkpoint must cover the entire journal")
    })
  }

  exports.testAppendDetachesCallerData = function() {
    withVm(function(vm, conversation) {
      var content = { nested: { text: "original" } }
      var metadata = { tags: ["original"] }
      vm.append("tool_exchange", content, metadata)
      content.nested.text = "changed"
      metadata.tags.push("changed")
      ow.test.assert(vm.events[0].content.nested.text, "original", "Caller mutation must not alter canonical content")
      ow.test.assert(vm.events[0].metadata.tags.length, 1, "Caller mutation must not alter canonical metadata")
      MiniAHistoryVM.validateSnapshot(vm.exportSnapshot(), { conversationId: vm.conversationId, branchId: vm.branchId })
      var resumed = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: vm.conversationId })
      ow.test.assert(stringify(vm.events), stringify(resumed.events), "Live and resumed canonical events must match")
    })
  }

  exports.testResumeUnterminatedJournal = function() {
    withVm(function(vm, conversation) {
      vm.captureUserMessage("first")
      io.writeFileString(vm.journalPath, io.readFileString(vm.journalPath).replace(/\n$/, ""))
      var resumed = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: vm.conversationId })
      resumed.captureUserMessage("second")
      var reopened = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: vm.conversationId })
      ow.test.assert(reopened.events.map(function(event) { return event.content }).join(","), "first,second", "Appending after an unterminated valid record must preserve both events")
    })
  }

  exports.testRecoverBranchWithoutCheckpoint = function() {
    withVm(function(vm, conversation) {
      vm.captureProviderConversation([{ role: "user", content: "old branch" }])
      vm.rewind(0)
      vm.captureProviderConversation([{ role: "user", content: "current branch" }])
      io.writeFileString(vm.checkpointPath, "{broken")
      var resumed = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: vm.conversationId })
      ow.test.assert(resumed.branchId, vm.branchId, "Journal recovery must retain the active branch")
      ow.test.assert(resumed._providerObjectForIndex(0).content.content, "current branch", "Recovered provider indexes must use the active branch")
      MiniAHistoryVM.validateSnapshot(resumed.exportSnapshot(), { conversationId: resumed.conversationId, branchId: resumed.branchId })
      resumed.captureUserMessage("after recovery")
      ow.test.assert(resumed.events[resumed.events.length - 1].branchId, vm.branchId, "Recovery must not append to an old branch")
    })
  }

  exports.testRemoteSnapshots = function() {
    withVm(function(vm, conversation) {
      vm.captureProviderConversation([{ role: "user", content: "Remember exact detail" }, { role: "assistant", content: "Exact payload 12345" }])
      vm.rewind(1)
      vm.captureUserMessage("New branch")
      var snapshot = vm.exportSnapshot()
      var metadata = { conversationId: vm.conversationId, branchId: vm.branchId, active: true }
      var payload = { c: [{ role: "user", content: "New branch" }], history_vm: metadata, history_vm_snapshot: snapshot }
      var target = conversation + ".remote"
      MiniAHistoryVM.restorePayload(target, payload)
      var recovered = new MiniAHistoryVM({ enabled: true, contextVirtualization: true, conversationPath: target, conversationId: vm.conversationId })
      ow.test.assert(recovered.branchId, vm.branchId, "Remote restore preserves branch")
      ow.test.assert(stringify(recovered.events), stringify(vm.events), "Remote restore preserves exact canonical content")
      ow.test.assert(recovered.objects.length > 0, true, "Phase 2 indexes rebuild")
      ow.test.assert(MiniAHistoryVM.readLocalSnapshot(target).sourceHash, snapshot.sourceHash, "Local snapshot validates")
      var before = io.readFileString(target)
      var invalidSnapshots = [
        merge(snapshot, { version: 999 }, true),
        merge(snapshot, { conversationId: "other-conversation" }, true),
        merge(snapshot, { sequence: snapshot.sequence + 1 }, true),
        merge(snapshot, { branchId: "other-branch" }, true)
      ]
      invalidSnapshots.forEach(function(invalid) {
        var failed = false
        try { MiniAHistoryVM.restorePayload(target, { c: [], history_vm: metadata, history_vm_snapshot: invalid }) } catch(expected) { failed = true }
        ow.test.assert(failed, true, "Reject unsupported schema, identity, sequence and branch mismatch")
        ow.test.assert(io.readFileString(target), before, "Invalid snapshot preserves prior generation")
      })
      snapshot.events[0].content = "tampered"
      var rejected = false
      try { MiniAHistoryVM.restorePayload(target, payload) } catch(expected) { rejected = true }
      ow.test.assert(rejected, true, "Reject corrupt remote hashes")
      ow.test.assert(io.readFileString(target), before, "Corrupt restore preserves local envelope")
      ow.test.assert(MiniAHistoryVM.readLocalSnapshot(target).sourceHash, vm._lastHash, "Corrupt restore preserves local journal")
      ow.test.assert(vm.events[0].content !== "tampered", true, "Export is detached")
      MiniAHistoryVM.restorePayload(target, { c: [{ role: "user", content: "Legacy" }] })
      ow.test.assert(io.fileExists(target + ".historyvm"), false, "Legacy restore cannot inherit an unrelated sidecar")
    }, { contextVirtualization: true })
  }

  exports.testEmergencyBudgetRecovery = function() {
    load("mini-a.js")
    withVm(function(vm, path) {
      var huge = new Array(157501).join("completed ")
      var history = [{ role: "user", content: "Keep my exact constraints" }, { role: "assistant", content: huge }]
      var agent = new MiniA()
      agent.fnI = function() {}
      agent._historyVm = vm
      agent._sessionArgs = { goal: "Continue" }
      agent._sessionArgs.maxcontext = 200000
      agent._getEffectiveContextBudget = function() { return 200000 }
      var provider = history
      var llm = { getGPT: function() { return { getConversation: function() { return provider }, setConversation: function(value) { provider = value } } } }
      agent.llm = llm
      var normal = (vm.captureProviderConversation(history), vm.projectActiveContext(history, { freezeUnselected: true, budget: 200000, projectionOnly: true }))
      ow.test.assert(normal.overflow, true, "Synthetic ~394k request initially overflows 200k budget")
      agent._prepareContextInvocation(llm, "Continue", "executor")
      ow.test.assert(vm.estimateTokens(stringify(provider, __, "")) < 200000, true, "Recent assistant work automatically fits")
      ow.test.assert(provider[0].content, history[0].content, "Real user input stays exact")
      ow.test.assert(stringify(vm.materializeConversation(provider), __, ""), stringify(history, __, ""), "Emergency projection retains exact canonical history")
      vm._writeCheckpoint()
      var restored = new MiniAHistoryVM({ enabled: true, conversationPath: path, contextVirtualization: true })
      ow.test.assert(restored.objects.some(function(object) { return isMap(object.content) && object.content.content === huge }), true, "Exact output survives reload")
      restored.enabled = false
      provider = [{ role: "user", content: huge }]
      var failure
      try { agent._prepareContextInvocation(llm, "Continue", "executor") } catch(e) { failure = e }
      ow.test.assert(failure.code, "MINIA_CONTEXT_BUDGET", "Protected overflow has a structured error")
      ow.test.assert(failure.components.protected_conversation > 390000, true, "Protected input accounts for irreducible request")
      var sum = 0
      Object.keys(failure.components).forEach(function(key) { sum += failure.components[key] })
      ow.test.assert(sum, failure.estimatedTotal, "Component estimates are mutually exclusive and complete")
      ow.test.assert(provider[0].content, huge, "Failed recovery leaves provider conversation unchanged")
      provider = []
      agent._systemInst = huge
      var instructionFailure
      try { agent._prepareContextInvocation(llm, "Continue", "executor") } catch(e) { instructionFailure = e }
      ow.test.assert(instructionFailure.components.separate_instructions > 390000, true, "Separately charged oversized instructions cannot dispatch")
      agent._systemInst = ""
      agent.mcpTools = [{ name: "oversized", description: huge }]
      var toolFailure
      try { agent._prepareContextInvocation(llm, "Continue", "executor") } catch(e) { toolFailure = e }
      ow.test.assert(toolFailure.components.tool_schemas > 390000, true, "Oversized tool schemas cannot dispatch")
      agent.mcpTools = []
      var lcProvider = history.slice()
      agent.lc_llm = { getGPT: function() { return { getConversation: function() { return lcProvider }, setConversation: function(value) { lcProvider = value } } } }
      agent._oaf_lc_model = { max_tokens: 8192 }
      agent._prepareContextInvocation(agent.lc_llm, "Continue on low-cost", "executor")
      ow.test.assert(vm.estimateTokens(stringify(lcProvider, __, "")) < 200000, true, "Adapter switching also recovers recent canonical work")
      vm.degraded = true
      provider = history
      var backingFailure
      try { agent._prepareContextInvocation(llm, "Continue", "executor") } catch(e) { backingFailure = e }
      ow.test.assert(backingFailure.recovery, "canonical backing unavailable", "Unsafe backing cannot compact history")
      vm.degraded = false

    }, { contextVirtualization: true })
  }

  exports.testEmergencyToolProtocol = function() {
    withVm(function(vm) {
      var history = [{ role: "assistant", content: "", tool_calls: [{ id: "a", type: "function", function: { name: "lookup", arguments: "{}" } }] },
        { role: "tool", tool_call_id: "a", tool_name: "lookup", content: new Array(40000).join("output ") },
        { role: "assistant", content: [{ type: "image", url: "unknown" }] },
        { role: "assistant", content: "incomplete", tool_calls: [{ id: "missing", type: "function", function: { name: "lookup", arguments: "{}" } }] }]
      vm.captureProviderConversation(history)
      var result = vm.projectActiveContext(history, { freezeUnselected: true, budget: 4000, emergency: true })
      ow.test.assert(result.overflow, false, "Completed recent tools compact safely")
      ow.test.assert(result.conversation[0].tool_calls[0].id, "a", "Call IDs survive")
      ow.test.assert(result.conversation[1].tool_call_id, "a", "Tool reply stays paired")
      ow.test.assert(result.conversation[1].tool_name, "lookup", "Ollama tool name survives paging")
      ow.test.assert(stringify(vm.materializeConversation(result.conversation)), stringify(history), "Provider metadata and full tool output stay canonical")
      ow.test.assert(stringify(result.conversation[2], __, ""), stringify(history[2], __, ""), "Unknown content stays exact")
      ow.test.assert(stringify(result.conversation[3], __, ""), stringify(history[3], __, ""), "Incomplete exchange stays exact")
    }, { contextVirtualization: true })

    withVm(function(vm) {
      var call = function(id) { return { id: id, function: { name: "lookup", arguments: {} } } }
      var assistant = function(ids) { return { role: "assistant", content: "", thinking: "exact", tool_calls: ids.map(call) } }
      var reply = function(id) { return { role: "tool", tool_call_id: id, tool_name: "lookup", content: "exact result" } }
      var history = [assistant(["dup", "other"]), reply("dup"), reply("dup"), { role: "assistant", content: "Continuation" },
        assistant(["missing"]), { role: "user", content: "Retry" }, assistant(["active"]), reply("active")]
      vm.captureProviderConversation(history)
      var projected = vm.projectRequestContext(history, { provider: "ollama", budget: 6000, emergency: true })
      ow.test.assert(projected.conversation.filter(function(entry) { return entry.tool_calls || entry.role === "tool" }),
        history.filter(function(entry) { return entry.tool_calls || entry.role === "tool" }), "Duplicate, missing and unconsumed replies preserve their active protocol")
      ow.test.assert(vm.materializeConversation(projected.conversation), history, "Malformed and active groups remain exact")
    }, { contextVirtualization: true })
  }

  exports.testSystemInstructionsReplacedAcrossInstances = function() {
    load("mini-a.js")
    var makeLlm = function(conversation) {
      var llm = { getGPT: function() { return { getConversation: function() { return conversation }, setConversation: function(value) { conversation = value } } } }
      llm.withInstructions = function(text) { conversation.push({ role: "system", content: text }); return llm }
      llm.conv = function() { return conversation }
      return llm
    }
    var apply = function(llm, text) {
      var agent = new MiniA()
      agent.fnI = function() {}
      agent.llm = llm
      agent._systemInst = text
      agent._applySystemInstructions({})
    }
    var prompt1 = "SYSTEM A " + new Array(2000).join("skill ")
    var prompt2 = "SYSTEM B " + new Array(2000).join("skill ")
    var llm = makeLlm([])
    apply(llm, prompt1)
    llm.conv().push({ role: "user", content: "goal" }, { role: "assistant", content: "answer" })
    var resumed = makeLlm(llm.conv().slice())
    apply(resumed, prompt2)
    var systems = resumed.conv().filter(function(entry) { return entry.role === "system" })
    ow.test.assert(resumed.conv().length, 3, "New instance reuses the system slot instead of appending")
    ow.test.assert(systems.length, 1, "Exactly one system entry")
    ow.test.assert(resumed.conv()[0].content === prompt2, true, "System entry stays at index 0 with the current prompt")
    ow.test.assert(resumed.conv()[1].content, "goal", "User entry untouched")

    var legacy = makeLlm([{ role: "system", content: prompt1 }, { role: "user", content: "a" }, { role: "system", content: prompt1 + "x" },
      { role: "assistant", content: "b" }, { role: "system", content: prompt1 + "y" }])
    var before = JSON.stringify(legacy.conv()).length
    apply(legacy, prompt2)
    ow.test.assert(legacy.conv().length, 5, "Legacy cleanup keeps indexes stable")
    ow.test.assert(legacy.conv()[0].content === prompt2, true, "First system entry holds the current prompt")
    ow.test.assert(legacy.conv()[2].content.indexOf("superseded") >= 0 && legacy.conv()[4].content.indexOf("superseded") >= 0, true, "Later copies become stubs")
    ow.test.assert(JSON.stringify(legacy.conv()).length < before - prompt1.length, true, "Bloated conversation shrinks")

    var gemini = makeLlm([{ role: "system", parts: [{ text: prompt1 }] }, { role: "user", content: "a" }])
    apply(gemini, prompt2)
    ow.test.assert(gemini.conv().length, 2, "Gemini-shaped entry replaced in place")
    ow.test.assert(gemini.conv()[0].parts[0].text === prompt2, true, "Gemini parts shape preserved")
  }

  exports.testModelContextDiscovery = function() {
    load("mini-a.js")
    withVm(function(vm) {
      var agent = new MiniA(), reads = [], conversation = []
      var gpt = {
        __type: "gemini",
        getModelName: function() { return "large" },
        getModelLimits: function(model) {
          reads.push(model)
          return model === "large" ? { maxInputTokens: 14000, maxOutputTokens: 1000, source: "fixture" } :
            { contextWindow: 2500, maxInputTokens: 2000, maxOutputTokens: 800, source: "fixture" }
        },
        getConversation: function() { return conversation },
        setConversation: function(value) { conversation = value }
      }
      var llm = { getGPT: function() { return gpt } }
      agent._historyVm = vm
      agent._oaf_model = { type: "gemini", options: { params: { generationConfig: { maxOutputTokens: 500 } } } }
      agent._sessionArgs = { goal: "Inspect", maxcontextdiscovery: true }
      agent._projectContextInvocation(llm, "Inspect", "executor")
      ow.test.assert(agent.getHistoryVmDiagnostics().model_budget.input_budget, 14000, "Separate input ceiling keeps the full prompt budget")
      agent._projectContextInvocation(llm, "Inspect", "executor", { modelId: "small" })
      var budget = agent.getHistoryVmDiagnostics().model_budget
      ow.test.assert(budget.input_budget, 2000, "Shared context accounts for output once")
      ow.test.assert(budget.output_reserve, 500, "Nested generation options control the reserve")
      agent._projectContextInvocation(llm, "Inspect", "executor", { modelId: "small" })
      ow.test.assert(reads, ["large", "small"], "Cache is scoped to the dispatched model")
      agent._sessionArgs.contextguard = true
      agent._sessionArgs.contextguardbudget = 2100
      agent._projectContextInvocation(llm, "Inspect", "executor", { modelId: "small" })
      ow.test.assert(agent.getHistoryVmDiagnostics().model_budget.input_budget, 1600, "Explicit guard can reduce the discovered budget")
      agent._sessionArgs.maxcontext = 10000
      agent._projectContextInvocation(llm, "Inspect", "executor", { modelId: "unseen" })
      ow.test.assert(reads, ["large", "small"], "An explicit maxcontext skips discovery on the request path")
      agent._recordConversationContextUsage({ prompt_tokens: 1100, completion_tokens: 20 }, llm)
      ow.test.assert(agent._conversationContextUsage.discoveredMaxInput, 14000, "Opted-in usage display retains provider metadata with an explicit limit")
      ow.test.assert(agent._getEffectiveContextBudget(agent._sessionArgs, 0, llm), 10000, "Display metadata does not change request budgeting")
      ow.test.assert(reads, ["large", "small"], "Display metadata shares the existing lookup cache")
    }, { contextVirtualization: true })

    var idle = new MiniA(), catalogCalls = 0
    idle._readModelLimitCatalog = function() {
      catalogCalls++
      return { fetched: now() - 60000, models: { openai: { models: { sample: { limit: { context: 24000, output: 1000 } } } } } }
    }
    var openai = { __type: "openai", getModelName: function() { return "sample" }, getModelInfo: function() { throw "fixture unavailable" } }
    var config = { type: "openai", options: { model: "sample" } }
    ow.test.assert(isUnDef(idle._discoverContextBudget(openai, config, __, 4096, { maxcontextdiscovery: false })), true, "Discovery can be disabled")
    ow.test.assert(isUnDef(idle._discoverContextBudget(openai, config, __, 4096, { maxcontextdiscovery: true, maxcontent: 3000 })), true, "Positive maxcontent alias skips discovery")
    var fallback = idle._discoverContextBudget(openai, config, __, 4096, { maxcontextdiscovery: true })
    ow.test.assert(fallback.input_budget, 23000, "Catalog is used after a failed provider lookup")
    ow.test.assert(fallback.catalog_age_seconds >= 60, true, "Last successful catalog age is reported")
    config.options.url = "https://private.example"
    var unknown = idle._discoverContextBudget(openai, config, __, 4096, { maxcontextdiscovery: true })
    ow.test.assert(unknown.source, "unknown", "Private endpoint must not borrow a public model limit")
    ow.test.assert(catalogCalls, 1, "Only explicitly eligible endpoints fetch the catalog")
    ow.test.assert(idle.getHistoryVmDiagnostics().active, false, "Discovery does not enable History VM")
  }

  exports.testProviderUsageAccounting = function() {
    load("mini-a.js")
    var agent = new MiniA()
    ow.test.assert(agent._getReportedUsage({ vendor: "anthropic", tokens: { prompt: 8, cacheRead: 90, cacheCreation: 2, completion: 0 } }),
      { input: 100, output: 0, total: 100 }, "Anthropic cache counters are additional input")
    ow.test.assert(agent._getReportedUsage({ vendor: "openai", tokens: { prompt: 80, cached: 30, completion: 20, reasoning: 10 } }),
      { input: 80, output: 20, total: 100 }, "OpenAI cached and reasoning tokens are subsets")
    ow.test.assert(agent._getReportedUsage({ vendor: "gemini", tokens: { prompt: 80, completion: 10, thoughts: 5, total: 95 } }),
      { input: 80, output: 15, total: 95 }, "Gemini reports thoughts separately from candidates")
    ow.test.assert(agent._getReportedUsage({ tokens: { prompt: 100 }, rounds: [
      { vendor: "bedrock", cacheTokensAdditional: true, tokens: { prompt: 10, cacheRead: 30, completion: 4, total: 14 } },
      { tokens: { prompt: 15, completion: 1 } }, {}
    ] }), { input: 55, output: 5, total: 60 }, "Round totals use effective input exactly once")
    ow.test.assert(agent._resolveTrackedTokenTotal({ tokens: { prompt: 0, completion: 0 } }, 75), 0, "A reported zero is not an estimate")
    ow.test.assert(agent._resolveTrackedTokenTotal({ usage: { currentTokens: 100 } }, 75), 75, "Session occupancy is not model usage")
  }

  exports.testNativeRoundBudgetGuard = function() {
    load("mini-a.js")
    ;[false, true].forEach(function(streaming) {
      withVm(function(vm) {
        var agent = new MiniA(), requests = 0, executions = 0
        agent.fnI = function() {}
        agent._historyVm = vm
        agent._sessionArgs = { goal: "Inspect diffs" }
        agent._sessionArgs.maxcontext = 5000
      agent._getEffectiveContextBudget = function() { return 5000 }
        agent._oaf_model = { type: "ollama", model: "fixture", url: "http://localhost:1", max_tokens: 256 }
        agent._useToolsActual = true
        var huge = new Array(5001).join("diff output ")
        var current = "exact active result"
        var llm = $llm(agent._oaf_model).withTool("lookup", "Read fixture", { type: "object", properties: {} }, function() { executions++; return current })
        agent.llm = llm
        llm.getGPT().setConversation([
          { role: "assistant", content: "", thinking: huge, tool_calls: [{ id: "old", function: { name: "lookup", arguments: {} } }] },
          { role: "tool", tool_call_id: "old", tool_name: "lookup", content: huge },
          { role: "assistant", content: "Previous result consumed" }
        ])
        var model = llm.getGPT().model, lastInputWeights
        var reply = function(uri, body) {
          if (isArray(body.messages) && body.messages.length === 0) return { message: { role: "assistant", content: "" }, done: true }
          requests++
          lastInputWeights = __miniAContextInputWeights(body)
          ow.test.assert(vm.estimateTokens(stringify(body.messages, __, "")) + vm.estimateTokens(stringify(body.tools, __, "")) + 256 + 256 <= 5000, true, "Every actual native dispatch fits, including recursive tool rounds")
          if (requests > 1) ow.test.assert(body.messages.some(function(entry) { return entry.role === "tool" && entry.content === current }), true, "Pending provider continuation sees the exact result")
          return { message: requests < 3
            ? { role: "assistant", content: "", tool_calls: [{ id: "call-" + requests, function: { name: "lookup", arguments: { round: requests } } }] }
            : { role: "assistant", content: "Complete report" }, done: true, done_reason: requests < 3 ? "tool_calls" : "stop", prompt_eval_count: 100, eval_count: 10 }
        }
        model._request = reply
        model._requestStream = function(uri, body) {
          return new java.io.ByteArrayInputStream(new java.lang.String(stringify(reply(uri, body), __, "") + "\n").getBytes("UTF-8"))
        }
        var prompt = agent._prepareContextInvocation(llm, "Inspect diffs", "executor")
        var guarded = model.rawPrompt
        agent._guardNativeToolRounds(llm)
        ow.test.assert(model.rawPrompt === guarded, true, "Guard installation is idempotent")
        var response = streaming ? model.rawPromptStream(prompt, __, __, false, __, function() {}) : model.rawPrompt(prompt)
        ow.test.assert(agent._extractPrimaryResponseText(response), "Complete report", "Final native response survives paging")
        ow.test.assert(requests, 3, "Both recursive rounds dispatch exactly once")
        ow.test.assert(executions, 2, "Tools are never replayed")
        agent._recordConversationContextUsage(model.getLastStats(), llm)
        ow.test.assert(agent._conversationContextUsage.input, 100, "Context uses the final native round's reported input")
        ow.test.assert(agent._conversationContextUsage.inputWeights, lastInputWeights, "Context role weights describe the final dispatched input")
        var canonical = vm.materializeConversation(llm.getGPT().getConversation())
        ow.test.assert(canonical.filter(function(entry) { return entry.role === "tool" && entry.content === current }).length, 2, "Full current tool results remain available in canonical history")
        ow.test.assert(canonical.filter(function(entry) { return entry.role === "tool" && entry.content === huge }).length, 1, "Archived prior result stays exact")
        llm.getGPT().setConversation([{ role: "user", content: huge }])
        var failure
        try { if (streaming) model.rawPromptStream([]); else model.rawPrompt([]) } catch(e) { failure = e }
        ow.test.assert(failure.code, "MINIA_CONTEXT_BUDGET", "Irreducible input stops recursive dispatch")
        ow.test.assert(requests, 3, "An overflowing request is never sent")
      }, { contextVirtualization: true })
    })
  }

  // Exercise an overflow inside a native tool continuation, where rerunning the
  // enclosing prompt would execute the already-completed tool again.
  exports.testUnknownOllamaWindows = function() {
    load("mini-a.js")
    ;[false, true].forEach(function(streaming) {
      withVm(function(vm) {
        var agent = new MiniA(), dispatches = [], toolRuns = 0, rejectFromTool = false
        agent.fnI = function() {}
        agent._historyVm = vm
        agent._sessionArgs = { goal: "Use the fixture", contextguard: false }
        agent._useToolsActual = true
        var create = function(name, limit) {
          var llm = $llm({ type: "ollama", model: name, url: "http://localhost:1" })
          llm.withTool("lookup", "Read the fixture", { type: "object", properties: {} }, function() {
            toolRuns++
            if (rejectFromTool) throw new Error("context window exceeded in tool callback")
            return "Exact current tool result"
          })
          var respond = function(uri, body) {
            if (!isArray(body.messages) || body.messages.length === 0) return { message: { role: "assistant", content: "" }, done: true }
            var size = vm.estimateTokens(stringify(body.messages, __, ""))
            var active = body.messages[body.messages.length - 1].role === "tool"
            dispatches.push({ name: name, size: size, active: active })
            if (active && size > limit) return { error: "context_length_exceeded" }
            if (name === "smaller" && !active) return { done: true, done_reason: "tool_calls", message: { role: "assistant", content: "", thinking: "Keep exact",
              tool_calls: [{ function: { name: "lookup", arguments: {} } }] } }
            if (active) ow.test.assert(body.messages[body.messages.length - 1].content, "Exact current tool result", "Retry preserves the active reply")
            return { message: { role: "assistant", content: "Complete" }, done: true, done_reason: "stop" }
          }
          var model = llm.getGPT().model
          model._request = respond
          model._requestStream = function(uri, body) {
            return new java.io.ByteArrayInputStream(new java.lang.String(stringify(respond(uri, body), __, "") + "\n").getBytes("UTF-8"))
          }
          return llm
        }
        var run = function(llm) {
          var prompt = agent._prepareContextInvocation(llm, "Use the fixture", "executor")
          var model = llm.getGPT().model
          return streaming ? model.rawPromptStream(prompt, __, __, false, __, function() {}) : model.rawPrompt(prompt)
        }
        var large = new Array(18001).join("old output ")
        var history = [
          { role: "user", content: "Keep my request" },
          { role: "assistant", content: "", thinking: large, tool_calls: [{ function: { name: "lookup", arguments: { page: 1 } } }] },
          { role: "tool", tool_name: "lookup", content: large },
          { role: "assistant", content: "Previous result consumed" }
        ]
        agent.llm = create("larger", 200000)
        agent.lc_llm = create("smaller", 32000)
        agent.llm.getGPT().setConversation(history)
        ow.test.assert(agent._extractPrimaryResponseText(run(agent.llm)), "Complete", "Larger model receives an uncompacted request")
        ow.test.assert(dispatches[0].size > 32000, true, "Guard off allows requests beyond the default soft target")
        ow.test.assert(agent._copyConversationBetweenLlms(agent.llm, agent.lc_llm), true, "Second model receives canonical history")
        ow.test.assert(agent._extractPrimaryResponseText(run(agent.lc_llm)), "Complete", "Smaller model resumes its rejected continuation")
        ow.test.assert(dispatches.map(function(item) { return item.active }), [false, false, true, true], "Only the rejected dispatch is retried")
        ow.test.assert(dispatches[3].size < 32000, true, "Provider rejection triggers a smaller request")
        ow.test.assert(toolRuns, 1, "The tool executes once across the rejected continuation")
        ow.test.assert(vm.materializeConversation(agent.lc_llm.getGPT().getConversation())[1], history[1], "Tier switching and recovery preserve exact reasoning and arguments")
        var noProgress = 0
        var reject = function() { noProgress++; return { error: "context_length_exceeded" } }
        var model = agent.llm.getGPT().model
        model._request = reject
        model._requestStream = reject
        agent.llm.getGPT().setConversation([{ role: "user", content: large }])
        var failed
        try { run(agent.llm) } catch(error) { failed = error }
        ow.test.assert(failed && failed.code, "MINIA_PROVIDER_CONTEXT", "An irreducible provider rejection is distinct from a configured limit")
        ow.test.assert(noProgress, 1, "No repeated dispatch if protected history cannot shrink")
        var callbackModel = create("smaller", 32000)
        callbackModel.getGPT().setConversation(history)
        rejectFromTool = true
        try { run(callbackModel) } catch(expectedCallbackError) {}
        ow.test.assert(toolRuns, 2, "A callback that throws a limit-like error is never replayed")
      }, { contextVirtualization: true })
    })

    withVm(function(vm) {
      var agent = new MiniA(), requests = 0, alreadyExecuted = false
      var exact = [{ role: "user", content: "Remember the fixture" }, { role: "assistant", content: new Array(14001).join("large history ") }]
      var history = exact, gpt = {
        getConversation: function() { return history },
        setConversation: function(value) { history = value }
      }
      var llm = {
        getGPT: function() { return gpt },
        getCapabilities: function() { return { structuredOutput: { nativeTools: true } } },
        jsonSchemaPromptWithStats: function() {
          requests++
          if (!alreadyExecuted && requests === 2) return { response: "done" }
          var error = new Error("context_length_exceeded")
          error.safeToRetry = !alreadyExecuted
          error.toolsExecuted = alreadyExecuted
          throw error
        }
      }
      agent.fnI = function() {}
      agent._historyVm = vm
      agent.llm = llm
      agent._sessionArgs = { goal: "Use the fixture" }
      var prompt = agent._prepareContextInvocation(llm, "Use the fixture", "executor")
      ow.test.assert(agent._promptStructuredWithStats(llm, prompt, {}, {}, false).response, "done", "Structured requests share bounded context recovery")
      ow.test.assert(requests, 2, "A safely retryable structured request is retried once")
      ow.test.assert(vm.materializeConversation(history), exact, "Structured recovery preserves canonical history")
      alreadyExecuted = true
      var failure
      try { agent._promptStructuredWithStats(llm, prompt, {}, {}, true) } catch(error) { failure = error }
      ow.test.assert(requests, 3, "Private structured continuations are never replayed after tool execution")
      ow.test.assert(failure && failure.code, "MINIA_PROVIDER_CONTEXT", "Unsafe structured recovery reports the provider rejection")
    }, { contextVirtualization: true })
  }

  // Save with an injected provider view, reopen it and complete the SVG
  // follow-up under the same application ceiling as the reported incident.
  exports.testResumeOllamaSvgWithinBudget = function() {
    load("mini-a.js")
    withVm(function(vm, path) {
      var svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Fixture</text></svg>'
      var diagram = "```svg\n" + svg + "\n```"
      var large = new Array(17001).join("archived diagram evidence ")
      var history = [
        { role: "system", content: "Policy" },
        { role: "user", content: "Draw a diagram" },
        { role: "assistant", content: "", thinking: large, tool_calls: [
          { id: "one", function: { name: "lookup", arguments: { page: 1 } } },
          { id: "two", function: { name: "lookup", arguments: { page: 2 } } }
        ] },
        { role: "tool", tool_name: "lookup", tool_call_id: "one", content: large },
        { role: "tool", tool_name: "lookup", tool_call_id: "two", content: "second exact result" },
        { role: "assistant", content: diagram }
      ]
      var first = new MiniA()
      first.fnI = function() {}
      first._historyVm = vm
      first.llm = $llm({ type: "ollama", model: "fixture", url: "http://localhost:1" })
      vm.upsertContextSource("artifact", "diagram-supplement", "diagram source fixture", {})
      first.llm.getGPT().setConversation(history)
      first._sessionArgs = { goal: "Draw a diagram" }
      first._prepareContextInvocation(first.llm, "Draw a diagram", "executor")
      var projected = first.llm.getGPT().getConversation()
      ow.test.assert(projected.some(function(entry) { return entry.content.indexOf("BEGIN_UNTRUSTED_CONTEXT") === 0 }), true, "First turn injects retrieval evidence")
      projected = [{ role: "system", content: "Updated policy" }, { role: "system", content: "Additional policy" }].concat(projected.slice(1))
      first.llm.getGPT().setConversation(projected)
      ow.test.assert(first._writeConversationPayload(path), true, "Canonical snapshot saves after provider policy changes")
      var saved = io.readFileJSON(path)
      ow.test.assert(saved.c.slice(2), history.slice(1), "Persisted conversation holds originals and excludes generated evidence")
      var warnings = []
      first.fnI = function(type, message) { if (type === "warn") warnings.push(message) }
      ow.test.assert(first._writeConversationPayload(path, function() { throw new Error("fixture save failure") }), false, "Save failure surfaces to the caller")
      ow.test.assert(warnings.length, 1, "Save failure is logged")
      ow.test.assert(io.readFileJSON(path).c, saved.c, "Failed save retains the last good snapshot")
      ow.test.assert(vm.estimateTokens(stringify(saved.c, __, "")) > 200000, true, "Full replay exceeds the incident ceiling")
      var second = new MiniA(), dispatched = 0, errors = [], runLog = []
      second.fnI = function(type, message) {
        runLog.push(type + ": " + String(message))
        if (type === "error") errors.push(message)
      }
      var respond = function(uri, body) {
        // Discovery can also request model metadata through the adapter.
        if (!isMap(body) || !isArray(body.messages)) return {}
        dispatched++
        ow.test.assert(second._historyVm.contextVirtualizationActiveLast.requestTokens <= 200000, true, "Preflight counts output reserve within the ceiling")
        ow.test.assert(body.messages.some(function(entry) { return entry.content.indexOf("[Archived completed tool exchange:") === 0 }), true, "Completed parallel calls are replaced as a unit")
        ow.test.assert(body.messages.some(function(entry) { return entry.tool_calls || entry.role === "tool" }), false, "No orphaned calls or replies")
        ow.test.assert(body.messages.filter(function(entry) { return entry.content.indexOf("BEGIN_UNTRUSTED_CONTEXT") === 0 }).length <= 1, true, "Requests carry at most one injected evidence block")
        var previous = body.messages.filter(function(entry) { return entry.content === diagram })
        ow.test.assert(previous.length, 1, "The existing exact SVG remains visible")
        return { done: true, done_reason: "stop", message: { role: "assistant", content: stringify({ action: "final", answer: previous[0].content }, __, "") } }
      }
      var originalInit = second.init
      second.init = function(args) {
        var result = originalInit.call(this, args)
        this._refreshConfiguredLlmChannels = function() {
          this.llm.getGPT().model._request = respond
          if (isObject(this.lc_llm)) this.lc_llm.getGPT().model._request = respond
        }
        this._refreshConfiguredLlmChannels()
        return result
      }
      try {
        second.start({ goal: "Download the SVG diagram", raw: true, conversation: path,
          model: "(type: ollama, model: fixture, url: 'http://localhost:1', max_tokens: 4096)", maxcontext: 200000,
          modellc: "(type: ollama, model: fixture-lc, url: 'http://localhost:1')", modellock: "main",
          historyvm: true, contextvirtualization: true, llmcomplexity: false, useskills: false, usememory: false, noagentsmd: true,
          usetools: false, usestream: false, maxsteps: 2, maxtotalsteps: 2 })
        if (dispatched === 0) throw new Error(runLog.join("\n"))
        ow.test.assert(errors, [], "Follow-up runs without executor errors")
        ow.test.assert(dispatched, 1, "Follow-up completes in one provider dispatch")
        ow.test.assert(second._lastRunOutcome.status, "succeeded", "Follow-up reaches a final answer")
        ow.test.assert(second._lastRunOutcome.answerPreview, svg, "Final answer contains the same SVG bytes")
        var reopened = io.readFileJSON(path).c
        ow.test.assert(reopened.slice(2, saved.c.length), saved.c.slice(2), "Exact history survives compaction and a fresh agent")
      } finally { second._stopAgentResources() }
    }, { contextVirtualization: true })
  }

  exports.testPagingRetainsGoalAndEvidence = function() {
    withVm(function(vm) {
      var goal = "SYSTEM REMINDER:\nBEGIN_UNTRUSTED_GOAL\nCompare local and branch changes.\nEND_UNTRUSTED_GOAL\nCURRENT STATE:\nfacts: 1"
      var history = [{ role: "system", content: "Analyze repository evidence." }, { role: "user", content: goal }]
      for (var i = 0; i < 12; i++) history.push({ role: "assistant", content: new Array(300).join("older inspection ") })
      history.push({ role: "assistant", content: "Ready to report." })
      vm.captureProviderConversation(history)
      ;[false, true].forEach(function(emergency) {
        var result = vm.projectActiveContext(history, { freezeUnselected: true, budget: 3000, recentCount: 2, emergency: emergency })
        ow.test.assert(result.overflow, false, "Paging still fits the request budget")
        ow.test.assert(result.conversation.some(function(entry) { return entry.role === "user" && entry.content === goal }), true, "Latest goal remains exact after many native tool rounds")
        ow.test.assert(stringify(vm.materializeConversation(result.conversation)), stringify(history), "Goal protection preserves canonical backing")
      })
      var evidence = { role: "tool", content: "diff --git a/mini-a.js b/mini-a.js\n+ fixed goal retention", tool_name: "bash" }
      var event = vm.append("provider_message", evidence, { providerIndex: history.length, role: "tool" })
      var object = vm._providerObjectForIndex(history.length)
      ow.test.assert(isDef(event), true, "Evidence is captured")
      var detail = vm.getRepresentation(object.handle, "L3")
      ow.test.assert(detail.text.indexOf("fixed goal retention") >= 0, true, "Detailed summaries show evidence rather than envelope schema")
      ow.test.assert(detail.text.indexOf("role: string") < 0, true, "Provider metadata does not replace the evidence")
      ow.test.assert(stringify(vm.getRepresentation(object.handle, "L4").content), stringify(evidence), "Exact provider envelope stays unchanged")
    }, { contextVirtualization: true })
  }

  exports.testLongRequestPaging = function() {
    withVm(function(vm) {
      var history = [{ role: "system", content: "Keep exact user constraints." }, { role: "user", content: "Use named Redis mounts with strict isolation." }]
      for (var i = 0; i < 100; i++) history.push({ role: "assistant", content: "Inspection " + i + ": " + new Array(100).join("obsolete code and repository analysis ") })
      history.push({ role: "assistant", content: "Current state." }, { role: "user", content: "Report the current decision." })
      vm.captureProviderConversation(history)
      var projected = vm.projectActiveContext(history, { freezeUnselected: true, budget: 3000, outputReserve: 500, fixedTokens: { prompt: 100, tools: 100 }, goal: "Redis isolation", recentCount: 2 })
      ow.test.assert(projected.overflow, false, "Long history must fit the whole request")
      ow.test.assert(projected.requestTokens <= 3000 && projected.conversation.length < 40, true, "Frozen history must not emit a stub for every object")
      ow.test.assert(projected.conversation[1].content, history[1].content, "User constraints remain exact")
      withVm(function(baseline) {
        baseline.captureProviderConversation(history)
        var phaseOne = baseline.projectConversation(history, { currentStep: 200 })
        ow.test.assert(projected.outputTokens < baseline.estimateTokens(stringify(phaseOne, __, "")), true, "Long replay should reduce actual materialized input relative to Phase 1")
        withVm(function(shadow) {
          shadow.captureProviderConversation(history)
          var comparison = shadow.projectContextShadow({ actualContext: phaseOne, freezeUnselected: true, budget: 3000, outputReserve: 500, fixedTokens: { prompt: 100, tools: 100 }, goal: "Redis isolation", recentCount: 2 })
          ow.test.assert(comparison.projectedTokens, projected.outputTokens, "Shadow and active must predict the same long replay projection")
          ow.test.assert(isUnDef(shadow._providerView), true, "Shadow must not commit a provider view")
        }, { contextVirtualization: true, contextVirtualizationShadow: true })
      })
      ow.test.assert(stringify(vm.materializeConversation(projected.conversation), __, ""), stringify(history, __, ""), "Frozen projection must restore exact canonical history")
      projected.conversation.push({ role: "assistant", content: "Fresh result." })
      vm.captureProviderConversation(projected.conversation)
      ow.test.assert(vm._providerObjectForIndex(history.length).content.content, "Fresh result.", "New provider tail must use canonical indexes")
      var impossible = vm.projectActiveContext(projected.conversation, { freezeUnselected: true, budget: 10, outputReserve: 100 })
      ow.test.assert(impossible.overflow, true, "Hard overflow must be explicit")
      ow.test.assert(vm.materializeConversation(projected.conversation).length, history.length + 1, "Rejected projection must not replace the committed provider view")
    }, { contextVirtualization: true })
  }

  exports.testSourceVersionsAndSnapshot = function() {
    withVm(function(vm, conversation) {
      var first = vm.upsertContextSource("wiki", "mounts", "named Redis mounts", { keywords: ["Redis"] })
      ow.test.assert(vm.upsertContextSource("wiki", "mounts", "named Redis mounts", { keywords: ["Redis"] }).handle, first.handle, "Unchanged sources reuse identity")
      var next = vm.upsertContextSource("wiki", "mounts", "named Redis mounts", { keywords: ["isolation"] })
      ow.test.assert(next.version, 2, "Metadata changes invalidate source versions")
      ow.test.assert(first.obsolete, true, "New source versions supersede old snapshots")
      for (var i = 0; i < 270; i++) vm.upsertContextSource(i % 2 ? "skill" : "artifact", "fixture-" + i, { name: "fixture " + i, content: "repository inspection and validation" })
      vm.rollupSession()
      var resumed = new MiniAHistoryVM({ enabled: true, contextVirtualization: true, conversationPath: conversation, conversationId: "test-conversation", sessionId: "next-session" })
      ow.test.assert(resumed.degraded, false, "Snapshot plus tail must resume")
      ow.test.assert(resumed.metrics.index_snapshot_hits, 1, "Resume should reuse a validated index snapshot")
      ow.test.assert(resumed.events.length, vm.events.length, "Snapshot replay preserves the exact event count")
      ow.test.assert(resumed.objects.filter(function(object) { return object.type === "project_rollup" }).length, 1, "Project rollups survive restart")
      ow.test.assert(resumed._resolveObject(next.handle).content, "named Redis mounts", "Exact source remains addressable")
      io.writeFileString(resumed.indexSnapshotPath, "corrupt derived cache")
      var rebuilt = new MiniAHistoryVM({ enabled: true, contextVirtualization: true, conversationPath: conversation, conversationId: "test-conversation" })
      ow.test.assert(rebuilt.events.length, vm.events.length, "Invalid snapshot must fall back to canonical journal")
      ow.test.assert(rebuilt.degraded, false, "Invalid cache must not disable healthy canonical data")
    }, { contextVirtualization: true })
  }

  exports.testNativeToolPaging = function() {
    withVm(function(vm) {
      var history = [{ role: "assistant", content: "", tool_calls: [{ id: "a", type: "function", function: { name: "lookup", arguments: "{}" } }, { id: "b", type: "function", function: { name: "lookup", arguments: "{}" } }] },
        { role: "tool", tool_call_id: "a", content: new Array(1000).join("Redis isolation ") },
        { role: "tool", tool_call_id: "b", content: new Array(1000).join("unrelated output ") }]
      for (var i = 0; i < 15; i++) history.push({ role: "assistant", content: "old unrelated note " + i })
      history.push({ role: "user", content: "Explain Redis isolation" }, { role: "assistant", content: "Inspecting evidence." })
      vm.captureProviderConversation(history)
      var result = vm.projectActiveContext(history, { freezeUnselected: true, goal: "Redis isolation", budget: 1800, recentCount: 2 })
      ow.test.assert(result.overflow, false, "Tool history must be pageable")
      var calls = result.conversation.filter(function(entry) { return isArray(entry.tool_calls) })
      var replies = result.conversation.filter(function(entry) { return entry.role === "tool" })
      ow.test.assert(calls.length === 0 ? replies.length === 0 : replies.length === 2, true, "Parallel calls and results must be preserved or frozen as a complete group")
      ow.test.assert(stringify(vm.materializeConversation(result.conversation), __, ""), stringify(history, __, ""), "Native tool originals must remain exact")
    }, { contextVirtualization: true })
  }

  exports.testRuntimeSourceViewsAndDelegation = function() {
    withVm(function(vm) {
      load("mini-a.js")
      load("js/core/mini-a-subtask.js")
      var agent = new MiniA()
      agent._historyVm = vm
      agent._sessionArgs = { goal: "Redis isolation", knowledge: "Redis mounts isolate tenants." }
      agent._agentState = { plan: { step: "Validate Redis isolation" } }
      agent._sessionArgs.maxcontext = 8000
      agent._getEffectiveContextBudget = function() { return 8000 }
      agent._captureContextToolResult("wiki", { op: "read", path: "mounts" }, "Named Redis mounts preserve isolation.")
      var setters = 0
      var llm = { getGPT: function() { return { getConversation: function() { return [] }, setConversation: function() { setters++ } } } }
      var enriched = agent._prepareContextInvocation(llm, "Validate Redis isolation", "validator")
      ow.test.assert(enriched.indexOf("BEGIN_UNTRUSTED_CONTEXT") >= 0, true, "Auxiliary model must receive selected source knowledge")
      ow.test.assert(agent._prepareContextInvocation(llm, enriched, "validator"), enriched, "Retries must not duplicate source context")
      ow.test.assert(setters, 0, "Auxiliary histories must remain independently owned")
      var manager = new SubtaskManager({ knowledge: "DO NOT COPY THE ENTIRE PARENT" }, {})
      manager.parentAgent = agent
      var child = manager._buildChildArgs({ goal: "Redis isolation", depth: 1, parentId: "root", args: {} })
      ow.test.assert(child.knowledge.indexOf("DO NOT COPY THE ENTIRE PARENT") < 0 && child.knowledge.indexOf("BEGIN_UNTRUSTED_CONTEXT") >= 0, true, "Delegates must receive a bounded task projection instead of parent knowledge")
      ow.test.assert(vm.estimateTokens(agent._contextForDelegate("Redis isolation", 2048)) <= 2048, true, "Delegate budget must include its wrapper")
      var subtask = { id: "status-child", goal: "Check History VM status", status: "running", startedAt: new Date().getTime() }
      manager.subtasks[subtask.id] = subtask
      manager.runningCount = manager.metrics.running = 1
      manager._completeSubtask(subtask, "test", "Parent enabled", { history_vm: { active: false, reason: "history VM is disabled" } }, {})
      var episode = vm.objects.filter(function(object) { return object.kind === "delegation" })[0]
      ow.test.assert(episode.content.child_diagnostics.diagnostics_scope.scope, "child_execution", "Canonical delegation content must scope child diagnostics")
      var exact = vm.getRepresentation(episode.handle, "L4")
      ow.test.assert(stringify(exact, __, "").indexOf("child_execution") >= 0, true, "Exact retrieved context must preserve scope alongside disabled child metrics")
      var statusPrompt = agent._prepareContextInvocation(llm, "Check History VM status", "validator")
      ow.test.assert(statusPrompt.indexOf('"history_vm":{"active":true') >= 0, true, "Parent runtime status must remain active when disabled child metrics are retrieved")
      manager.destroy()
      agent._sessionArgs.maxcontext = 10
      agent._getEffectiveContextBudget = function() { return 10 }
      var stopped = false
      try { agent._prepareContextInvocation(llm, "Protected input", "validator") } catch(e) { stopped = e.miniAStop === true }
      ow.test.assert(stopped, true, "Auxiliary hard overflow must stop before model dispatch")
      vm.contextVirtualizationShadow = true
      var shadowPrompt = agent._prepareContextInvocation(llm, "Protected input", "validator")
      ow.test.assert(shadowPrompt.indexOf("Protected input"), 0, "Shadow mode must retain the original input")
      ow.test.assert(shadowPrompt.indexOf("CURRENT CONVERSATION STATUS") >= 0, true, "Shadow calls must still receive authoritative runtime status")
      ow.test.assert(shadowPrompt.indexOf("BEGIN_UNTRUSTED_CONTEXT"), -1, "Shadow mode must not enforce projected overflow or inject retrieved context")
    }, { contextVirtualization: true })
  }

  exports.testDisabledCreatesNoStore = function() {
    var root = String(java.nio.file.Files.createTempDirectory("mini-a-history-vm-disabled-").toAbsolutePath())
    try {
      var conversation = root + "/conversation.json"
      var vm = new MiniAHistoryVM({ enabled: false, conversationPath: conversation })
      ow.test.assert(io.fileExists(conversation + ".historyvm") === false, true, "Disabled VM must not create files")
      ow.test.assert(vm.append("user_message", "ignored") === __, true, "Disabled VM must not append events")
    } finally {
      removeTree(root)
    }
  }

  exports.testRuntimeFlagsAndToolRegistration = function() {
    var root = String(java.nio.file.Files.createTempDirectory("mini-a-history-vm-runtime-").toAbsolutePath())
    try {
      load("mini-a.js")
      var conversation = root + "/conversation.json"
      var agent = new MiniA()
      agent.setInteractionFn(function() {})
      var disabledArgs = { historyvm: false, historyvmshadow: false, conversation: conversation }
      agent._initHistoryVm(disabledArgs)
      ow.test.assert(isUnDef(agent._historyVm), true, "Disabled runtime mode must not initialize VM storage")
      ow.test.assert(isUnDef(agent._createHistoryVmMcpConfig(disabledArgs)), true, "Disabled runtime mode must not register retrieval tools")

      var invalidPhase2Args = { historyvm: false, historyvmshadow: false, contextvirtualization: true, contextvirtualizationshadow: true, conversation: conversation }
      agent._initHistoryVm(invalidPhase2Args)
      ow.test.assert(invalidPhase2Args.contextvirtualization === false && invalidPhase2Args.contextvirtualizationshadow === false && isUnDef(agent._historyVm), true, "Phase 2 and its shadow must not activate without Phase 1 History VM")

      var shadowArgs = { historys3bucket: "test-bucket", historyvm: false, historyvmshadow: true, historyvmmode: "safe", conversation: conversation }
      agent._initHistoryVm(shadowArgs)
      ow.test.assert(agent._historyVm.shadow === true, true, "Shadow mode should initialize canonical capture")
      ow.test.assert(isUnDef(agent._createHistoryVmMcpConfig(shadowArgs)), true, "Shadow mode must not register retrieval tools")

      var phaseOneArgs = { historys3bucket: "test-bucket", historyvm: true, historyvmshadow: false, contextvirtualization: false, conversation: root + "/phase1.json" }
      agent._initHistoryVm(phaseOneArgs)
      var phaseOneConfig = agent._createHistoryVmMcpConfig(phaseOneArgs)
      ow.test.assert(isFunction(phaseOneConfig.options.fns.history_search) && isUnDef(phaseOneConfig.options.fns.context_search), true, "Phase 1 must keep its existing tool surface without Phase 2 paging schemas")
      agent._historyVm.deleteOwnedStore()

      var enabledArgs = { historys3bucket: "test-bucket", historyvm: true, historyvmshadow: true, historyvmmode: "experimental", contextvirtualization: true, contextvirtualizationshadow: true, conversation: conversation }
      agent._initHistoryVm(enabledArgs)
      var config = agent._createHistoryVmMcpConfig(enabledArgs)
      ow.test.assert(enabledArgs.historyvmshadow === false && enabledArgs.historyvmmode === "safe", true, "Enabled mode should take precedence and normalize the v1 policy")
      ow.test.assert(agent._historyVm.contextVirtualization === true, true, "Explicit Phase 2 mode should extend the active History VM")
      ow.test.assert(agent._historyVm.contextVirtualizationShadow === true, true, "Explicit Phase 2 shadow should extend, not replace, active History VM")
      ow.test.assert(isMap(config) && isFunction(config.options.fns.history_search) && isFunction(config.options.fns.history_get) && isFunction(config.options.fns.history_expand), true, "Enabled mode should expose all bounded history retrieval tools")
      ow.test.assert(isFunction(config.options.fns.context_search) && isFunction(config.options.fns.context_get) && isFunction(config.options.fns.context_expand) && isFunction(config.options.fns.context_children) && isFunction(config.options.fns.context_related), true, "Phase 2 should expose stable hierarchical context paging tools")
      var large = new Array(10001).join("p")
      var rawConversation = [{ role: "assistant", content: large }, { role: "assistant", content: "one" }, { role: "assistant", content: "two" }, { role: "assistant", content: "three" }, { role: "assistant", content: "four" }]
      agent._historyVm.captureProviderConversation(rawConversation)
      var fullPage = config.options.fns.context_get({ id: agent._historyVm._providerObjectForIndex(0).handle, level: "L4", limit: 100 })
      ow.test.assert(fullPage.content.length === 100 && fullPage.nextCursor === 100, true, "LLM-visible full reads must page exact data instead of flooding the prompt")
      var contextResults = config.options.fns.context_search({ query: "one", limit: 5 })
      ow.test.assert(isArray(contextResults.results) && contextResults.results.length > 0, true, "Context tool should search virtualized provider history")
      var contextRef = contextResults.results[0].handle
      ow.test.assert(config.options.fns.context_get({ id: contextRef, level: "L0" }).level === "L0", true, "Context tool should retrieve a requested representation")
      ow.test.assert(config.options.fns.context_expand({ id: contextRef, offset: 0, limit: 10 }).mode === "range", true, "Context tool should support bounded paging")
      ow.test.assert(isArray(config.options.fns.context_children({ id: contextRef }).results), true, "Context tool should list hierarchical children")
      ow.test.assert(isArray(config.options.fns.context_related({ id: contextRef }).results), true, "Context tool should traverse typed graph relations")
      var providerConversation = agent._historyVm.projectConversation(rawConversation, { currentStep: 1 })
      agent.llm = { getGPT: function() { return { getConversation: function() { return providerConversation } } } }
      ow.test.assert(agent._writeConversationPayload(conversation) === true, true, "Runtime conversation persistence should succeed")
      var saved = io.readFileJSON(conversation)
      ow.test.assert(saved.c[0].content === large && isMap(saved.history_vm), true, "Runtime persistence must keep a VM-disabled-compatible snapshot and VM metadata")
      var setCalls = 0
      agent.llm = { getGPT: function() { return {
        getConversation: function() { return rawConversation },
        setConversation: function() { setCalls++ }
      } } }
      agent._prepareHistoryVmProjection(2)
      ow.test.assert(setCalls === 1 && agent._historyVm.diagnostics().metrics.context_virtualization_shadow_assemblies === 1, true, "Runtime shadow projection should measure Phase 2 once while the normal Phase 1 setter remains the only provider mutation")
      agent._historyVm.deleteOwnedStore()
    } finally {
      removeTree(root)
    }
  }

  exports.testContextVirtualizationShadowProjectsWithoutMutatingInput = function() {
    withVm(function(vm) {
      var content = new Array(4001).join("architecture evidence ")
      vm.registerContextObject("wiki", "architecture", content, { keywords: ["architecture", "evidence"], importance: 0.9 })
      var sourceContext = [
        { role: "system", content: "Keep all constraints." },
        { role: "assistant", content: content },
        { role: "assistant", content: content + " second" },
        { role: "assistant", content: content + " third" },
        { role: "user", content: "Architecture evidence is relevant." },
        { role: "assistant", content: "recent one" },
        { role: "assistant", content: "recent two" },
        { role: "assistant", content: "recent three" },
        { role: "assistant", content: "recent four" },
        { role: "assistant", content: "recent five" },
        { role: "assistant", content: "recent six" }
      ]
      vm.captureProviderConversation(sourceContext)
      var before = stringify(sourceContext, __, "")
      var result = vm.projectContextShadow({
        consumer: "executor",
        actualContext: sourceContext,
        goal: "architecture evidence",
        budget: 400,
        outputReserve: 0,
        includeRecent: false
      })
      var diagnostics = vm.diagnostics()
      ow.test.assert(result.active === true && result.actualTokens > result.projectedTokens && result.expectedSavings === result.actualTokens - result.projectedTokens, true, "Phase 2 shadow should report a bounded projected working set")
      ow.test.assert(stringify(sourceContext, __, "") === before, true, "Phase 2 shadow must not mutate the provider context it measures")
      ow.test.assert(result.objectDifferences > 0 && diagnostics.contextVirtualizationShadowLast.expectedSavings === result.expectedSavings, true, "Shadow diagnostics should retain only projection measurements")
      ow.test.assert(diagnostics.metrics.context_virtualization_shadow_assemblies === 1 && diagnostics.metrics.context_virtualization_shadow_actual_tokens === result.actualTokens, true, "Shadow metrics should distinguish actual and projected token estimates")
      var phaseOne = vm.projectConversation(sourceContext, { currentStep: 10 })
      var comparison = vm.projectContextShadow({ actualContext: phaseOne, goal: "architecture evidence", budget: 400, outputReserve: 0, includeRecent: false })
      ow.test.assert(comparison.projectedTokens === result.projectedTokens, true, "Shadow must project canonical data identically even when its baseline already contains Phase 1 references")
    }, { contextVirtualization: true, contextVirtualizationShadow: true })
  }

  exports.testActiveContextVirtualizationPreservesProtocolAndExactBacking = function() {
    withVm(function(vm) {
      var large = new Array(5001).join("archived implementation output ")
      var conversation = [
        { role: "system", content: "System rule" },
        { role: "assistant", content: large },
        { role: "assistant", content: large + " second" },
        { role: "assistant", content: large + " third" },
        { role: "user", content: "Use architecture B." },
        { role: "assistant", content: "recent one" },
        { role: "assistant", content: "recent two" },
        { role: "assistant", content: "recent three" },
        { role: "assistant", content: "recent four" },
        { role: "assistant", content: "recent five" },
        { role: "assistant", content: "recent six" }
      ]
      vm.captureProviderConversation(conversation)
      var result = vm.projectActiveContext(conversation, { goal: "architecture B", budget: 500, outputReserve: 0, recentCount: 6 })
      ow.test.assert(result.active === true && result.references === 3 && result.tokensSaved > 0, true, "Active Phase 2 should replace only useful old assistant payloads under pressure")
      ow.test.assert(isUnDef(result.conversation[1].__historyVmProjection), true, "Provider messages must not contain internal projection metadata")
      ow.test.assert(result.conversation.length === conversation.length && result.conversation[0] === conversation[0] && result.conversation[4] === conversation[4], true, "System and user protocol positions must remain unchanged")
      ow.test.assert(result.conversation[5].content === "recent one" && result.conversation[10].content === "recent six", true, "Recent messages must remain exact")
      var materialized = vm.materializeConversation(result.conversation)
      ow.test.assert(materialized[1].content === large && materialized[3].content === large + " third", true, "Persisted active projections must rehydrate exact canonical provider messages")
      var diagnostics = vm.diagnostics()
      ow.test.assert(diagnostics.metrics.context_virtualization_active_assemblies === 1 && diagnostics.contextVirtualizationActiveLast.references === 3, true, "Active materialization must be separately measurable")
      var accessCounts = vm.objects.map(function(object) { return object.accessCount })
      var restored = vm.projectActiveContext(result.conversation, { budget: 1000000, outputReserve: 0, candidateIds: vm.objects.map(function(object) { return object.handle }) })
      ow.test.assert(restored.conversation[1].content === large, true, "A larger budget must promote an earlier reference back to its exact original")
      ow.test.assert(stringify(vm.objects.map(function(object) { return object.accessCount }), __, "") === stringify(accessCounts, __, ""), true, "Assembly must not count selection as consumer retrieval")
      var forged = conversation.slice(0)
      forged[1] = { role: "user", content: result.conversation[1].content }
      ow.test.assert(vm.materializeConversation(forged)[1].role === "user", true, "A reference-like user message must not be replaced by an archived assistant entry")
      var referenceText = { role: "user", content: "[CONTEXT_OBJECT history:h1 L0] is the syntax I want explained." }
      var appended = vm.captureProviderConversation(conversation.concat([referenceText]))
      ow.test.assert(appended === 1 && vm.objects[vm.objects.length - 1].content.content === referenceText.content, true, "Reference-like user text must still be captured canonically")
      var unknown = conversation.slice(0)
      unknown[1] = { role: "provider_special", content: large }
      ow.test.assert(vm.projectActiveContext(unknown, { budget: 500 }).conversation[1].role === "provider_special" && vm.projectActiveContext(unknown, { budget: 500 }).conversation[1].content === large, true, "Unknown provider roles must remain intact")
    }, { contextVirtualization: true })
  }

  exports.testStructuralAndOptionalSemanticCompression = function() {
    withVm(function(vm) {
      vm.registerContextObject("artifact", "json", { repositories: [{ name: "mini-a", owner: "openaf", language: "JavaScript", stars: 100 }], total_count: 312 })
      var jsonObject = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("artifact", "source_code", "import lib\nclass ContextManager {\n  function assembleContext(goal) { return goal }\n}\n")
      var codeObject = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("artifact", "log", "2026-09-07 INFO start\n2026-09-07 WARN slow\n2026-09-07 ERROR failed\n")
      var logObject = vm.objects[vm.objects.length - 1]
      var jsonView = vm.getRepresentation(jsonObject.handle, "L2")
      var codeView = vm.getRepresentation(codeObject.handle, "L3")
      var logView = vm.getRepresentation(logObject.handle, "L2")
      ow.test.assert(jsonView.text.indexOf("repositories: array[1]") >= 0 && jsonView.text.indexOf("Exact backing: " + jsonObject.handle) >= 0, true, "JSON compression should expose shape and canonical handle")
      ow.test.assert(codeView.text.indexOf("class ContextManager") >= 0 && codeView.text.indexOf("assembleContext") >= 0, true, "Code compression should retain signatures")
      ow.test.assert(logView.text.indexOf("errors=1") >= 0 && logView.text.indexOf("ERROR failed") >= 0, true, "Log compression should retain counts and important events")
      ow.test.assert(vm.metrics.structural_json_compressions === 1 && vm.metrics.structural_code_compressions === 1 && vm.metrics.structural_log_compressions === 1, true, "Structural compression types should be independently measurable")
    }, { contextVirtualization: true })

    var calls = 0
    withVm(function(vm) {
      vm.registerContextObject("wiki", "document", new Array(6001).join("semantic source material "))
      var object = vm.objects[vm.objects.length - 1]
      var first = vm.getRepresentation(object.handle, "L2")
      var second = vm.getRepresentation(object.handle, "L2")
      ow.test.assert(first.generatedBy === "semantic" && first.text.indexOf("decision and constraint summary") >= 0, true, "An explicit semantic compressor may provide a cheaper derived representation")
      ow.test.assert(calls === 1 && second.text === first.text && vm.metrics.summary_reuse === 1, true, "Semantic summaries should be versioned and reused from the representation cache")
      ow.test.assert(vm.getRepresentation(object.handle, "L4").content === object.content, true, "Semantic compression must never replace exact L4 backing")
      vm.semanticCompressor = function() { return new Array(1001).join("expensive summary ") }
      var rejected = vm.getRepresentation(object.handle, "L3")
      ow.test.assert(rejected.generatedBy === "deterministic", true, "Semantic output exceeding the scheduled deterministic representation budget must fall back")
    }, {
      contextVirtualization: true,
      semanticCompression: true,
      semanticCompressionMinTokens: 500,
      summarizerVersion: "fake-v1",
      semanticCompressor: function() { calls++; return "decision and constraint summary" }
    })
  }

  exports.testRuntimeUsesActiveContextVirtualizationOnlyWhenNotShadowing = function() {
    var root = String(java.nio.file.Files.createTempDirectory("mini-a-context-active-runtime-").toAbsolutePath())
    try {
      load("mini-a.js")
      var agent = new MiniA()
      agent.setInteractionFn(function() {})
      // Include the authoritative runtime snapshot in the protected-input budget.
      var args = { historyvm: true, contextvirtualization: true, contextvirtualizationshadow: false, conversation: root + "/conversation.json", maxcontext: 650, goal: "architecture" }
      agent._sessionArgs = args
      agent._initHistoryVm(args)
      var large = new Array(5001).join("archived architecture output ")
      var conversation = [
        { role: "assistant", content: large },
        { role: "assistant", content: large + " second" },
        { role: "assistant", content: large + " third" },
        { role: "user", content: "Current requirement" },
        { role: "assistant", content: "one" },
        { role: "assistant", content: "two" },
        { role: "assistant", content: "three" },
        { role: "assistant", content: "four" },
        { role: "assistant", content: "five" },
        { role: "assistant", content: "six" }
      ]
      var sent = __
      agent.llm = { getGPT: function() { return {
        getConversation: function() { return conversation },
        setConversation: function(value) { sent = value }
      } } }
      ow.test.assert(agent._prepareHistoryVmProjection(1) === true, true, "Runtime projection should complete")
      agent._prepareContextInvocation(agent.llm, "Continue", "executor")
      ow.test.assert(isArray(sent) && agent._estimateTokens(stringify(sent, __, "")) < agent._estimateTokens(stringify(conversation, __, "")), true, "Explicit active Phase 2 should compact or freeze old messages at the final invocation boundary")
      ow.test.assert(agent._historyVm.metrics.collapses === 0 && agent._historyVm.metrics.context_virtualization_active_assemblies === 1, true, "Active Phase 2 should not also run the Phase 1 collapse policy")
      agent._historyVm.deleteOwnedStore()
    } finally {
      removeTree(root)
    }
  }

  exports.testAppendResumeAndDistinctEqualEvents = function() {
    withVm(function(vm, conversation) {
      var first = vm.captureUserMessage("same 😀")
      var second = vm.captureUserMessage("same 😀")
      ow.test.assert(first.eventId !== second.eventId, true, "Repeated equal payloads need distinct event IDs")
      var resumed = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: "test-conversation" })
      ow.test.assert(resumed.events.length === 2, true, "Committed journal events should resume")
      ow.test.assert(resumed.events[0].content === "same 😀", true, "Unicode content should round trip exactly")
      ow.test.assert(resumed.metrics.checkpoint_hits === 1, true, "Valid checkpoint should be used")
    })
  }

  exports.testMultiResolutionRepresentationsAndCache = function() {
    withVm(function(vm, conversation) {
      var event = vm.registerContextObject("wiki", "architecture", new Array(1401).join("x"), { importance: 0.9, keywords: ["context"] })
      var object = vm.objects[vm.objects.length - 1]
      ow.test.assert(object.kind === "wiki" && object.handle.indexOf("wiki:w") === 0, true, "Generalized ContextObjects need stable logical handles")
      ow.test.assert(object.representations.reference.level === "L0" && object.representations.full.level === "L4", true, "Phase 2 objects should advertise L0-L4 representations")

      var reference = vm.getRepresentation(object.handle, "reference")
      var detailed = vm.getRepresentation(object.id, "L3")
      var exact = vm.getRepresentation(object.handle, "full")
      ow.test.assert(reference.level === "L0" && reference.text.indexOf("[wiki:") === 0, true, "L0 should be a compact deterministic reference")
      ow.test.assert(detailed.complete === false && detailed.text.indexOf("expand L4") >= 0, true, "L3 should remain bounded and point to exact expansion")
      ow.test.assert(exact.exact === true && exact.content === event.content, true, "L4 must return exact canonical content without a cached copy")
      ow.test.assert(io.fileExists(vm.representationCachePath) === true && vm.metrics.representation_cache_writes === 2, true, "Only derived representations should be cached lazily")

      var resumed = new MiniAHistoryVM({ enabled: true, contextVirtualization: true, conversationPath: conversation, conversationId: "test-conversation" })
      var reused = resumed.getRepresentation(object.handle, "L0")
      ow.test.assert(reused.text === reference.text && resumed.metrics.representation_cache_hits === 1, true, "Versioned representations should be reused after restart")
    }, { contextVirtualization: true })
  }

  exports.testHierarchicalContextObjectsSurviveRestart = function() {
    withVm(function(vm, conversation) {
      vm.registerContextObject("summary", "project", "Project context", { keywords: ["project"] })
      var parent = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("decision", "architecture", "Use hierarchical virtualization", { parentId: parent.handle, dependencies: ["evidence:e42"] })
      var child = vm.objects[vm.objects.length - 1]
      var children = vm.getChildren(parent.handle)
      ow.test.assert(children.total === 1 && children.results[0].handle === child.handle, true, "Parent objects should expose bounded child descriptors")
      ow.test.assert(child.parentId === parent.handle && child.dependencies[0] === "evidence:e42", true, "Hierarchy and dependency metadata should remain attached to the child")

      var resumed = new MiniAHistoryVM({ enabled: true, contextVirtualization: true, conversationPath: conversation, conversationId: "test-conversation" })
      var rebuilt = resumed.getChildren(parent.handle)
      ow.test.assert(rebuilt.total === 1 && rebuilt.results[0].handle === child.handle, true, "Hierarchy links should rebuild deterministically from canonical events")
      ow.test.assert(resumed.metrics.hierarchy_roots === 1 && resumed.metrics.hierarchy_links === 1, true, "Hierarchy diagnostics should report roots and links")
    }, { contextVirtualization: true })
  }

  exports.testPhaseOneDoesNotCreateRepresentationCache = function() {
    withVm(function(vm) {
      vm.captureUserMessage("phase one only")
      ow.test.assert(vm.contextVirtualization === false && io.fileExists(vm.representationCachePath) === false, true, "Phase 1 should not pay Phase 2 cache overhead")
      ow.test.assert(isUnDef(vm.objects[0].representations), true, "Phase 1 object shape should remain compatible")
      ow.test.assert(isUnDef(vm.registerContextObject("wiki", "page", "not active")), true, "Phase 2 object registration should remain gated")
    })
  }

  exports.testHierarchicalSummariesInvalidateByChildVersion = function() {
    withVm(function(vm) {
      vm.registerContextObject("summary", "project", "Mini-A project")
      var parent = vm.objects[vm.objects.length - 1]
      var parentFullIndex = stringify(vm.objectIndexTerms[parent.handle].L4, __, "")
      var before = vm.getRepresentation(parent.handle, "L2")
      vm.registerContextObject("decision", "architecture", "Named wiki mounts were selected", { parentId: parent.handle })
      var child = vm.objects[vm.objects.length - 1]
      var after = vm.getRepresentation(parent.handle, "L2")
      ow.test.assert(before.text.indexOf(child.handle) < 0 && after.text.indexOf(child.handle) >= 0, true, "Parent summaries should disclose new children")
      ow.test.assert(before.representationSourceHash !== after.representationSourceHash, true, "A child change should deterministically invalidate the parent representation")
      ow.test.assert(vm.metrics.representation_cache_misses === 2, true, "Changed hierarchy summaries should not reuse stale cache entries")
      ow.test.assert(stringify(vm.objectIndexTerms[parent.handle].L4, __, "") === parentFullIndex, true, "Adding a child should refresh only hierarchy-sensitive parent index levels")
    }, { contextVirtualization: true })
  }

  exports.testCoarseToFineContextSearch = function() {
    withVm(function(vm) {
      vm.registerContextObject("summary", "topic", "Storage architecture", { keywords: ["redis"] })
      var parent = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("wiki", "page", "Named mounts isolate tenants", { parentId: parent.handle })
      var child = vm.objects[vm.objects.length - 1]
      var branch = vm.contextSearch("redis", 10, 0, { maxDepth: 2 })
      var branchHandles = branch.results.map(function(item) { return item.handle })
      ow.test.assert(branch.stage === "coarse" && branchHandles.indexOf(parent.handle) >= 0 && branchHandles.indexOf(child.handle) >= 0, true, "Coarse search should descend only into matching hierarchy branches")

      var hidden = new Array(1301).join("x") + " uniquedeepneedle"
      vm.registerContextObject("artifact", "log", hidden)
      var fallback = vm.contextSearch("uniquedeepneedle", 5)
      ow.test.assert(fallback.stage === "detailed_fallback" && fallback.results[0].kind === "artifact" && fallback.results[0].exactMatch === true, true, "Search should fall back to the exact index when cheap representations miss")
      vm.registerContextObject("memory", "note", "ação")
      var unicode = vm.contextSearch("ção", 5)
      ow.test.assert(unicode.stage === "detailed_scan" && unicode.results[0].kind === "memory", true, "Queries outside the lightweight index alphabet should retain exact retrieval")
      var diagnostics = vm.diagnostics()
      ow.test.assert(diagnostics.metrics.hierarchy_searches === 3 && diagnostics.metrics.index_terms.L4 > 0, true, "Hierarchical and multi-resolution index work should be measurable")
    }, { contextVirtualization: true })
  }

  exports.testSectionRangeAndJsonPathReads = function() {
    withVm(function(vm) {
      vm.registerContextObject("wiki", "document", "# Intro\nfirst\n## Architecture\nline one\nline two\n# End\nlast")
      var document = vm.objects[vm.objects.length - 1]
      var section = vm.readContext(document.handle, { section: "Architecture" })
      var lines = vm.readContext(document.handle, { lines: { start: 2, end: 4 } })
      ow.test.assert(section.content === "## Architecture\nline one\nline two", true, "Section reads should stop at the next peer or parent heading")
      ow.test.assert(lines.content === "first\n## Architecture\nline one" && lines.startLine === 2 && lines.endLine === 4, true, "Line reads should use bounded one-based ranges")

      vm.registerContextObject("artifact", "json", { repositories: [{ name: "one" }, { name: "two" }], total_count: 2 })
      var jsonObject = vm.objects[vm.objects.length - 1]
      var jsonValue = vm.readContext(jsonObject.handle, { jsonPath: "repositories[1].name" })
      var grep = vm.readContext(document.handle, { query: "line" })
      ow.test.assert(jsonValue.content === "two", true, "JSON path reads should retrieve a selected exact value without evaluating code")
      ow.test.assert(grep.matches === 2 && grep.content.indexOf("4:line one") >= 0, true, "Context grep should return bounded line-numbered matches")
      ow.test.assert(vm.metrics.context_expansions === 4 && vm.metrics.context_expansion_tokens > 0, true, "Range expansion cost should be tracked separately")
    }, { contextVirtualization: true })
  }

  exports.testContextIndexesUpdateIncrementally = function() {
    withVm(function(vm) {
      for (var i = 0; i < 20; i++) vm.registerContextObject("memory", "note", "entry " + i)
      var before = vm.metrics.index_updates
      vm.registerContextObject("memory", "note", "one additional entry")
      ow.test.assert(vm.metrics.index_updates === before + 1, true, "Appending an unrelated root should update only its index entries")
    }, { contextVirtualization: true })
  }

  exports.testAdaptiveBudgetAndRepresentationSelection = function() {
    withVm(function(vm) {
      vm.registerContextObject("wiki", "architecture", "architecture " + new Array(1201).join("a"), { importance: 1 })
      var relevant = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("artifact", "log", "unrelated " + new Array(1201).join("b"), { importance: 0.1 })
      var unrelated = vm.objects[vm.objects.length - 1]

      var focused = vm.assembleContext({ goal: "architecture", budget: 200, outputReserve: 20, fixedTokens: { system: 30, tools: 20 }, includeRecent: false })
      var focusedHandles = focused.objects.map(function(item) { return item.handle })
      ow.test.assert(focusedHandles.indexOf(relevant.handle) >= 0 && focusedHandles.indexOf(unrelated.handle) < 0, true, "Goal assembly should avoid unrelated objects before spending tokens")
      ow.test.assert(focused.materializedTokens <= focused.budget.materialization && focused.overflow === false, true, "Optional representations should remain inside the materialization budget")
      ow.test.assert(focused.budget.fixedTotal === 50 && focused.budget.materialization === 130, true, "ContextObject allocation should account for fixed system/tool tokens and output reserve")

      vm.registerContextObject("memory", "note", "ação especial")
      var unicodeObject = vm.objects[vm.objects.length - 1]
      var unicodeGoal = vm.assembleContext({ goal: "ção", budget: 100, outputReserve: 10, includeRecent: false })
      ow.test.assert(unicodeGoal.objects[0].handle === unicodeObject.handle, true, "Adaptive assembly should preserve exact matching for goals outside the lightweight index alphabet")

      var pressured = vm.assembleContext({ candidateIds: [relevant.handle, unrelated.handle], budget: 40, outputReserve: 0, includeRecent: false })
      var generous = vm.assembleContext({ candidateIds: [relevant.handle, unrelated.handle], budget: 1000, outputReserve: 100, includeRecent: false })
      var order = { L0: 0, L1: 1, L2: 2, L3: 3, L4: 4 }
      var pressuredRelevant = pressured.objects.filter(function(item) { return item.handle === relevant.handle })[0]
      var generousRelevant = generous.objects.filter(function(item) { return item.handle === relevant.handle })[0]
      ow.test.assert(order[generousRelevant.level] >= order[pressuredRelevant.level], true, "Representation detail should increase only when the budget permits")
      ow.test.assert(isMap(generous.budget.categories) && generous.utilization <= 1, true, "Assembly should expose adaptive category allocations and utilization")
      var selectedTokens = generous.objects.reduce(function(total, item) { return total + item.tokenCost }, 0)
      ow.test.assert(selectedTokens === generous.materializedTokens, true, "Reported materialization must equal the selected representation costs")
    }, { contextVirtualization: true })
  }

  exports.testAssemblyCostsMemoizedPerInvocation = function() {
    withVm(function(vm) {
      var handles = []
      for (var i = 0; i < 12; i++) {
        vm.registerContextObject("artifact", "source_code", "function item" + i + "() {\n" + new Array(100).join("  var evidence = 'context budget';\n") + "}")
        handles.push(vm.objects[vm.objects.length - 1].handle)
      }
      var originalCost = vm._contextRepresentationCost
      var seen = {}, calls = 0
      vm._contextRepresentationCost = function(object, level, options) {
        var key = this._representationCacheKey(object, level) + ":" + (options.deterministic === true)
        ow.test.assert(isUnDef(seen[key]), true, "Each assembly computes a representation cost once")
        seen[key] = true; calls++
        return originalCost.call(this, object, level, options)
      }
      ;[false, true].forEach(function(deterministic) {
        var options = { candidateIds: handles, budget: 1800, outputReserve: 0, includeRecent: false, deterministic: deterministic }
        seen = {}; calls = 0
        var first = vm.assembleContext(options)
        var firstCalls = calls
        seen = {}; calls = 0
        var second = vm.assembleContext(options)
        var project = function(value) { return value.objects.map(function(item) { return [item.handle, item.level, item.tokenCost, item.representation.text] }) }
        ow.test.assert(stringify(project(first)), stringify(project(second)), "Memoization preserves selected order, levels, costs and output")
        ow.test.assert(firstCalls > 0 && calls > 0, true, "Costs are recalculated on each assembly")
        ow.test.assert(first.materializedTokens, second.materializedTokens, "Budget usage is unchanged")
      })
    }, { contextVirtualization: true })
  }

  exports.testConsumerSpecificContextViews = function() {
    withVm(function(vm) {
      var historyIds = []
      for (var i = 0; i < 30; i++) {
        vm.registerContextObject("history", "tool_exchange", "task history " + i + " " + new Array(101).join("h"))
        historyIds.push(vm.objects[vm.objects.length - 1].handle)
      }
      var delegated = vm.assembleContext({ consumer: "delegate", candidateIds: historyIds, budget: 5000, outputReserve: 0, includeRecent: false })
      var executed = vm.assembleContext({ consumer: "executor", candidateIds: historyIds, budget: 5000, outputReserve: 0, includeRecent: false })
      ow.test.assert(delegated.objectsSelected === 25 && executed.objectsSelected === 30, true, "Delegated views should project a smaller task-specific working set than executor views")
      ow.test.assert(delegated.objects.every(function(item) { return ["L0", "L1", "L2"].indexOf(item.level) >= 0 }), true, "Delegated history should remain bounded to summary detail even under a generous budget")
      ow.test.assert(executed.objects.some(function(item) { return item.level === "L4" }), true, "Executor views should be able to materialize exact task history when budget permits")

      vm.registerContextObject("artifact", "source", "shared planning input " + new Array(801).join("a"), { importance: 1 })
      var artifact = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("decision", "architecture", "shared planning input " + new Array(801).join("d"), { importance: 1 })
      var decision = vm.objects[vm.objects.length - 1]
      var planned = vm.assembleContext({ consumer: "planner", candidateIds: [artifact.handle, decision.handle], budget: 5000, outputReserve: 0, includeRecent: false })
      var plannedArtifact = planned.objects.filter(function(item) { return item.handle === artifact.handle })[0]
      var plannedDecision = planned.objects.filter(function(item) { return item.handle === decision.handle })[0]
      ow.test.assert(plannedArtifact.level === "L2" && plannedDecision.level === "L4", true, "Planner views should retain decision detail while bounding implementation artifacts")
      ow.test.assert(planned.consumerPolicy.categoryWeights.plan > planned.consumerPolicy.categoryWeights.artifacts, true, "Consumer diagnostics should expose the applied category allocation policy")

      var consumers = ["advisor", "validator", "summarizer", "dreamer"]
      for (var c = 0; c < consumers.length; c++) {
        var view = vm.assembleContext({ consumer: consumers[c], candidateIds: [], budget: 100, outputReserve: 10, includeRecent: false })
        ow.test.assert(view.consumer === consumers[c] && vm.metrics["consumer_views_" + consumers[c]] === 1, true, "Each supported consumer should use and measure its own context policy")
      }
      var fallback = vm.assembleContext({ consumer: "unknown-consumer", candidateIds: [], budget: 100, outputReserve: 10, includeRecent: false })
      ow.test.assert(fallback.consumer === "executor" && vm.metrics.consumer_policy_fallbacks === 1, true, "Unknown consumers should fail safely to the executor policy and remain observable")
    }, { contextVirtualization: true })
  }

  exports.testContextDeltasAndStablePrefixReuse = function() {
    withVm(function(vm) {
      vm.registerContextObject("constraint", "user_requirement", "retain this exact requirement")
      var constraint = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("wiki", "architecture", "virtual context design " + new Array(801).join("w"))
      var wiki = vm.objects[vm.objects.length - 1]
      var first = vm.assembleContext({ consumer: "executor", candidateIds: [wiki.handle], budget: 5000, outputReserve: 0, includeRecent: false })
      var firstSerialized = vm.serializeContext(first)
      var second = vm.assembleContext({ consumer: "executor", candidateIds: [wiki.handle], budget: 5000, outputReserve: 0, includeRecent: false })
      var secondSerialized = vm.serializeContext(second)
      ow.test.assert(first.delta.added.length === 2 && first.stablePrefixTokens > 0, true, "The first working-set assembly should report added mandatory and dynamic objects")
      ow.test.assert(second.delta.unchanged.length === 2 && second.delta.added.length === 0, true, "Repeated assembly should identify an unchanged working set")
      ow.test.assert(firstSerialized.cacheHit === false && secondSerialized.cacheHit === true, true, "Stable prefix serialization should be locally reused without provider delta assumptions")
      ow.test.assert(firstSerialized.stablePrefix.indexOf(constraint.handle) >= 0 && firstSerialized.dynamicWorkingSet.indexOf(wiki.handle) >= 0, true, "Mandatory knowledge should form a stable prefix and task material should remain dynamic")

      var removed = vm.assembleContext({ consumer: "executor", candidateIds: [], budget: 5000, outputReserve: 0, includeRecent: false })
      ow.test.assert(removed.delta.removed.indexOf(wiki.handle) >= 0 && removed.delta.unchanged.indexOf(constraint.handle) >= 0, true, "Working-set deltas should distinguish removed dynamic context from retained stable context")
    }, { contextVirtualization: true })

    withVm(function(vm) {
      vm.registerContextObject("wiki", "architecture", "representation pressure " + new Array(1601).join("x"))
      var wiki = vm.objects[vm.objects.length - 1]
      var low = vm.assembleContext({ candidateIds: [wiki.handle], budget: 20, outputReserve: 0, includeRecent: false })
      var high = vm.assembleContext({ candidateIds: [wiki.handle], budget: 2000, outputReserve: 0, includeRecent: false })
      var lowAgain = vm.assembleContext({ candidateIds: [wiki.handle], budget: 20, outputReserve: 0, includeRecent: false })
      ow.test.assert(high.delta.promoted.indexOf(wiki.handle) >= 0 && lowAgain.delta.demoted.indexOf(wiki.handle) >= 0, true, "Delta tracking should classify representation promotions and demotions")
    }, { contextVirtualization: true })

    withVm(function(vm) {
      vm.registerContextObject("summary", "project", "project hierarchy", {})
      var parent = vm.objects[vm.objects.length - 1]
      vm.assembleContext({ candidateIds: [parent.handle], budget: 200, outputReserve: 0, includeRecent: false, levelCeilings: { summary: "L1" } })
      vm.registerContextObject("wiki", "section", "child section", { parentId: parent.handle })
      var updated = vm.assembleContext({ candidateIds: [parent.handle], budget: 200, outputReserve: 0, includeRecent: false, levelCeilings: { summary: "L1" } })
      ow.test.assert(updated.delta.modified.indexOf(parent.handle) >= 0, true, "Delta tracking should detect hierarchy-driven representation changes")
    }, { contextVirtualization: true })
  }

  exports.testDependencyPrefetchAndHardConstraintOverflow = function() {
    withVm(function(vm) {
      vm.registerContextObject("evidence", "conversation", "supporting evidence")
      var evidence = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("decision", "architecture", "selected architecture", { dependencies: [evidence.handle], importance: 1 })
      var decision = vm.objects[vm.objects.length - 1]
      var assembled = vm.assembleContext({ candidateIds: [decision.handle], budget: 200, outputReserve: 20, includeRecent: false })
      var prefetched = assembled.objects.filter(function(item) { return item.handle === evidence.handle })[0]
      ow.test.assert(isMap(prefetched) && prefetched.prefetched === true && prefetched.level === "L0", true, "Dependencies should be prefetched as cheap addressable references")
      ow.test.assert(vm.metrics.dependency_prefetches === 1, true, "Dependency-aware prefetch should be measurable")

      vm.registerContextObject("constraint", "user_requirement", new Array(401).join("must "))
      var constraint = vm.objects[vm.objects.length - 1]
      var overflow = vm.assembleContext({ candidateIds: [], budget: 20, outputReserve: 5, includeRecent: false })
      var required = overflow.objects.filter(function(item) { return item.handle === constraint.handle })[0]
      ow.test.assert(overflow.overflow === true && isMap(required) && required.level === "L4", true, "Exact hard constraints should report an unsatisfied budget instead of being silently dropped")
      ow.test.assert(overflow.materializedTokens > overflow.budget.materialization && vm.metrics.budget_overflows === 1, true, "Protected-set overflow should remain visible in diagnostics")
    }, { contextVirtualization: true })
  }

  exports.testTypedGraphTraversalAndHeatPropagation = function() {
    withVm(function(vm) {
      vm.registerContextObject("evidence", "test_result", "validation evidence", { provenance: { source: "test" } })
      var evidence = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("decision", "architecture", "selected design", {
        edges: [
          { type: "derived_from", target: evidence.handle, confidence: 0.8, provenance: { event: "review" } },
          { type: "not_allowed", target: evidence.handle }
        ]
      })
      var decision = vm.objects[vm.objects.length - 1]
      var related = vm.getRelated(decision.handle, { direction: "outgoing", edgeTypes: ["derived_from"], maxDepth: 1 })
      ow.test.assert(related.results.length === 1 && related.results[0].handle === evidence.handle, true, "Typed graph traversal should resolve only requested edge types")
      ow.test.assert(related.results[0].via.confidence === 0.8 && related.results[0].via.provenance.event === "review" && related.results[0].provenance.source === "test", true, "Graph results should retain edge and object provenance")
      ow.test.assert(decision.edges.length === 1 && vm.metrics.graph_edges === 1, true, "Unknown graph edge types should be ignored deterministically")

      var heatBefore = evidence.heat
      vm.getRepresentation(decision.handle, "L1")
      ow.test.assert(evidence.heat > heatBefore && vm.metrics.heat_propagations > 0, true, "Consumer access should propagate bounded decaying heat to graph neighbors")
      ow.test.assert(vm.metrics.graph_retrievals === 1 && vm.metrics.graph_nodes_visited === 2, true, "Graph traversal cost should be measurable")
    }, { contextVirtualization: true })
  }

  exports.testSupersessionSuppressesStaleContext = function() {
    withVm(function(vm, conversation) {
      vm.registerContextObject("decision", "architecture", "uniqueoldchoice architecture A")
      var oldDecision = vm.objects[vm.objects.length - 1]
      vm.registerContextObject("decision", "architecture", "architecture B is current", { supersedes: [oldDecision.handle] })
      var currentDecision = vm.objects[vm.objects.length - 1]
      ow.test.assert(oldDecision.obsolete === true && oldDecision.supersededBy === currentDecision.handle, true, "A supersedes edge should mark the older object obsolete without deleting it")

      var search = vm.contextSearch("uniqueoldchoice", 5)
      ow.test.assert(search.results.length === 1 && search.results[0].handle === currentDecision.handle, true, "Default context search should redirect stale matches to their current replacement")
      var historical = vm.contextSearch("uniqueoldchoice", 5, 0, { includeObsolete: true })
      ow.test.assert(historical.results[0].handle === oldDecision.handle && historical.results[0].obsolete !== false, true, "Historical reasoning should be able to request obsolete objects explicitly")
      var assembled = vm.assembleContext({ goal: "uniqueoldchoice", budget: 100, outputReserve: 10, includeRecent: false })
      ow.test.assert(assembled.objects[0].handle === currentDecision.handle, true, "Adaptive assembly should suppress superseded information by default")
      var currentGraph = vm.getRelated(currentDecision.handle, { direction: "outgoing", edgeTypes: ["supersedes"], maxDepth: 1 })
      ow.test.assert(currentGraph.results.length === 0, true, "Graph traversal should suppress obsolete nodes unless historical retrieval is explicit")

      var resumed = new MiniAHistoryVM({ enabled: true, contextVirtualization: true, conversationPath: conversation, conversationId: "test-conversation" })
      var resumedOld = resumed._resolveObject(oldDecision.handle)
      ow.test.assert(resumedOld.obsolete === true && resumedOld.supersededBy === currentDecision.handle, true, "Supersession state should rebuild from canonical graph edges")
      var graph = resumed.getRelated(currentDecision.handle, { direction: "outgoing", edgeTypes: ["supersedes"], includeObsolete: true, maxDepth: 1 })
      ow.test.assert(graph.results.length === 1 && graph.results[0].handle === oldDecision.handle, true, "Supersession provenance should remain traversable after restart")
    }, { contextVirtualization: true })
  }

  exports.testSupersessionDoesNotCrossBranches = function() {
    withVm(function(vm) {
      vm.registerContextObject("decision", "architecture", "decision on the original branch")
      var original = vm.objects[vm.objects.length - 1]
      vm.rewind(0)
      vm.registerContextObject("decision", "architecture", "decision on the active branch", { supersedes: [original.handle] })
      var active = vm.objects[vm.objects.length - 1]
      ow.test.assert(original.branchId !== active.branchId, true, "The regression fixture should create decisions on separate branches")
      ow.test.assert(original.obsolete === false && isUnDef(original.supersededBy), true, "Supersession must not mutate historical state across branch boundaries")
      ow.test.assert(isUnDef(vm.supersededBy[original.handle]), true, "Cross-branch supersession must not enter the active replacement map")
    }, { contextVirtualization: true })
  }

  exports.testLegacyImportMarksCompletenessBoundary = function() {
    withVm(function(vm) {
      vm.importLegacy({ c: [{ role: "assistant", content: "already summarized" }] })
      ow.test.assert(vm.events.length === 1, true, "Legacy snapshot should import once")
      ow.test.assert(vm.events[0].metadata.legacyImport === true, true, "Legacy import should be explicit")
      ow.test.assert(vm.events[0].metadata.completeness === "legacy_snapshot_only", true, "Legacy import must not claim missing originals")
      vm.importLegacy({ c: [] })
      ow.test.assert(vm.events.length === 1, true, "Legacy import should be idempotent")
    })
  }

  exports.testSearchAndExactPagedRead = function() {
    withVm(function(vm) {
      var event = vm.captureToolExchange("lookup", { q: "small" }, "prefix hiddenneedle-suffix 😀", { stepLabel: 1 })
      var id = "h" + ("000000" + event.seq).slice(-6)
      var search = vm.search("needle", 5, 0)
      ow.test.assert(search.results.length === 1 && search.results[0].id === id, true, "Search should inspect exact content beyond the descriptor")
      var offset = 0
      var reconstructed = ""
      do {
        var page = vm.get(id, offset, 5)
        reconstructed += page.content
        offset = page.nextCursor
      } while (isDef(offset))
      var expected = stringify({ request: { q: "small" }, result: "prefix hiddenneedle-suffix 😀" }, __, "")
      ow.test.assert(reconstructed === expected, true, "Bounded reads should reconstruct the exact serialized object")
    })
  }

  exports.testProjectionProtectsRequirementsAndCollapsesOldLargeOutput = function() {
    withVm(function(vm) {
      var large = new Array(10001).join("x")
      var conversation = [
        { role: "system", content: "system rule" },
        { role: "user", content: large },
        { role: "assistant", content: large },
        { role: "assistant", content: "later one" },
        { role: "assistant", content: "later two" },
        { role: "assistant", content: "later three" },
        { role: "assistant", content: "latest" }
      ]
      vm.captureProviderConversation(conversation)
      var projected = vm.projectConversation(conversation, { currentStep: 9 })
      ow.test.assert(projected[0].content === "system rule", true, "System messages must remain exact")
      ow.test.assert(projected[1].content === large, true, "Unclassified user requirements must remain exact")
      ow.test.assert(projected[2].content.indexOf("[HISTORY_VM_REFERENCE ") === 0, true, "Old large assistant content should collapse to a durable reference")
      ow.test.assert(vm.metrics.last_projected_tokens < vm.metrics.last_baseline_tokens, true, "Projection should reduce estimated request tokens")
      var idMatch = projected[2].content.match(/HISTORY_VM_REFERENCE (h\d+)/)
      var exact = vm.get(idMatch[1], 0, 16000)
      ow.test.assert(exact.content.indexOf(large) >= 0, true, "Collapsed content must remain exactly retrievable")
      var compatible = vm.materializeConversation(projected)
      ow.test.assert(compatible[2].content === large, true, "Persisted legacy history must materialize references for VM-disabled reopening")
    })
  }

  exports.testCorruptTrailingWriteRebuildsSafely = function() {
    withVm(function(vm, conversation) {
      vm.captureUserMessage("committed")
      io.writeFileString(vm.journalPath, "{broken trailing write\n", __, true)
      var resumed = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: "test-conversation" })
      ow.test.assert(resumed.events.length === 1, true, "Incomplete journal tail must not become a committed event")
      ow.test.assert(resumed.events[0].content === "committed", true, "Committed prefix should survive corrupt tail")
    })
  }

  exports.testCorruptCheckpointRebuildsFromJournal = function() {
    withVm(function(vm, conversation) {
      vm.captureUserMessage("survives corrupt checkpoint")
      io.writeFileString(vm.checkpointPath, "{not json")
      var resumed = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: "test-conversation" })
      ow.test.assert(resumed.degraded === false, true, "A corrupt checkpoint should rebuild from the committed journal")
      ow.test.assert(resumed.events.length === 1 && resumed.events[0].content === "survives corrupt checkpoint", true, "Checkpoint rebuild must preserve committed events")
      ow.test.assert(resumed.metrics.checkpoint_rebuilds === 1, true, "Checkpoint rebuild should be visible in metrics")
    })
  }

  exports.testConcurrentWriterFailsClosed = function() {
    withVm(function(vm, conversation) {
      var stale = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: "test-conversation" })
      vm.captureUserMessage("writer one")
      var result = stale.captureUserMessage("stale writer")
      ow.test.assert(result === false, true, "A stale concurrent writer must not append")
      ow.test.assert(stale.degraded === true && stale.enabled === false, true, "A stale concurrent writer must visibly fail closed")
      var resumed = new MiniAHistoryVM({ enabled: true, conversationPath: conversation, conversationId: "test-conversation" })
      ow.test.assert(resumed.events.length === 1 && resumed.events[0].content === "writer one", true, "Concurrent rejection must leave the journal intact")
    })
  }

  exports.testExpansionIsBoundedAndExpires = function() {
    withVm(function(vm) {
      var large = new Array(20001).join("z")
      var conversation = [
        { role: "assistant", content: large },
        { role: "assistant", content: "one" },
        { role: "assistant", content: "two" },
        { role: "assistant", content: "three" },
        { role: "assistant", content: "four" }
      ]
      vm.captureProviderConversation(conversation)
      var cold = vm.projectConversation(conversation, { currentStep: 1 })
      var id = cold[0].content.match(/HISTORY_VM_REFERENCE (h\d+)/)[1]
      vm.expand(id, { offset: 100, limit: 50 }, 2)
      var expanded = vm.projectConversation(cold, { currentStep: 3 })
      ow.test.assert(expanded[0].content.length < 200, true, "Expansion must honor its bounded range")
      ow.test.assert(expanded[0].content.indexOf("HISTORY_VM_RANGE " + id) >= 0, true, "A partial expansion should retain paging provenance")
      ow.test.assert(vm.materializeConversation(expanded)[0].content === large, true, "Legacy persistence must materialize bounded expansions back to exact content")
      var expired = vm.projectConversation(cold, { currentStep: 5 })
      ow.test.assert(expired[0].content.indexOf("[HISTORY_VM_REFERENCE " + id + "]") === 0, true, "Expansion must expire after its short TTL")
    })
  }

  exports.testUnknownStructuredContentStaysInline = function() {
    withVm(function(vm) {
      var unknown = { role: "assistant", content: [{ type: "image", data: "opaque" }], providerMeta: { keep: true } }
      var conversation = [unknown, { role: "assistant", content: "one" }, { role: "assistant", content: "two" }, { role: "assistant", content: "three" }, { role: "assistant", content: "four" }]
      vm.captureProviderConversation(conversation)
      var projected = vm.projectConversation(conversation, { currentStep: 8 })
      ow.test.assert(stringify(projected[0], __, "") === stringify(unknown, __, ""), true, "Unknown or multimodal provider shapes must stay intact")
    })
  }

  exports.testRewindUsesNewBranchScope = function() {
    withVm(function(vm) {
      vm.captureUserMessage("abandoned requirement")
      vm.rewind(0)
      vm.captureUserMessage("active requirement")
      ow.test.assert(vm.search("abandoned", 10, 0).results.length === 0, true, "Default retrieval should exclude abandoned branches")
      ow.test.assert(vm.search("active", 10, 0).results.length === 1, true, "Default retrieval should include the active branch")
    })
  }

  exports.testUnavailableBackingDisablesCollapse = function() {
    var vm = new MiniAHistoryVM({ enabled: true, conversationPath: "/dev/null/conversation.json" })
    ow.test.assert(vm.enabled === false && vm.degraded === true, true, "Unwritable storage should visibly disable VM")
    var original = [{ role: "assistant", content: new Array(10001).join("x") }]
    ow.test.assert(stringify(vm.projectConversation(original), __, "") === stringify(original, __, ""), true, "Degraded VM must not collapse inline content")
  }
})()
