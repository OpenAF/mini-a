(function() {
  load("mini-a.js")
  load("js/core/mini-a-subtask.js")
  ow.loadServer()
  var spec = io.readFileYAML("mini-a-worker.yaml")
  var init = spec.jobs.filter(function(job) { return job.name === "Init" })[0].exec
  var helpers = init.substring(init.indexOf("global.__worker_getPublicUrl ="), init.indexOf("global.__worker_taskManager ="))
  var route = function(path) {
    var entry = spec.todo.filter(function(item) { return isMap(item) && item["((uri       ))"] === path })[0]
    if (!entry) throw new Error("Missing worker route " + path)
    var code = function(name) {
      var key = Object.keys(entry).filter(function(key) { return key.replace(/[()\s]/g, "") === name })[0]
      return key ? entry[key] : ""
    }
    if (!code("execURI")) throw new Error("Missing worker handler " + path)
    return new Function("request", code("execPre") + "\n" + code("execURI"))
  }
  var fixture = function(fn) {
    var saved = {}, manager = new SubtaskManager({}, { maxConcurrent: 1 }), executions = 0
    Object.keys(global).filter(function(key) { return key.indexOf("__worker_") === 0 }).forEach(function(key) { saved[key] = global[key] })
    manager._startWatchdog = function() {}
    manager._startLocalSubtask = function(task) { executions++; manager._completeSubtask(task, "fixture", "done", {}, {}); manager._processQueue() }
    global.__worker_args = { apitoken: "receipt-fixture-token", defaulttimeout: 300000, maxtimeout: 600000, taskretention: 1 }
    global.__worker_ipallow = []
    global.__worker_instanceId = genUUID()
    global.__worker_submissionLock = "worker_receipt_test_" + genUUID()
    global.__worker_submissions = Object.create(null)
    global.__worker_tasks = {}
    global.__worker_taskManager = manager
    global.__worker_subtaskToTaskId = {}
    global.__worker_subtaskShortToTaskId = {}
    global.__worker_logTaskEvent = function() {}
    global.__worker_getSkills = function() { return [] }
    new Function(helpers)()
    try { fn({ manager: manager, executions: function() { return executions }, payload: function() {
      return { goal: "fixture", submissionId: genUUID(), workerInstanceId: global.__worker_instanceId, args: {} }
    } }) }
    finally {
      manager.destroy()
      Object.keys(global).filter(function(key) { return key.indexOf("__worker_") === 0 }).forEach(function(key) { delete global[key] })
      Object.keys(saved).forEach(function(key) { global[key] = saved[key] })
    }
  }

  exports.testShellGuardAdmission = function() {
    fixture(function(f) {
      // Exercise the same auth prelude and one-shot handler as a live worker.
      var reviewRoute = route("/hitl")
      var response = new java.util.concurrent.atomic.AtomicReference()
      var request = { header: {}, files: { postData: stringify({ taskId: "review", id: "request", decision: "approve" }) } }
      global.__worker_tasks.review = { subtaskId: "review" }
      f.manager.subtasks.review = { status: "running", review: { answer: response, request: { id: "request", expires: now() + 5000 } } }
      ow.test.assert(reviewRoute(request).status, 401, "Worker authorization required")
      request.header.authorization = "Bearer " + global.__worker_args.apitoken
      ow.test.assert(reviewRoute(request).status, 200, "Authorized decision accepted")
      ow.test.assert(String(response.get()), "approve", "Decision reaches pending operation")
      ow.test.assert(reviewRoute(request).status, 409, "Duplicate decision rejected")
      delete global.__worker_tasks.review
      delete f.manager.subtasks.review

      // Exercise HTTP decisions against a real paused run owned by the operator.
      var root = String(java.nio.file.Files.createTempDirectory("mini-a-http-review-"))
      var agent = new MiniA()
      agent.fnI = function() {}
      agent._startInternal = function() {
        this._review({ type: "tool", name: "publish" }, {}, false)
      }
      var pause = agent.start({ goal: "Test", hitl: "strict", shellbatch: true, runroot: root, runid: "paused" })
      request.files.postData = stringify({ runid: "paused", id: pause.pending.id, decision: "approve" })
      ow.test.assert(reviewRoute(request).status, 409, "Durable review disabled by default")
      global.__worker_args.runroot = root
      ow.test.assert(reviewRoute(request).status, 200, "Durable decision accepted")
      ow.test.assert(reviewRoute(request).status, 409, "Durable decision cannot be reused")
      delete global.__worker_args.runroot

      var required = { enabled: true, ask: "medium", deny: "critical", timeout: 5000 }
      var payload = f.payload()
      payload.args = { _shellGuardRequired: required, shellguard: "off", shellbatch: false, modeldec: { type: "fixture", model: "untrusted" } }
      var result = global.__worker_submitTask(payload, global.__worker_args)
      var args = global.__worker_tasks[result.taskId].args
      ow.test.assert(args._shellGuardRequired, required, "Parent requirement survives admission")
      ow.test.assert(args.shellbatch, true, "Worker approvals are headless")
      ow.test.assert(isUnDef(args.modeldec), true, "Remote credentials not imported")
      var task = Object.keys(f.manager.subtasks).map(function(id) { return f.manager.subtasks[id] })[0]
      ow.test.assert(f.manager._buildChildArgs(task)._shellGuardRequired, required, "Requirement survives actual worker child merge")
      global.__worker_args.modeldec = { type: "fixture", model: "worker" }
      global.__worker_args.shellguardask = "low"
      payload = f.payload(); payload.args.usedecide = false
      result = global.__worker_submitTask(payload, global.__worker_args)
      args = global.__worker_tasks[result.taskId].args
      ow.test.assert(MiniAShellGuard.resolve(args).ask, "low", "Task opt-out cannot weaken worker guard")
      payload = f.payload(); payload.args._shellGuardRequired = { enabled: false }
      ow.test.assert(global.__worker_submitTask(payload, global.__worker_args).code, 400, "Invalid contract rejected")
    })
  }

  exports.testWorkerReceiptsAndUnpolledCleanup = function() {
    fixture(function(f) {
      var payload = f.payload()
      payload.args = { maxsteps: 2, raw: true }
      payload.args._skillHandoff = [{ ref: "local:report", revision: "v1", args: "customer-42", required: true }]
      var first = global.__worker_submitTask(payload, global.__worker_args)
      var reordered = clone(payload)
      reordered.args = { raw: true, _skillHandoff: payload.args._skillHandoff, maxsteps: 2 }
      var duplicate = global.__worker_submitTask(reordered, global.__worker_args)
      ow.test.assert(duplicate.taskId, first.taskId, "Duplicate requests return the same task")
      ow.test.assert(f.executions(), 1, "Exactly one execution")
      ow.test.assert(global.__worker_tasks[first.taskId].args._autoDecompose, false, "Worker tasks cannot recursively auto-decompose")
      ow.test.assert(global.__worker_tasks[first.taskId].args._skillHandoff[0].args, "customer-42", "Remote handoff preserves invocation arguments")
      var changed = clone(payload); changed.goal = "different"
      ow.test.assert(global.__worker_submitTask(changed, global.__worker_args).code, 409, "Payload conflicts are rejected")
      changed = clone(payload); changed.workerInstanceId = "previous-worker"
      ow.test.assert(global.__worker_submitTask(changed, global.__worker_args).code, 409, "Stale worker identity is rejected")
      var lookup = { submissionId: payload.submissionId, workerInstanceId: payload.workerInstanceId }
      ow.test.assert(global.__worker_submissionStatus(lookup).body.taskId, first.taskId, "Receipt lookup recovers accepted task")
      ow.test.assert(global.__worker_submissionStatus({ submissionId: "__proto__", workerInstanceId: payload.workerInstanceId }).code, 404, "Prototype-like IDs cannot collide with object properties")
      // Simulate a disconnected client: wrapper state never observed completion.
      var task = global.__worker_tasks[first.taskId], completedAt = f.manager.status(task.subtaskId).completedAt
      task.status = "running"; task.completedAt = __
      global.__worker_cleanupTasks(completedAt + 1001)
      ow.test.assert(Object.keys(global.__worker_tasks).length, 0, "Unpolled finished tasks expire")
      ow.test.assert(Object.keys(f.manager.subtasks).length, 0, "Authoritative manager entry expires too")
      ow.test.assert(Object.keys(global.__worker_subtaskToTaskId).length, 0, "Task indexes expire")
      ow.test.assert(global.__worker_submissionStatus(lookup).code, 404, "Receipts expire with tasks")
      global.__worker_instanceId = genUUID()
      ow.test.assert(global.__worker_submissionStatus(lookup).code, 409, "Restart cannot authorize replay")
    })
  }

  exports.testComputeOnlyWorkerRestriction = function() {
    fixture(function(f) {
      global.__worker_args.useshell = true; global.__worker_args.readwrite = true; global.__worker_args.useutils = true
      global.__worker_args.usetools = true; global.__worker_args.usedelegation = true; global.__worker_args.workers = ["http://example.invalid"]
      global.__worker_args.mcp = "(cmd: 'unsafe')"; global.__worker_args.fileallow = ["/tmp"]
      f.manager.parentArgs = merge({}, global.__worker_args)
      var payload = f.payload(); payload.args = { _remoteComputeOnly: { version: 1 }, useplanning: true }
      var result = global.__worker_submitTask(payload, global.__worker_args)
      ow.test.assert(isString(result.taskId), true, "Compute-only request admitted")
      var submitted = global.__worker_tasks[result.taskId], child = f.manager._buildChildArgs(f.manager.subtasks[submitted.subtaskId])
      ;["useshell", "readwrite", "useutils", "usetools", "usedelegation", "useplanning", "usememory"].forEach(function(k) {
        ow.test.assert(child[k], false, "Worker configuration cannot widen " + k)
      })
      ow.test.assert(child.fileallow.length, 0, "Worker file access is deny-all after parent merge")
      ow.test.assert(isUnDef(child.mcp), true, "Configured external MCP cannot be started")
      ow.test.assert(child.workers.length, 0, "Recursive workers are disabled")
      ow.test.assert(child._autoDecompose, false, "Recursive decomposition is disabled")
      var bad = f.payload(); bad.args = { _remoteComputeOnly: { version: 2 } }
      ow.test.assert(global.__worker_submitTask(bad, global.__worker_args).code, 400, "Unknown contract fails closed")
      bad = f.payload(); bad.args = { _remoteComputeOnly: { version: 1 }, _skillHandoff: [{ ref: "local:x", required: true }] }
      ow.test.assert(global.__worker_submitTask(bad, global.__worker_args).code, 400, "Required skills are not silently dropped")
      ow.test.assert(global.__worker_getInfoResponse().capabilities.indexOf("compute-only-v1") >= 0, true, "Info advertises the contract")
      ow.test.assert(global.__worker_getAgentCard().additionalInterfaces.indexOf("compute-only-v1") >= 0, true, "Agent card advertises the contract")
    })
  }

  exports.testScopedFileWorkerRestriction = function() {
    fixture(function(f) {
      var root = String(java.nio.file.Files.createTempDirectory("mini-a-worker-scope-").toFile().getCanonicalPath())
      var readDir = root + "/read", writeDir = root + "/write"
      io.mkdir(readDir); io.mkdir(writeDir)
      try {
        global.__worker_args = merge(global.__worker_args, { useutils: true, usestdutils: true, usetools: true, readwrite: true,
          useshell: true, utilsroot: root, fileallow: [root], policy: { shell: "deny" } })
        f.manager.parentArgs = merge({}, global.__worker_args)
        var contract = { version: 1, root: root, reads: [readDir], writes: [writeDir], parentFileallow: [root], policies: [{ deniedTools: ["other"] }] }
        var payload = f.payload(); payload.args = { _remoteScopedFilesV1: contract }
        var result = global.__worker_submitTask(payload, global.__worker_args)
        ow.test.assert(isString(result.taskId), true, "Scoped request admitted")
        var stored = global.__worker_tasks[result.taskId], child = f.manager._buildChildArgs(f.manager.subtasks[stored.subtaskId])
        ow.test.assert(child.fileallow.length, 2, "Read access is limited to declared scopes")
        ow.test.assert(child._remoteWriteAllow, [writeDir], "Write access uses its separate scope")
        ow.test.assert(child.utilsallow, "read,apply_patch", "Only scoped file tools are exposed")
        ow.test.assert(child.useshell, false, "Shell remains disabled")
        ow.test.assert(child._inheritedPolicies.length, 2, "Both worker and parent policy are retained")
        io.writeFileString(readDir + "/source.txt", "source")
        var agent = new MiniA(); agent.fnI = function() {}; agent._configureFileAccess(child); agent._initPolicyRuntime(child)
        var tools = agent._createUtilsMcpConfig(child).options.fns
        ow.test.assert(isDef(tools.read) && isDef(tools.apply_patch) && isUnDef(tools.webfetch), true, "Only admitted utility tools are exposed")
        var badPatch = tools.apply_patch({ patchText: "*** Begin Patch\n*** Add File: read/forbidden.txt\n+no\n*** End Patch" })
        ow.test.assert(isDef(badPatch.error) && !io.fileExists(readDir + "/forbidden.txt"), true, "Read-only scope cannot be written")
        var goodPatch = tools.apply_patch({ patchText: "*** Begin Patch\n*** Add File: write/allowed.txt\n+yes\n*** End Patch" })
        ow.test.assert(isUnDef(goodPatch.error) && io.fileExists(writeDir + "/allowed.txt"), true, "Declared write scope is usable")
        var bad = f.payload(); bad.args = { _remoteScopedFilesV1: merge(contract, { writes: ["/tmp"] }) }
        ow.test.assert(global.__worker_submitTask(bad, global.__worker_args).code, 403, "Scope outside the shared root is rejected")
        ow.test.assert(global.__worker_getInfoResponse().capabilities.indexOf("scoped-files-v1") >= 0, true, "Scoped protocol is advertised")
      } finally { io.rm(root) }
    })
  }

  exports.testWorkerConcurrentDuplicateSubmissions = function() {
    fixture(function(f) {
      var payload = f.payload()
      var responses = pForEach([1, 2, 3, 4, 5, 6], function() { return global.__worker_submitTask(clone(payload), global.__worker_args) })
      ow.test.assert(responses.every(function(result) { return isString(result.taskId) && result.taskId === responses[0].taskId }), true, "Concurrent admissions share one receipt")
      ow.test.assert(f.executions(), 1, "Concurrent duplicates execute exactly once")
      var rejected = f.payload(); rejected.goal = ""
      ow.test.assert(global.__worker_submitTask(rejected, global.__worker_args).code, 400, "Admission validation remains intact")
      ow.test.assert(global.__worker_submitTask(rejected, global.__worker_args).code, 400, "Rejected admission is not retried")
      global.__worker_cleanupTasks(Date.now() + 1001)
      ow.test.assert(Object.keys(global.__worker_submissions).length, 0, "Rejected receipts also expire")
    })
  }

  exports.testRemoteSubmissionRecoveryTransport = function() {
    ;[false, true].forEach(function(useA2A) {
      ;["lost-response", "restart", "cancel", "missing", "legacy"].forEach(function(scenario) {
        fixture(function(f) {
          var server = ow.server.httpd.start(__, "127.0.0.1"), parent = new SubtaskManager({}, {})
          var submitPath = useA2A ? "/message:send" : "/task", submissions = 0, lookups = 0, cancellations = 0, admission
          var submit = route(submitPath), lookup = route("/submission/status")
          var routes = {}
          routes[submitPath] = function(request) {
            submissions++
            if (scenario !== "missing") {
              admission = submit(request)
            }
            if (scenario === "restart") global.__worker_instanceId = genUUID()
            if (scenario === "cancel") parent.cancel(parentId, "fixture cancelled")
            return ow.server.httpd.reply(stringify({ error: "Lost admission response" }), 500, ow.server.httpd.mimes.JSON)
          }
          routes["/submission/status"] = function(request) { lookups++; return lookup(request) }
          ;["/info", "/.well-known/agent.json"].forEach(function(path) { routes[path] = route(path) })
          ;["/status", "/tasks", "/result"].forEach(function(path) { routes[path] = route(path) })
          ;["/cancel", "/tasks:cancel"].forEach(function(path) {
            var cancel = route(path)
            routes[path] = function(request) { cancellations++; return cancel(request) }
          })
          ow.server.httpd.route(server, routes)
          var url = "http://127.0.0.1:" + server.getPort()
          global.__worker_args.onport = server.getPort()
          parent.parentArgs = { apitoken: "receipt-fixture-token" }
          parent.remoteDelegation = true
          parent.useA2A = useA2A
          parent.remotePollIntervalMs = 1
          parent._startWatchdog = function() {}
          parent._nextWorkerForSubtask = function() { return url }
          var card = parent._remoteGet(url, "/.well-known/agent.json")
          ow.test.assert(card.workerInstanceId, global.__worker_instanceId, "AgentCard endpoint works before worker registration initializes networking")
          ow.test.assert(parent._fetchWorkerProfile(url, card).workerInstanceId, global.__worker_instanceId, "Inline registration carries the worker identity")
          parent._workerProfiles[url] = parent._fetchWorkerProfile(url)
          ow.test.assert(parent._workerProfiles[url].workerInstanceId, global.__worker_instanceId, "HTTP discovery carries the worker process identity")
          ow.test.assert(parent._workerProfiles[url].capabilities.indexOf("submission-recovery-v1") >= 0, true, "HTTP discovery negotiates recovery")
          ow.test.assert(parent._workerProfiles[url].capabilities.indexOf("task-outcome-v1") >= 0, true, "HTTP discovery negotiates task outcomes")
          ow.test.assert(parent._workerProfiles[url].capabilities.indexOf("execution-budget-v1") >= 0, true, "HTTP discovery negotiates aggregate budget enforcement")
          if (scenario === "legacy") parent._workerProfiles[url].capabilities = []
          var parentId = parent.submit("fixture", {}, { maxAttempts: 2 })
          try {
            parent.start(parentId)
            $doWait(parent.subtasks[parentId]._executionPromise)
            var task = parent.subtasks[parentId]
            ow.test.assert(submissions, 1, "Lost response never replays submission (" + scenario + ", A2A=" + useA2A + ")")
            ow.test.assert(f.executions(), scenario === "missing" ? 0 : 1, "Exactly one worker execution at most (" + scenario + ", A2A=" + useA2A + ", admission=" + stringify(admission) + ", error=" + task.error + ")")
            ow.test.assert(task.status, scenario === "lost-response" ? "completed" : scenario === "cancel" ? "cancelled" : "failed", "Recovery preserves outcome and cancellation")
            ow.test.assert(parent.metrics.retried, 0, "Ambiguity never queues execution retries")
            if (scenario === "lost-response" || scenario === "cancel") {
              ow.test.assert(parent.metrics.remoteSubmissionRecoveries, 1, "Receipt recovery is counted")
              ow.test.assert(lookups >= 1 && lookups <= 3, true, "Receipt recovery remains within three lookups (" + scenario + ")")
              if (scenario === "cancel") ow.test.assert(cancellations, 1, "Late recovered task is cancelled")
            } else {
              ow.test.assert(lookups, scenario === "legacy" ? 0 : 3, "Only negotiated workers use bounded lookup")
              ow.test.assert(task.error.indexOf("Remote outcome unknown") >= 0, true, "Unavailable receipt remains explicitly unknown")
            }
            parent.parentArgs.apitoken = "wrong"
            var denied = false
            try { parent._remoteRequest(url, "/submission/status", { submissionId: "fixture", workerInstanceId: global.__worker_instanceId }) } catch(e) { denied = true }
            ow.test.assert(denied, true, "Receipt lookup uses worker authentication")
          } finally { parent.destroy(); ow.server.httpd.stop(server) }
        })
      })
    })
  }
  exports.testWorkerBudgetCeilingsAndOutcome = function() {
    fixture(function(f) {
      global.__worker_args.runmaxtokens = 2000
      global.__worker_args.runmaxtimems = 4000
      var payload = f.payload()
      payload.args = { orchestration: "auto", runmaxtokens: 9000, runmaxtimems: 10000 }
      var result = global.__worker_createTask(payload, global.__worker_args)
      var task = global.__worker_tasks[result.taskId]
      ow.test.assert(task.args.runmaxtokens, 2000, "Worker operator token ceiling cannot be raised remotely")
      ow.test.assert(task.args.runmaxtimems, 4000, "Worker operator time ceiling cannot be raised remotely")
      ow.test.assert(task.args.orchestration, "auto", "Capped worker tasks enable budget admission")
      f.manager._startLocalSubtask = function(subtask) {
        f.manager._completeSubtask(subtask, "fixture", "ready", {}, { execution: { outcome: "partial", usage: { spent: 2000, estimated: 0 } } })
      }
      f.manager.start(task.subtaskId)
      ow.test.assert(f.manager.result(task.subtaskId).outcome, "partial", "Worker child outcome survives lifecycle completion")
      payload = f.payload(); payload.args = { runmaxtokens: -1 }
      var rejected = false
      try { global.__worker_createTask(payload, global.__worker_args) } catch(e) { rejected = true }
      ow.test.assert(rejected, true, "Invalid allocation cannot bypass worker admission")
    })
  }
})()
