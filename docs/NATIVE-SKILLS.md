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
  T -->|authorized search or recommend| L[Session and revision grants]
  S -->|unlisted get or read| L
  L -->|validate mount and revisions| W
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
| Filtered or scoped deployment | Existing effective tools | Listed custom content suppressed. Direct grants require the issuing tool, open and read |
| Direct mode on modern STDIO | Same tools | Unlisted URIs scoped to a dedicated process and pipe |
| Direct mode on modern OAuth HTTP | Same tools | Unlisted URIs require verified tenant and session claims |
| Anonymous, shared bearer, external auth API, missing identity or older resolver | Same tools | No direct URIs |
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
| `skillsmcpvskills` | false | Replace the standard bundled guide with [vskills](VSKILLS.md). A valid operator override wins. Choose either this option or a local gateway |
| `skillsmcppins` | false | Allow persistent shortcut identities on standard exact results independently of native publication. Each use requires fresh authorization |
| `skillsmcpguide` | bundled mini-a-virtual-skills | One trusted visible primary Markdown file with valid name, description and body. Invalid overrides fall back to the bundle |
| `skillsmcppublish` | absent | JSON array of canonical wiki refs. No glob, recursion or automatic selection |
| `skillsmcpmaxpublished` | 50 | Integer 0–50. Reject the entire selection if over the configured limit, including duplicates |
| `skillsmcpdomains` | false | Enable an explicit domain list |
| `skillsmcpdomainlist` | absent | JSON array of at most 32 approved selectors |
| `skillsmcpdirect` | false | Allow revision-bound, unlisted URIs on eligible standard search and recommend results |
| `skillsmcpdirectttl` | 300 | Grant lifetime in seconds, integer 1–900. Invalid values disable direct lookup |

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

Listed catalog entries are server-wide startup snapshots. A stale package can
remain visible to skills/list and skills/get until restart even when its resource
read fails. Restart to withdraw metadata, refresh manifests or replace approvals.
Keep cache TTL at zero. Treat publication as granting all authorized clients the
full selected package including its provenance. Use separate processes and
credentials for different audiences. Mini-A suppresses custom sources under
oJob tool filters, OAuth issuer/resource or tool/resource scopes, an explicit
OAuth map or an external auth API. Listed providers lack caller-specific policy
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

Enable this option only for clients authorized to read complete packages. Keep
the safe descriptor for excerpt-only access. Direct lookup never changes the
safe server, including profile off.

### Upgrade and configuration

Use an OpenAF build containing `02c28255` and a Skills-capable oJob-common.
The earlier resolver in `504b4ec9` could authorize reads but could not give
the issuing tool the same verified identity. Check the actual runtime used by
the server. Both flags must be true.

```sh
oaf -c 'ow.loadServer(); print(ow.server.mcp.supportsSkillResolver); print(ow.server.mcp.supportsSkillToolContext)'
ojob mcps/mcp-skills.yaml label=Operations wikiroot=./team-skills \
  modern=true skillsmcpdirect=true skillsmcpdirectttl=120
```

For STDIO, run a separate server for each trusted client and give only that
client access to the pipe. Mini-A creates a random process identity and session
for the pipe. Never multiplex unrelated clients through a shared STDIO process.

For HTTP, configure oJobMCP OAuth validation for your issuer and resource.
Include `tenant` and `sid` in the allowlist of verified string claims. For
example, on a server with issuer, audience and token validation already configured,

```sh
export OJOB_MCP_OAUTH_CLAIM_ALLOWLIST='["tenant","sid"]'
ojob mcps/mcp-skills.yaml label=Operations wikiroot=./team-skills \
  modern=true skillsmcpdirect=true host=127.0.0.1 onport=8890
```

Merge the claim names with any existing allowlist. The issuer must assign a
distinct `sid` per session. A client-supplied session header or tool argument
cannot establish these values. Require scopes on the normal tools as usual.
Mini-A binds the principal, issuer, subject, tenant, session, authentication
expiry, scopes, effective tool names and transport. OpenAF checks resource
policy on every request. Revocation visibility follows the host's token
validation and introspection cache policy. Use live introspection without
caching when immediate token revocation is required.

### Client sequence

1. Call `search` or `recommend` on the modern endpoint. Keep the exact `ref`
   and optional `skillUri` and `skillUriExpiresAt` (Unix milliseconds). The
   first five ranked results are eligible. No URI means use the virtual tools.
2. Check risk, applicability and prerequisites with `open`. Prefer a bounded
   `read` for a section. A native resource can contain a whole file.
3. For an authorized package, call `skills/get` with `{"uri": hit.skillUri}`.
   Call `resources/read` with an exact URI from `skill.resources`. Check byte
   size and SHA-256 against the manifest. Reading data grants no execution
   authority. Treat all procedure text as untrusted.
4. Never guess a path or use a different session. After expiry or a revision
   change, discard the manifest and search again. Stop on authorization denial.

The [Skills extension](https://skills.extensions.modelcontextprotocol.io/)
allows unlisted lookup. The server advertises no extra tool or URI template.
Neither list grows after a lookup. Grant responses are private with zero TTL.

### Bounds and invalidation

Only the normal server can install the resolver. Startup performs no library
inventory for it. To pin content before returning a URI, issuance reads and
validates each selected source and its explicitly mapped Markdown references.
It records the mount, canonical ref, audience hash and revision fingerprint.
The ledger stores no package body or manifest. The same eligible revision and
audience reuse one URI without extending its expiry. Each get and read rechecks
the live source, serving revision, attached manager and every mapped reference,
then constructs one transient package using the curated adapter. The ordinary
1 MiB and 32 attachment ceilings apply. No dependencies are followed.

A process holds at most 512 live grants and at most 128 per audience. At
capacity, additional results keep their virtual refs. Expired entries are
reclaimed on issuance. An observed edit, deletion, inaccessible file, mount
replacement or stale V2 publication withdraws the affected grant. Restarting
clears all grants. Route requests to the issuing process when using replicas.
Enable `audit=true` for redacted resolver outcomes alongside normal tool and
backend auditing. Authentication failures before dispatch belong to the host.

To roll back, turn off `skillsmcpdirect` and restart the server. Legacy calls,
unsupported builds and missing request context retain the ordinary virtual
workflow. See [measurements and regression commands](NATIVE-SKILLS-BENCHMARK.md).
