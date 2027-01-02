// Execute the actual YAML route bodies with deterministic scheduling and agent fixtures.
const yaml = webSource()
const route = name => yaml.split('((uri          )): /' + name + '\n')[1].split('((execURI      )): | #js\n')[1].split(/\n(?=[^ \n])/)[0].replace(/^    /gm, '')
let serial = 0, starts = 0, closes = 0, fail = false, scheduleFail = false
let finalResult = { answer: 'fixture answer' }
const pending = [], agents = []
class Agent {
  constructor() { agents.push(this); this.history = [] }
  setInteractionFn(fn) { this.fn = fn }
  _beginStartupTiming(args) { this.submittedAt = args.__startupSubmittedAt }
  prepareSession(args) { this.preparedArgs = args }
  init(args) {
    this.args = args; if (fail)
      throw Error('init fixture failure')
  }
  start(args) {
    if (!this.args)
      this.init(args)
    if (this.history.length === 0)
      assert.equal(args, this.args, 'init and start share complete args')
    this.lastArgs = args
    starts++
    this.history.push({ tool: 'fixture result' })
    return finalResult
  }
  _stopAgentResources() { closes++ }
}
const g = {
  __busy: {}, __runTokens: {}, __conversations: {}, __res: {}, __lastActivity: {}, __logpromptheaders: [],
  __memorysessionheader: 'x-session', __historypath: '/fixture',
  __sessionLock: { lock() { }, unlock() { } }, maArgs: { goalprefix: 'Prefix: ', usememory: true },
  _mini_a_web_checkToken: () => true, _mini_a_web_isValidUuid: () => true,
  _mini_a_web_loadFile: x => x
}
const c = {
  global: g, MiniA: Agent, __: undefined, genUUID: () => 'token-' + ++serial,
  isDef: x => x !== undefined && x !== null, isUnDef: x => x === undefined || x === null,
  isMap: x => x !== null && typeof x === 'object' && !Array.isArray(x), isObject: x => x !== null && typeof x === 'object',
  isNumber: x => typeof x === "number", isString: x => typeof x === 'string', isFunction: x => typeof x === 'function', isArray: Array.isArray,
  toBoolean: x => x === true, merge: (a, b) => ({ ...a, ...b }), jsonParse: JSON.parse, stringify: JSON.stringify,
  af: { fromJSSLON: JSON.parse, toSLON: JSON.stringify }, ow: { server: { httpd: { reply: x => x } } },
  log() { }, logErr() { }, logWarn() { }, printErr(e) { throw e }, $err() { }, __miniAErrMsg: String,
  sleep() { }, now: Date.now,
  $tb(fn) { return { stopWhen(check) { this.check = check; return this }, exec() { fn(); this.check(true) } } },
  $doV(fn) {
    if (scheduleFail)
      throw Error('schedule failed'); pending.push(fn); return { catch() { } }
  }
}
c.__miniAPath = p => p
isolated.create(c)
isolated.run(readFixture('js/core/mini-a-common.js'), c)
isolated.run(readFixture('js/web/mini-a-web-attachments.js'), c)
isolated.run(readFixture('public/embed-context.js'), c)
isolated.run(readFixture('js/web/mini-a-web-embed.js'), c)
c.MiniAWebEmbed.config = { enabled: true, contextRequired: true, fields: { customerId: { type: 'string', required: true } } }
const helpers = yaml.slice(yaml.indexOf('    global._mini_a_web_reserve ='), yaml.indexOf('    global.__webtoken =')).replace(/^    /gm, '')
isolated.run(helpers, c)
// Exercise the real request header map as supplied by the HTTP route.
function call(name, data, header) {
  c.request = { files: { postData: JSON.stringify(data) }, header: header || { 'x-session': ' selected ' } }
  return isolated.run('(function(){' + route(name) + '})()', c)
}
const browser = { viewportWidth: 777 }
assert.equal(call('prompt', { uuid: 'a', prompt: 'first\r\nline', browserContext: browser }).uuid, 'a')
assert.equal(call('prompt', { uuid: 'a', prompt: 'overlap' }).error, 'session busy')
assert.equal(call('clear', { uuid: 'a', force: true }).error, 'session busy')
assert.equal(call('load-history', { uuid: 'a', history: [] }).error, 'session busy')
call('prompt', { uuid: 'b', prompt: 'independent' })
assert.equal(pending.length, 2)
pending.shift()()
pending.shift()()
assert.equal(starts, 2)
assert.equal(g.__busy.a, undefined)
assert.equal(agents[0].args.goal, 'Prefix: first\nline')
assert.equal(agents[0].args.memorysessionid, 'selected')
assert.equal(agents[0].args.browsercontext.viewportWidth, 777)
call('prompt', { uuid: 'a', prompt: 'second', browserContext: { viewportWidth: 999 } })
pending.shift()()
assert.equal(agents.length, 2)
assert.equal(agents[0].history.length, 2)
assert.equal(agents[0].lastArgs.browsercontext, undefined)
call('clear', { uuid: 'a', force: true })
assert.equal(closes, 1)
call('clear', { uuid: 'a', force: true })
assert.equal(closes, 1)
fail = true
call('prompt', { uuid: 'failed', prompt: 'x' })
pending.shift()()
assert.equal(g.__busy.failed, undefined)
assert.equal(g.__conversations.failed, undefined)
assert.equal(closes, 2)
fail = false
scheduleFail = true
call('prompt', { uuid: 'schedule', prompt: 'x' })
assert.equal(g.__busy.schedule, undefined)
const t = g._mini_a_web_reserve('owner')
g._mini_a_web_release('owner', 'wrong')
assert.equal(g.__busy.owner, true)
g._mini_a_web_release('owner', t)
print('Web session route checks passed.')
// Expiry cannot remove a reserved session, and history retention still closes resources.
const cleanup = yaml.split('- name : Periodic cleanup of old sessions')[1].split('  exec : | #js\n')[1].split('\n#')[0].replace(/^    /gm, '')
c.args = { historyretention: 1, ssequeuetimeout: 1 }
c.now = () => Date.now()
g.__historykeep = true
g.__sseQueues = {}
g.__lastActivity.b = 0
const busy = g._mini_a_web_reserve('b')
isolated.run(cleanup, c)
assert.ok(g.__conversations.b)
g._mini_a_web_release('b', busy)
isolated.run(cleanup, c)
assert.equal(g.__conversations.b, undefined)
assert.equal(closes, 3)
// Retained-history clear also closes the idle agent without erasing transcript.
g.__usehistory = true
g.__conversations.retained = new Agent()
g.__res.retained = [{ event: 'final', message: 'saved' }]
call('clear', { uuid: 'retained' })
assert.equal(closes, 4)
assert.equal(g.__res.retained.length, 1)
g.__conversations.loaded = new Agent()
call('load-history', { uuid: 'loaded', history: [] })
assert.equal(closes, 5)
// Execute the bootstrap block in both ownership modes.
const bootstrap = yaml.slice(yaml.indexOf('    var needsWorkerRegBootstrap'), yaml.indexOf('    global._mini_a_web_historyS3Key')).replace(/^    /gm, '')
c.args = { mcplazy: false }
isolated.run(bootstrap, c)
assert.equal(closes, 5)
c.args = { mcplazy: false, workerreg: 9999 }
isolated.run(bootstrap, c)
assert.equal(closes, 5)
assert.ok(g.__bootstrapAgent)
print('Web expiry, history and bootstrap ownership checks passed.')
// All supported result shapes reach the final transcript without losing typed data.
g.__usehistory = false
scheduleFail = false
for (const [value, expected] of [
  ['```markdown\n# Answer\n```', '# Answer'],
  [{ answer: '```markdown\n# Answer\n```' }, '# Answer'],
  [{ answer: 42 }, '{"answer":42}'],
  [{ answer: { count: 2 } }, '{"answer":{"count":2}}'],
  ['```mermaid\ngraph TD; A-->B\n```', '```mermaid\ngraph TD; A-->B\n```']
]) {
  finalResult = value
  call('prompt', { uuid: 'shape', prompt: 'x' })
  pending.shift()()
  assert.equal(g.__res.shape.at(-1).event, 'final')
  assert.equal(g.__res.shape.at(-1).message, expected)
}
g.maArgs.format = 'raw'
finalResult = '```markdown\nraw answer\n```'
call('prompt', { uuid: 'shape', prompt: 'x' })
pending.shift()()
assert.equal(g.__res.shape.at(-1).message, finalResult)
finalResult = undefined
call('prompt', { uuid: 'shape', prompt: 'x' })
pending.shift()()
assert.equal(g.__res.shape.at(-1).event, '❗')
assert.match(g.__res.shape.at(-1).message, /no final answer/)
assert.equal(g.__busy.shape, undefined)
assert.equal(g.__conversations.shape, undefined)
print('Web final-result shape checks passed.')
// Advanced transport cannot instantiate or mutate sessions before opt-in and authentication.
assert.equal(call('advanced', { uuid: 'a', action: 'snapshot' }).error, 'Advanced mode is disabled')
let advancedCalls = 0
g.__advanced = { request(data) { advancedCalls++; return { uuid: data.uuid, ok: true } } }
g._mini_a_web_checkToken = () => false
assert.equal(call('advanced', { uuid: 'a', action: 'snapshot' }).error, 'unauthorized')
assert.equal(advancedCalls, 0)
g._mini_a_web_checkToken = () => true
assert.equal(call('advanced', { uuid: 'a', action: 'snapshot' }).ok, true)
assert.equal(call('advanced', { uuid: 'a', command: 'x'.repeat(150001) }).error, 'Invalid advanced request')
assert.equal(advancedCalls, 1)
print('Advanced opt-in, authentication and request-size checks passed.')
// Custom command labels reach the transcript and journal while the agent receives
// the full prompt, including on a reused agent and after returning to plain input.
const commandEvents = []
g._mini_a_web_extractSubtaskId = message => /^\[subtask:([^\]]+)\]/.exec(message)?.[1]
const commandState = {
  runtime: {
    options: () => ({}), attach() { }, sync() { }, beginTrace: () => () => { },
    saveConversation() { }, afterGoal() { }
  }
}
g.__advanced = {
  sessions: { commands: commandState }, get(uuid) { return this.sessions[uuid] }, persist() { }, safe: x => x,
  emit(state, type, value) { commandEvents.push({ type, value }) }
}
Agent.prototype.setTraceFn = function() { }
const originalStart = Agent.prototype.start
Agent.prototype.start = function(args) {
  this.fn('user', args.goal)
  return originalStart.call(this, args)
}
finalResult = 'Command answer'
for (const [prompt, displayPrompt] of [
  ['Expanded impact instructions', '/git-impact'],
  ['Expanded commit instructions', '/git-commit'],
  ['Plain follow-up', undefined]
]) {
  call('prompt', { uuid: 'commands', prompt, displayPrompt })
  pending.shift()()
  assert.equal(g.__conversations.commands.lastArgs.goal, 'Prefix: ' + prompt)
  assert.equal(g.__res.commands.filter(e => e.event === '👤').at(-1).message, displayPrompt || prompt)
  assert.equal(commandEvents.filter(e => e.type === 'user').at(-1).value, displayPrompt || prompt)
  assert.equal(commandState.displayPrompt, undefined, 'display label cleared after the run')
}
call('prompt', { uuid: 'simple-label', prompt: 'Simple prompt', displayPrompt: '/ignored' })
pending.shift()()
assert.equal(g.__res['simple-label'].find(e => e.event === '👤').message, 'Simple prompt')
assert.equal(g.__conversations['simple-label']._webGoalPrefix, undefined, 'prefix expires after the run')
assert.doesNotMatch(JSON.stringify(call('result', { uuid: 'simple-label' })), /Prefix: /, 'prefix is absent from the browser response')
Agent.prototype.start = originalStart
print('Advanced custom command display checks passed.')
// A first Simple prompt must attach input before any browser snapshot is fetched.
let simpleAttached = 0
const simpleState = { runtime: { ...commandState.runtime, attach() { simpleAttached++ } } }
g.__advanced.get = function(uuid) {
  assert.equal(uuid, 'simple-first')
  this.sessions[uuid] = simpleState
  return simpleState
}
call('prompt', { uuid: 'simple-first', prompt: 'First Simple goal' })
pending.shift()()
assert.ok(simpleAttached > 0, 'Simple prompt initializes and attaches the interactive runtime')
assert.equal(simpleState.kind, 'prompt')
print('First Simple prompt attaches browser input without a prior snapshot.')
// Advanced new-conversation and expiry preserve console history and its VM store.
let savedAdvanced = 0, persistedAdvanced = 0, disposedAdvanced = 0, deletedVm = 0, prunedAdvanced = 0
g.__advanced = {
  sessions: {
    advanced: {
      runtime: {
        saveConversation() { savedAdvanced++ }, dispose() { disposedAdvanced++ }
      }
    }
  },
  persist() { persistedAdvanced++ }, pruneHistory() { prunedAdvanced++ }
}
g.__usehistory = false
g.__historykeep = false
g.__conversations.advanced = new Agent()
g.__conversations.advanced._historyVm = { deleteOwnedStore() { deletedVm++ } }
g.__res.advanced = [{ event: 'final', message: 'kept' }]
assert.equal(call('clear', { uuid: 'advanced' }).status, 'cleared')
assert.equal(savedAdvanced, 1)
assert.equal(persistedAdvanced, 1)
assert.equal(deletedVm, 0)
assert.equal(g.__res.advanced.length, 1)
g.__lastActivity.advanced = 0
c.args = { historyretention: 1, ssequeuetimeout: 1 }
isolated.run(cleanup, c)
assert.equal(prunedAdvanced, 1)
assert.equal(disposedAdvanced, 1)
assert.equal(deletedVm, 0)
assert.equal(g.__advanced.sessions.advanced, undefined)
print('Advanced history lifecycle checks passed.')
Agent.prototype.start = function(args) {
  this.fn('user', args.goal)
  return originalStart.call(this, args)
}
// Binary data is processed only inside the accepted, reserved prompt run.
delete g.__advanced
g.__useattach = true
const attachment = { name: 'report.pdf', base64: encodeBase64('%PDF-fixture') }
let processed = 0
c.MiniAWebAttachments.process = (items, prompt, agent, alive, progress) => {
  processed++
  assert.equal(alive(), true)
  assert.equal(items[0].name, 'report.pdf')
  progress('Processing attachment: report.pdf')
  return prompt + '\nDocument evidence'
}
assert.equal(call('prompt', { uuid: 'binary', prompt: 'Read', attachments: [attachment] }).error, undefined, 'accepted submission has no error')
assert.equal(processed, 0, 'extraction is asynchronous')
assert.equal(call('prompt', { uuid: 'binary', prompt: 'Overlap', attachments: [attachment] }).busy, true)
pending.shift()()
assert.equal(processed, 1)
assert.match(g.__conversations.binary.lastArgs.goal, /Document evidence/)
const binaryUser = g.__res.binary.find(e => e.event === '👤')
assert.match(binaryUser.message, /Document evidence/, 'model history retains extracted content')
assert.equal(binaryUser.displayMessage, 'Read\n\n📎 report.pdf')
assert.equal(g.__conversations.binary._webAttachmentDisplayPrompt, undefined, 'display label expires after the run')
const binaryResult = call('result', { uuid: 'binary' })
assert.match(binaryResult.content, /Read/)
assert.match(binaryResult.content, /report.pdf/)
assert.doesNotMatch(binaryResult.content, /Document evidence/, 'answer view hides Tika source text')
assert.equal(binaryResult.history.find(e => e.event === '👤').displayMessage, binaryUser.displayMessage)
assert.equal(JSON.stringify(g.__res.binary).includes(attachment.base64), false, 'binary payload is absent from transcript')
assert.match(call('prompt', { uuid: 'invalid', prompt: 'Read', attachments: [{ ...attachment, name: 'x.exe' }] }).error, /unsupported/)
assert.equal(g.__busy.invalid, undefined)
const priorStarts = starts
c.MiniAWebAttachments.process = () => { throw Error('report.pdf: parser failed') }
call('prompt', { uuid: 'binary-failure', prompt: 'Read', attachments: [attachment] })
pending.shift()()
assert.equal(starts, priorStarts, 'failed extraction never starts the agent')
assert.match(g.__res['binary-failure'].at(-1).message, /parser failed/)
call('prompt', { uuid: 'binary-stop', prompt: 'Read', attachments: [attachment] })
g.__attachmentStops['binary-stop'] = g.__runTokens['binary-stop']
c.MiniAWebAttachments.process = (items, prompt, agent, alive) => { assert.equal(alive(), false); throw Error('cancelled') }
pending.shift()()
assert.equal(starts, priorStarts)
assert.equal(g.__busy['binary-stop'], undefined)
print('Web binary processing, failure and cancellation checks passed.')
const beforeExpandedLimit = starts
c.MiniAWebAttachments.process = () => 'x'.repeat(120001)
call('prompt', { uuid: 'binary-limit', prompt: 'Read', attachments: [attachment] })
pending.shift()()
assert.equal(starts, beforeExpandedLimit)
assert.match(g.__res['binary-limit'].at(-1).message, /prompt exceeds/)
c.MiniAWebAttachments.process = (items, prompt, agent, alive) => { assert.equal(alive(), true); return prompt + '\nSaved evidence' }
call('prompt', { uuid: 'binary-stop', prompt: 'Try again', attachments: [attachment] })
pending.shift()()
assert.equal(starts, beforeExpandedLimit + 1, 'a new run after Stop can process files')
print('Expanded prompt limit and post-cancellation retry checks passed.')
// Reused callbacks must read the new label and never apply it to later plain goals.
c.MiniAWebAttachments.process = (items, prompt) => prompt + '\nImage evidence'
call('prompt', { uuid: 'binary', prompt: 'Inspect', attachments: [{ name: 'image.png', base64: 'iVBORw0KGgo=' }] })
pending.shift()()
assert.equal(g.__res.binary.filter(e => e.event === '👤').at(-1).displayMessage, 'Inspect\n\n📎 image.png')
call('prompt', { uuid: 'binary', prompt: 'Follow up' })
pending.shift()()
assert.equal(g.__res.binary.filter(e => e.event === '👤').at(-1).displayMessage, undefined)
assert.equal(g.__res.binary.filter(e => e.event === '👤').at(-1).message, 'Follow up')
// Advanced user journal and answer pane use the label; the model still sees evidence.
g.__advanced = { sessions: { 'binary-advanced': commandState }, get(uuid) { return this.sessions[uuid] }, persist() { }, safe: x => x, emit(state, type, value) { commandEvents.push({ type, value }) } }
call('prompt', { uuid: 'binary-advanced', prompt: 'Explain', attachments: [attachment] })
pending.shift()()
assert.equal(commandEvents.filter(e => e.type === 'user').at(-1).value, 'Explain\n\n📎 report.pdf')
assert.match(g.__conversations['binary-advanced'].lastArgs.goal, /Image evidence/)
assert.doesNotMatch(call('result', { uuid: 'binary-advanced' }).content, /Image evidence/)
assert.equal(g.__conversations['binary-advanced']._webAttachmentDisplayPrompt, undefined)
Agent.prototype.start = originalStart
print('Simple and Advanced attachment transcript display checks passed.')
// Stop while start() is blocked must interrupt the worker and discard its answer.
const normalBox = c.$tb
c.$tb = () => ({
  stopWhen(check) { this.check = check; return this }, exec() {
    assert.equal(this.check(false), false, 'active goal keeps running')
    commandState.cancelled = true
    assert.equal(this.check(false), true, 'Stop interrupts a blocked goal')
  }
})
call('prompt', { uuid: 'binary-advanced', prompt: 'Blocked goal' })
pending.shift()()
assert.equal(g.__busy['binary-advanced'], undefined, 'Stop releases reservation')
assert.equal(g.__conversations['binary-advanced'], undefined, 'stopped agent is disposed')
assert.equal(g.__res['binary-advanced'].at(-1).event, 'stop', 'Stop is not a failed or final answer')
c.$tb = normalBox
call('prompt', { uuid: 'binary-advanced', prompt: 'Retry' })
pending.shift()()
assert.equal(g.__res['binary-advanced'].at(-1).event, 'final', 'new goal works after Stop')
print('Advanced blocked worker cancellation and retry checks passed.')
assert.equal(call('load-history', { uuid: 'restored-binary', history: binaryResult.history }).status, 'loaded')
const restoredUser = g.__res['restored-binary'].find(e => e.event === '👤')
assert.equal(restoredUser.displayMessage, binaryUser.displayMessage)
assert.match(restoredUser.message, /Document evidence/)
assert.doesNotMatch(call('result', { uuid: 'restored-binary' }).content, /Document evidence/)
print('Restored attachment history preserves presentation and model content.')
// Both recovery paths must retain the answer, not just completion notifications.
delete g.__advanced
g.__usehistory = true
const recoveredSources = { mode: "auto", citations: [{ number: 2, cited: true, page: "saved.md", excerpt: "saved excerpt" }] }
g.__res.recovery = [{ event: "👤", message: "Question" }, { event: "final", message: "Important answer", sources: recoveredSources }]
g._mini_a_web_historyExists = () => false
let rebuilt
g._mini_a_web_saveFile = (_path, value) => { rebuilt = value }
call('prompt', { uuid: 'recovery', prompt: 'Follow up' })
pending.shift()()
assert.equal(rebuilt.c.at(-1).role, 'assistant')
assert.equal(rebuilt.c.at(-1).content, 'Important answer')
assert.equal(rebuilt.sourceTurns[1].citations[0].page, "saved.md")
assert.equal(rebuilt.c.at(-1).sources, undefined)
const payloadHelper = yaml.slice(yaml.indexOf('    global._mini_a_web_buildHistoryPayload ='), yaml.indexOf('    global._mini_a_web_storeHistory =')).replace(/^    /gm, '')
c.io = { fileExists: () => false }
isolated.run(payloadHelper, c)
g.__res.recovery = [{ event: "👤", message: "Question" }, { event: "final", message: "Important answer", sources: recoveredSources }]
const recovered = JSON.parse(g._mini_a_web_buildHistoryPayload('recovery'))
assert.equal(recovered.c.at(-1).role, 'assistant')
assert.equal(recovered.c.at(-1).content, 'Important answer')
assert.equal(recovered.sourceTurns[1].citations[0].excerpt, "saved excerpt")
assert.equal(recovered.c.at(-1).sources, undefined)
print('Final answers survive local recovery and remote history payload rebuilding.')
// New-session preparation uses the same reservation, auth and disposal boundaries.
const core = readFixture('js/core/mini-a.js')
isolated.run(core.slice(core.indexOf('MiniA.prepareWebSession ='), core.indexOf('MiniA.prototype._startupKey =')), c)
g.__preparedConversations = {}
g.maArgs.sessionprewarm = true
g.__advanced = undefined
c.now = Date.now
let prepCount = agents.length
assert.equal(call('prepare', { uuid: 'warm' }).prepared, true)
const warmAgent = g.__preparedConversations.warm
assert.equal(g.__busy.warm, undefined, 'Preparation never marks the conversation busy')
assert.equal(agents.length, prepCount + 1)
assert.equal(warmAgent.args, undefined, 'preparation never calls full init')
assert.equal(call('prepare', { uuid: 'warm' }).prepared, true)
assert.equal(agents.length, prepCount + 1, 'repeated prepare is idempotent')
call('prompt', { uuid: 'warm', prompt: 'adopt resources' })
pending.shift()()
assert.equal(g.__conversations.warm, warmAgent)
assert.equal(g.__preparedConversations.warm, undefined)
assert.equal(typeof warmAgent.submittedAt, 'number')
const held = g._mini_a_web_reserve('prep-busy')
assert.equal(call('prepare', { uuid: 'prep-busy' }).busy, true)
g._mini_a_web_release('prep-busy', held)
g.maArgs.sessionprewarm = false
assert.equal(call('prepare', { uuid: 'disabled-prep' }).prepared, false)
g.maArgs.sessionprewarm = true
call('prepare', { uuid: 'abandoned' })
const abandoned = g.__preparedConversations.abandoned
call('clear', { uuid: 'abandoned', force: true })
assert.equal(g.__preparedConversations.abandoned, undefined)
for (let i = 0; i < 16; i++)
  call('prepare', { uuid: 'capacity-' + i })
