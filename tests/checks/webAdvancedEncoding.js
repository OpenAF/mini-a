const source = readFixture(joinPath(repoRoot, 'public/advanced.js'))
const requests = []
const context = isolated.create({
  bridge: { uuid: () => 'encoding-fixture', url: route => '/' + route },
  enabled: false,
  fetch: async (url, options) => {
    requests.push({ url, ...options })
    // Match NanoHTTPD's charset selection for raw POST bodies.
    const charset = /charset=([^;]+)/i.exec(options.headers['Content-Type'])
    const bytes = af.fromString2Bytes(options.body, 'UTF-8')
    const body = charset ? String(new java.lang.String(bytes, charset[1])) : Array.from(bytes, byte => byte >= 0 ? String.fromCharCode(byte) : '\ufffd').join('')
    return { ok: true, json: async () => JSON.parse(body) }
  }
})
isolated.run(source.slice(source.indexOf('  async function api(data) {'), source.indexOf('  function showError(')), context)

// Accept the Unicode payload through the same options used by the browser.
async function checkEncoding() {
  const prompt = 'Mostra-me um gráfico da evolução da temperatura — Braga 🌧️ 中文'
  const result = await context.api({ action: 'command', command: prompt })
  assert.equal(result.command, prompt, 'prompt must survive UTF-8 request decoding')
  const settings = await context.api({ action: 'settings', values: { goal: prompt } })
  assert.equal(settings.values.goal, prompt, 'settings must preserve Unicode too')
  for (const request of requests) {
    assert.equal(request.url, '/advanced')
    assert.match(request.headers['Content-Type'], /application\/json; charset=utf-8/i)
  }
  print('Advanced request encoding: Unicode prompts and settings passed.')
}

checkEncoding()
