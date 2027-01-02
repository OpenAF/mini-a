// Run migrated behavior checks with OpenAF. Use --list to print the suite names.
var invocation = af.fromJavaArray(__args).map(String)
var script = invocation[invocation.indexOf("-f") + 1]
var repoRoot = String(new java.io.File(script).getCanonicalFile().getParentFile().getParent())
var separator = invocation.indexOf("--")
var options = separator < 0 ? [] : invocation.slice(separator + 1)

try {
  load(repoRoot + "/tests/lib/checkRuntime.js")
  load(repoRoot + "/tests/lib/checkFixtures.js")
  var advancedFixture = isolated.evaluate(readFixture("tests/lib/advancedFixture.js") + "\nadvancedFixture")
  load(repoRoot + "/tests/lib/chromeFixture.js")
  var checksDir = repoRoot + "/tests/checks"
  var browserChecks = ["hitlBrowser", "decideBrowser", "mcpTesterBrowser", "wikiStudioMcpBrowser", "wikiFamiliesBrowser", "wikiOntologyUpgradeBrowser", "wikiOntologyManageBrowser"]
  var checks = io.listFiles(checksDir).files
    .filter(file => file.isFile && file.filename.endsWith(".js"))
    .map(file => file.filename.slice(0, -3))
    .sort()

  if (options[0] === "--list") {
    checks.forEach(name => print(name))
    exit(0)
  }

  var allChecks = options.length === 0 || options[0] === "--all"
  var testArgs = []
  var selected
  if (allChecks) {
    selected = checks.filter(name => browserChecks.indexOf(name) < 0)
  } else if (options[0] === "--match") {
    var prefix = options[1]
    selected = checks.filter(name => name.indexOf(prefix) === 0)
  } else {
    selected = [options[0]]
    testArgs = options.slice(1)
  }

  assert(selected.length > 0 && selected.every(name => checks.indexOf(name) >= 0),
    "Unknown test. Use: oaf -f tests/run.js -- --list")

  var failed = []
  selected.forEach(function(name) {
    var clock = checkClock()
    var bindings = {
      assert: assert, isolated: isolated, readFixture: readFixture, browserLibrary: browserLibrary,
      repoRoot: repoRoot, testArgs: testArgs, joinPath: joinPath, absolutePath: absolutePath,
      print: print, console: console, io: io, af: af, java: java,
      getEnv: getEnv, getOpenAFJar: getOpenAFJar, genUUID: genUUID, sha384: sha384, sleep: sleep,
      encodeBase64: encodeBase64, encodeBinaryBase64: encodeBinaryBase64,
      webcrypto: webcrypto, TextEncoder: TextEncoder, URLSearchParams: URLSearchParams,
      runShell: runShell, serveFixture: serveFixture, openChrome: openChrome, writeBrowserScreenshot: writeBrowserScreenshot,
      webSource: webSource, advancedFixture: advancedFixture,
      setTimeout: clock.timeout, setImmediate: clock.immediate, clearTimeout: clock.clear,
      runOpenAF: runOpenAF, Blob: checkBlob, URL: checkURL, AbortController: AbortController, Intl: checkIntl
    }

    try {
      var filename = name + ".js"
      clock.settle(isolated.run(io.readFileString(joinPath(checksDir, filename)), isolated.create(bindings), filename))
    } catch (error) {
      failed.push(name)
      printErr(name + ": " + ((error && error.stack) || String(error)))
      if (error && error.stack) printErr(String(error))
    }
  })

  print((selected.length - failed.length) + "/" + selected.length + " checks passed")
  if (failed.length > 0) {
    printErr("Failed: " + failed.join(", "))
    exit(1)
  }
} catch (error) {
  printErr((error && error.stack) || String(error))
  if (error && error.stack) printErr(String(error))
  exit(1)
}
