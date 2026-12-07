// Report source failures with a stable code and an HTTP status for Studio.
var MiniAIngestAdapter = typeof MiniAIngestAdapter === "undefined" ? {} : MiniAIngestAdapter
Object.assign(MiniAIngestAdapter, {
  fail: function(status, code, message) {
    var error = new Error(message)
    error.status = status
    error.code = code
    throw error
  },
  assert: function(value, status, code, message) {
    if (!value) this.fail(status, code, message)
  },
  bytes: function(text) {
    return new java.lang.String(String(text)).getBytes(java.nio.charset.StandardCharsets.UTF_8)
  }
})
