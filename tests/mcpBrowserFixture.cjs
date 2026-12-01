// Drive an isolated Chrome profile over its private DevTools pipe. No browser package required.
const {spawn} = require('node:child_process')
const {join} = require('node:path')

// Launch a disposable browser and operate it through its private pipe.
module.exports = function browserFixture(temp, name) {
  const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const child = spawn(chrome, ['--headless=new', '--disable-background-networking', '--disable-backgrounding-occluded-windows', '--no-first-run',
    '--disable-default-apps', '--no-default-browser-check', '--remote-debugging-pipe',
    '--user-data-dir=' + join(temp, name), 'about:blank'], {stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']})
  let seq = 0, buffer = '', sessionId
  const pending = new Map()
  child.stdio[4].setEncoding('utf8')
  child.stdio[4].on('data', chunk => {
    buffer += chunk
    let end
    while ((end = buffer.indexOf('\0')) >= 0) {
      const msg = JSON.parse(buffer.slice(0, end))
      buffer = buffer.slice(end + 1)
      if (pending.has(msg.id)) {
        const {resolve, reject} = pending.get(msg.id)
        pending.delete(msg.id)
        if (msg.error) reject(Error(msg.error.message))
        else resolve(msg.result)
      }
    }
  })
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, {resolve, reject})
    child.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0')
  })
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  async function evaluate(expression) {
    const result = await cdp('Runtime.evaluate', {expression, returnByValue: true})
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  async function wait(expression) {
    for (let i = 0; i < 240; i++) {
      if (await evaluate(expression)) return
      await delay(200)
    }
    throw Error('Timed out waiting for ' + expression + '\n' + (await evaluate('document.body.innerText')).slice(-1200))
  }
  async function click(title) {
    const target = 'btn(' + JSON.stringify(title) + ')'
    await wait(target + ' && !' + target + '.disabled')
    await evaluate(target + '.click()')
  }
  async function select(label, text) {
    const target = 'input(' + JSON.stringify(label) + ')'
    const option = '[...' + target + '.options].find(o => o.textContent.startsWith(' + JSON.stringify(text) + '))'
    await wait(target + ' && ' + option)
    await evaluate('set(' + target + ',' + option + '.value)')
  }
  async function viewport(theme, width) {
    const {targetId} = await cdp('Target.createTarget', {url:'about:blank'})
    await cdp('Target.activateTarget', {targetId})
    sessionId = (await cdp('Target.attachToTarget', {targetId, flatten:true})).sessionId
    await cdp('Emulation.setFocusEmulationEnabled', {enabled:true})
    await cdp('Emulation.setDeviceMetricsOverride', {width:+width, height:900, deviceScaleFactor:1, mobile:false})
    await cdp('Emulation.setEmulatedMedia', {features:[{name:'prefers-color-scheme', value:theme}]})
  }
  return { cdp, evaluate, wait, click, select, viewport, close: () => child.kill() }
}
