# Native MCP Skills and virtual retrieval

## Direct lookup on OpenAF t8

The [current Skills extension](https://skills.extensions.modelcontextprotocol.io/) and
[SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension) allow lookup by
the URI of an unlisted SKILL.md. The server must implement both skills/list and
skills/get and expose resources/read. A resource read does not activate a skill.

At openaf t8 `9f1fa876`, `ow.server.mcp.createSkillCatalog` in
`js/owrap.server.js` collects provider entries once. Its get method only looks
in that map. A dynamic file provider still needs an enumerated root and fixed
frontmatter. The callback receives skill, path and optional storage ref. It
has no authenticated request context. Both oJobMCP transports use that catalog.

Consequently `skillsmcpdirect=true` logs a diagnostic on modern standard servers.
Search and recommend retain their virtual refs. No direct URI, template, dynamic
provider or extra capability is advertised. Clients continue with open and read.
The safe descriptor ignores this setting even with the off profile.

### Proposed upstream change

Extend `createSkillCatalog(sources, baseDir, options?)` with an optional
`resolveSkill(uri, requestContext)` callback on a miss. Pass an immutable,
host-authenticated context through oJobMCP and the HTTP and STDIO dispatchers
to get **and** read, including the authenticated subject, tenant, session and
effective tool/resource policy. Never derive it from request arguments. Leave
list pagination unchanged. A missing resolver retains today's behavior.

For each lookup, authorize before loading a source, require a canonical package
root, and accept a single ordinary provider entry and reader. Reuse OpenAF's
normal validation, frontmatter comparison, byte limits and SHA-256 verification.
Require the requested URI to belong to that manifest. Fail closed for changed
identity, missing or revoked authorization, malformed paths and revision drift.
Use private, zero-TTL responses and audit successful and rejected reads. Do not
store resolved packages in the enumerated map.

A future Mini-A adapter should issue revision-bound, opaque identifiers only for
authorized standard results, bind them to mount identity and principal, expire
them, and recheck all permissions on each method. Test cross-session replay,
updates between get and read, resource policy changes and list non-enumeration
before enabling this path. No resolver should be installed for restricted servers.
