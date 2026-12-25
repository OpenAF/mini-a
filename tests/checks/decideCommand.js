const session = readFixture('js/session/mini-a-session.js')
const source = readFixture('public/advanced.js')
const all = node => [node, ...node.children.flatMap(all)]
function el(tag, text = '') {
  return {
    tag, _text: text, className: '', children: [], hidden: false,
    get lastElementChild() { return this.children.at(-1) },
    get firstChild() { return this._text ? { textContent: this._text } : this.children[0] },
    after(node) { const p = this.parentNode; node.parentElement = node.parentNode = p; p.children.splice(p.children.indexOf(this) + 1, 0, node) },
    replaceWith(...nodes) { const p = this.parentNode; nodes.forEach(n => n.parentElement = n.parentNode = p); p.children.splice(p.children.indexOf(this), 1, ...nodes) },
    get classList() { return { add: name => this.className = (this.className + ' ' + name).trim() } },
    get textContent() { return this._text + this.children.map(child => child.textContent).join('') },
    set textContent(value) { this._text = value; this.children = [] },
    get value() { return this._value ?? (tag === 'select' ? this.children[0]?.value || '' : '') },
    set value(value) { this._value = value },
    append(...children) { children.forEach(child => { child.parentElement = child.parentNode = this; this.children.push(child) }) },
    replaceChildren(...children) { this.children = []; this.append(...children) },
    addEventListener() {},
    remove() { this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1) },
    setAttribute(key, value) { this[key] = value },
    querySelectorAll(selector) { return all(this).slice(1).filter(node => selector.split(',').includes(node.tag)) },
    reset() {
      for (const node of all(this))
        if (['input', 'textarea'].includes(node.tag))
          node.value = ''
    }
  }
}
let uuid = 'first', submitted = []
const ctx = isolated.create({
  tabIcon: icon => el('svg'), document: { createTextNode: text => el('text', text) },
  el, input: text => el('input'), button: (text, onclick) => Object.assign(el('button', text), { onclick }),
  bridge: { uuid: () => uuid }, resultGeneration: 1, activeScreen: 'decide', busy: false, snapshot: { closed: false, settings: [{ name: 'modeldec', value: { model: 'test' } }] },
  submittedView: null, workflowDrafts: {}, resultPanel() {}, window: { confirm: () => true }, viewParams: {},
  navigator: { clipboard: { writeText: text => ctx.copied = text } }, download: text => ctx.saved = text, screen: el('div'),
  TextEncoder, structuredMap: value => el('div', JSON.stringify(value)), command: async (text) => submitted.push(text), settingsRefresh: null
})
const editor = readFixture('public/data-editor.js')
isolated.run(editor.slice(editor.indexOf('  var types ='), editor.indexOf('  function node(')) +
  editor.slice(editor.indexOf('  function parse('), editor.indexOf('  function parseYaml(')) +
  'window.MiniADataEditor = { parse: parse }', ctx)
