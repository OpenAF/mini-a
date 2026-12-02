// Launch a disposable Chrome profile with a private DevTools pipe.
function openChrome(temp, name) {
  assert(typeof temp === "string" && temp.length > 0, "A temporary Chrome profile directory is required")
  var chrome = getEnv("CHROME_BIN") || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  // Map Java's process stdin and stdout to Chrome's DevTools descriptors.
  var commands = [
    "/bin/sh", "-c", 'exec "$@" 3<&0 4>&1 </dev/null >/dev/null', "chrome-devtools", chrome,
    "--headless=new", "--disable-background-networking", "--disable-backgrounding-occluded-windows",
    "--no-first-run", "--disable-default-apps", "--no-default-browser-check",
    "--remote-debugging-pipe", "--user-data-dir=" + joinPath(temp, name), "about:blank"
  ]
  var builder = new java.lang.ProcessBuilder(javaStrings(commands))
  builder.redirectError(new java.io.File(temp, name + ".log"))
  var child = builder.start()
  var input = new java.io.BufferedInputStream(child.getInputStream())
  var output = child.getOutputStream()
  var frame = new java.io.ByteArrayOutputStream()
  var sequence = 0
  var sessionId

  // Read NUL-delimited JSON without blocking past the command deadline.
  function cdp(method, params) {
    var id = ++sequence
    output.write(af.fromString2Bytes(JSON.stringify({ id: id, method: method, params: params || {}, sessionId: sessionId }) + "\0", "UTF-8"))
    output.flush()

    var deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      if (input.available() === 0) {
        assert(child.isAlive(), "Chrome exited during " + method + ". See " + joinPath(temp, name + ".log"))
        sleep(5, true)
        continue
      }
      while (input.available() > 0) {
        var byte = input.read()
        if (byte !== 0) {
          frame.write(byte)
          continue
        }

        var message = JSON.parse(String(frame.toString("UTF-8")))
        frame.reset()
        if (message.id !== id) continue
        if (message.error) throw new Error(message.error.message)
        return message.result
      }
    }
    throw new Error("Timed out waiting for Chrome DevTools: " + method)
  }

  function evaluate(expression) {
    var result = cdp("Runtime.evaluate", { expression: expression, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }

  function wait(expression) {
    var deadline = Date.now() + 48000
    while (Date.now() < deadline) {
      if (evaluate(expression)) return
      sleep(200, true)
    }
    throw new Error("Timed out waiting for " + expression + "\n" + evaluate("document.body.innerText").slice(-1200))
  }

  function click(title) {
    var target = "btn(" + JSON.stringify(title) + ")"
    wait(target + " && !" + target + ".disabled")
    evaluate(target + ".click()")
  }

  function select(label, text) {
    var target = "input(" + JSON.stringify(label) + ")"
    var option = "[..." + target + ".options].find(o => o.textContent.startsWith(" + JSON.stringify(text) + "))"
    wait(target + " && " + option)
    evaluate("set(" + target + "," + option + ".value)")
  }

  function viewport(theme, width) {
    var targetId = cdp("Target.createTarget", { url: "about:blank" }).targetId
    cdp("Target.activateTarget", { targetId: targetId })
    sessionId = cdp("Target.attachToTarget", { targetId: targetId, flatten: true }).sessionId
    cdp("Emulation.setFocusEmulationEnabled", { enabled: true })
    cdp("Emulation.setDeviceMetricsOverride", { width: +width, height: 900, deviceScaleFactor: 1, mobile: false })
    cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] })
  }

  // Reap the browser even when an assertion fails.
  function close() {
    try {
      child.destroy()
      if (!child.waitFor(3, java.util.concurrent.TimeUnit.SECONDS)) {
        child.destroyForcibly()
        child.waitFor(3, java.util.concurrent.TimeUnit.SECONDS)
      }
    } finally {
      output.close()
      input.close()
    }
  }

  return { cdp: cdp, evaluate: evaluate, wait: wait, click: click, select: select, viewport: viewport, close: close }
}

// Decode CDP screenshot data directly into a PNG file.
function writeBrowserScreenshot(path, data) {
  java.nio.file.Files.write(java.nio.file.Paths.get(path), java.util.Base64.getDecoder().decode(data))
}
