# Native MCP Skills and virtual retrieval

## Choosing a publication mode

Start with the retrieval guide. Most libraries need only this one package. The
existing search index, ranking, graph and composition APIs remain authoritative.
A client can still consult a virtual skill without supporting the extension.
No changes to local skill configuration, wiki schema or indexing commands are required.

```mermaid
flowchart TD
  C[MCP client] --> T[Existing virtual tools]
  T -->|standard| V[Mini-A skill facade]
  T -->|safe| R[Budget and one-shot grants]
  R --> V
  V --> W[Wiki manager and selected mounts]
  W --> I[Existing indexes and graph]
  C -->|modern| S[OpenAF Skills and resources]
  S --> G[One trusted retrieval guide]
  S -->|standard only| P[Explicit publication list]
  P -->|selected packages| W
  P --> D[Domain guide template]
  D --> A[Operator terms or pinned approval]
  W --> E[Selected evidence and ontology]
  E --> H[WikiOps review in CLI, WikiMan or Studio]
  H -->|confirmed revision| A
```

OpenAF owns protocol negotiation, pagination, URIs, validation, manifests and
resource delivery. Mini-A supplies the packages. The current [Skills extension](https://skills.extensions.modelcontextprotocol.io/)
defines discovery and lookup. See the [Agent Skills format](https://agentskills.io/specification)
for the Markdown frontmatter.

| Server or request | Tools | Native results |
| --- | --- | --- |
| Legacy, missing OpenAF catalog or missing oJob-common provider | Existing 7 standard or 4 safe | None |
| Supported modern STDIO or HTTP | Same tools and prefixes | Standard retrieval guide by default |
| Safe descriptor, including profile off | search, open, read, related | Trusted safe guide only, adapted for off |
| Filtered or scoped deployment | Existing effective tools | Built-in guide only when publication guard applies |
| Standard with explicit selections | 7 | Guide plus validated packages and domain guides |
| Any server with `skillsmcpskills=false` | Existing tools | None |

Use `modern=true` or `OJOB_MCP_MODERN=true`. The server checks for the t8
catalog, withSkills, frontmatter parser and the oJob-common Prepare MCP Skills job.
For a client supporting the extension, check server/discover for
`io.modelcontextprotocol/skills`, call skills/list and pass the **returned**
URI to skills/get. Read the required resource with resources/read. Verify the
UTF-8 byte count and SHA-256 against its manifest before using text. Discard
stale responses and rediscover after server refresh. Do not execute package code.
The RPC example in [wikiMcpSkills.py](../tests/wikiMcpSkills.py) shows transport
headers, capability metadata and a complete manifest check.

| Setting | Default | Scope |
| --- | --- | --- |
| `skillsmcpskills` | true when supported and modern | Master switch on both descriptors |
| `skillsmcpguide` | bundled mini-a-virtual-skills | One trusted visible primary Markdown file with valid name, description and body. Invalid overrides fall back to the bundle |
| `skillsmcppublish` | absent | JSON array of canonical wiki refs. No glob, recursion or automatic selection |
| `skillsmcpmaxpublished` | 50 | Integer 0–50. Reject the entire selection if over the configured limit, including duplicates |
| `skillsmcpdomains` | false | Enable an explicit domain list |
| `skillsmcpdomainlist` | absent | JSON array of at most 32 approved selectors |
| `skillsmcpdirect` | false | Diagnostic only on t8. See the resolver proposal below |

### From tools to a small native catalog

Run commands from the checkout. Use separate working directories for simultaneous
servers because oJob keeps a PID file. Add `onport=8890 host=127.0.0.1` for
loopback HTTP. Configure the normal MCP authentication before sharing a listener.

```sh
ojob mcps/mcp-skills.yaml modern=true wikiroot=./team-skills
ojob mcps/mcp-skills-safe.yaml modern=true wikiroot=./team-skills
ojob mcps/mcp-skills.yaml modern=true wikiroot=./team-skills \
  wikimounts='[{"name":"ops","backend":"fs","root":"./operations"}]' \
  skillsmcppublish='["wiki:review-change.md","wiki:@ops/check/skill.md"]' \
  skillsmcpmaxpublished=5 skillsmcpdomains=true \
  skillsmcpdomainlist='[{"wiki":"primary","domain":"Review","terms":["change"]},{"wiki":"ops","ontology":"Devices","terms":["sensor"]}]'
```

Each selection must resolve to a single accessible skill with valid metadata,
description and body. A normalized slug and 16 hex digits derived from the exact
ref distinguish duplicate names. Exact repeats collapse. Invalid entries and
collisions are skipped with diagnostics. The generated SKILL.md preserves the
body, canonical ref, source digest, version, risk, tags, compatibility and
requirements as descriptive metadata. No hooks or tool privileges are copied.
The importer’s mapped, tagged Markdown files under `references/` are eligible
within the same package. Other attachments, missing resources, disabled model
invocation, packages over 1 MiB or more than 32 attachments are skipped.
There is no exported copy to synchronize. Resource reads revalidate the selected
source, active V2 revision when present, mount and package digests.

The domain field or ontology label names the selector. Otherwise its mount
label is used. To use a configured wiki guide, supply
`{"wiki":"ops","guide":true}` and configure `wikiguide` on that mount.
Only the `skill_terms` array is used. A domain template contains the selector
and up to 12 terms. The host supplies the procedure. Only list wikis and terms
that every client on this server may see. Manual selections and the override
are trusted operator configuration. Restart after changing them or their sources.

### Reviewing a generated domain guide

Use **Skills → Domain guides** in a writable Wiki Manager, or as a Studio
administrator. Select one to eight local skill paths. Review the sources, proposed
terms and history. Saving a draft, approving or rejecting supersedes the last
version. To regenerate, preview the same ID again. Previously edited terms
remain editable alongside the new suggestion. Handwritten pages stay intact.

The same workflow is available through the existing wiki operations runner.
Use the same root, mounts and evidence switches throughout review and publication.

```sh
ojob utils/wikiOps.yaml wikiroot=./team-skills wikiaccess=rw \
  operation=skills.guidePreview params='{"id":"review","paths":["review-change.md"]}'
# Substitute the preview snapshot after inspecting the evidence.
ojob utils/wikiOps.yaml wikiroot=./team-skills wikiaccess=rw confirm=true \
  operation=skills.guideReview \
  params='{"id":"review","paths":["review-change.md"],"snapshot":"PREVIEW_DIGEST","terms":["change","review"],"author":"Reviewer","status":"approved"}'
ojob utils/wikiOps.yaml wikiroot=./team-skills operation=skills.guides
# Pin the resulting approval revision separately.
ojob mcps/mcp-skills.yaml wikiroot=./team-skills modern=true skillsmcpdomains=true \
  skillsmcpdomainlist='[{"wiki":"primary","review":"review","revision":"APPROVAL_DIGEST"}]'
```

- Use `draft`, `approved` or `rejected`. A changed snapshot requires a new
  preview. A newer decision invalidates the old pin. The author is a reviewer
  label. Studio enforces its admin role and CLI writes require confirmation.
- Optionally include `"ontology":true` with `wikiontology=true` after reconciliation.
  The authorized consolidated ontology includes eligible Discovery evidence.
  Review considers up to four non-candidate class labels from the first 32 rows,
  preferring matching pages and vocabulary. The management view can build the
  consolidated model. Serving does not invoke that operation.
- Add `"graph":true` with `usewikigraph=true` for an existing local graph.
  Review considers up to three matching communities and three one-hop leads
  from attached wikis. Confirm any cross-wiki vocabulary before publication.
  Generated search terms are short identifiers. Page text, free-form suggestions
  and evidence paths stay out of the generated instructions.
- Review requires a filesystem wiki. Its atomic, writer-locked decision history
  lives in `.mini-a-wiki-state/skill-guides.json` with a 1 MiB limit. Protect and
  back up this file alongside ontology state. A full history refuses new writes.
  Review is per ID. There is no background sweep or automatic approval.
- Source revisions, backend identities, serving generation, graph and ontology
  file markers detect stale decisions. Markers use modification time and size.
  Changes in external Discovery data need reconciliation and a new preview.
  Refresh the guide after changing sources or mount policy. A hidden or stale
  approval cannot supply resource bytes.

### Deployment boundaries

Catalog entries on t8 are server-wide startup snapshots. A stale package can
remain visible to skills/list and skills/get until restart even when its resource
read fails. Restart to withdraw metadata, refresh manifests or replace approvals.
Keep cache TTL at zero. Treat publication as granting all authorized clients the
full selected package including its provenance. Use separate processes and
credentials for different audiences. Mini-A suppresses custom sources under
oJob tool filters, OAuth issuer/resource or tool/resource scopes, an explicit
OAuth map or an external auth API. The provider lacks caller-specific policy
context. Never rely on native catalogs to enforce different permissions per client.

The safe descriptor ignores overrides, selections, domains and direct lookup.
Its only native manifest is the built-in guide. Use the existing restricted
tools for excerpts. Search grants expire and are consumed by open, read or
related. Open rotates the grant and a truncated read may supply another.
Related charges the search and disclosure budgets before issuing grants.
The existing grant ledger is shared within a server and grants are bearer values.
Separate tenants need isolated ledgers. Profile off disables the tool restrictions
and is intended for trusted clients only. It still cannot publish virtual packages.

See [measurements and regression commands](NATIVE-SKILLS-BENCHMARK.md).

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