assert.equal(Object.keys(g.__preparedConversations).length, 16)
assert.equal(call('prepare', { uuid: 'over-capacity' }).prepared, false)
g._mini_a_web_checkToken = () => false
assert.equal(call('prepare', { uuid: 'unauthorized-prep' }).error, 'unauthorized')
assert.equal(g.__preparedConversations['unauthorized-prep'], undefined)
print('Web preparation auth, adoption, busy, opt-out, capacity and cleanup checks passed.')
// Embedded context is validated before scheduling and never changes shared knowledge.
g._mini_a_web_checkToken = () => true
g.__advanced = undefined
g.__usehistory = false
g.maArgs.knowledge = 'base knowledge'
finalResult = 'Embedding fixture'
const embed = value => ({ version: 1, revision: 1, context: { customerId: value } })
const beforeInvalid = pending.length
assert.match(call('prompt', { uuid: 'embed-invalid', prompt: 'hello', embed: { version: 1, revision: 0 } }).error, /envelope/)
assert.match(call('prompt', { uuid: 'embed-invalid', prompt: 'hello', embed: embed(123) }).error, /context value/)
assert.equal(pending.length, beforeInvalid)
assert.equal(g.__busy['embed-invalid'], undefined)
const snapshot = embed('@literal-file')
assert.equal(call('prompt', { uuid: 'embed-one', prompt: 'first', embed: snapshot }).error, undefined)
snapshot.context.customerId = 'changed after submission'
pending.shift()()
assert.equal(g.__conversations['embed-one'].lastArgs._webEmbedContext.customerId, '@literal-file')
assert.equal(g.maArgs._webEmbedContext, undefined)
assert.equal(g.maArgs.knowledge, 'base knowledge')
call('prompt', { uuid: 'embed-one', prompt: 'next', embed: embed('next-record') })
pending.shift()()
assert.equal(g.__conversations['embed-one'].lastArgs._webEmbedContext.customerId, 'next-record')
call('prompt', { uuid: 'embed-two', prompt: 'another', embed: embed('separate') })
pending.shift()()
assert.equal(g.__conversations['embed-one'].lastArgs._webEmbedContext.customerId, 'next-record')
call('prompt', { uuid: 'embed-one', prompt: 'standalone' })
pending.shift()()
assert.equal(g.__conversations['embed-one'].lastArgs._webEmbedContext, null)
c.MiniAWebEmbed.config.enabled = false
assert.match(call('prompt', { uuid: 'embed-off', prompt: 'hello', embed: embed('x') }).error, /disabled/)
print('Embedded HTTP validation, immutable snapshots, isolation and standalone clearing passed.')
// Terminal outcomes are independent of transcript events and belong to one run.
g.__advanced = undefined
g.__usehistory = false
for (const streaming of [false, true]) {
  g.__usestream = streaming
  fail = true
  const id = 'outcome-failure-' + streaming
  call('prompt', { uuid: id, prompt: 'fail before a user event' })
  const running = call('result', { uuid: id })
  assert.equal(running.status, 'processing')
  pending.shift()()
  const failed = call('result', { uuid: id, ifTranscriptRevision: running.transcriptRevision })
  assert.equal(failed.status, 'finished')
  assert.equal(failed.outcome, 'failure')
  assert.match(failed.error, /init fixture failure/)
  fail = false
  call('prompt', { uuid: id, prompt: 'retry' })
  pending.shift()()
  assert.equal(call('result', { uuid: id }).outcome, 'success')
}
g.__usestream = false
scheduleFail = true
call('prompt', { uuid: 'outcome-schedule', prompt: 'fail scheduling' })
assert.equal(call('result', { uuid: 'outcome-schedule' }).outcome, 'failure')
scheduleFail = false
call('prompt', { uuid: 'outcome-cancel', prompt: 'cancel before dispatch' })
call('result', { uuid: 'outcome-cancel', request: 'stop' })
pending.shift()()
assert.equal(call('result', { uuid: 'outcome-cancel' }).outcome, 'cancelled')
const oldOwner = g._mini_a_web_reserve('outcome-owner')
g._mini_a_web_outcome('outcome-owner', oldOwner, 'processing')
g._mini_a_web_release('outcome-owner', oldOwner)
const newOwner = g._mini_a_web_reserve('outcome-owner')
g._mini_a_web_outcome('outcome-owner', newOwner, 'processing')
assert.equal(g._mini_a_web_outcome('outcome-owner', oldOwner, 'failure', 'late'), false)
assert.equal(g.__runOutcomes['outcome-owner'].outcome, 'processing')
g._mini_a_web_release('outcome-owner', newOwner)
// Matching polls skip message rendering, even when plan/status metadata changes.
let renders = 0
const counted = { event: 'final', get message() { renders++; return 'Cached answer' } }
g._mini_a_web_transcript('revision', 'replace', [counted])
const full = call('result', { uuid: 'revision' })
assert.equal(full.status, 'finished')
assert.ok(renders > 0)
const renderCount = renders
g.__planState = { revision: { items: [{ title: 'Updated' }], total: 1 } }
const unchanged = call('result', { uuid: 'revision', ifTranscriptRevision: full.transcriptRevision })
assert.equal(unchanged.content, undefined)
assert.equal(unchanged.history, undefined)
assert.equal(unchanged.plan.items[0].title, 'Updated')
assert.equal(renders, renderCount)
assert.equal(call('result', { uuid: 'revision' }).content, full.content)
assert.equal(renders, renderCount, 'full snapshots reuse rendered content')
g._mini_a_web_transcript('revision', 'append', { event: 'final', message: 'New answer' })
const changed = call('result', { uuid: 'revision', ifTranscriptRevision: full.transcriptRevision })
assert.notEqual(changed.transcriptRevision, full.transcriptRevision)
assert.match(changed.content, /New answer/)
g._mini_a_web_transcript('revision', 'replace', [{ event: 'final', message: 'Replaced' }])
assert.match(call('result', { uuid: 'revision' }).content, /Replaced/)
g._mini_a_web_transcript('revision', 'clear')
assert.equal(call('result', { uuid: 'revision' }).content, '')
print('Web terminal outcomes, run ownership and revision-aware rendered-cache checks passed.')
// A mutation after snapshot capture cannot invalidate that response's cached body.
g._mini_a_web_transcript('snapshot-race', 'replace', [{ event: 'final', message: 'Stable cached answer' }])
const stable = call('result', { uuid: 'snapshot-race' })
const realTranscript = g._mini_a_web_transcript
g._mini_a_web_transcript = function(id, operation, value) {
  const snapshot = realTranscript(id, operation, value)
  if (operation === 'snapshot')
    realTranscript(id, 'append', { event: 'user', message: 'Later mutation' })
  return snapshot
}
assert.equal(call('result', { uuid: 'snapshot-race' }).content, stable.content)
g._mini_a_web_transcript = realTranscript
// Artifact publication failure is terminal failure; cleanup cannot hide a primary error.
c.MiniAWebArtifacts = { enabled: () => false, protect() { }, begin() { }, finish() { throw Error('Artifact publication failed') } }
call('prompt', { uuid: 'publication-failure', prompt: 'generate' })
pending.shift()()
assert.equal(call('result', { uuid: 'publication-failure' }).outcome, 'failure')
assert.match(call('result', { uuid: 'publication-failure' }).error, /Artifact publication failed/)
fail = true
call('prompt', { uuid: 'primary-failure', prompt: 'generate' })
pending.shift()()
fail = false
assert.match(call('result', { uuid: 'primary-failure' }).error, /init fixture failure/)
c.MiniAWebArtifacts = undefined
print('Atomic transcript snapshots and finalization failure checks passed.')

