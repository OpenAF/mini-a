const { el } = advancedFixture
const source = readFixture('public/advanced.js')
const classes = new Set()
var refreshed = 0
const context = isolated.create({
  enabled: true, paneFocused: false, split: el('div'), focusControl: el('button'),
  dock: { finishDrag() { }, refresh() { refreshed++ } },
  document: { body: { classList: { toggle: (key, value) => value ? classes.add(key) : classes.delete(key) } } }
})
isolated.run(source.slice(source.indexOf('  function setPaneFocused('), source.indexOf('  const screen = el(')), context)
context.setPaneFocused(true)
assert.equal(context.split.hidden, true)
assert.equal(context.focusControl.textContent, 'Restore split')
assert.ok(classes.has('advanced-pane-focused'))
context.setPaneFocused(false)
assert.equal(context.split.hidden, false)
assert.equal(context.focusControl.textContent, 'Focus pane')
assert.equal(refreshed, 2)
context.enabled = false
context.setPaneFocused(false)
assert.equal(context.split.hidden, true)
print('PASS: Advanced pane focus restores shared divider and refreshes the saved layout')
