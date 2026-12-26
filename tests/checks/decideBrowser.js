// Run with oaf -f tests/run.js -- decideBrowser <temporary directory>.
// Use a provider-free page with the production editor, answer cards and theme.
var temp = testArgs[0]
var chrome = openChrome(temp, 'decide-chrome')
var source = readFixture('public/advanced.js')
var editor = source.slice(source.indexOf('  function decisionScreen('), source.indexOf('  function actions('))
var results = source.slice(source.indexOf('  function decisionResults('), source.indexOf('  function renderBlock('))
var html = `<!doctype html><meta charset="utf-8"><style>${readFixture('public/advanced.css')}</style>
<body class="mini-a-advanced advanced-pane-focused">
<section class="advanced-shell"><div></div><div></div><section class="advanced-screen"></section></section>
<script>
var host = document.querySelector('.advanced-screen')
var workflowDrafts = {}, bridge = { uuid: () => 'fixture' }, resultGeneration = 1, activeScreen = 'decide'
function mount(screen) {
var busy = false, settingsRefresh, submittedView, snapshot = { settings: [{ name: 'modeldec', value: { type: 'local', model: 'fixture' } }] }
${source.slice(source.indexOf('  const el ='), source.indexOf('  const input =')).trim()}
function input(text) { return el('input') }
function showError(error) { throw error }
function structuredMap(value) { return el('pre', JSON.stringify(value)) }
function reader(text) { return el('pre', text) }
var last
function command(text) {
  last = JSON.parse(text.slice(8))
  renderScreen()
}
function resultPanel(output) {
  if (!last) return
  decisionResults(output, { response: { answers: {
    urgent: { type: 'boolean', value: true, probabilities: { false: 0.06, true: 0.94 } },
    team: { type: 'choice', value: 'billing', probabilities: { billing: 0.78, technical: 0.07, support: 0.15 } },
    severity: { type: 'score', level: 1, probabilities: [0.15, 0.65, 0.20], expectedScore: 1.05 }
  } }, stats: { tokens: { total: 156 } } }, { duration_ms: 30, levels: { severity: last.questions.severity.criteria } })
}
${source.slice(source.indexOf('  const tabIcons ='), source.indexOf('  function positionOptions('))}
${editor}
${results}
function renderScreen() {
  host.replaceChildren()
  decisionScreen()
}
if (matchMedia('(prefers-color-scheme: dark)').matches) document.body.classList.add('markdown-body-dark')
renderScreen()
}
mount(host)
</script>`

try {
  for (var [theme, width] of [['light', 980], ['dark', 980], ['dark', 390], ['light', 390]]) {
    chrome.viewport(theme, width)
    chrome.cdp('Page.navigate', { url: 'data:text/html;base64,' + encodeBase64(html) })
    chrome.wait("document.querySelector('.decision-run')")
    chrome.evaluate(`var examples = document.querySelector('[aria-label="Load example"]')
      examples.selectedIndex = 1
      examples.dispatchEvent(new Event('change'))
      document.querySelector('.decision-run').click()`)
    chrome.wait("document.querySelectorAll('.decision-bar').length === 8")
    assert.equal(chrome.evaluate("document.body.classList.contains('markdown-body-dark')"), theme === 'dark')
    assert.equal(chrome.evaluate("document.querySelector('.decision-output').offsetLeft > document.querySelector('.advanced-decision-form').offsetLeft"), width > 640)
    assert(chrome.evaluate("host.scrollWidth <= host.clientWidth && document.querySelector('.decision-selected .decision-track span').style.width === '94%'"))
    if (width < 640) chrome.evaluate("document.querySelector('.decision-output').scrollIntoView({ block: 'center' })")
    writeBrowserScreenshot(joinPath(temp, 'decisions-' + theme + '-' + width + '.png'), chrome.cdp('Page.captureScreenshot').data)
  }
} finally {
  chrome.close()
}