// Bind credentials before prewarm or prompt startup, without modifying the server or agent arguments.
isolated.run(readFixture('js/core/mini-a-mcp-helpers.js'), c)
c.clone = value => value
isolated.run(readFixture('js/web/mini-a-web-mcp.js'), c)
const remote = { type: 'remote', url: 'http://mcp/mcp', options: {
  timeout: 123, requestHeaders: { ToKeN: 'static', TOKEN: 'duplicate', Keep: 'unchanged' }
} }
const local = [{ cmd: 'local' }, { type: 'ojob', options: { job: 'local.yaml' } }, { type: 'dummy' }]
const serverMcp = JSON.stringify([remote].concat(local))
g.maArgs.mcp = serverMcp
g.maArgs.mcpheaders = ' Product-URL, Token, token '
g.__preparedConversations = {}
g.__webMcpHeaders = c.MiniAWebMcpHeaders(g.maArgs)
const firstHeaders = { 'product-url': ' http://product ', ToKen: 'secret-one' }
const secondHeaders = { 'product-url': 'http://product', token: 'secret-two' }
const firstPrompt = { uuid: 'first-mcp', prompt: 'first' }
assert.match(call('prompt', firstPrompt, {}).error, /Missing/)
assert.match(call('prompt', firstPrompt, { token: 'secret-one' }).error, /Missing/)
assert.match(call('prompt', firstPrompt, { ...firstHeaders, ToKen: '   ' }).error, /Missing/)
assert.match(call('prompt', firstPrompt, { ...firstHeaders, token: 'other' }).error, /Invalid/)
assert.equal(g.__busy['first-mcp'], undefined)
assert.equal(call('prepare', firstPrompt, firstHeaders).prepared, true)
const preparedMcp = g.__preparedConversations['first-mcp']
assert.equal(preparedMcp.preparedArgs.mcp, serverMcp)
assert.match(call('prompt', firstPrompt, secondHeaders).error, /identity changed/)
assert.equal(call('prompt', firstPrompt, firstHeaders).error, undefined)
assert.equal(call('prompt', { uuid: 'second-mcp', prompt: 'second' }, secondHeaders).error, undefined)
pending.pop()()
pending.shift()()
assert.equal(g.__conversations['first-mcp'], preparedMcp)

