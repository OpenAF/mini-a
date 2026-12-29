// Run from the checkout with oaf -f tests/citations.js. No model or wiki required.
load("js/core/mini-a-citations.js")

// Stop at the first incorrect mapping.
function expect(value, message) {
  if (!value) throw new Error(message)
}

// Prose, code, Markdown links, unresolved numbers and sparse numbering.
var registry = new MiniACitations()
expect(!registry.resolve("array[1]"), "No sources on ordinary goals")
registry.attempted = true
expect(registry.resolve("Missing [2][3]").unresolvedCitations.join() === "2,3", "Empty retrieval flags uncheckable references")
expect(!registry.resolve("No evidence."), "No unnecessary empty list")
var data = { answer: "A [1] B [2]", citations: [
  { page: "a.md", line: 12, endLine: 14, excerpt: "alpha" },
  { page: "@docs/b.md", passage: { revision: "abc" }, excerpt: "beta" }
] }
registry.packet(data, true)
var report = registry.resolve("See [2][3] and [2, 4]. array[1] " + "\x60[1]\x60 [1](url)\n~~~\n[1]\n~~~\n[1]: link")
expect(report.citations[1].cited && report.citations[1].revision === "abc", "Mounted passage")
expect(report.unresolvedCitations.join() === "3,4", "Unresolved markers")
expect(!MiniACitations.list(report).includes("a.md") && MiniACitations.list(report).includes("[2] @docs/b.md"), "Sparse list")
expect(MiniACitations.list(report, true).includes("[1] a.md:12-14 (uncited)"), "Full list")

// Tool results get goal-wide numbering. Reuse an unchanged cached response.
var result = { content: [{ type: "text", text: JSON.stringify(data) }] }
var first = registry.tool(result, "answer", {}, false)
var second = registry.tool(result, "answer", {}, false)
expect(JSON.parse(first.content[0].text).answer === "A [3] B [4]", "First MCP response")
expect(JSON.parse(second.content[0].text).answer === "A [5] B [6]", "Second MCP response")
expect(JSON.stringify(data) === result.content[0].text && !data.citations[0].number, "Cache unchanged")
expect(registry.tool({ results: [{ ref: "wiki:c.md" }] }, "wiki", { op: "search" }, true).results[0].number === 7, "Wiki search")
expect(registry.tool({ path: "c.md", body: "read" }, "wiki", { op: "read" }, true).number === 8, "Wiki read")
expect(registry.tool({ evidence: [{ page: "d.md" }] }, "wiki", { op: "retrieve" }, true).evidence[0].number === 9, "Wiki retrieve")
var packet = registry.packet({ ontologyLookup: { citations: [{ page: "e.md", quote: "literal" }] } }, true)
expect(packet.ontologyLookup.citations[0].number === 10 && registry.rows[9].excerpt === "literal", "Ontology")
var observation = "ab".repeat(32)
registry.add({ id: observation, runId: "run", source: "notes" }, true)
expect(registry.resolve({ value: "[" + observation + "]" }).citations[10].cited, "Discovery ID")

// Restricted handles must never lead to a path or a browser link.
registry.tool({ results: [{ reference: "opaque", path: "secret", url: "https://private" }] }, "search", {}, false)
registry.tool({ content: "restricted" }, "read", { path: "opaque" }, false)
expect(!registry.rows[11].page && !registry.rows[11].sourceUrl && registry.rows[12].excerpt === "restricted", "Opaque references")
registry.add({ page: "safe.md", sourceUrl: "javascript:alert(1)", excerpt: "x".repeat(17000) }, false)
expect(!registry.rows[13].sourceUrl && registry.rows[13].clipped, "Unsafe URL and clipping")

// Strict requires at least one resolved reference and rejects any unresolved marker.
var strict = new MiniACitations("strict")
strict.packet(data, true)
expect(strict.resolve({ nested: ["Here [1, 2]"] }).citations.every(row => row.cited), "Strict grouped markers")
for (var sample of ["none", "here [1][33]"]) {
  var failed = false
  try { strict.resolve(sample) } catch (error) { failed = error.citationFailure }
  expect(failed, "Strict must fail on " + sample)
}
expect(!new MiniACitations("off").resolve("See [1]"), "Off")
expect(MiniACitations.list(new MiniACitations("always").resolve("none")).includes("No sources"), "Always")

// A clipped result must not inherit the number of a different source.
var full = new MiniACitations()
for (var index = 0; index < 128; index++) full.add({ page: "page" + index }, true)
var limited = full.packet({ answer: "See [1]", citations: [{ page: "overflow", number: 1 }] }, true)
expect(!limited.citations[0].number && !limited.answer.includes("[1]") && full.truncated, "Limit prevents aliasing")
var remote = registry.tool({ structuredContent: data }, "knowledge", {}, false)
expect(remote.structuredContent.answer === "A [15] B [16]", "Structured MCP response")

// The standalone manager must preserve all numbers even past its usual three-row preview.
global.__mini_a_wikiman_lib_mode = true
load("js/session/mini-a-wikiman.js")
var output = []
var menu = new MiniAWikiMan({}, { print: value => output.push(value) })
menu.record({
  args: {},
  command: () => ({ command: "fixture" }),
  execute: () => ({ ok: true, status: "excerpts", answer: "See [4]", citations: [
    { page: "one.md" }, { page: "two.md" }, { page: "three.md" }, { page: "four.md", line: 42 }
  ] })
}, { operation: "wiki.answer", params: { question: "fixture" } }, {})
expect(output.join("\n").includes("[4] four.md:42"), "WikiMan displays the complete list")
print("PASS citation registry, modes and WikiMan")
