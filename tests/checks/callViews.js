// The presentation layer works in an isolated realm without network, storage or a session.
const scope = {}
isolated.evaluate(readFixture('public/call-views.js'), scope)
function el(tag, text, parent) {
  const node = { tag, text, children: [], style: {} }
  if (parent)
    parent.children.push(node)
  return node
}
const diagram = (parent, source) => el('diagram', source, parent)
const ui = { el, disclosure: (parent, title) => el('details', title, parent), table: parent => el('tbody', '', parent), diagram }
const views = scope.MiniACallViews(ui)
const privateView = el('div')
const otherView = el('div')
views.providerUsage(privateView, [{ prompt_tokens: 0, completion_tokens: 6, total_tokens: 6 }, { completion_tokens: 4 }])
assert.equal(privateView.children[0].children[0].text, 'Model request 1 · 6 tokens reported')
assert.equal(privateView.children[1].children[0].text, 'Model request 2 · total unavailable')
views.flow(otherView, [{ from: 'app', to: 'llm', name: 'Model request', time: 0 }, { from: 'llm', to: 'app', direction: 'reply', name: 'Result', time: 1 }])
assert.match(otherView.children.at(-1).text, /T->>L: Model request\nL-->>T: Result/)
assert(!JSON.stringify(otherView).includes('6 tokens reported'))
print('PASS: standalone call renderer, scoped views, provider-reported zeros and missing counts')
// Inclusive and additional provider cache counters produce comparable input bands.
const actual = el('div')
views.liveFlow(actual, [
  { id: 1, reply: 4, start: 1, end: 4, kind: 'llm', name: 'main', prompt_tokens: 13, cached_tokens: 4, completion_tokens: 5, reported_input_bytes: 11, output_bytes: 14, stream: true },
  { id: 2, reply: 3, start: 2, end: 3, kind: 'llm', name: 'validator', prompt_tokens: 9, cache_read_tokens: 3, cache_creation_tokens: 1, completion_tokens: 0 },
  { id: 5, start: 5, kind: 'mcp', name: 'lookup', input_bytes: 0, boundary: 'json' },
  { id: 6, reply: 7, start: 6, end: 7, kind: 'llm', name: 'main', output_bytes: 30, stream: true }
])
const all = node => [node, ...node.children.flatMap(all)]
const labels = all(actual).map(node => node.text)
assert(labels.includes('Cached input 4') && labels.includes('Cache write 1') && labels.includes('Uncached input 9'))
assert(labels.includes('Running') && labels.includes('11 B reported') && labels.includes('14 B stream') && labels.includes('0 B JSON'))
const sequence = all(actual).find(node => node.tag === 'diagram').text
assert.match(sequence, /T->>L: Model · main[\s\S]*T->>L: Model · validator[\s\S]*L-->>T: validator completed[\s\S]*L-->>T: main completed[\s\S]*T->>S: Tool · lookup/)
const tableRows = all(actual.children[1]).filter(node => node.tag === 'tr')
assert.deepEqual(tableRows[1].children.slice(2, 6).map(cell => cell.text), ['13', '3', '1', '0'])
assert.equal(tableRows[3].children[5].text, '—')
assert.equal(tableRows[3].children[5].title, 'Provider output token count unavailable for this request.')
assert.equal(tableRows[1].children[5].title, undefined)
assert.equal(tableRows[2].children[5].title, undefined)
print('PASS: actual call ordering, cache partitioning, byte provenance, running calls and absent measurements')
// A provider's whole-request total must not be added to the role that ends the turn.
const sessionSource = readFixture('js/session/mini-a-session.js')
function section(start, end) {
  return sessionSource.slice(sessionSource.indexOf(start), sessionSource.indexOf(end, sessionSource.indexOf(start)))
}
const accounting = {
  isArray: Array.isArray, isString: x => typeof x === 'string', isNumber: x => typeof x === 'number',
  isMap: x => x !== null && typeof x === 'object' && !Array.isArray(x), isObject: x => x !== null && typeof x === 'object',
  isUnDef: x => x === undefined, isDef: x => x !== undefined, stringify: JSON.stringify
}
isolated.evaluate(section('  function flattenConversationContent(', '  // Read a saved') +
  section('  function analyzeConversationEntries(', '  function refreshConversationStats('), accounting)
const records = [
  { role: 'user', content: 'hello' },
  {
    role: 'assistant', content: '', tool_calls: [{ function: { name: 'lookup', arguments: '{}' } }],
    _tokenStats: { prompt_tokens: 1000, completion_tokens: 0, total_tokens: 1000, usage: { internal: 'private' } }
  },
  { role: 'tool', content: 'ok', tool_call_id: 'call_1' }
]
const composition = accounting.analyzeConversationEntries(records, text => Math.ceil(text.length / 4))
assert(composition.totalTokens < 1000 && composition.sections.find(r => r.section === 'Assistant').tokens > 0)
assert.deepEqual(JSON.parse(JSON.stringify(composition.requestUsage)), [{ prompt_tokens: 1000, completion_tokens: 0, total_tokens: 1000 }])
print('PASS: Mini-A context composition includes tool calls and preserves separate provider measurements')
