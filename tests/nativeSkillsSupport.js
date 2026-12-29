// Capability checks must not require the job or catalog on legacy installations.
load("js/wiki/mini-a-mcp-wiki.js")
ow.loadServer()
ow.loadOJob()
var mcp = ow.server.mcp
var original = mcp.createSkillCatalog
var job = ow.oJob.getJob
try {
  ow.oJob.getJob = function() { return {} }
  if (__miniAMcpSkillSupport({ modern: false }, true)) throw new Error("Legacy publication")
  if (__miniAMcpSkillSupport({ modern: true }, false)) throw new Error("Disabled publication")
  if (!__miniAMcpSkillSupport({ modern: true }, true)) throw new Error("Missing support")
  mcp.createSkillCatalog = __
  if (__miniAMcpSkillSupport({ modern: true }, true)) throw new Error("Missing catalog")
  mcp.createSkillCatalog = original
  ow.oJob.getJob = function() { return __ }
  if (__miniAMcpSkillSupport({ modern: true }, true)) throw new Error("Missing oJob provider")
  print("PASS capability detection")
} finally {
  mcp.createSkillCatalog = original
  ow.oJob.getJob = job
}
