// Run production snippets in isolated Rhino globals with explicit fixture bindings.
var checkRhino = Packages.org.mozilla.javascript.Context.getCurrentContext()
var checkCompiler
var checkLibraries
var checkRealmId = 0
var checkBrowserRuntime
var checkBrowserRealms = new WeakSet()

// Lower browser syntax while keeping script globals and expression results visible.
function compileBrowserSource(source, name, runtime) {
  if (isUnDef(checkCompiler)) {
    var pack = getOPackPath("GoogleCompiler")
    if (!pack) throw new Error("Install the GoogleCompiler oPack to run tests that evaluate browser syntax")
    var candidate = new java.io.File(pack, "compiler11.jar")
    var zip = new java.util.zip.ZipFile(candidate)
    var jar
    try {
      var entry = zip.getEntry("com/google/javascript/jscomp/Compiler.class")
      var header = zip.getInputStream(entry).readNBytes(8)
      var requiredJava = ((header[6] & 255) * 256 + (header[7] & 255)) - 44
      jar = new java.io.File(pack, Number(java.lang.Runtime.version().feature()) >= requiredJava ? "compiler11.jar" : "compiler.jar")
    } finally {
      zip.close()
    }
    var compilerJar = new java.util.zip.ZipFile(String(jar))
    try {
      checkLibraries = [
        "es6/execute_async_generator", "es6/generator_engine", "es6/util/arrayfromiterable",
        "es6/util/iteratorclose", "es6/util/inherits", "es6/util/construct",
        "es6/util/restarguments", "es6/util/createtemplatetagfirstarg", "es6/object/assign"
      ].filter(name => compilerJar.getEntry("com/google/javascript/jscomp/js/" + name + ".js") !== null)
    } finally {
      compilerJar.close()
    }
    af.externalAddClasspath(new java.io.File(String(jar)).toURI().toURL())
    checkCompiler = Packages.com.google.javascript.jscomp
  }

  var compiler = new checkCompiler.Compiler()
  var options = new checkCompiler.CompilerOptions()
  var language = checkCompiler.CompilerOptions.LanguageMode
  checkCompiler.CompilationLevel.WHITESPACE_ONLY.setOptionsForCompilationLevel(options)
  options.setLanguageIn(language.ECMASCRIPT_NEXT)
  options.setLanguageOut(language.ECMASCRIPT5)
  options.setEmitUseStrict(false)
  options.setPrettyPrint(true)
  options.setOutputCharset(java.nio.charset.StandardCharsets.UTF_8)
  options.setRewritePolyfills(false)
  if (runtime) options.setForceLibraryInjection(javaStrings(checkLibraries))
  var externs = checkCompiler.SourceFile.fromCode("externs.js", "")
  var script = checkCompiler.SourceFile.fromCode(name, source)
  var result = compiler.compile(externs, script, options)
  if (!result.success) {
    var errors = af.fromJavaArray(result.errors.toArray()).map(String)
    throw new Error(errors.join("\n"))
  }
  return String(compiler.toSource())
}

// Keep failed native parses quiet when trying the browser syntax fallback.
var checkDefaultReporter = java.lang.Class.forName("org.mozilla.javascript.DefaultErrorReporter")
  .getDeclaredField("instance")
checkDefaultReporter.setAccessible(true)
var checkErrorReporter = checkDefaultReporter.get(null)
checkRhino.setInterpretedMode(true)

function compileNative(source, name) {
  var reporter = checkRhino.getErrorReporter()
  checkRhino.setErrorReporter(checkErrorReporter)
  var script
  try {
    script = checkRhino.compileString(source, name, 1, null)
  } catch (error) {
    // Browser-only language features need lowering before Rhino can parse them.
  }
  checkRhino.setErrorReporter(reporter)
  return script
}

// Use the browser compiler for syntax-only checks of snippets that Rhino cannot parse.
function checkSyntax(source) {
  var name = "fixture-" + (++checkRealmId) + ".js"
  if (isUnDef(compileNative(source, name))) compileBrowserSource(source, name)
}

// Bootstrap compiler helpers before evaluating code that references them.
function executeCheck(source, name, scope, browser) {
  var filename = name || "fixture-" + (++checkRealmId) + ".js"
  var script = browser ? undefined : compileNative(source, filename)
  if (isUnDef(script)) {
    if (!checkBrowserRealms.has(scope)) {
      if (isUnDef(checkBrowserRuntime)) checkBrowserRuntime = compileBrowserSource("", "compiler-runtime.js", true)
      checkRhino.evaluateString(scope, checkBrowserRuntime, "compiler-runtime.js", 1, null)
      checkBrowserRealms.add(scope)
    }
    script = checkRhino.compileString(compileBrowserSource(source, filename), filename, 1, null)
  }

  var result = script.exec(checkRhino, scope)
  if (typeof result === "object" && result !== null) {
    if (result instanceof java.lang.Number) return Number(result)
    if (result instanceof java.lang.CharSequence) return String(result)
    if (result instanceof java.lang.Boolean) return result.booleanValue()
  }
  return result
}

