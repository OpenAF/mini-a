// oaf -f tests/run.js -- visualOutputExamples [--browser-dir /tmp/mini-a-visual-examples]
// The optional fixture uses the shipped web renderer functions and CDN loaders.
// Serve that directory over localhost and open index.html to check both themes.
const root = repoRoot
const skill = joinPath(root, 'skills/mini-a-visual-output')
const names = ['chartjs', 'mermaid', 'latex-math', 'leaflet']
const references = names.map(name => readFixture(joinPath(skill, 'references', name + '.md')))
const basics = readFixture(joinPath(skill, 'references/mermaid-basics.md'))
const blocks = [...references, basics].flatMap(text => [...text.matchAll(/```(chart|mermaid|leaflet)\n([\s\S]*?)\n```/g)]
  .map(match => ({ language: match[1], source: match[2] })))
const charts = blocks.filter(block => block.language === 'chart').map(block => JSON.parse(block.source))
const maps = blocks.filter(block => block.language === 'leaflet').map(block => JSON.parse(block.source))
assert.deepEqual(charts.map(config => config.type), ['bar', 'line', 'scatter', 'bar'])
assert.equal(blocks.filter(block => block.language === 'mermaid').length, 3)
assert.equal(maps.length, 1)
const page = readFixture(joinPath(root, 'public/index.md'))
function between(start, end) {
  const from = page.indexOf(start), to = page.indexOf(end, from + start.length)
  assert.ok(from >= 0 && to > from, `Web renderer boundary missing: ${start}`)
  return page.slice(from, to)
}
const parser = {}
isolated.create(parser)
isolated.run(between('    function tryParseChartConfig(', '    function layoutChartContainer('), parser)
charts.forEach(config => {
  assert.equal(JSON.stringify(parser.tryParseChartConfig(JSON.stringify(config))), JSON.stringify(config))
  assert.ok(config.data.datasets.length)
  config.data.datasets.forEach(dataset => {
    if (config.data.labels)
      assert.equal(dataset.data.length, config.data.labels.length)
    dataset.data.forEach(value => {
      if (typeof value === 'number')
        assert.ok(Number.isFinite(value))
      else {
        assert.ok(Number.isFinite(value.y))
        assert.ok(typeof value.x === 'number' ? Number.isFinite(value.x) : Number.isFinite(Date.parse(value.x)))
      }
    })
  })
})
function coordinates(point) {
  assert.equal(point.length, 2)
  assert.ok(Number.isFinite(point[0]) && Math.abs(point[0]) <= 90)
  assert.ok(Number.isFinite(point[1]) && Math.abs(point[1]) <= 180)
}
maps.forEach(config => {
  coordinates(config.center)
  config.markers.forEach(marker => coordinates([marker.lat, marker.lon]))
  config.layers.forEach(layer => {
    if (layer.type === 'circle') {
      coordinates(layer.center)
      assert.ok(layer.radius > 0)
    }
    else {
      assert.equal(layer.type, 'polyline')
      layer.points.forEach(coordinates)
    }
  })
  assert.ok(Object.keys(config.options).every(key => ['scrollWheelZoom', 'dragging'].includes(key)))
})
const math = references[2].split('## Inline formula\n')[1].split('## Checks and fallback')[0]
assert.equal((math.match(/^\$\$[^\n]+\$\$$/gm) || []).length, 3)
const expressions = [...math.matchAll(/\$\$([^$]+)\$\$|\$([^$]+)\$/g)].map(match => (match[1] || match[2]).trim())
assert.equal(expressions.length, 5)
references.forEach(text => assert.ok(text.length < 4000, 'Reference fits one default read'))
const body = readFixture(joinPath(skill, 'SKILL.md')).replace(/^---\n[\s\S]*?\n---\n/, '')
assert.ok(body.length + references[1].length + basics.length < 12000, 'Selected Mermaid references fit the shared budget')
print('Visual references: four chart configs, three diagrams, math examples, map coordinates, and content budgets checked.')
if (testArgs[0] === '--browser-dir') {
  assert.ok(testArgs[1], '--browser-dir requires a destination')
  const output = absolutePath(testArgs[1])
  io.mkdir(output)
  io.cp(joinPath(root, 'public/showdown.min.js'), joinPath(output, 'showdown.min.js'))
  const markdown = blocks.map((block, i) => `## Example ${i + 1}: ${block.language}\n\n\`\`\`${block.language}\n${block.source}\n\`\`\``).join('\n\n') + '\n\n## Math examples\n\n' + math
  const loaders = between('<!-- Chart.js + adapters/plugins:', '<script>\n    document.title')
  const css = readFixture(joinPath(root, 'public/diagram-preview.css')) + page.match(/<style>([\s\S]*?)<\/style>/)[1]
  const renderer = [
    between('    let converter;', '    const PREVIEW_ID'),
    readFixture(joinPath(root, 'public/diagram-preview.js')),
    between('    function addMermaidPanZoomLayer(', '    // File bytes are fetched'),
    between('    function addLeafletMarkers(', '    /**\n     * Attempts to force')
  ].join('\n')
  const pluginCharts = [
    { type: 'treemap', data: { datasets: [{ tree: [6, 4, 3] }] } },
    { type: 'sankey', data: { datasets: [{ data: [{ from: 'Inbox', to: 'Work', flow: 6 }, { from: 'Inbox', to: 'Home', flow: 4 }] }] } },
    { type: 'matrix', data: { datasets: [{ data: [{ x: 1, y: 1, v: 3 }, { x: 2, y: 1, v: 5 }], width: 30, height: 30 }] } }
  ]
  io.writeFileString(joinPath(output, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><title>Visual skill examples</title>
<style>${css}\nbody {display:block; padding:24px; font:16px system-ui;} #examples {max-width:960px; margin:auto;} #report {white-space:pre-wrap;} .markdown-body-dark {background:#0f1115;color:#e6e6e6;} .leaflet-map {height:400px;}</style>
</head><body><h1>Visual skill examples</h1><p>Actual reference examples and Mini-A web renderers. CDN access is required.</p>
<pre id="report">Running browser checks…</pre><button id="light">Show light theme</button> <button id="dark">Show dark theme</button><main id="examples"></main>
${loaders}<script>
var _isD = false, chartResizeTimer = null, chartResizeHandlerBound = false;
const resultsDiv = document.getElementById('examples');
const markdown = ${JSON.stringify(markdown).replace(/</g, '\\u003c')};
const pluginCharts = ${JSON.stringify(pluginCharts)};
const expectedExpressions = ${JSON.stringify(expressions).replace(/</g, '\\u003c')};
${renderer}
const report = document.getElementById('report');
const check = (condition, message) => { if (!condition) throw new Error(message); };
async function waitFor(predicate, message, timeout = 45000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error(message);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}
async function showTheme(dark) {
  resultsDiv.querySelectorAll('.chartjs-chart').forEach(el => el.__chartInstance?.destroy());
  resultsDiv.querySelectorAll('.leaflet-map').forEach(el => el.__leafletInstance?.remove());
  _isD = dark;
  document.body.classList.toggle('markdown-body-dark', dark);
  resultsDiv.innerHTML = converter.makeHtml(markdown);
  pluginCharts.forEach(function(config) {
    var pre = document.createElement('pre')
    var code = document.createElement('code')
    code.className = 'language-chart'
    code.textContent = JSON.stringify(config)
    pre.appendChild(code)
    resultsDiv.appendChild(pre)
  })
  renderChartBlocks();
  await renderMermaidDiagrams();
  renderLeafletMaps();
  await waitFor(() => resultsDiv.querySelector('.leaflet-map')?.__leafletInstance, 'Map initialization failed');
  check(resultsDiv.querySelectorAll('.chartjs-chart canvas').length === 7, 'Expected four core charts and three updated plugin charts');
  check(resultsDiv.querySelectorAll('.mermaid-panzoom-content > svg').length === 3, 'Expected three rendered diagrams');
  check(resultsDiv.querySelectorAll('.leaflet-map').length === 1, 'Expected one rendered map');
  check(resultsDiv.querySelectorAll('.katex').length === 5, 'Expected five rendered math expressions');
  const renderedExpressions = [...resultsDiv.querySelectorAll('.katex annotation')].map(el => el.textContent.trim());
  check(JSON.stringify(renderedExpressions) === JSON.stringify(expectedExpressions), 'Math source changed during Markdown rendering: ' + JSON.stringify(renderedExpressions));
  check(!resultsDiv.querySelector('.katex-error'), 'Math rendering error');
  check(window.Chart.version === '4.6.1', 'Expected pinned Chart.js engine');
  check(window.katex.version === '0.19.1', 'Expected pinned KaTeX engine');
  check(window.L.version === '1.9.4', 'Expected stable Leaflet engine');
  ['boxplot', 'violin', 'treemap', 'sankey', 'matrix', 'graph', 'choropleth', 'bubbleMap'].forEach(type => {
    check(window.Chart.registry.getController(type), 'Missing plugin controller: ' + type);
  });
  check(!resultsDiv.querySelector('pre code'), 'An example was left as unrendered source');
  await waitFor(() => resultsDiv.querySelectorAll('.leaflet-tile-loaded').length > 0, 'No visible map tiles loaded');
  return (dark ? 'Dark' : 'Light') + ': Chart.js 4.6.1 (7 charts and all plugin controllers), KaTeX 0.19.1 (5 expressions), Leaflet 1.9.4 (1 map and loaded tiles), 3 diagrams.';
}
document.getElementById('light').onclick = () => showTheme(false).catch(error => { report.textContent = error.stack; });
document.getElementById('dark').onclick = () => showTheme(true).catch(error => { report.textContent = error.stack; });
(async () => {
  await waitFor(() => window.ChartJSLoaded && window.mermaid && window.L, 'Browser libraries unavailable');
  await ensureMathRenderingSupport();
  const results = [await showTheme(false), await showTheme(true)];
  report.textContent = 'PASS\\n' + results.join('\\n');
  document.body.dataset.testResult = 'passed';
})().catch(error => { report.textContent = 'FAIL: ' + error.message + '\\n' + error.stack; document.body.dataset.testResult = 'failed'; });
</script></body></html>`)
  print('Browser fixture: ' + joinPath(output, 'index.html'))
}
