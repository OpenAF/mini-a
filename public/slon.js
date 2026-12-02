// The visual data editor and tester use the same JSON-compatible SLON encoding.
// Quoting text preserves empty strings, apostrophes and numeric-looking values.
function miniAEncodeSlon(value) {
  function quote(text) {
    return JSON.stringify(text).replace(/'/g, "\\u0027")
  }
  if (Array.isArray(value)) return "[" + value.map(miniAEncodeSlon).join(" | ") + "]"
  if (value !== null && typeof value === "object") {
    return "(" + Object.keys(value).map(function(key) {
      return quote(key) + ": " + miniAEncodeSlon(value[key])
    }).join(", ") + ")"
  }
  return typeof value === "string" ? quote(value) : JSON.stringify(value)
}
