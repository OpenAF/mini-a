// Check the progressive Mermaid catalogue; optionally create a real-browser fixture.
// oaf -f tests/run.js -- mermaidExamples --browser-dir /tmp/mini-a-mermaid --bundle /path/to/mermaid.min.js
var root = repoRoot
var directory = joinPath(root, 'skills/mini-a-visual-output')
var skill = readFixture(joinPath(directory, 'SKILL.md'))
var index = readFixture(joinPath(directory, 'references/mermaid.md'))
var groups = ['basics', 'structure', 'planning', 'data', 'analysis', 'grammars']
var examples = []
// Each family is discoverable without injecting its examples into the initial skill.
groups.forEach(function(group) {
  var reference = 'references/mermaid-' + group + '.md'
  var content = readFixture(joinPath(directory, reference))
  assert.ok(skill.includes('@' + reference), 'Declare the progressive reference: ' + reference)
  assert.ok(index.includes(String(new java.io.File(reference).getName())), 'Index the selected family: ' + reference)
  assert.ok(content.length < 4000, 'Fit one default read: ' + reference)
  assert.ok(skill.length + index.length + content.length < 12000, 'Fit the selected family in the shared budget')
  for (var match of content.matchAll(/```mermaid\n([\s\S]*?)\n```/g)) {
    examples.push({ group: group, source: match[1], keyword: match[1].trim().split(/\s/)[0] })
  }
})
var expected = [
  'flowchart', 'sequenceDiagram', 'gantt', 'classDiagram', 'stateDiagram-v2',
  'erDiagram', 'requirementDiagram', 'C4Context', 'C4Container', 'usecase-beta',
  'architecture-beta', 'journey', 'mindmap', 'gitGraph', 'timeline', 'kanban',
  'pie', 'quadrantChart', 'xychart-beta', 'sankey-beta', 'radar-beta', 'treemap-beta',
  'packet', 'block-beta', 'ishikawa-beta', 'eventmodeling', 'venn-beta', 'treeView-beta',
  'wardley-beta', 'cynefin-beta', 'railroad-beta', 'railroad-ebnf-beta',
  'railroad-abnf-beta', 'railroad-peg-beta'
]
assert.deepEqual(examples.map(example => example.keyword).sort(), expected.sort())
assert.ok(index.length < 4000)
assert.ok(!index.includes('```mermaid\n'), 'The capability index does not preload examples')
assert.ok(index.includes('12.0.0') && index.includes('not an allowlist'))
var core = readFixture(joinPath(root, 'js/core/mini-a.js'))
assert.ok(!core.includes('Only use diagram types listed above'))
assert.ok(core.includes('syntax supported by the deployed Mermaid renderer'))
assert.ok(core.includes('If the version or support is uncertain, default to flowchart or sequenceDiagram'))
print('Mermaid catalogue: ' + examples.length + ' examples, six on-demand files, version guidance and context budgets passed.')
// The fixture uses the actual Mini-A diagram and theme functions with an explicit local bundle.
if (testArgs.includes('--browser-dir')) {
  var output = testArgs[testArgs.indexOf('--browser-dir') + 1]
  var bundleFlag = testArgs.indexOf('--bundle')
  assert.ok(output && bundleFlag >= 0 && testArgs[bundleFlag + 1], 'Supply --browser-dir and --bundle')
  var bundle = readFixture(testArgs[bundleFlag + 1])
  assert.ok(/version:\s*"12\.0\.0"/.test(bundle), 'Use the documented 12.0.0 baseline bundle')
  io.mkdir(output)
  io.writeFileString(joinPath(output, 'mermaid.js'), bundle)
  var page = readFixture(joinPath(root, 'public/index.md'))
  // Extract named source sections so the fixture follows the shipped renderer.
  function between(start, end) {
    var from = page.indexOf(start)
    var to = page.indexOf(end, from + start.length)
    assert.ok(from >= 0 && to > from, 'Find renderer boundary: ' + start)
    return page.slice(from, to)
  }
  var theme = between('    function __refreshDarkMode() {', '</script>')
  var renderer = readFixture(joinPath(root, 'public/diagram-preview.js')) +
    between('    function addMermaidPanZoomLayer(', '    // File bytes are fetched')
  var css = readFixture(joinPath(root, 'public/diagram-preview.css')) + page.match(/<style>([\s\S]*?)<\/style>/)[1]
  var data = JSON.stringify(examples).replace(/</g, '\\u003c')
  io.writeFileString(joinPath(output, 'index.html'), `<!doctype html>
<meta charset="utf-8"><title>Mini-A Mermaid 12 catalogue</title>
<style>${css}
body { display:block; padding:24px; font:16px system-ui; }
#report { position:sticky; top:0; z-index:10; background:white; color:black; white-space:pre-wrap; padding:12px; border:2px solid green; }
.mermaid-diagram svg { max-width:100%; max-height:600px; }
</style>
<h1>Mini-A Mermaid 12 catalogue</h1><pre id="report">Running...</pre>
<button id="light">Show light</button><button id="dark">Show dark</button><main id="results"></main>
<script src="mermaid.js"></script><script>
var _isD = false
var __isDark = false
var resultsDiv = document.getElementById('results')
// This fixture contains Mermaid diagrams only; chart lifecycle has a separate suite.
function destroyChartContainer() {}
var examples = ${data}
var report = document.getElementById('report')
var renderCalls = 0
var render = mermaid.render.bind(mermaid)
mermaid.render = function(id, code) { renderCalls++; return render(id, code) }
${theme}
${renderer}
function check(condition, message) { if (!condition) throw new Error(message) }
function markup() {
  return examples.map(function(example) {
    return '<h2>' + example.keyword + '</h2><pre><code class="language-mermaid">' +
      example.source.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</code></pre>'
  }).join('')
}
async function show(dark) {
  __isDark = dark
  __refreshDarkMode()
  replaceResultsPreservingMermaid(markup())
  await renderMermaidDiagrams()
}
async function verify(dark) {
  resultsDiv.replaceChildren()
  report.textContent = 'Rendering ' + examples.length + ' diagrams in ' + (dark ? 'dark' : 'light') + ' mode...'
  await show(dark)
  var diagrams = Array.from(resultsDiv.querySelectorAll('.mermaid-diagram'))
  var missing = Array.from(resultsDiv.querySelectorAll('pre code')).map(function(code) { return code.textContent.trim().split(/\\s/)[0] })
  check(missing.length === 0, 'Unrendered diagrams: ' + missing.join(', '))
  check(diagrams.length === examples.length, 'Expected every diagram to render')
  diagrams.forEach(function(diagram) {
    var svg = diagram.querySelector('svg')
    check(svg && svg.getBoundingClientRect().height > 0, 'Visible SVG required')
  })
  var calls = renderCalls
  for (var i = 0; i < 5; i++) {
    replaceResultsPreservingMermaid(markup() + '<p>Answer update ' + i + '</p>')
    await renderMermaidDiagrams()
    __refreshDarkMode()
    var current = resultsDiv.querySelectorAll('.mermaid-diagram')
    diagrams.forEach(function(diagram, n) { check(diagram === current[n], 'Preserve diagram nodes') })
    await new Promise(requestAnimationFrame)
  }
  check(renderCalls === calls, 'No extra Mermaid renders during answer updates')
  return (dark ? 'Dark' : 'Light') + ': ' + diagrams.length + ' rendered; five updates, zero extra renders'
}
document.getElementById('light').onclick = function() { show(false) }
document.getElementById('dark').onclick = function() { show(true) }
;(async function() {
  try {
    var results = [await verify(false), await verify(true)]
    report.textContent = 'PASS\\n' + results.join('\\n')
    document.body.dataset.testResult = 'passed'
  } catch (error) {
    report.textContent = 'FAIL: ' + error.message
    document.body.dataset.testResult = 'failed'
    throw error
  }
})()
</script>`)
  print('Browser fixture: ' + joinPath(output, 'index.html'))
}