// Only exact server descriptors receive the private transport copy, including when a tool reuses an ID.
function transport(agent, config) {
  var options = JSON.parse(JSON.stringify(config))
  agent._webMcpTransport(config, options)
  return options
}
const firstOptions = transport(preparedMcp, remote).options
assert.equal(firstOptions.timeout, 123)
assert.equal(firstOptions.requestHeaders.token, 'secret-one')
assert.equal(firstOptions.requestHeaders['product-url'], 'http://product')
assert.equal(firstOptions.requestHeaders.Keep, 'unchanged')
assert.equal(Object.keys(firstOptions.requestHeaders).length, 3)
assert.equal(transport(g.__conversations['second-mcp'], remote).options.requestHeaders.token, 'secret-two')
assert.equal(JSON.stringify([remote].concat(local)), serverMcp)
assert.equal(g.maArgs.mcp, serverMcp)
assert.equal(preparedMcp.args.mcp, serverMcp)
assert.ok(!JSON.stringify(g.__res).includes('secret-one'))
for (const config of local.concat([{ ...remote, url: 'http://other/mcp' }, { ...remote, type: 'dummy' },
  { ...remote, options: { timeout: 1 } }, { ...remote, id: 'plugin:dynamic' }])) {
  assert.equal(JSON.stringify(transport(preparedMcp, config)), JSON.stringify(config))
}
assert.equal(call('prompt', firstPrompt, firstHeaders).error, undefined)
pending.shift()()
assert.equal(g.__conversations['first-mcp'], preparedMcp)
assert.match(call('prompt', firstPrompt, {}).error, /Missing/)
assert.match(call('prompt', firstPrompt, secondHeaders).error, /identity changed/)
assert.equal(g.__conversations['first-mcp'], preparedMcp)
assert.equal(pending.length, 0)