// Keep fixture globals accessible to both script code and assertions.
var isolated = (function() {
  var realms = new WeakMap()

  function create(bindings) {
    var scope = checkRhino.initSafeStandardObjects()
    Object.setPrototypeOf(scope, bindings)
    var promise = scope.Promise
    // Rhino versions that return a padded status string break browser rejection checks.
    promise.allSettled = function(values) {
      return promise.all(Array.from(values, value => promise.resolve(value).then(
        result => ({ status: "fulfilled", value: result }),
        error => ({ status: "rejected", reason: error })
      )))
    }
    realms.set(bindings, scope)
    return bindings
  }

  function run(source, bindings, name, browser) {
    var scope = realms.get(bindings)
    if (isUnDef(scope)) throw new Error("Create an isolated context before evaluating a fixture")

    Object.keys(bindings).forEach(function(key) {
      if (Object.prototype.hasOwnProperty.call(scope, key)) {
        scope[key] = bindings[key]
      } else {
        Object.defineProperty(scope, key, {
          configurable: true,
          enumerable: true,
          get: function() { return bindings[key] },
          set: function(value) { bindings[key] = value }
        })
      }
    })
    var result = executeCheck(source, name, scope, browser)
    Object.keys(scope).forEach(function(key) {
      if (key.indexOf("$jscomp") === 0 || Object.prototype.hasOwnProperty.call(bindings, key)) return
      Object.defineProperty(bindings, key, {
        configurable: true,
        enumerable: true,
        get: function() { return scope[key] },
        set: function(value) { scope[key] = value }
      })
    })
    return result
  }

  function evaluate(source, bindings) {
    return run(source, create(bindings || {}))
  }

  return {
    create: create,
    run: run,
    runBrowser: function(source, bindings) { return run(source, bindings, undefined, true) },
    evaluate: evaluate,
    compile: checkSyntax
  }
})()

// Keep strict comparisons and rejection checks available in every fixture.
function assert(condition, message) {
  if (!condition) throw new Error(message || "Expected a truthy value")
}

assert.equal = function(actual, expected, message) {
  assert(sameValue(actual, expected), (message ? message + "\n" : "") +
    "Expected " + stringify(expected) + ", received " + stringify(actual))
}

assert.notEqual = function(actual, expected, message) {
  assert(!sameValue(actual, expected), message || "Expected unequal values, received " + stringify(actual))
}

// Compare values across fixture realms without relying on prototype identity.
function sameValue(actual, expected) {
  return actual === expected ? actual !== 0 || 1 / actual === 1 / expected : Number.isNaN(actual) && Number.isNaN(expected)
}

function equivalent(actual, expected) {
  if (sameValue(actual, expected)) return true
  if (actual === null || expected === null || typeof actual !== "object" || typeof expected !== "object") return false
  if (Array.isArray(actual) !== Array.isArray(expected)) return false
  if (Array.isArray(actual) && actual.length !== expected.length) return false
  var keys = Object.keys(expected)
  return Object.keys(actual).length === keys.length && keys.every(key =>
    Object.prototype.hasOwnProperty.call(actual, key) && equivalent(actual[key], expected[key]))
}

assert.deepEqual = function(actual, expected, message) {
  assert(equivalent(actual, expected), (message ? message + "\n" : "") +
    "Expected " + stringify(expected) + ", received " + stringify(actual))
}

assert.ok = assert
assert.fail = function(message) { throw new Error(message || "Unexpected code path") }

// Keep diagnostics concise when inspecting long document output.
function checkValue(value) {
  var text = String(stringify(value))
  return text.length > 420 ? text.slice(0, 320) + " … " + text.slice(-100) : text
}

assert.match = function(value, pattern, message) {
  assert(typeof value === "string" && pattern.test(value), (message ? message + "\n" : "") +
    "Expected " + checkValue(value) + " to match " + pattern)
}

assert.doesNotMatch = function(value, pattern, message) {
  assert(typeof value === "string" && !pattern.test(value), (message ? message + "\n" : "") +
    "Expected " + checkValue(value) + " to exclude " + pattern)
}

function checkException(error, expected, message) {
  if (isUnDef(expected)) return
  var matches = typeof expected === "function" ? expected(error) : expected.test(error.message || String(error))
  assert(matches, (message ? message + "\n" : "") + "Unexpected error: " + error)
}

assert.throws = function(fn, expected, message) {
  try {
    fn()
  } catch (error) {
    checkException(error, expected, message)
    return
  }
  assert.fail(message || "Expected an exception")
}

assert.rejects = function(promise, expected, message) {
  return promise.then(function() {
    assert.fail(message || "Expected a rejected promise")
  }, function(error) {
    checkException(error, expected, message)
  })
}

// Drain Promise continuations and fixture timers on the evaluating thread.
function checkClock() {
  var sequence = 0
  var timers = new Map()

  function timeout(callback, delay) {
    var id = ++sequence
    var args = Array.prototype.slice.call(arguments, 2)
    timers.set(id, { at: Date.now() + (Number(delay) || 0), run: function() { callback.apply(null, args) } })
    return id
  }

  function settle(result) {
    var done = true
    var rejected = false
    var failure
    if (result && typeof result.then === "function") {
      done = false
      result.then(function() {
        done = true
      }, function(error) {
        failure = error
        rejected = done = true
      })
    }

    var deadline = Date.now() + 60000
    checkRhino.processMicrotasks()
    while (!done) {
      var next = undefined
      var nextId = undefined
      timers.forEach(function(timer, id) {
        if (isUnDef(next) || timer.at < next.at) {
          next = timer
          nextId = id
        }
      })
      var remaining = deadline - Date.now()
      assert(isDef(next) && remaining > 0, "Test promise did not settle")
      sleep(Math.min(remaining, Math.max(0, next.at - Date.now())), true)
      timers.delete(nextId)
      next.run()
      checkRhino.processMicrotasks()
    }
    if (rejected) throw failure
  }

  return {
    timeout: timeout,
    immediate: function(callback) { return timeout(callback, 0) },
    clear: function(id) { timers.delete(id) },
    settle: settle
  }
}
