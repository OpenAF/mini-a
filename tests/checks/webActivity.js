// Focused web rendering checks: oaf -f tests/run.js -- webActivity
const root = repoRoot
const page = readFixture(joinPath(root, 'public/index.md'))
const yaml = webSource()
const agent = readFixture(joinPath(root, 'js/core/mini-a.js'))
const showdown = browserLibrary('public/showdown.min.js', 'showdown')
const converter = new showdown.Converter({ tables: true })
assert.match(page, /\.answer-activity > summary\s*\{[\s\S]*?color: #737373;[\s\S]*?font-style: italic;/)
assert.match(page, /\.activity-body\s*\{[\s\S]*?color: #737373;/)
assert.match(agent, /_pendingProxyDisplayThought/)
assert.match(yaml, /pendingProxyThought/)
const route = yaml.split('# Get results of a prompt')[1].split('# Stream events via SSE')[0]
  .split('((execURI      )): | #js\n')[1].replace(/^    /gm, '')
function result(events, showexecs = true) {
  const context = {
    request: { files: { postData: '{"uuid":"test"}' } },
    global: {
      _mini_a_web_checkToken: () => true, _mini_a_web_isValidUuid: () => true,
      __res: { test: events }, __lastActivity: {}, __showexecs: showexecs, __busy: {},
      __sessionLock: { lock() { }, unlock() { } }
    },
    ow: { server: { httpd: { reply: value => value } } },
    isDef: x => x !== undefined && x !== null, isUnDef: x => x === undefined || x === null,
    isString: x => typeof x === 'string', isArray: Array.isArray, isFunction: x => typeof x === 'function',
    genUUID: () => "revision", jsonParse: JSON.parse, printErr: error => { throw error }, __: undefined
  }
  isolated.create(context)
  const helpers = yaml.slice(yaml.indexOf('    global._mini_a_web_reserve ='), yaml.indexOf('    global.__webtoken =')).replace(/^    /gm, '')
  isolated.run(helpers, context)
  return isolated.run('(function() {' + route + '})()', context)
}
const events = [
  { event: '👤', message: 'First <prompt>' },
  { event: '💭', message: 'Thinking <script>alert(1)</script>' },
  { event: '⚙️', message: "Using tool 'http-request'" },
  { event: '⬅️', message: 'Tool output\nsecond line' },
  { event: '🗺️', message: 'Plan: fetch, compare' },
  { event: '🤝', message: '❌ Child failed' },
  { event: '⚠️', message: 'Partial results' }
]
const active = result(events)
assert.equal(active.status, 'processing')
assert.match(active.content, /data-complete="false" open/)
assert.doesNotMatch(active.content, /warning\/error event/)
assert.ok(!active.content.includes('<script>'))
for (const hidden of ['Tool output', 'Plan: fetch, compare', 'Child failed', 'Partial results']) {
  assert.ok(!active.content.includes(hidden), 'Previously hidden event stays hidden: ' + hidden)
}
assert.equal((active.content.match(/class="activity-event"/g) || []).length, 2)
assert.ok(!result(events, false).content.includes("Using tool"))
const finishedEvents = [...events, { event: 'final', message: '## Answer\n\nA **useful** answer.' }]
const finished = result(finishedEvents)
assert.equal(finished.status, 'finished')
assert.match(finished.content, /data-complete="true">/)
const html = converter.makeHtml(finished.content)
assert.ok(html.indexOf('</details>') < html.indexOf('<h2'))
assert.match(html, /<strong>useful<\/strong>/)
const followup = result([...finishedEvents, { event: '👤', message: 'Next' }, { event: '💡', message: 'Working' }])
assert.equal((followup.content.match(/class="answer-activity"/g) || []).length, 2)
assert.match(followup.content, /data-activity-id="8" data-complete="false" open/)
assert.equal(followup.status, 'processing')
const twoAnswers = result([...finishedEvents, { event: '👤', message: 'Next' },
{ event: '💡', message: 'Working' }, { event: 'final', message: 'Second answer' }])
assert.equal((twoAnswers.content.match(/data-complete="true"/g) || []).length, 2)
// Run the actual interaction normalization, including the numbered thoughts
// produced by repeated native calls and diagnostics before the dispatch event.
const proxyStart = yaml.indexOf('              var genericProxyPattern =')
const proxyEnd = yaml.indexOf('              if (global.__usestream', proxyStart)
const proxyContext = isolated.create({
  global: { __res: { test: [] }, __sessionLock: { lock() { }, unlock() { } } }, uuid: 'test', lma: {},
  isArray: Array.isArray, genUUID: () => 'revision',
  isString: value => typeof value === 'string',
  isDef: value => value !== undefined && value !== null, __: undefined
})
isolated.run(yaml.slice(yaml.indexOf('    global._mini_a_web_transcript ='), yaml.indexOf('    global._mini_a_web_outcome =')).replace(/^    /gm, ''), proxyContext)
isolated.run('var pendingProxyThought, displayMessage;', proxyContext)
const normalizeInteraction = isolated.run('(function(_e, m) {' +
  yaml.slice(proxyStart, proxyEnd) + '})', proxyContext)
for (const suffix of ['', ' #2', ' #3', ' #4']) {
  normalizeInteraction('💭', "Using tool 'proxy-dispatch'" + suffix)
  normalizeInteraction('⚠️', 'Hidden diagnostic')
  normalizeInteraction('💡', 'Search each module separately')
  proxyContext.lma._pendingProxyDisplayThought = "Using tool 'search'"
  normalizeInteraction('⚙️', 'Dispatch')
  proxyContext.lma._pendingProxyDisplayThought = undefined
}
let proxyEvents = proxyContext.global.__res.test
assert.deepEqual(Array.from(proxyEvents.filter(ev => ev.event === '💭'), ev => ev.message), ['', ' #2', ' #3', ' #4'].map(suffix => "Using tool 'search'" + suffix))
const proxyResult = result(proxyEvents, false)
assert.doesNotMatch(proxyResult.content, /proxy-dispatch|warning\/error event|Hidden diagnostic/)
assert.match(proxyResult.content, /search&#39; #4/)
normalizeInteraction('💭', "Using tool 'proxy-dispatch' #5")
normalizeInteraction('💭', "Using tool 'get-url' #2")
normalizeInteraction('⚙️', 'Dispatch')
assert.equal(proxyEvents.filter(ev => ev.event === '💭').length, 5, 'Canonical translated thoughts replace pending generic thoughts without duplication')
normalizeInteraction('💭', "Using tool 'proxy-dispatch' #6")
proxyContext.lma._pendingProxyDisplayThought = 'Listing available tools'
normalizeInteraction('⚙️', 'List proxy tools')
proxyContext.lma._pendingProxyDisplayThought = undefined
assert.equal(proxyEvents.filter(ev => ev.event === '💭').at(-1).message, "Listing available tools #6", 'Management calls describe the proxy operation')
normalizeInteraction('💭', "Using tool 'proxy-dispatch' #7")
normalizeInteraction('⚙️', 'An unrelated execution event')
normalizeInteraction('💭', 'I already have the answer')
normalizeInteraction('🏁', 'Answer')
assert.ok(!proxyEvents.some(ev => /proxy-dispatch/.test(ev.message)), 'Unresolved announcements never leak into the activity pane')
normalizeInteraction('💭', "Using tool 'get-url' #3")
assert.equal(proxyEvents.at(-1).message, "Using tool 'get-url' #3")
// Compile every inline browser script, then exercise disclosure state across DOM replacements.
for (const match of page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  isolated.compile(/type="module"/.test(match[1]) ? '(async function() {' + match[2] + '})' : match[2])
}
function functionSource(name) {
  const start = page.indexOf('    function ' + name + '(')
  const end = page.indexOf('\n    }', start) + '\n    }'.length
  assert.ok(start >= 0 && end > start, name)
  return page.slice(start, end)
}
// Use the real browser converter and rendering pipeline for long activity lists.
const rendering = isolated.create({
  showdown, MiniASources: browserLibrary("public/citations.js", "MiniASources"),
  lastKnownHistory: [], normalizeRenderedConversationText: text => text
})
for (const name of ['createMarkdownConverter', 'escapeHtml', 'preprocessChartBlocks',
  'preprocessSvgBlocks', 'postprocessChartBlocks', 'postprocessSvgBlocks', 'renderConversationPart', 'renderConversationMarkdown']) {
  isolated.run(functionSource(name), rendering)
}
let mathOptions
rendering.window = {
  renderMathInElement() { }
}
rendering.createMathMarkdownExtension = options => {
  mathOptions = options
  return () => []
}
isolated.run('createMarkdownConverter(true);', rendering)
assert.deepEqual(Array.from(mathOptions.delimiters, delimiter => ({
  left: delimiter.left, right: delimiter.right, display: delimiter.display
})), [
  { left: '$$', right: '$$', display: true },
  { left: '$', right: '$', display: false }
], 'Math rendering uses the documented display and inline delimiters')
isolated.run('const converter = createMarkdownConverter(false);', rendering)
const longEvents = Array.from({ length: 40 }, (_, index) => ({
  event: '💭', message: "Using tool 'wiki' #" + index
}))
longEvents.push({ event: '💭', message: '<script>alert(1)</script> & `skills`\n```chart\n{}\n```' })
for (const transcript of [
  result(longEvents).content,
  result([...longEvents, { event: 'final', message: '## Answer\n\nA **useful** answer.' }]).content
]) {
  const rendered = rendering.renderConversationMarkdown(transcript)
  const activity = transcript.match(/<details class="answer-activity"[\s\S]*?<\/details>/)[0]
  assert.ok(rendered.includes(activity), 'All escaped activity text survives conversion unchanged')
  assert.doesNotMatch(rendered, /¨C\d+C/)
  assert.equal((rendered.match(/class="activity-event"/g) || []).length, 41)
  assert.ok(!rendered.includes('<script>'))
  if (transcript.includes('## Answer'))
    assert.match(rendered, /<strong>useful<\/strong>/)
}
const renderedFollowup = rendering.renderConversationMarkdown(twoAnswers.content)
assert.equal((renderedFollowup.match(/class="answer-activity"/g) || []).length, 2)
assert.match(renderedFollowup, /<strong>useful<\/strong>/)
assert.ok(renderedFollowup.includes('Second answer'))
// Only final events can carry source records from the server to the rendered answer.
const cited = result([
  { event: "💭", message: "Working", sources: { citations: [] } },
  { event: "final", message: "Read [2]", sources: { citations: [{ number: 2, page: "proof.md" }] } }
])
assert.ok(!cited.history[0].sources)
assert.equal(cited.history[1].sources.citations[0].page, "proof.md")
rendering.lastKnownHistory = cited.history
assert.match(rendering.renderConversationMarkdown(cited.content), /data-source-answer="1"/)
rendering.lastKnownHistory = []
// A later activity section must not clear diagrams from an earlier answer.
const firstSvg = '<svg xmlns="http://www.w3.org/2000/svg"><text>First graphic</text></svg>'
const secondSvg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Second graphic</text></svg>'
const chart = '{"type":"bar","data":{"labels":["First"],"datasets":[]}}'
const firstDiagramEvents = [
  { event: '💭', message: 'Generating diagrams' },
  { event: 'final', message: '```svg\n' + firstSvg + '\n```\n\n```chart\n' + chart + '\n```' }
]
for (const laterEvents of [[],
[{ event: '👤', message: 'Another prompt' }, { event: '💭', message: 'Thinking' }],
[{ event: '👤', message: 'Another prompt' }, { event: '💭', message: 'Thinking' },
{ event: 'final', message: '```svg\n' + secondSvg + '\n```' }]
]) {
  const html = rendering.renderConversationMarkdown(result([...firstDiagramEvents, ...laterEvents]).content)
  assert.ok(html.includes('<pre><code class="language-svg">' + rendering.escapeHtml(firstSvg)))
  assert.ok(html.includes('<pre><code class="language-chart">' + rendering.escapeHtml(chart)))
  assert.doesNotMatch(html, /(?:svg|chart)-placeholder/)
  if (laterEvents.some(event => event.event === 'final')) {
    assert.ok(html.includes('<pre><code class="language-svg">' + rendering.escapeHtml(secondSvg)))
  }
}
let panels = []
const context = isolated.create({
  resultsDiv: { querySelectorAll: () => panels }, currentSessionUuid: 'test',
  activityDisclosureState: new Map(), resetActivityDisclosure: false, answerAttemptLabel: '',
  streamCompletedActivities: new Set(), showExecsEnabled: true,
  buildOptimisticUserPromptBlock: message => '<div>' + message + '</div>'
})
for (const name of ['captureActivityDisclosures', 'restoreActivityDisclosures',
  'completeStreamActivity',
  'escapeHtml', 'upgradeActivityTranscript', 'hasVisibleStreamText', 'appendWithOverlap',
  'mergeFinalContentWithStream', 'extractLastAnswerFromText', 'isEventMarkerLine',
  'removeEventMarkerLines'])
  isolated.run(functionSource(name), context)
context.EVENT_MARKERS = ['💭', '⚙️', '⚠️', '🤝']
context.extractAssistantAnswerText = () => null
context.normalizeRenderedConversationText = value => value
function panel(complete, id = '0') {
  return { dataset: { activityId: id, complete: String(complete) }, open: !complete }
}
panels = [panel(false)]
context.restoreActivityDisclosures()
assert.equal(panels[0].open, true)
context.captureActivityDisclosures()
panels = [panel(true)]
context.restoreActivityDisclosures()
assert.equal(panels[0].open, false, 'Completion collapses an open active section')
panels[0].open = true
context.captureActivityDisclosures()
panels = [panel(true), panel(false, '8')]
context.restoreActivityDisclosures()
assert.equal(panels[0].open, true, 'A manual expansion survives refresh and a follow-up')
assert.equal(panels[1].open, true)
panels[0].open = false
context.captureActivityDisclosures()
panels = [panel(true)]
context.restoreActivityDisclosures()
assert.equal(panels[0].open, false, 'Manual collapse survives refresh')
panels[0].open = true
context.resetActivityDisclosure = true
context.captureActivityDisclosures()
panels = [panel(true)]
context.restoreActivityDisclosures()
assert.equal(panels[0].open, false, 'Reopening saved history resets expansion')
const upgraded = context.upgradeActivityTranscript('old content', finishedEvents)
assert.match(upgraded, /data-complete="true">/)
assert.doesNotMatch(upgraded, /warning\/error event/)
assert.ok(!upgraded.includes('Tool output'))
assert.ok(!upgraded.includes('Child failed'))
context.showExecsEnabled = false
assert.ok(!context.upgradeActivityTranscript('old content', finishedEvents).includes('Using tool'))
context.showExecsEnabled = true
const preview = context.mergeFinalContentWithStream(active.content, 'Partial answer')
assert.ok(preview.indexOf('</details>') < preview.indexOf('Partial answer'))
assert.equal(context.mergeFinalContentWithStream(finished.content, 'A **useful** answer.'), finished.content)
assert.ok(!context.extractLastAnswerFromText(finished.content).includes('answer-activity'))
assert.ok(!context.extractLastAnswerFromText(finished.content).includes('Child failed'))
assert.ok(!yaml.includes('global.__res[uuid].push({ event: "🤝", message: _subtaskMessage })'))
// Exercise the real SSE done callback before a final /result response is available.
context.activityDisclosureState.clear()
panels = [panel(false)]
context.restoreActivityDisclosures()
const handlers = {}
Object.assign(context, {
  streamSource: { addEventListener: (name, handler) => { handlers[name] = handler } },
  lastRawContent: active.content, streamBuffer: 'A streamed answer',
  setPlanningMode: () => { }, closeStreamConnectionKeepBuffers: () => { },
  renderRawContent: () => Promise.resolve(), scheduleImmediatePoll: () => { }
})
const doneStart = page.indexOf("        streamSource.addEventListener('done',")
const doneEnd = page.indexOf("        streamSource.addEventListener('error',", doneStart)
isolated.run(page.slice(doneStart, doneEnd), context)
handlers.done({ data: '{"status":"error"}' })
assert.equal(panels[0].open, true, 'Failed streams do not imply a completed answer')
handlers.done({ data: '{"status":"finished"}' })
assert.equal(panels[0].open, false, 'Stream completion collapses immediately without polling')
context.captureActivityDisclosures()
panels = [panel(false)]
context.restoreActivityDisclosures()
assert.equal(panels[0].open, false, 'Stale poll/render does not reopen stream-completed activity')
panels[0].open = true
context.captureActivityDisclosures()
panels = [panel(true)]
context.restoreActivityDisclosures()
assert.equal(panels[0].open, true, 'Manual expansion survives final poll after stream completion')
print('Web activity checks passed (server route, Markdown, history, streaming, disclosure state).')
// Optional local browser fixture using the actual CSS and disclosure functions.
var browserActivityFixture
if (testArgs.includes('--serve')) {
  const fixtures = [active.content, finished.content, twoAnswers.content].map(value => converter.makeHtml(value))
  const styles = Array.from(page.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g), match => match[1]).join('\n')
  const fixture = `<!doctype html><html><head><meta charset="utf-8"><style>
    :root { --text:#222; --border:#ccc; --panel-bg:#f8f8f8; }
    ${styles}
    body { margin: 30px auto; max-width: 850px; padding: 20px; font-family: sans-serif; }
    #fixture-controls { display:flex; gap:10px; margin-bottom:20px; }
    </style></head><body><h1>Activity rendering check</h1>
    <div id="fixture-controls"><button onclick="show(0)">Working</button><button onclick="show(1)">Finish</button><button onclick="show(2)">Two answers</button><button onclick="show(current)">Refresh</button><button onclick="resetActivityDisclosure=true;show(current)">Reopen history</button></div>
    <main id="fixture-results"></main><script>
    const fixtures=${JSON.stringify(fixtures).replace(/</g, '\\u003c')};
    const resultsDiv=document.getElementById('fixture-results');
    let currentSessionUuid='test', activityDisclosureState=new Map(), streamCompletedActivities=new Set(), resetActivityDisclosure=false, current=0;
    ${functionSource('captureActivityDisclosures')}
    ${functionSource('restoreActivityDisclosures')}
    function show(index) { captureActivityDisclosures(); current=index; resultsDiv.innerHTML=fixtures[index]; restoreActivityDisclosures(); }
    show(0);
    </script></body></html>`
  browserActivityFixture = fixture
}
const attachmentEvents = [
  { event: '👤', message: 'Summarize\nTika extracted document text', displayMessage: 'Summarize\n\n📎 report.pdf' },
  { event: 'final', message: 'Answer' }
]
const attachmentResult = result(attachmentEvents)
assert.match(attachmentResult.content, /Summarize/)
assert.match(attachmentResult.content, /report.pdf/)
assert.doesNotMatch(attachmentResult.content, /Tika extracted/)
assert.equal(attachmentResult.history[0].displayMessage, attachmentEvents[0].displayMessage)
assert.match(attachmentResult.history[0].message, /Tika extracted/)
const rebuilt = context.upgradeActivityTranscript('', attachmentEvents)
assert.match(rebuilt, /report.pdf/)
assert.doesNotMatch(rebuilt, /Tika extracted/)
print('Attachment live and rebuilt answer-view checks passed.')
const idleSkillEvents = [
  'consultation_start: localEnabled=false; wikiEnabled=true; automatic=false',
  'requests: origin=goal-or-handoff; requests=[]',
  'discovered: candidateCount=0; candidates=[]',
  'selection_skipped: reason=automatic-search-disabled',
  'selection_start: candidateCount=3',
  'selection_result: selected=[]; reason=none-relevant',
  'consultation_reused: selected=[]'
].map(message => ({ event: '🧩', message }))
const usedSkillEvents = [
  'requests: origin=goal-or-handoff; requests=[wiki:example]',
  'selected wiki:example: explicit=true',
  'loading wiki:example: source=wiki',
  'loaded wiki:example: returnedChars=100',
  'active wiki:example: partial=false',
  'completed wiki:example: complianceVerified=false',
  'blocked wiki:example: reason=skill-required-tools-unavailable',
  'ignored missing: reason=requested-skill-unavailable'
].map(message => ({ event: '🧩', message }))
for (const render of [items => result(items).content, items => context.upgradeActivityTranscript('', [...items, { event: 'final', message: 'Answer' }])]) {
  assert.doesNotMatch(render(idleSkillEvents), /activity-event|answer-activity/, 'Idle skill consultation does not create an activity pane')
  const rendered = render([...idleSkillEvents, ...usedSkillEvents])
  assert.equal((rendered.match(/class="activity-event"/g) || []).length, usedSkillEvents.length, 'Only explicit requests and skill lifecycle events are visible')
  assert.match(rendered, /requested-skill-unavailable/)
  assert.match(rendered, /skill-required-tools-unavailable/)
}
assert.equal(result(idleSkillEvents).history.length, idleSkillEvents.length, 'Full history retains skill diagnostics')
print('Standard web skill activity checks passed (live route and rebuilt history).')
// Allow an ephemeral port when a developer already has a server on the default port.
if (typeof browserActivityFixture === 'string') {
  var port = testArgs[testArgs.indexOf('--serve') + 1]
  assert(port === undefined || /^\d+$/.test(port) && Number(port) <= 65535, 'Expected a port from 0 to 65535')
  serveFixture(browserActivityFixture, port === undefined ? 8899 : Number(port))
}