// Disposing an agent for a settings change preserves the identity. Expiry or deletion releases it.
g._mini_a_web_dispose('first-mcp')
assert.match(call('prompt', firstPrompt, secondHeaders).error, /identity changed/)
g.__lastActivity['first-mcp'] = 0
isolated.run(cleanup, c)
assert.equal(call('prompt', firstPrompt, secondHeaders).error, undefined)
pending.shift()()
assert.equal(transport(g.__conversations['first-mcp'], remote).options.requestHeaders.token, 'secret-two')
call('clear', { uuid: 'first-mcp', force: true }, secondHeaders)
assert.equal(call('prompt', firstPrompt, firstHeaders).error, undefined)
pending.shift()()
for (const name of ['Mcp-Session-Id', 'Mcp-Protocol-Version', 'mcp-param-test', 'hitl-approval-id',
  'X-Mini-A-Token', 'Host', 'Connection', 'Content-Length', 'bad header', 'x-session']) {
  assert.throws(() => c.MiniAWebMcpHeaders({ mcp: serverMcp, mcpheaders: name }))
}
assert.equal(c.MiniAWebMcpHeaders({ mcp: local, mcpheaders: 'token' }), undefined)
assert.equal(c.MiniAWebMcpHeaders({ mcp: serverMcp, mcpheaders: '' }), undefined)
print('Web MCP header binding, destination restrictions, isolation, expiry and clear checks passed.')

