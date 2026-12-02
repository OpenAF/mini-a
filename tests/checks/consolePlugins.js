const source = readFixture('js/session/mini-a-session.js')
const start = source.indexOf('  function managePlugins(')
const end = source.indexOf('\n    // Run plugin management', start)
// Exercise adapter choices and cancellation through the shared guided manager.
function run(answers) {
  const requests = []
  const context = {
    adapter: { ask() { return answers.shift() } }, host: {},
    askChoose() { return answers.shift() }, isUnDef: v => v === undefined,
    isNumber: v => typeof v === 'number', print() { }, printTree: v => v,
    ansiColor: (_color, text) => text, now: Date.now,
    __miniANormalizeChoiceIndex: (value, limit) => Number.isInteger(value) && value >= 0 && value < limit ? value : -1,
    logErr(error) { throw new Error(error) },
    manager: { list: () => [{ id: 'sample', enabled: false }], request: r => requests.push(r) }
  }
  isolated.evaluate(source.slice(start, end) + '\nmanagePlugins(manager)', context)
  return JSON.parse(JSON.stringify(requests))
}
assert.deepEqual(run([7, '/cancel', 14]), [])
assert.deepEqual(run([11, 0, 14]), [{ op: 'enable', id: 'sample' }])
assert.deepEqual(run([13, 0, 0, 14]), [])
assert.deepEqual(run([8, '/tmp/source', '/tmp/out', 7, 14]), [])
print('Console plugin selection and cancellation passed')
