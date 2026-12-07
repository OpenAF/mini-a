// Resolve dependencies from this package before loading other modules.
if (typeof __miniAPath !== "function") loadLib(String(new java.io.File(String(__loadedfrom)).getCanonicalFile().getParentFile().getParent()) + "/mini-a-paths.js")

loadLib(__miniAPath("js/wiki/mini-a-ingest-outbound.js"))

// Keep the Studio transport entry point for source imports.
var WikiStudioOutbound = MiniAIngestOutbound