isolated.run(source.slice(source.indexOf('  function decisionScreen('), source.indexOf('  function actions(')), ctx)
const field = label => all(ctx.screen).find(n => n['aria-label'] === label)
const action = text => all(ctx.screen).find(n => n.tag === 'button' && (n.textContent === text || n['aria-label'] === text))
function click(text) {
  assert.ok(action(text), 'Missing button ' + text)
  return action(text).onclick()
}
function edit(label, value) {
  const node = field(label)
  node.value = value
  node.oninput()
}
function draw() {
  ctx.screen.replaceChildren()
  ctx.decisionScreen()
}
ctx.renderScreen = draw
draw()
;(async () => {
  const examples = field('Load example')
  examples.selectedIndex = 1
  examples.value = 'Support triage'
  examples.onchange()
  await click('Preview JSON')
  await click('Copy JSON')
  await click('Download JSON')
  assert.equal(submitted.length, 0)
  assert.equal(ctx.copied, ctx.saved)
  const request = JSON.parse(ctx.saved)
  assert.equal(request.questions.team.criteria.billing, 'Payments and refunds')
  assert.equal(request.questions.severity.criteria[0], 'Minor inconvenience')
  assert.equal(request.questions.urgent.type, 'boolean')
  edit('True when', 'Today')
  await click('Run')
  assert.equal(submitted.length, 0, 'partial boolean criteria rejected')
  edit('False when', 'Later')
  const run = action('Run')
  await Promise.all([run.onclick(), run.onclick()])
  assert.equal(submitted.length, 1, 'one submission while pending')
  assert.equal(JSON.parse(submitted[0].slice(8)).questions.urgent.criteria.false, 'Later')
  edit('Evidence', 'Changed')
  draw()
  assert.equal(field('Evidence').value, 'Changed')
  assert.ok(all(ctx.screen).some(n => n.textContent.startsWith('Inputs changed') && !n.hidden))
  await click('Duplicate')
  const names = all(ctx.screen).filter(n => n['aria-label'] === 'Question name')
  names[1].value = 'urgent'
  names[1].oninput()
  await click('Run')
  assert.equal(submitted.length, 1, 'duplicate question names rejected')
  await click('Remove question')
  await field('Move level 1 down').onclick()
  await click('Run')
  assert.equal(JSON.parse(submitted[1].slice(8)).questions.severity.criteria[1], 'Minor inconvenience')
  edit('Evidence', 'é'.repeat(25000))
  await click('Run')
  assert.equal(submitted.length, 2, 'byte limit')
  edit('Request containing state and questions', '(state: Evidence, questions: (urgent: (type: boolean, instructions: "Urgent?")))')
  assert.equal(field('Request format').value, 'slon')
  ctx.busy = true
  ctx.settingsRefresh()
  await click('Run structured request')
  assert.equal(submitted.length, 2)
  ctx.busy = false
  ctx.settingsRefresh()
  await click('Run structured request')
  const parsed = JSON.parse(submitted.at(-1).slice(8))
  assert.equal(parsed.state, 'Evidence')
  assert.equal(parsed.questions.urgent.instructions, 'Urgent?')
  uuid = 'second'
  await click('Run structured request')
  assert.equal(submitted.length, 3, 'stale form cannot submit to another session')
  draw()
  assert.equal(field('Evidence').value, '')
  ctx.snapshot.settings.push({ name: 'usedecide', value: false })
  ctx.settingsRefresh()
  assert.ok(action('Run').disabled)
  ctx.snapshot.settings = []
  ctx.settingsRefresh()
  assert.ok(action('Run').disabled)
  await click('Models')
  assert.equal(ctx.viewParams.slot, 'modeldec')
  // Exercise the real guided-console function with queued answers and validation.
  const decision = readFixture('js/core/mini-a-decision.js')
  const queue = [], output = []
  const fixture = isolated.create({
    __: undefined, MiniADecision: { error: code => Object.assign(new Error(code), { code }) },
    isMap: x => x !== null && typeof x === 'object' && !Array.isArray(x), isArray: Array.isArray,
    isString: x => typeof x === 'string', isDef: x => x !== undefined, isUnDef: x => x === undefined,
    stringify: JSON.stringify, af: { fromString2Bytes: x => af.fromString2Bytes(x), fromJSSLON: JSON.parse },
    ask: () => queue.shift(), askChoose: () => queue.shift(), __miniANormalizeChoiceIndex: (value, max) => Number.isInteger(value) && value >= 0 && value < max ? value : -1, con: { readLinePrompt: () => queue.shift() }, printTree: x => ({ tree: x }), print: x => output.push(x), printErr: x => output.push(x), colorifyText: x => x, hintColor: '',
    $o: (value, options) => output.push({ yaml: value, format: options.__format }), multiLinePrompt: '... '
  })
  isolated.run(decision.slice(decision.indexOf('MiniADecision.validateConsultation ='), decision.indexOf('MiniADecision.request =')), fixture)
  fixture.MiniADecision.validateConsultation({ state: 'Evidence', questions: { q: { type: 'boolean', instructions: 'Relevant?', criteria: { false: 'Irrelevant', true: 'Relevant' } } } })
  assert.throws(() => fixture.MiniADecision.validateConsultation({ state: 'Evidence', questions: { q: { type: 'boolean', instructions: 'Relevant?', criteria: { yes: 'Yes', no: 'No' } } } }), e => e.code === 'LLM_DECISION_INVALID_REQUEST')
  isolated.run(session.slice(session.indexOf('  function composeDecision('), session.indexOf('  function runDecision(')), fixture)
  queue.push('scope', 'facts', 'urgent', 0, 'Urgent?', 1, 'urgent', 'team', 1, 'Which team?', 'billing', 'Payments', 'tech', 'Software', 0, 0, 1)
  const composed = fixture.composeDecision()
  assert.ok(output.some(x => x?.yaml === composed && x.format === 'cyaml'), 'request preview uses colored YAML')
  assert.equal(Object.keys(composed.questions).length, 2)
  assert.ok(output.some(x => String(x).includes('unique')))
  queue.push('scope', 'facts', 'q', 0, 'Question?', 0, 0)
  assert.equal(fixture.composeDecision(), undefined, 'cancel at review')
  queue.push('scope', 'facts', 'q', 3)
  assert.throws(() => fixture.composeDecision(), e => e.cancelled === true, 'cancel from question type menu')
  queue.push('/cancel')
  assert.throws(() => fixture.composeDecision(), e => e.cancelled === true, 'cancel during input')
  queue.push('scope', '"""', 'multiline', 'evidence', '"""', 'q', 2, 'Rate', 'Low', 'High', 0, 0, 1)
  assert.equal(fixture.composeDecision().state.evidence, 'multiline\nevidence')
  queue.push('scope', '"""', '/cancel')
  assert.throws(() => fixture.composeDecision(), e => e.cancelled === true, 'cancel during multiline input')
  print('PASS /decide guided console and web forms: review, types, duplicate names, cancellation, busy guards and session isolation')
})()
