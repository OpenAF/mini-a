"use strict"

// Build a schema-driven editor. An optional field has a separate presence control.
function mcpArguments(host, schema, options) {
  options = options || {}
  var draft = options.draft || {}
  var optional
  var textFields = Object.create(null)
  var readers = Object.create(null)
  var properties = schema.properties || {}

  // A free-form object, schema composition or an open map can require arbitrary JSON.
  function editor(parent, title, value, spec) {
    if (options.editor) return options.editor(parent, title, value, spec)
    var input = el("textarea", undefined, el("label", title, parent))
    input.value = value === undefined ? "" : JSON.stringify(value, null, 2)
    return input
  }
  if (!Object.keys(properties).length || schema.oneOf || schema.anyOf || schema.allOf || schema.$ref) {
    if (options.editor && !Object.keys(properties).length && schema.additionalProperties === false) return function() { return {} }
    var raw = editor(host, options.editor ? "Arguments" : "Arguments (JSON object)", options.draft || schema.default || {}, schema)
    return function() { return raw.read ? raw.read() : JSON.parse(raw.value) }
  }
  Object.keys(properties).forEach(function(key) {
    var spec = properties[key] || {}
    var required = (schema.required || []).includes(key)
    if (!required && options.optional && !optional) optional = options.optional(host)
    var group = el("div", undefined, !required && optional ? optional : host)
    var include = required ? null : check(group, "Include " + key)
    var present = Object.hasOwn(draft, key)
    var initial = present ? draft[key] : spec.default
    var title = key + (required ? " (required)" : " (optional)")
    var input, read
    if (Array.isArray(spec.enum) || spec.type === "boolean") {
      var values = spec.enum || [true, false]
      input = field(group, title, [])
      el("option", "Choose a value", input).value = ""
      values.forEach(function(value, i) {
        var option = el("option", options.preview && value !== null && typeof value === "object" ? "Choice " + (i + 1) : typeof value === "string" ? value : JSON.stringify(value), input)
        option.value = String(i)
        if (initial !== undefined && JSON.stringify(initial) === JSON.stringify(value)) input.value = option.value
      })
      if (options.preview && values.some(value => value !== null && typeof value === "object")) {
        values.forEach(function(value, i) {
          options.preview(group, "Choice " + (i + 1), value)
        })
      }
      read = function() {
        if (input.value === "") throw Error("Choose a value for " + key)
        return values[Number(input.value)]
      }
    } else if (spec.type === "number" || spec.type === "integer") {
      input = field(group, title)
      input.type = "number"
      input.step = spec.type === "integer" ? "1" : "any"
      if (spec.minimum !== undefined) input.min = spec.minimum
      if (spec.maximum !== undefined) input.max = spec.maximum
      if (initial !== undefined) input.value = initial
      read = function() {
        if (input.value === "" || !input.checkValidity()) throw Error("Enter a valid number for " + key)
        return Number(input.value)
      }
    } else if (spec.type === "string") {
      input = field(group, title, null, initial)
      textFields[key] = function(value) {
        if (include) {
          include.checked = true
          input.disabled = false
        }
        input.value = value
        if (!required && optional) optional.open = true
      }
      read = function() { return input.value }
    } else {
      input = editor(group, options.editor ? title : title + " · JSON", initial, spec)
      read = function() {
        if (input.read) return input.read()
        try { return JSON.parse(input.value) } catch (error) { throw Error("Enter valid JSON for " + key) }
      }
    }
    if (typeof spec.description === "string") el("p", spec.description, group).className = "muted"
    if (spec.default !== undefined) {
      if (options.preview) options.preview(group, "Default", spec.default)
      else el("small", "Default: " + JSON.stringify(spec.default), group)
    }
    if (include) {
      include.checked = present
      input.disabled = !present
      include.onchange = function() { input.disabled = !include.checked }
    }
    readers[key] = function() { return !include || include.checked ? read() : undefined }
  })
  var extra
  if (schema.additionalProperties !== false) {
    var extras = Object.fromEntries(Object.entries(draft).filter(pair => !Object.hasOwn(properties, pair[0])))
    extra = editor(advancedOptions(host), options.editor ? "Additional arguments" : "Additional arguments (JSON object)", extras, { type: "object" })
  }
  function readArguments() {
    var result = Object.create(null)
    if (extra) {
      var added = extra.read ? extra.read() : JSON.parse(extra.value)
      if (!added || Array.isArray(added) || typeof added !== "object") throw Error("Additional arguments must be a JSON object")
      Object.keys(added).forEach(function(key) {
        if (Object.hasOwn(readers, key)) throw Error("Use the named control for " + key)
        result[key] = added[key]
      })
    }
    Object.keys(readers).forEach(function(key) {
      var value = readers[key]()
      if (value !== undefined) result[key] = value
    })
    return result
  }
  readArguments.setText = function(key, text) {
    if (!textFields[key]) throw Error("Choose a free-text argument")
    textFields[key](text)
  }
  if (optional && options.draft && Object.keys(draft).some(key => !(schema.required || []).includes(key))) optional.open = true
  return readArguments
}
