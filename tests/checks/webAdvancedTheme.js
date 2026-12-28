const page = readFixture('public/index.md')
const start = page.indexOf('    function __refreshDarkMode() {')
const source = page.slice(start, page.indexOf('</script>', start))
const roots = ['advanced-shell', 'advanced-toolbar', 'advanced-completions', 'advanced-divider', 'advanced-dialog']
const makeDiv = root => ({ id: '', style: {}, classList: { contains: () => false }, closest: selector => root && selector.includes('.' + root) ? {} : null })
const advanced = roots.map(makeDiv), ordinary = makeDiv(null), classes = new Set()
const context = isolated.create({
  document: { body: { classList: { contains: c => classes.has(c), add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)) } }, querySelectorAll: selector => selector === 'div' ? [...advanced, ordinary] : [], getElementById: () => null },
  getComputedStyle: () => ({ borderColor: '#ccc' })
})
isolated.run(source, context)
for (const dark of [true, false, true, false]) {
  context.__isDark = dark
  context.__refreshDarkMode()
  assert.equal(classes.has('markdown-body-dark'), dark)
  assert.equal(ordinary.style.color, dark ? '#e6e6e6' : '#000000', 'Simple components still switch')
  advanced.forEach(div => assert.deepEqual(div.style, {}, 'Advanced colors stay owned by CSS across refreshes'))
}
print('Theme refresh checks passed for light/dark transitions and all Advanced component roots.')

// A suspended tab may miss the media change between hiding and showing the page.
const lifecycle = page.indexOf('/* ========== DARK MODE INTEGRATION ========== */')
const handlers = {}
const preference = { matches: false, addEventListener: (type, listener) => { handlers.mediaChange = listener } }
context.document.addEventListener = (type, listener) => { handlers[type] = listener }
context.window = {
  addEventListener: (type, listener) => { handlers[type] = listener },
  matchMedia: () => preference
}
let chartResets = 0
context.resetRenderedChartsForTheme = () => { chartResets++ }
context.renderChartBlocks = () => {}
context.setTimeout = () => {}
const integration = page.slice(lifecycle, page.indexOf('</script>', lifecycle))
isolated.run(integration, context)
handlers.DOMContentLoaded()

// Model OpenAF delivering dark mode before Mini-A receives the same media event.
preference.matches = true
context.__isDark = true
context.__refreshDarkMode()
handlers.mediaChange()
assert.equal(chartResets, 1)
context.document.hidden = true
preference.matches = false
handlers.visibilitychange()
assert.equal(classes.has('markdown-body-dark'), true)
context.document.hidden = false
handlers.visibilitychange()
assert.equal(context.__isDark, false)
assert.equal(ordinary.style.color, '#000000')
handlers.pageshow()
assert.equal(chartResets, 2, 'Showing the same theme twice keeps rendered charts')

// Page-cache restoration can be the first event that sees the new preference.
preference.matches = true
handlers.pageshow()
assert.equal(context.__isDark, true)
assert.equal(ordinary.style.color, '#e6e6e6')

// Fixed host themes have no __isDark flag and keep their body class on load.
for (const fixedDark of [false, true]) {
  const fixed = isolated.create({
    document: context.document,
    getComputedStyle: context.getComputedStyle,
    window: { matchMedia: () => { throw new Error('Fixed theme queried the system preference') } }
  })
  if (fixedDark) classes.add('markdown-body-dark')
  else classes.delete('markdown-body-dark')
  isolated.run(source, fixed)
  isolated.run(integration, fixed)
  handlers.DOMContentLoaded()
  assert.equal(classes.has('markdown-body-dark'), fixedDark)
}
print('Automatic theme resume, page restoration and fixed host themes passed.')

// Manual choices override automatic mode and remain in effect after a reload.
let savedTheme
const storage = {
  getItem: () => savedTheme,
  setItem: (key, value) => {
    assert.equal(key, 'mini-a-web-theme')
    savedTheme = value
  }
}
context.window.localStorage = storage
context.setWebTheme('light')
assert.equal(context.getWebTheme(), 'light')
assert.equal(classes.has('markdown-body-dark'), false)
handlers.mediaChange()
assert.equal(classes.has('markdown-body-dark'), false, 'manual light wins over a dark system')
context.setWebTheme('dark')
preference.matches = false
handlers.mediaChange()
assert.equal(classes.has('markdown-body-dark'), true, 'manual dark wins over a light system')

const reloaded = isolated.create({
  document: context.document,
  getComputedStyle: context.getComputedStyle,
  window: context.window
})
classes.delete('markdown-body-dark')
isolated.run(source, reloaded)
isolated.run(integration, reloaded)
assert.equal(reloaded.getWebTheme(), 'dark')
assert.equal(classes.has('markdown-body-dark'), true)
reloaded.setWebTheme('system')
assert.equal(savedTheme, 'system')
assert.equal(classes.has('markdown-body-dark'), false, 'System works on a fixed-theme server')
preference.matches = true
handlers.mediaChange()
assert.equal(classes.has('markdown-body-dark'), true)

// Storage denial still allows switching for the current page.
storage.setItem = () => { throw new Error('Storage unavailable') }
reloaded.setWebTheme('light')
assert.equal(reloaded.getWebTheme(), 'light')
assert.equal(classes.has('markdown-body-dark'), false)
print('Manual overrides, reload persistence, System on a fixed host and blocked storage passed.')
