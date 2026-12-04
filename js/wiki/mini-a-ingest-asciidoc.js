// Convert AsciiDoc with an include processor whose only reader is the caller.
function __miniAIngestAsciiDoc(path, text, read) {
  if (isUnDef(getOPackPath("Asciidoc")) || isUnDef(getOPackPath("mdconvert"))) throw new Error("Install the Asciidoc and mdconvert oPacks to ingest AsciiDoc")
  if (typeof asciidoctor === "undefined") loadLib("asciidoc.js")
  if (typeof mdconvert === "undefined") loadLib("mdconvert.js")
  var registry = asciidoctor.Extensions.create(), dependencies = Object.create(null), visits = 0, bytes = 0

  registry.includeProcessor(function() {
    this.handles(function() { return true })
    this.process(function(doc, reader, target, attrs) {
      var parent = reader.include_stack.length ? String(reader.path) : path
      var ancestors = reader.include_stack.map(function(frame) { return String(frame[3]) }).slice(1).concat(parent)
      var parts = parent.split("/")
      parts.pop()
      var fail = function(reason) { throw new Error("AsciiDoc include " + ancestors.concat(target).join(" -> ") + ": " + reason) }
      if (++visits > 128 || ancestors.length > 16) fail("include limit exceeded")
      if (!target || /^(?:\/|[a-z][a-z0-9+.-]*:)|[\\\x00-\x1f]/i.test(target)) fail("expected a relative path")
      target.split("/").forEach(function(part) {
        if (part === "..") {
          if (!parts.length) fail("path leaves the selected source")
          parts.pop()
        } else if (part && part !== ".") parts.push(part)
      })
      var relative = __miniAIngestRelative(parts.join("/"))
      if (relative === path || ancestors.indexOf(relative) >= 0) fail("circular dependency")
      var content
      try { content = read(relative) } catch(error) { fail(__miniAErrMsg(error)) }
      if (isUnDef(content)) {
        if (String(attrs.opts || "").split(",").indexOf("optional") >= 0 || Object.prototype.hasOwnProperty.call(attrs, "optional-option")) return
        fail("file is missing")
      }
      bytes += new java.lang.String(content).getBytes("UTF-8").length
      if (bytes > 8388608) fail("expanded content exceeds 8 MiB")
      dependencies[relative] = sha256(content)

      // Select tagged sections or line ranges before handing the input to Asciidoctor.
      if (attrs.lines) {
        var ranges = String(attrs.lines).split(/[;,]/).map(function(range) {
          var match = /^\s*(\d+)(?:\.\.(\d+|-1))?\s*$/.exec(range)
          if (!match) fail("invalid line range")
          return [Number(match[1]), !match[2] ? Number(match[1]) : match[2] === "-1" ? Infinity : Number(match[2])]
        })
        content = content.split(/\r?\n/).filter(function(line, index) {
          return ranges.some(function(range) { return index + 1 >= range[0] && index + 1 <= range[1] })
        }).join("\n")
      } else if (attrs.tag || attrs.tags) {
        var tags = String(attrs.tags || attrs.tag).split(/[;,]/), active = []
        content = content.split(/\r?\n/).filter(function(line) {
          var marker = /\b(tag|end)::([^\[\s]+)\[\]/.exec(line)
          if (marker) {
            if (marker[1] === "tag") active.push(marker[2])
            else active = active.filter(function(tag) { return tag !== marker[2] })
            return false
          }
          return !tags.some(function(tag) { return tag.charAt(0) === "!" && active.indexOf(tag.substring(1)) >= 0 }) &&
            (tags.every(function(tag) { return tag.charAt(0) === "!" }) || tags.some(function(tag) {
              return tag === "**" || (tag === "*" ? active.length : active.indexOf(tag) >= 0)
            }))
        }).join("\n")
      }
      reader.pushInclude(content, relative, relative, 1, attrs)
    })
  })

  var html = asciidoctor.convert(text, { safe: "secure", standalone: false, extension_registry: registry,
    attributes: { showtitle: true, relfilesuffix: path.replace(/^.*(\.[^.]+)$/, "$1"), maxIncludeDepth: 17 } })
  // Drop active content from passthrough blocks before conversion.
  var fragment = Packages.org.jsoup.Jsoup.parseBodyFragment(String(html))
  fragment.select("script,style,iframe,object,embed").remove()
  var md = mdconvert.html2md(String(fragment.body().html()))
  if (!isString(md) || !md.trim()) throw new Error("AsciiDoc produced no Markdown")
  return { markdown: md, dependencies: dependencies }
}
