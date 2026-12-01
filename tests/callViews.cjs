// The presentation layer works in an isolated realm without network, storage or a session.
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const assert = require('node:assert/strict')
const scope = {}
runInNewContext(readFileSync('public/call-views.js', 'utf8'), scope)
function el(tag, text, parent) {
  const node = { tag, text, children: [], style: {} }
  if (parent) parent.children.push(node)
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
console.log('PASS: standalone call renderer, scoped views, provider-reported zeros and missing counts')

// A provider's whole-request total must not be added to the role that ends the turn.
const sessionSource = readFileSync('js/session/mini-a-session.js', 'utf8')
function section(start, end) {
  return sessionSource.slice(sessionSource.indexOf(start), sessionSource.indexOf(end, sessionSource.indexOf(start)))
}
const accounting = {
  isArray: Array.isArray, isString: x => typeof x === 'string', isNumber: x => typeof x === 'number',
  isMap: x => x !== null && typeof x === 'object' && !Array.isArray(x), isObject: x => x !== null && typeof x === 'object',
  isUnDef: x => x === undefined, isDef: x => x !== undefined, stringify: JSON.stringify
}
runInNewContext(section('  function flattenConversationContent(', '  // Read a saved') +
  section('  function analyzeConversationEntries(', '  function refreshConversationStats('), accounting)
const records = [
  { role: 'user', content: 'hello' },
  { role: 'assistant', content: '', tool_calls: [{ function: { name: 'lookup', arguments: '{}' } }],
    _tokenStats: { prompt_tokens: 1000, completion_tokens: 0, total_tokens: 1000, usage: { internal: 'private' } } },
  { role: 'tool', content: 'ok', tool_call_id: 'call_1' }
]
const composition = accounting.analyzeConversationEntries(records, text => Math.ceil(text.length / 4))
assert(composition.totalTokens < 1000 && composition.sections.find(r => r.section === 'Assistant').tokens > 0)
assert.deepEqual(JSON.parse(JSON.stringify(composition.requestUsage)), [{prompt_tokens:1000,completion_tokens:0,total_tokens:1000}])
console.log('PASS: Mini-A context composition includes tool calls and preserves separate provider measurements')
