// UI behavior fixtures; no live browser or model required.
const source = readFixture('public/advanced.js')
function node(tag, text = '', cls) {
  return {
    tag, textContent: text, className: cls, children: [], attributes: {}, dataset: {}, style: {},
    append(...nodes) { this.children.push(...nodes) }, replaceChildren(...nodes) { this.children = nodes },
    setAttribute(k, v) { this.attributes[k] = v }, addEventListener() { },
    focus() { this.focused = true }, scrollIntoView() { this.scrolled = true },
    get childElementCount() { return this.children.length },
    get value() { return this._value ?? (this.tag === 'select' ? this.children[0]?.value || '' : '') }, set value(v) { this._value = v },
    get firstChild() { return this.children[0] },
  }
}
const commands = [], inserted = [], reads = [], downloads = []
const context = isolated.create({
  el: node, button: (text, onclick) => Object.assign(node('button', text), { onclick }),
  input: (label, value = '') => Object.assign(node('input'), { value, placeholder: label }), quote: JSON.stringify,
  asText: JSON.stringify, structuredOutput: value => node('pre', JSON.stringify(value)), structuredMap: value => node('pre', JSON.stringify(value)),
  command: async (value) => commands.push(value), screen: node('section'), viewParams: {}, snapshot: { commandMetadata: [] },
  bridge: { openComposer: value => { context.editedGoal = value }, uuid: () => context.uuid, newRequestId: () => String(Math.random()) }, uuid: 'first',
  navigator: { clipboard: { writeText: text => inserted.push(text) } },
  window: {}, document: { querySelector: () => context.composer, body: { classList: { contains: () => false } } },
  Event: class {
  }, URL: { createObjectURL: () => '', revokeObjectURL() { } }, Blob: class {
  }, setTimeout() { },
  activeScreen: 'wiki', resultGeneration: 1, previousSelections: {}, events: node('div'), submittedView: null, resultRefresh: null, subtaskRefresh: null,
  api: async (data) => {
    reads.push(data)
    if (data.action === 'results')
      return { results: [], before: 1, hasMore: false }
    return {}
  },
  showError: assert.fail, renderScreen() { context.renders = (context.renders || 0) + 1 },
})
isolated.run(source.slice(source.indexOf('  function insertCommand('), source.indexOf('  function renderStats(')), context)
context.markdown = text => node('markdown', text)
context.download = (text, name) => downloads.push({ text, name })
context.composer = { value: '', focus() { this.focused = true }, dispatchEvent() { } }
function all(n) { return [n, ...n.children.flatMap(all)] }
function find(n, text) { return all(n).find(x => x.tag === 'button' && x.textContent === text) }
const flush = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  context.snapshot.commandMetadata = [{ command: '/custom', syntax: '/custom [args]', description: 'Custom fixture', source: '/commands/custom.md', examples: ['/custom test'], aliases: [], destination: 'activity' }]
  context.helpScreen()
  const help = context.screen
  find(help, 'Insert command').onclick()
  assert.equal(context.composer.value, '/custom ')
  assert.equal(commands.length, 0, 'insertion never executes')
  const answer = context.renderBlock({ type: 'answer', value: { goal: 'Goal', answer: '# Answer\n\n  raw  \n' }, meta: { raw: true } })
  find(answer, 'Copy').onclick()
  find(answer, 'Download').onclick()
  assert.equal(inserted[0], '# Answer\n\n  raw  \n')
  assert.equal(downloads[0].text, inserted[0])
  assert.ok(all(answer).some(n => n.tag === 'pre' && n.textContent === inserted[0]), 'raw reader')
  find(answer, 'Rendered / Raw').onclick()
  assert.ok(all(answer).some(n => n.tag === 'markdown'), 'rendered reader')
  const decisionValue = { response: { answers: { urgent: { type: 'boolean', value: false, selectedProbability: 0.8 } } }, stats: { total_tokens: 9 } }
  const decision = context.renderBlock({ type: 'decision', value: decisionValue })
  assert.ok(all(decision).some(n => n.textContent === 'Answers'))
  assert.ok(all(decision).some(n => n.textContent === 'No · 80%'), 'typed answers retain available probabilities')
  assert.ok(all(decision).some(n => n.textContent === 'Full response'))
  find(decision, 'Download').onclick()
  assert.deepEqual(JSON.parse(downloads.at(-1).text), decisionValue, 'download preserves full response')
  const scored = context.renderBlock({
    type: 'decision', meta: { levels: { rating: ['Low', 'High'] }, duration_ms: 0 },
    value: { response: { answers: {
      rating: { type: 'score', level: 0, expectedScore: 0, probabilities: [1, 0] },
      team: { type: 'choice', value: 'billing', probabilities: { billing: 0.9, sales: 0.1 } },
      plain: { type: 'boolean', value: false, probabilities: null }
    } }, stats: { tokens: { total: 0 } } }
  })
  for (const text of ['✓ 0 · Low', '1 · High', '100%', '0%', '✓ billing', '90%', 'No', 'Expected score · 0', '0 ms · 0 tokens'])
    assert.ok(all(scored).some(n => n.textContent === text), text)
  const decisionError = context.renderBlock({ type: 'decision', value: { error: 'LLM_DECISION_PROVIDER_ERROR' } })
  assert.ok(all(decisionError).some(n => n.textContent === 'LLM_DECISION_PROVIDER_ERROR'))
  const history = context.renderBlock({ type: 'history', value: { goals: ['multi\nline'] } })
  find(history, 'Insert').onclick()
  assert.equal(context.composer.value, 'multi\nline')
  find(history, 'Edit').onclick()
  assert.equal(context.editedGoal, 'multi\nline')
  assert.equal(context.activeScreen, 'wiki')
  assert.equal(commands.length, 0)
  const pages = context.renderBlock({ type: 'wiki-search', value: { partial: true, hits: [{ path: '@team/a file.md', snippet: 'Match' }], sources: [{ id: 'team' }] } })
  assert.ok(all(pages).some(n => n.textContent.includes('Partial search coverage')))
  await find(pages, '@team/a file.md').onclick()
  assert.equal(commands.pop(), '/wiki read "@team/a file.md"')
  const lint = context.renderBlock({ type: 'lint', value: { summary: { errors: 1, warnings: 1 }, issues: [{ page: 'a.md', severity: 'error', type: 'broken' }, { page: 'b.md', severity: 'warning', type: 'orphan' }] } })
  const severity = all(lint).find(n => n.tag === 'select')
  severity.value = 'error'
  severity.onchange()
  assert.ok(find(lint, 'a.md'))
  assert.ok(!find(lint, 'b.md'))
  const recovery = context.renderBlock({ type: 'recoveries', value: { recoveries: [{ id: 'saved-id' }] } })
  await find(recovery, 'Discard').onclick()
  assert.equal(commands.pop(), '/ingest recovery discard "saved-id"', 'discard stays in shared confirmation handler')
  const plans = context.renderBlock({ type: 'absorb', value: { plans: ['plan-id'] } })
  await find(plans, 'Review plan').onclick()
  assert.equal(commands.pop(), '/absorb show "plan-id"')
  const graph = context.renderBlock({ type: 'graph', value: [{ from: 'doc:a file.md', to: 'doc:b.md', type: 'links', provenance: 'explicit' }], meta: { operation: 'neighbors' } })
  assert.ok(all(graph).some(n => n.tag === 'caption' && n.textContent === 'Relationships (1)'))
  await find(graph, 'doc:b.md').onclick()
  assert.equal(commands.pop(), '/graph neighbors "doc:b.md"')
  assert.ok(all(graph).some(n => n.tag === 'td' && n.textContent === 'explicit'), 'relationship evidence stays visible')
  const graphPath = context.renderBlock({ type: 'graph', value: ['doc:b.md', 'doc:a.md'], meta: { operation: 'path' } })
  const route = all(graphPath).find(n => n.tag === 'ol')
  assert.equal(route.children[0].children[0].textContent, 'Neighbors: doc:b.md', 'path order stays intact')
  const composition = context.renderBlock({ type: 'context', value: { messageCount: 3, totalTokens: 400, totalChars: 900, estimateMethod: 'approx', sections: [{ section: 'User', tokens: 100, messages: 1 }, { section: 'Assistant', tokens: 300, messages: 2 }] } })
  assert.ok(all(composition).some(n => n.textContent === '25.0%'))
  assert.ok(all(composition).some(n => n.textContent === '75.0%'))
  assert.ok(all(composition).some(n => n.textContent === 'Estimated tokens by message role'))
  const zero = context.renderBlock({ type: 'context', value: { totalTokens: 0, sections: [{ section: 'User', tokens: 0, messages: 0 }] } })
  assert.ok(all(zero).some(n => n.tag === 'td' && n.textContent === '—'))
  const usage = { used: 125, limit: 500, percent: 25, scale: 500, inputEstimated: true,
    limits: [{ label: 'Mini-A limit', tokens: 500, source: 'maxcontext', chart: true }, { label: 'Model window', tokens: 900, chart: false }],
    toolBreakdown: { definitions: 12, results: 8 },
    segments: [
      { id: 'system', label: 'System instructions', tokens: 45 }, { id: 'user', label: 'Prompt messages', tokens: 25 },
      { id: 'tool', label: 'Tool context', tokens: 20 }, { id: 'other', label: 'Other input', tokens: 10 },
      { id: 'output', label: 'Generated output', tokens: 25 },
      { id: 'remaining', label: 'Remaining capacity', tokens: 375 }
    ]
  }
  const chart = context.contextWindowChart(usage)
  const bar = all(chart).find(n => n.className === 'advanced-context-bar')
  assert.deepEqual(bar.children.map(n => n.style.width), ['9%', '5%', '4%', '2%', '5%', '75%'])
  assert.ok(all(chart).some(n => n.textContent === '125 tokens used (25.0%)'))
  assert.ok(all(chart).some(n => n.textContent === 'Tool context 20'))
  assert.ok(all(chart).some(n => n.textContent === 'Mini-A limit · 500 tokens (maxcontext) · chart limit'))
  assert.ok(all(chart).some(n => n.textContent === 'Model window · 900 tokens'))
  const toolDetails = all(chart).find(n => n.className === 'advanced-context-tool-details')
  assert.equal(toolDetails.open, false)
  assert.deepEqual(all(toolDetails).filter(n => n.tag === 'dd').map(n => n.textContent), ['~12 tokens', '~8 tokens'])
  const sized = context.contextWindowChart({ ...usage, toolSizing: { source: 'fixture model', remaining: 0, inline: 0, proxy: 0, page: 0, inlineSource: 'adaptive', proxySource: 'configured' } })
  assert.ok(all(sized).some(n => n.textContent === '0 tokens'))
  assert.ok(all(sized).some(n => n.textContent === 'Inline · adaptive · Proxy · configured'))
  const requestDetails = context.renderBlock({ type: 'context', value: { sections: [], window: usage }, meta: { details: true } })
  assert.equal(all(requestDetails).find(n => n.className === 'advanced-context-tool-details').open, true)
  assert.ok(all(chart).some(n => n.textContent === 'Input roles are estimated from context contents.'))
  const unavailable = context.contextWindowChart({ limit: 500, scale: 0, segments: [] })
  assert.ok(!all(unavailable).some(n => n.className === 'advanced-context-bar'))
  assert.ok(all(unavailable).some(n => n.textContent === 'Model-reported occupancy unavailable.'))
  const dream = context.renderBlock({ type: 'dream', value: { status: 'planned', dryrun: true, verification: { ok: false }, diagnosed_issues: [{}], unresolved_issues: [{}] } })
  assert.ok(all(dream).some(n => n.textContent === 'Recorded status: planned · Dry run'))
  assert.ok(all(dream).some(n => n.tag === 'summary' && n.textContent === 'Unresolved issues: 1'))
  assert.ok(all(dream).some(n => n.className === 'advanced-warning'), 'failed verification is visible before raw data')
  const task = context.renderBlock({ type: 'subtask', value: { id: 'child', answer: '# Child answer' } })
  await find(task, 'Result').onclick()
  assert.equal(commands.pop(), '/subtask result child')
  assert.ok(all(task).some(n => n.tag === 'markdown'), 'child answer reader')
  context.activeScreen = 'wiki'
  context.screen = node('section')
  context.resultPanel()
  await flush()
  assert.equal(reads[0].action, 'results')
  assert.equal(reads[0].view, 'wiki')
  assert.equal(context.activeScreen, 'wiki')
  // Result pagination keeps selection, fetches full data on demand and ignores stale requests.
  let pending = []
  context.api = data => new Promise(resolve => pending.push({ data, resolve }))
  context.resultGeneration++
  context.screen = node('section')
  context.resultPanel()
  const panel = context.screen.children[0]
  pending.shift().resolve({ results: [{ sequence: 12, command: '/wiki read a.md', status: 'completed', timestamp: 'now' }], before: 12, hasMore: true })
  await flush()
  assert.equal(pending[0].data.action, 'result')
  pending.shift().resolve({ timestamp: 'now', value: { command: '/wiki read a.md', status: 'completed', blocks: [{ type: 'markdown', value: '# Page' }], messages: [] } })
  await flush()
  assert.ok(all(panel).some(n => n.tag === 'markdown'))
  find(panel, 'Older results').onclick()
  assert.equal(pending[0].data.before, 12)
  pending.shift().resolve({ results: [{ sequence: 6, command: '/wiki list', status: 'completed', timestamp: 'before' }], before: 6, hasMore: false })
  await flush()
  const selector = all(panel).find(n => n.attributes['aria-label'] === 'Previous results')
  selector.value = '6'
  selector.onchange()
  assert.equal(context.previousSelections.wiki, 6)
  context.uuid = 'other'
  pending.shift().resolve({ timestamp: 'old', value: { blocks: [{ type: 'markdown', value: 'STALE' }] } })
  await flush()
  assert.ok(!all(panel).some(n => n.textContent === 'STALE'))
  // Submitted results come into view once; later user interaction keeps focus.
  for (const keepFocus of [false, true]) {
    context.resultGeneration++
    context.screen = node('section')
    context.screen.dataset.focusResult = 'new-request'
    context.previousSelections = {}
    context.document.activeElement = keepFocus ? context.composer : context.screen
    context.api = async (data) => data.action === 'results' ? { results: [{ sequence: 20, command: '/wiki list', status: 'completed' }] } : { runId: 'new-request', value: { status: 'completed', blocks: [] } }
    context.resultPanel()
    await flush()
    const result = context.screen.children[0]
    assert.equal(!!result.focused, !keepFocus)
    assert.equal(!!result.scrolled, !keepFocus)
    result.focused = false
    context.document.activeElement = context.screen
    await context.resultRefresh()
    assert.equal(result.focused, false, 'refresh does not steal focus again')
  }
  // Live inspection does not submit commands and updates stable cards even with focus inside.
  context.activeScreen = 'subtasks'
  context.screen = node('section')
  context.snapshot = { busy: true }
  let tasks = [{ id: 'child', goal: 'Research', status: 'running', startedAt: Date.now() - 2000, attempt: 1 }]
  context.api = async (data) => {
    assert.equal(data.action, 'subtasks')
    return { tasks }
  }
  context.subtaskScreen()
  await flush()
  const liveCard = all(context.screen).find(n => n.className === 'advanced-subtask-card')
  const sections = liveCard.children.filter(n => n.tag === 'details')
  sections.forEach(n => n.open = true)
  const cancel = find(liveCard, 'Cancel task')
  assert.equal(cancel.disabled, true)
  assert.ok(all(liveCard).some(n => n.textContent === 'Result will appear here when the task finishes.'))
  const commandCount = commands.length
  context.document.activeElement = cancel
  tasks = [{ ...tasks[0], status: 'completed', result: { answer: '# Finished' } }]
  await context.subtaskRefresh()
  assert.equal(all(context.screen).find(n => n.className === 'advanced-subtask-card'), liveCard)
  assert.ok(sections.every(n => n.open), 'open details survive polling')
  assert.equal(cancel.hidden, true, 'terminal tasks cannot be cancelled')
  assert.ok(all(liveCard).some(n => n.tag === 'markdown' && n.textContent === '# Finished'))
  assert.equal(commands.length, commandCount, 'inspection bypasses busy command route')
  const taskFilter = all(context.screen).find(n => n.attributes['aria-label'] === 'Filter sub-agents')
  taskFilter.value = 'active'
  taskFilter.onchange()
  assert.equal(liveCard.hidden, true)
  taskFilter.value = 'all'
  taskFilter.onchange()
  assert.equal(liveCard.hidden, false)
  context.api = async () => { throw new Error('offline') }
  await context.subtaskRefresh()
  assert.ok(all(context.screen).includes(liveCard), 'refresh failure preserves the last snapshot')
  assert.ok(all(context.screen).some(n => n.textContent.includes('Showing the last received state.')))
  let resolveTasks
  context.api = () => new Promise(resolve => resolveTasks = resolve)
  const stale = context.subtaskRefresh()
  context.uuid = 'new-session'
  resolveTasks({ tasks: [{ id: 'stale', status: 'running', goal: 'STALE TASK' }] })
  await stale
  assert.ok(!all(context.screen).some(n => n.textContent === 'STALE TASK'))
  // String and structured view events are retained-compatible, never replay navigation.
  context.events = node('div')
  context.activeScreen = 'wiki'
  context.liveFloor = 0
  context.liveClearRun = null
  context.resetActivity = () => context.events.replaceChildren()
  isolated.run(source.slice(source.indexOf('  function appendEvent('), source.indexOf('  async function poll(')), context)
  context.appendEvent({ type: 'view', value: 'models', sequence: 4 }, true)
  assert.equal(context.activeScreen, 'wiki')
  context.appendEvent({ type: 'view', value: { name: 'settings' }, sequence: 5 }, true)
  assert.equal(context.activeScreen, 'wiki')
  context.events.append(node('details'))
  context.appendEvent({ type: 'view', value: 'clear', sequence: 8, runId: 'cls-request' })
  assert.equal(context.events.children.length, 0)
  assert.equal(context.liveFloor, 8)
  context.appendEvent({ type: 'output', value: 'old', sequence: 7 })
  assert.equal(context.events.children.length, 0, 'cleared output stays cleared')
  context.appendEvent({ type: 'complete', value: {}, sequence: 9, runId: 'cls-request' })
  assert.equal(context.events.children.length, 0, 'cls completion does not repopulate activity')
  print('Advanced result UI fixtures passed: help, readers, actions, pagination, replay, clearing and session isolation.')
})()
