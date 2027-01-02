// Author: Nuno Aguiar
// License: Apache 2.0
// Description: Tracks which listed items a Discovery run has read, without knowing what the tool or its items are.

var MiniADiscoveryListing = (function() {
  var maxItems = 2048
  var maxLists = 4
  var maxRows = 4096

  // Find the first list of records or names in a reply. Anything else is not a list.
  function rowsOf(value, name, depth) {
    if (isArray(value)) {
      if (value.every(isMap)) return value
      if (value.every(isString)) return value.map(v => ({ [name || "item"]: v }))
      return
    }
    if (!isMap(value) || depth > 3) return
    var found
    Object.keys(value).some(function(k) {
      found = rowsOf(value[k], k, depth + 1)
      return isDef(found)
    })
    return found
  }

  // Keep only the fields and short text values of a reply. The caller still owns the evidence.
  function parse(blocks) {
    var rows
    blocks.some(function(block) {
      var value = block.json
      if (isString(block.text)) {
        try {
          value = JSON.parse(block.text)
        } catch (plainText) {
          return false
        }
      }
      rows = rowsOf(value, __, 0)
      return isDef(rows)
    })
    if (isUnDef(rows)) return
    rows = rows.slice(0, maxRows)
    var columns = new Map()
    rows.forEach(function(row) {
      Object.keys(row).forEach(function(field) {
        if (!columns.has(field)) columns.set(field, [])
        if (isString(row[field])) columns.get(field).push(row[field])
      })
    })
    return { count: rows.length, columns: Array.from(columns).map(c => ({ field: c[0], values: c[1], distinct: new Set(c[1]).size })) }
  }

  // Names every record in a reply once.
  function unique(reply, column) {
    return column.values.length === reply.count && column.distinct === reply.count
  }

  // Compare the words of a field with the goal. Words that only say "this is an identifier" prove nothing.
  function terms(text) {
    return (MiniADiscoveryFocus.words(text).match(/[a-z0-9]{3,48}/g) || [])
      .map(t => t.length > 3 ? t.replace(/ies$/, "y").replace(/(x|z|ch|sh|ss)es$/, "$1").replace(/([^s])s$/, "$1") : t)
      .filter(t => !["name", "key", "title", "label", "value"].includes(t))
  }

  // Look for a whole name inside generated arguments, ignoring case.
  function mentions(text, name) {
    var at = text.indexOf(name)
    while (at >= 0) {
      if (!/[a-z0-9_]/.test(text.charAt(at - 1)) && !/[a-z0-9_]/.test(text.charAt(at + name.length))) return true
      at = text.indexOf(name, at + 1)
    }
    return false
  }

  // Tell a repeated or paged listing from a read about its items. A listing names each item once and every other
  // field is known, or repeats the same few values, like a type. Anything else says something about the item.
  function relists(list, reply) {
    var column = reply.columns.find(c => c.field === list.field)
    if (!column || !unique(reply, column)) return false
    return reply.columns.every(function(c) {
      if (list.fields.includes(c.field)) return true
      return reply.count > 1 && c.values.length > 0 && c.distinct * 2 < reply.count
    })
  }

  // Store new names as unread. Skip names that Discovery must never repeat.
  function add(list, values) {
    var known = new Set(list.names)
    values.forEach(function(name) {
      if (known.has(name)) return
      if (!name.trim().length || name.length > 128 || /[\x00-\x1f]/.test(name) || MiniADiscoveryPolicy.forbidden(name)) return
      if (list.names.length >= maxItems) {
        list.limited = true
        return
      }
      known.add(name)
      list.names.push(name)
      list.read.push(false)
    })
  }

  // Update the lists after one successful read: first what it read, then what it listed.
  function note(state, call, reply) {
    var x = state.exploration
    var lists = x.lists || []
    var text = JSON.stringify(call.args || {}).toLowerCase()
    var detail = false
    var paged = false
    lists.filter(l => l.source === call.source).forEach(function(list) {
      if (reply && relists(list, reply)) {
        paged = true
        add(list, reply.columns.find(c => c.field === list.field).values)
        return
      }
      var shown = new Set()
      if (reply) reply.columns.forEach(c => c.values.forEach(v => shown.add(v)))
      list.names.forEach(function(name, i) {
        var named = mentions(text, name.toLowerCase())
        if (named) detail = true
        if (named || shown.has(name)) list.read[i] = true
      })
    })
    if (!reply || paged || lists.length >= maxLists) return

    // The model can say which field names the items. Otherwise the goal must ask for that kind of item.
    var wanted = new Set(terms(state.goal || ""))
    if (state.focus) state.focus.entities.forEach(name => terms(isString(name) ? name : name.name).forEach(t => wanted.add(t)))
    var column = reply.columns.find(c => c.field === call.list && c.values.length > 0) ||
      !detail && reply.count > 1 && reply.columns.find(c => unique(reply, c) && terms(c.field).some(t => wanted.has(t)))
    if (!column || lists.some(l => l.source === call.source && l.field === column.field)) return
    var list = { source: call.source, tool: call.name, field: column.field, fields: reply.columns.map(c => c.field), names: [], read: [] }
    add(list, column.values)
    if (list.names.length) x.lists = lists.concat(list)
  }

  // Return the first list with unread items, with the next names to read.
  function pending(x, sources) {
    var list = (x.lists || []).find(l => (!sources || sources.includes(l.source)) && l.read.includes(false))
    if (!list) return
    return { source: list.source, field: list.field, total: list.names.length, read: list.read.filter(Boolean).length,
      next: list.names.filter((name, i) => !list.read[i]) }
  }

  // Report counts and a few unread names per list.
  function report(x) {
    if (!x || !x.lists) return
    return x.lists.map(l => ({ source: l.source, tool: l.tool, field: l.field, total: l.names.length, read: l.read.filter(Boolean).length,
      limited: l.limited, unread: l.names.filter((name, i) => !l.read[i]).slice(0, 5) }))
  }

  return { parse: parse, note: note, pending: pending, report: report }
})()