// Expiry releases the live transport but preserves the owner of retained history.
const historyRoot = String(java.nio.file.Files.createTempDirectory("mini-a-owner"))
const retainedId = genUUID()
try {
  g.__historypath = historyRoot
  g.__usehistory = true
  g.__historykeep = true
  c.io = io
  c.java = java
  c.sha384 = sha384
  const headers = c.MiniAWebMcpHeaders(g.maArgs)
  g.__webMcpHeaders = headers
  const original = headers.bind(retainedId, firstHeaders)
  io.writeFileString(historyRoot + '/c-' + retainedId + '.json', '{}')
  g.__lastActivity[retainedId] = 0
  isolated.run(cleanup, c)
  assert.ok(!headers.current(retainedId, original))
  assert.throws(() => headers.bind(retainedId, secondHeaders))
  assert.ok(headers.bind(retainedId, firstHeaders).owns(retainedId))
} finally {
  io.rm(historyRoot + '/.mcp-owners/' + retainedId)
  io.rm(historyRoot + '/.mcp-owners')
  io.rm(historyRoot + '/c-' + retainedId + '.json')
  io.rm(historyRoot)
}

// Log exclusions are independent of whether the server has any remote transport.
const configureHeaders = yaml.slice(yaml.indexOf('    global.__webMcpHeaders = __'), yaml.indexOf('    global.maArgs = merge(args, {})'))
c.loadLib = function() {}
for (const mcp of [undefined, local]) {
  c.args = { mcp, mcpheaders: ' Authorization, X-Tenant ' }
  g.__logpromptheaders = ['authorization', 'x-tenant', 'x-public']
  isolated.run(configureHeaders, c)
  assert.equal(g.__webMcpHeaders, undefined)
  assert.deepEqual(g.__logpromptheaders, ['x-public'])
}
