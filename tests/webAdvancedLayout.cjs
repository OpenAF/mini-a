const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const {el} = require('./webAdvancedFixture.cjs')
const source = fs.readFileSync('public/advanced.js', 'utf8')
const classes = new Set()
var refreshed = 0
const context = vm.createContext({enabled:true, paneFocused:false, split:el('div'), focusControl:el('button'),
  dock:{finishDrag(){}, refresh(){refreshed++}},
  document:{body:{classList:{toggle:(key, value)=>value ? classes.add(key) : classes.delete(key)}}}
})
vm.runInContext(source.slice(source.indexOf('  function setPaneFocused('), source.indexOf('  const screen = el(')), context)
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
console.log('PASS: Advanced pane focus restores shared divider and refreshes the saved layout')
