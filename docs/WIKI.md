# Mini-A wiki guide

Mini-A's wiki is a Markdown knowledge base shared by agent sessions, the console, and the `mcp-wiki` servers. Enable it with `usewiki=true`; `/wiki context` is the quickest way to inspect its access mode and available retrieval features.

`wikiretrievalv2` defaults to `true`; build versioned passages with an explicit
writable Dream reindex. Set `wikiretrievalv2=false` to keep maintenance on V1.
Unpublished wikis keep legacy retrieval with a warning until V2 artifacts are published; existing incompatible V2 artifacts remain errors. See [retrieval v2](WIKI-RETRIEVAL-V2.md) for supported
local backends, migration, budget differences and [measured validation](https://github.com/openaf/mini-a/blob/main/development/docs/WIKI-RETRIEVAL-V2-VALIDATION.md).
Flag-off behavior retains the existing page engine with compatible contract repairs.

New to wikis? Start with the [quickstart](WIKI-QUICKSTART.md): create, hydrate, dream and query a wiki in a few commands.

For an isolated pilot with reviewed manuals or a read-only local gateway, see [Wiki Discovery](WIKI-DISCOVERY.md). The [ordinary task guide](WIKI-DISCOVERY.md#use-cited-guidance-in-ordinary-tasks) covers optional cited workflow advice and dispatch checks.

For optional cited answers, Wiki-wide ontology, incremental enrichment and
reviewed investigations, see [Wiki integration](WIKI-INTEGRATION.md).

## Choose how to use your wiki

| Entry point | Use it for | Access |
| --- | --- | --- |
| Mini-A console (`mini-a usewiki=true wikiroot=/path/to/wiki`) | Interactive reading, inspection, editing and maintenance | Read-only by default; add `wikiaccess=rw` for editing |
| Trusted MCP (`mcp-wiki.yaml`) | Agent retrieval, structure and mounted-wiki discovery | Read-only; use `mcp-wiki-edit.yaml` to edit pages or `mcp-wiki-ops.yaml` for maintenance |
| Editing MCP (`mcp-wiki-edit.yaml`) | Trusted clients that read and edit one wiki | Writes pages, with a revision check on every change. The client has to ask for approval |
| Restricted MCP (`mcp-wiki-safe.yaml`) | Clients that should receive only small evidence excerpts | Read-only, budgeted search/read with opaque references |

All MCP descriptors live under `mcps/`. The trusted and restricted servers serve
different access needs; neither requires exposing editing tools to readers.

### Connect and read

```sh
mini-a usewiki=true wikiroot=/path/to/wiki
```

In the console, run `/wiki context`, then `/wiki search <query>` and
`/wiki read <path>`. `/wiki context wiki=<mount>` inspects one mounted wiki;
`/wiki context path=@<mount>/` is equivalent. Context displays access, retrieval
mode, published analysis, fallback reason and a next action when maintenance is
needed. `/wiki list --meta` shows titles and descriptions; quote prefixes containing
spaces, for example `/wiki list "team guides/" --meta`.

A partial-search warning means the displayed results do not establish absence
elsewhere. Inspect the reported source coverage and stop reasons before concluding
that the wiki contains no answer. The [agent retrieval protocol](#agentic-retrieval)
adds bounded `open`, `navigate`, `grep` and evidence reads; those are tool operations,
not additional `/wiki` console subcommands.

### Create and edit

Start with `mini-a usewiki=true wikiaccess=rw wikiroot=/path/to/wiki`.
Use `/wiki init` to scaffold, `/wiki write <path> <content>` to edit, and
`/wiki lint` to inspect consistency. Check `/wiki backlinks <path>` before moving
or deleting a page. Mounts remain read-only; edits target the primary wiki.

To reorganize, use **Browse & organize** in `wikiman=true` or the Pages explorer in
Wiki Studio: create folders (a folder is a section with an `index.md`), mark several
pages and folders, then move or delete them in one previewed, snapshotted
transaction that rewrites links once (local filesystem wikis; one page uses the
ordinary page move). Programmatic API: `createFolder`, `previewSelection`,
`moveSelection`, `deleteSelection` on `MiniAWikiManager`.

### Investigate current pages in Wiki Manager

```sh
mini-a wikiman=true wikiroot=/data/wikis/main wikiaccess=rw \
  wikidiscoverydir=/data/operator/discovery
```

For model-guided discovery across the wiki and named MCP connections, see
[Autonomous exploration](WIKI-DISCOVERY.md#autonomous-exploration).

Use **Discovery → Manage profile**. Keep **Current wiki**, choose the whole
wiki or specify page or folder paths under **Sources**, and adjust **Execution**
if needed. Validate, review the comparison and confirm activation. Use
**Discovery preview**, then **Discovery start** with a new run ID and optional
focus. **Discovery query** with a blank question lists findings and citations.
Use the same run ID to resume, inspect gaps or refresh after reindexing.
Enter `/back` to cancel a prompt. See the [full workflow](WIKI-DISCOVERY.md#configure-discovery-interactively)
for optional model consent, approved connections, YAML and JSON, and rollback.

### Ingest and synchronize

Use [repeated ingestion](#safe-repeated-ingestion) for imported documents and source
synchronization, or [absorption](ABSORB.md) to review and apply a multi-source plan.
Keep imported-page ownership and prune rules separate from manual editing.

### Maintain and publish

| Intended result | Operation |
| --- | --- |
| Rebuild search artifacts / publish V2 locally | `/wiki reindex` in a writable session |
| Regenerate navigational `index.md` pages | `dreamwikimode=indexes` |
| Rebuild optional relationship graph | `/graph build` with `usewikigraph=true` |
| Inspect consistency without fixes | `/wiki lint` |
| Preview maintenance | `/dream plan` |
| Apply the maintenance pass | `/dream apply`; graph-enabled apply may use an LLM unless `wikigraphsemantic=false` |
| Preview / reclaim unused local artifacts | `/wiki compact` / `/wiki compact offline=true` after stopping other readers and writers |

Building search artifacts does not publish them to an HTTP server. Follow the
[HTTP publishing steps](#publishing-a-static-http-wiki) or [S3 bundle guidance](#s3-artifact-bundles)
for distribution. See [maintenance modes](#operational-and-maintenance-modes) for
batch commands and exactly what each operation changes.

### Troubleshoot

- `legacy` / `v2-build-required`: unpublished content is still readable; ask the
  publisher for a writable reindex to enable V2.
- An incompatible or corrupt published generation: inspect the retrieval error;
  validate or rebuild the publisher's artifacts. Readers do not silently downgrade.
- Writes refused: inspect access and backend in context; mounts, HTTP, archives and
  generated mount catalogs cannot be edited. Use an explicit writable primary root.
- Partial search: inspect source status and budget stop reasons; narrow the query or
  select a specific wiki through the trusted tool interface.
- Unexpected model activity: inspect graph semantic settings and Dream mode;
  reorganization is model-driven, while ordinary search reindexing is model-free.

## Serve a new wiki over MCP

Use a local copy of the starter to try search, page reads, and a navigation skill.
Run these commands from the Mini-A checkout with OpenAF and oJob-common installed.

```sh
MINIA_ROOT="$(pwd -P)"
TEAM_WIKI="$(mktemp -d)"
cp -R "$MINIA_ROOT/examples/wiki-mcp-starter/wiki/." "$TEAM_WIKI/"

ojob "$MINIA_ROOT/utils/wikiOps.yaml" operation=wiki.reindex \
  "wikiroot=$TEAM_WIKI" wikiaccess=rw confirm=true
ojob "$MINIA_ROOT/mcps/mcp-wiki.yaml" "wikiroot=$TEAM_WIKI" \
  'label=Team Handbook' wikiguide=team-handbook-guide/ modern=true \
  onport=8888 host=127.0.0.1
```

Connect a client to `http://127.0.0.1:8888/mcp`, or let it launch the
same descriptor over STDIO by omitting `onport` and `host`.
See the [client setup examples](../mcps/README.md#client-configuration-examples)
for Mini-A, VS Code, Claude, and Codex, or go directly to
[OpenCode V2 setup](../mcps/README.md#opencode-v2).

To start with an empty wiki, create a new directory and open it with
`mini-a usewiki=true wikiaccess=rw "wikiroot=$TEAM_WIKI"`. Run `/wiki init`
in the console. Add your own pages and copy the starter's
`team-handbook-guide/` into the wiki. Change the guide's name, description,
vocabulary, and links to match your wiki. Then run the reindex and serving
commands above. The MCP reader opens the wiki read-only.

- Set `wikiguide=team-handbook-guide/SKILL.md` to try the single-page form.
  It appears as `guidePath` on the corresponding `context` wiki entry.
  The generic skill can point clients to that page.
- Use a trailing slash for a skill folder. Its root `SKILL.md` needs YAML
  frontmatter with a lowercase, hyphenated `name` and a `description`. Link
  to optional nested Markdown files with relative links, for example
  `references/terminology.md`. Each published skill name must be unique on
  the server. Select a folder containing only files you intend to publish.
- Add `wikiguide` to a mount entry to give that wiki its own guide. For a
  mount-only endpoint serving the starter as `handbook`, run:

  ```sh
  ojob "$MINIA_ROOT/mcps/mcp-wiki.yaml" 'label=Team Wikis' modern=true \
    "wikimounts=[{name:'handbook',backend:'fs',root:'$TEAM_WIKI',wikiguide:'team-handbook-guide/'}]" \
    onport=8889 host=127.0.0.1
  ```

  The `handbook` entry in `context` reports
  `@handbook/team-handbook-guide/SKILL.md`.

A client that supports the MCP skills extension can list
`mini-a-wiki-retrieval` and `team-handbook-guide`, then open the guide's
`references/terminology.md`. A client using wiki tools can call `context`
and pass the returned `guidePath` to `read`. Ask **“Where do I check a delayed
dispatch?”** The guide supplies the search term *scheduler*. The answer
should cite `operations/scheduler.md`.

Skill publishing requires `modern=true` (or `OJOB_MCP_MODERN=true`) and
versions of OpenAF and oJob-common that implement Skills over MCP. Use
`wikimcpskills=false` to turn publishing off. If a guide appears in
`context` but is absent from a client's skills list, check the trailing
slash, the server startup messages, and the client's extension support.
Ordinary wiki reads follow the backend's refresh rules. Reindex after editing
a wiki served with Retrieval V2, and restart the MCP server after changing
the published guide or its references so it rebuilds the skill manifest.
For a static HTTP wiki, include the guide and references in the published
wiki index so the server can discover the folder's files.
The [restricted reader](../mcps/README.md#mcp-wiki-safe) publishes a generic
search and read skill without wiki-specific resources.

## Backends and access

| Backend | Configuration | Read/write | Notes |
| --- | --- | --- | --- |
| `fs` | `wikiroot=/path/to/wiki` | `ro` or `rw` | Default local Markdown directory. A `.zip` or `.okt` root is always read-only. |
| `s3` | `wikibucket`, `wikiprefix`, `wikiurl` | `ro` or `rw` | Native object listing supplies the page catalog. |
| `s3fs` | S3 settings plus `wikiroot` | `ro` or `rw` | Local filesystem cache backed by S3. |
| `es` | `wikiurl`, `wikiprefix` | `ro` or `rw` | Elasticsearch/OpenSearch; `wikiprefix` is the index name. |
| `http` | `wikiurl=https://docs.example/wiki` | always `ro` | Static HTTP(S) page server. `https` is an accepted backend alias. |

`wikiaccess=ro` never builds or updates indexes. `wikiaccess=rw` permits page edits, reindexing, and graph generation where the backend supports writes. HTTP and archive roots force read-only access even when `rw` is requested.


### Concurrent writes

The editing MCP uses SHA-1 page revisions. Wiki Studio uses SHA-256 over the
page bytes. Create reserves an absent path, and edits, replacements, deletions
and moves validate the supplied revision at the write boundary. A successful
editing response identifies the content committed by that request. Legacy
full-page writes and legacy deletes without a revision retain their existing
unconditional behavior.

- **Filesystem and S3FS.** Mini-A writers sharing a canonical root use the same
  filesystem writer lock. Writable S3FS opens refresh matching local pages from
  S3 while holding that lock. Page edits write local files. Processes that write
  Markdown files directly can bypass the lock.
- **S3.** Conditional writes use the page ETag from the same GET as the content.
  Mini-A checks support using temporary objects under
  `.mini-a-conditional/` inside the configured prefix. Include this subprefix
  in object permissions so Mini-A can test and clean up these objects. Endpoints
  that ignore a required condition return `conditional-mutation-unsupported`.
  Some MinIO releases support conditional PUT but ignore conditional DELETE.
  A move that leaves a redirect uses a conditional PUT on the original path.
  An ETag-based backend can treat identical recreated bytes as the same object.
- **Elasticsearch.** Conditional writes use the existing path document ID and the
  sequence number and primary term from its GET response. A create uses the
  server's create-only endpoint.

A remote move applies destination, backlink and source changes separately. If a
conflict interrupts a partially applied move, the response identifies the
conflicting path and reports `partial_conflict` and `recovery_pending`. The
journal retains the operations for recovery. Recovery checks the observed pages
again. A conflicting backend revision requires operator review, even if a
separate writer restores the previous text. Ownership, derived publication
and the move log are finalized after the page changes pass these checks. A
non-cooperating remote writer can still introduce a new backlink outside the
move's observed inventory or change a page after its individual update.


## Core operations

The console supports `/wiki list`, `read`, `search`, `write`, `delete`, `move`, `tree`, `browse`, `backlinks`, `lint`, `reindex`, and `graph`. The same operations are exposed to agents through the wiki tool. Paths are wiki-relative Markdown paths such as `guides/setup.md`; traversal outside the wiki is rejected.

Use `tree` and `browse` for hierarchy, `backlinks` before moving a page, and `lint` before publishing structural changes. `mcp-wiki.yaml` exposes the read-oriented MCP surface; `mcp-wiki-safe.yaml` adds bounded, opaque-reference retrieval for untrusted clients. Mounts (`wikimounts`) attach other read-only wiki configurations under `@name/`.

When nonempty `wikimounts` are supplied without a nonblank `wikiroot`, the default filesystem primary becomes a generated, read-only in-memory catalog. Its `index.md` links to each successfully attached mount's index (or its browsable root when no index exists), using the mount label and description. Attach, replace, and detach operations keep the catalog current; failed or removed mounts never cause a fallback to the current directory. Navigation and federated search continue to work, including mounts using Retrieval V2. The catalog has no persistent index or graph and rejects writes and maintenance even with `wikiaccess=rw`; configure `wikiroot` to enable persistent primary storage.

To tell the model up front which topics the mounts cover, opt in with `wikimountshint=true`. A single line such as `Mounted wikis (wiki selector or @name/ prefix): @k8s "Kubernetes" — Cluster runbooks` is then added to the agent-mode wiki prompt section (not chatbot mode) and to the `context`/`search` descriptions of `mcp-wiki.yaml` (and `context` in `mcp-wiki-ops.yaml`). Descriptions come from the mount's `description`, falling back to its `index.md` front matter. `wikimountshintmax` (default 12) caps the list. The hint is off by default because it adds prompt tokens; restricted/safe MCP never emits it.

```bash
# JSON
mini-a usewiki=true wikimountshint=true goal="..." \
  wikimounts='[{"name":"k8s","label":"Kubernetes","description":"Cluster runbooks","backend":"fs","root":"/shared/k8s-wiki"}]'

# SLON
mini-a usewiki=true wikimountshint=true goal="..." \
  wikimounts='[(name: k8s, label: Kubernetes, description: "Cluster runbooks", backend: fs, root: "/shared/k8s-wiki")]'
```

Set **`wikiroot=.` explicitly** to retain a current-directory primary alongside mounts. Empty mount configurations and non-filesystem primary backends retain their existing defaults. Invalid mount configuration is reported before primary initialization. This behavior applies to agent, console, web, and MCP sessions, and to dedicated `skillwikimounts` libraries without `skillwikiroot`. Attaching a mount interactively to an ordinary primary does not replace it. Restricted MCP keeps its opaque-reference rules and does not expose the generated navigation page.


### MCP multi-wiki selection

Call `context()` once to discover the compact `wikis` catalog. In `mcp-wiki.yaml`, `wiki` is optional: omitted or `"*"` searches primary plus every mount; `"primary"` selects the main wiki; a mount name selects that source; and `["linux", "kubernetes"]` selects a subset. For example, `{query: "OIDC", wiki: "kubernetes"}` routes only to that mounted manager. A selected mount accepts mount-local paths (`{wiki: "reference", path: "guides/setup.md"}`), while legacy `@reference/guides/setup.md` remains supported. Unknown, duplicate, ambiguous, and conflicting selectors are rejected. `mcp-wiki-safe.yaml` intentionally exposes none of this topology. To serve several wikis from one container, see [WIKI-CONTAINERS.md](WIKI-CONTAINERS.md).

All four MCP servers (`mcp-wiki.yaml`, `mcp-wiki-safe.yaml`, `mcp-wiki-edit.yaml`, `mcp-wiki-ops.yaml`) accept `audit=true` (or `OJOB_MCP_AUDIT`) to log every tool call. For `s3`, `http`, and `es` backends this also logs each page actually fetched — backend, resolved location (`s3://bucket/key`, the joined URL, or `es:index/path`), and byte count — including internal fetches made while serving `search`, `lint`, `list`, or `reindex`, not just the top-level tool call. Local `fs` reads are not covered. `mcp-wiki-safe.yaml` only ever logs the resolved location, never the opaque reference exposed to restricted-mode callers.

## Agentic retrieval

The agent-facing retrieval layer is a small, incremental protocol layered on the existing Lucene index, scan fallback, hierarchy, mounts, backends, backlinks, and optional graph. With v2 disabled it uses the existing page index. V2 builds a separate derived passage index and immutable revision blocks; Markdown remains authoritative. Its purpose is to keep irrelevant Markdown out of model context.

1. `search(query)` finds a small set of candidates. It returns metadata and a `wiki:path` reference. `nativeScore` identifies supplied engine relevance; `rankScore` identifies final ranking. The compatibility `score` depends on the surface: direct lexical adapters retain engine relevance, while knowledge-ranked and v2 results use final ranking. Scans never manufacture native lexical relevance.
2. `open(path|ref)` returns cheap structure: front matter, title/description, byte size, links, headings, and deterministic line ranges. It never returns the Markdown body.
3. `navigate(path|ref, section=...)` browses a directory through existing hierarchy logic, or describes a heading's parent, children, adjacent headings, and ranges.
4. `read(path|ref, section|startLine/endLine)` returns the selected evidence. Agent reads default to a bounded character chunk and report `truncated` plus a revision-bound `next` continuation with fixed line range and progressing `charOffset` instead of silently flooding context.
5. `grep(path|ref, pattern)` searches one known page or directory and returns bounded matching lines with a little context.

`related(path|ref)` is optional follow-up discovery: it preserves backlinks and uses graph neighbors only when graph state is available. It is useful after lexical retrieval leaves a real gap, not as a mandatory first step. `mcp-wiki-safe.yaml` remains intentionally restricted to its opaque, budgeted search/read contract and does not expose structural enumeration.

An agent should normally iterate, rather than follow a rigid pipeline:

```text
Question: Why can OpenAF memory increase during heavy processing?
search("OpenAF memory increase")
  -> open("troubleshooting/memory.md")
  -> navigate("troubleshooting/memory.md", section="Heap pressure")
  -> read("troubleshooting/memory.md", section="Heap pressure")
  -> grep("troubleshooting/memory.md", "GC")
  -> open("runtime/garbage-collection.md")
  -> read("runtime/garbage-collection.md", section="Heap sizing")
  -> answer from the collected evidence
```

Do not read every search hit, retrieve whole long documents merely because they matched, or keep issuing broad searches after a promising page is open. Prefer `grep` for exact configuration names, identifiers, and errors; use `related` only if normal lexical and structural evidence is insufficient. In debug/verbose mode the manager logs retrieval metadata (engine, result count/top score, section and character count, and grep match count) without logging page contents.

## Citation URLs

`wikisourceurl` is an optional Handlebars template that renders a page's canonical origin
URL (a published docs site, a GitHub blob URL, whatever the wiki's real home is) onto
retrieval results, so an agent can cite where an answer came from. It is off by default.
When set, `search`, `read`, `open`, `grep`, and `related` results carry the rendered URL in
a `sourceUrl` field (rename it with `wikisourcefield`), and the MCP tool descriptions gain
a sentence telling the model to cite it. `list`, `tree`, `browse`, `backlinks`, and
`context` are navigation aids, not retrieval evidence, and never carry it.

Available template variables: `path`, `pathNoExt` (path without its extension),
`encodedPath` (every segment percent-encoded), `backend`, `root`, `bucket`, `prefix`,
`url` (the backend's own endpoint config, not the rendered result), `mount` (the mount
name, for `@name/`-prefixed pages), `section`, `anchor`, and `title`. Handlebars is the
same engine used for MCP tool-description templating (`ow.template`); mini-a registers
`ow.template.addOpenAFHelpers()` and `ow.template.addConditionalHelpers()` for it (see
`ow.template`'s own `odoc` for the full helper list — `$eq`/`$startsWith`/`$compare`/etc.
from the conditional set (Handlebars' own built-in `{{#if}}` still applies as usual),
`$toJSON`/`$date`/etc. from the OpenAF set), plus three helpers just
for URL building: `$encodeURI`, `$encodeURIComponent`, and `$encodePath` (per-segment
percent-encoding that keeps `/` as a separator).

**Use `{{$encodePath pathNoExt}}`, not `{{{pathNoExt}}}`.** Handlebars HTML-escapes
`{{x}}` by default (so a path containing `&` breaks unless you triple-brace it), and
neither form percent-encodes — a path containing a space produces a broken URL either way.
`{{$encodePath ...}}` percent-encodes first, which leaves nothing for Handlebars to escape
and handles spaces correctly, so it is the recommended default over triple-brace escaping:

```
wikisourceurl="https://docs.example.com/{{$encodePath pathNoExt}}"
```

A `wikimounts` entry may set its own `wikisourceurl`; a mounted page then cites its own
wiki's URL space instead of the parent's. A mount without one simply carries no citation
URL for its pages — deliberately, since guessing a local URL for a page that actually
lives elsewhere would be a confidently wrong citation.

`wikisourceinline` (default `false`) additionally appends `[sourceUrl: <url>]` (or your
renamed field) into search results' `description`/`summary` text. Capable models cite from
the `sourceUrl` field and the tool-description instruction alone; smaller local models
often attend to text more reliably than to a sibling JSON key, so `wikisourceinline` is the
lever for those deployments — at the cost of a few dozen extra characters per result.

`wikisourceurl` is never applied under `mcp-wiki-safe.yaml`'s restricted retrieval: that
server's whole contract is opaque, budgeted references that hide the real page path, and a
citation URL necessarily embeds it. `mcp-wiki-safe.yaml` does not accept `wikisourceurl` at
all.

## Console command reference

### `/wiki [op] [args]`

| Op | Functionality | Equivalent to / overlaps |
| --- | --- | --- |
| `context [wiki=<name>\|path=@<name>/]` | Overview: page count, sections, mounts, recent activity, scoped retrieval status | Select one `wiki` or mounted `path`; defaults to primary. `retrieval.wiki` identifies the status owner. |
| `list [prefix] [--meta]` | List pages; `--meta` adds title/description per page | |
| `tree` | Hierarchical view with per-section index status | Coarser-grained view of the same structure as `browse` |
| `browse` | One level of a path: child sections, direct pages, suggested next reads | |
| `read <path>` | Print a page's body | |
| `search <query>` | Full-text search (Lucene, falls back to scan) | |
| `backlinks <path>` | Pages linking to a page | Run before `move`/`delete` to see what would break |
| `lint` | Report-only consistency checks (broken links, missing/stale indexes, heading issues) | Read-only counterpart of `dreamwikimode=repair`, which applies the same checks' fixes |
| `write <path> [content]` *(rw)* | Create/update a page | |
| `move <from> <to>` *(rw)*, alias `mv` | Rename/move a page and rewrite inbound links | |
| `delete <path>` *(rw)*, aliases `remove`, `rm` | Delete a page | |
| `init` *(rw)* | Scaffold the initial wiki structure (`AGENTS.md`, root `index.md`) | |
| `reindex` *(rw)* | Rebuild the active search engine; publish V2 when enabled | Same call as `dreamwikimode=reindex`; also runs as one step of `dreamwikimode=apply` |
| `compact [dryrun\|offline=true]` *(rw, local V2)* | Preview unused artifacts, or rebuild and reclaim after other readers/writers stop | See [compaction](#compacting-a-local-wiki-for-read-only-use) |
| `mounts` | List attached external wikis | Subset of `context` |
| `attach <name> [backend=] [root=] ...` | Attach a read-only external wiki under `@name/` | |
| `detach <name>` | Remove a mount | |

### `/graph [op] [args]` (requires `usewikigraph=true`)

| Op | Functionality | Equivalent to / overlaps |
| --- | --- | --- |
| `build [semantic=true]` *(rw)* | Build/refresh the structural (+ semantic) graph | Same call as `dreamwikimode=graph`; also runs as the last step of `dreamwikimode=apply` |
| `report` *(rw)* | Save a graph report to disk | |
| `query <text>` | Keyword search over all graph nodes (documents and concepts) | Base operation `retrieve` and `answer` are built on |
| `retrieve <query>` | `query()` filtered to document-page nodes, with summaries, capped to a few results | Thin wrapper over `query` |
| `answer <question>` | Same as `retrieve`, phrased as a question | Wraps `retrieve` — despite the name, it does **not** call an LLM; no synthesis happens |
| `neighbors <node>` | Edges touching a node | |
| `path <from> <to>` | Shortest path between two nodes | |
| `communities` | Cluster detection (`wikigraphcommunity`, default Louvain) | |
| `surprise` | Cross-document "surprising" connections | |
| `export [format]` | Export the graph (`mermaid` default, `graphml`, `neo4j`, `html`, `svg`) | |
| `stats` | Node/edge counts summary; a generated mount catalog reports per-mount stats and summed totals | |
| `falkor [cypher]` *(rw for sync)* | Sync the graph to, or run a Cypher query against, an external FalkorDB (`wikigraphfalkor`) | |
| `cross <path>` | Join this wiki's graph with mounted wikis' graphs at query time: explicit `@name/` links, plus shared `tag:`/`alias:`/`concept:` keys | See "Cross-wiki graph connections" below |

With mounts and no `wikiroot`, `/graph stats` reports `scope: mounts`, the number of available graphs, per-mount results, and totals across available graphs. Shared nodes and communities count separately in each mount. Missing or disabled graphs appear with an error per mount and do not contribute to totals; stats never build or write a graph. `usewikigraph=true` remains required. Other primary graph operations require an explicit `wikiroot`; an enabled read-only wiki with no existing graph reports that the graph is missing rather than asking you to enable it again.

### Dream write policy

Use `dreamwikipolicy=preserve` on a local filesystem wiki to maintain search and
graph data while protecting existing Markdown. The default is `manage`, which
keeps conventional Dream behavior. A run override takes priority over the
saved wiki preference. Unknown values stop the wiki run.

```sh
mini-a dream=true dreamwikipolicy=preserve wikiroot=/path/wiki wikiaccess=rw
ojob utils/wikiDream.yaml wikiroot=/path/wiki dreamwikipolicy=preserve
ojob utils/wikiOps.yaml operation=dream.plan wikiroot=/path/wiki dreamwikipolicy=preserve
```

In a wiki-enabled session use `/dream wiki plan preserve`, then
`/dream wiki apply preserve`. Use `/dream wiki apply manage` for one conventional
pass. Wiki Manager offers **Dream → Preserve existing pages**. Studio offers the
same control under **Maintenance → Dream tasks**. You can save the selection
for that wiki. Changing the setting alone never changes Markdown.

Programmatic callers can pass `dreamwikipolicy` to `MiniADreams`. A writable
local manager can call `wm.saveDreamPolicy("preserve")`. When opening a manager
only to save preferences set `skipBootstrap: true`. The preference lives in
`.mini-a-wiki-state/dream.json`. Treat hidden wiki state as trusted writer data.
The effective policy appears in progress and the wiki result's `policy` field.

With preservation enabled, `plan` and dry runs report diagnostics, `repair` only
diagnoses, and `apply`, `auto` and `reorg` run derived maintenance without a
repair agent, source refresh, structural edits or journal replay. Graph model
settings still apply. The isolated `graph`, `reindex`, `rebuild` and `indexes`
operations keep their scopes. Explicit read-only access blocks writes. Use a
new JSON file outside the wiki for `dreamreport`.

Dream can create missing navigation indexes. It updates only indexes created
under this policy whose bytes still match a publication receipt in
`.mini-a-wiki-state/dream-indexes.json`. Untracked legacy catalogs, imported
landing pages, edited catalogs, `log.md`, `AGENTS.md` and user pages under
`_dream/` remain protected. Keep external editors stopped during publication.
The policy covers Dream only. Interactive wiki commands, ingestion, recovery
and conventional Dream remain separate operations. No generated summaries
or ontology assertions are published. See the [experiment](WIKI-ONTOLOGY-SCREEN.md).

### `/dream [memory|wiki|mode] [dryrun] [preserve|manage]`

The following table describes the default `manage` policy.

| Mode | Functionality | Equivalent to / overlaps |
| --- | --- | --- |
| *(no args)* | Runs the memory dream (if `memorych` is set) **and** the wiki dream in `apply` mode (if `usewiki` is set) | |
| `memory` | Consolidate/prune the memory channel only | |
| `wiki` | Run the wiki dream only, effective mode defaults to `apply` | Functionally identical to `dream apply` — same code path, both skip the memory dream |
| `plan` | Dry-run: builds a proposal (index creates/updates, repair candidates, graph preview) without writing anything | |
| `apply` *(default effective mode)* | Deterministic composite pass: `AGENTS.md` upgrade + repair loop + reindex + graph rebuild + index regeneration | Composes `repair` + `reindex` + `graph` + `indexes` |
| `reorg` | Full LLM-agent structural reorg (move/merge/delete pages) | Gated by `dreamwikireorg=true` and `dreamwikiapproval` |
| `repair` | Deterministic lint-fix loop only | Same lint rules as `/wiki lint`, but applies fixes instead of just reporting |
| `reindex` | Search-index rebuild only | Same call as `/wiki reindex` |
| `graph` | Knowledge-graph rebuild only | Same call as `/graph build` |
| `indexes` | Unconditional `index.md` regeneration for every directory | Broader than the `missing_index`/`stale_index` fixes `repair` applies |
| `dryrun` | Modifier flag, not a mode on its own — combine with another mode, e.g. `/dream apply dryrun` | |

## Operational and maintenance modes

### Ontology refresh

`dreamwikimode=ontology` (`dream.ontology` in WikiMan and `utils/wikiOps.yaml`) repeats the
100-page ontology update until nothing is pending. It stops after 10 minutes by default; set
`refreshSeconds` (up to 3600) in the operation parameters to change that. Each pass is saved,
so repeat a partial or cancelled run to continue.

The report counts disputed relationships, suggestions, unsupported pages and documented
Discovery relationships that were not merged yet. The refresh never accepts proposals, merges
objects or edits pages, so both Dream write policies allow it. It reads the published search
index: run `reindex` first after edits made outside Mini-A.

Model proposals need `wikiontologyadvisor=true` plus `proposals: true` in the parameters, or
`wikiontologyadvisordream=true`. They are cached for review within the advisor budgets.
A wiki of any size can be processed over several runs. A batch with an unusable reply is
retried after the others and skipped after three such replies, until its page or the model changes.
The refresh fails with `claim_limit` or `state_limit` when a wiki exceeds the ontology storage
limits. Repeating it does not help. Progress saved by earlier passes is kept.

With `wikiontologydream=true`, the refresh after `apply`, `auto`, `reindex`, `rebuild` and
`reorg` uses the same loop.

### Consolidated ontology

`ontology.query` lists relationships page by page. `ontology.model` combines every current
page, completed public Discovery runs, merged objects and reviewed edits into one model.
`ontology.reconcile` and `dream.ontology` keep it current. Neither calls a language model for it.

| Part | Where it comes from |
| --- | --- |
| Classes | Section headings, table headers, definitions such as "X is a message broker", JSON and OpenAPI schemas, code declarations, and `type` relationships |
| Concepts | Glossary terms and defined general ideas that no entry belongs to. They become classes when an entry uses them |
| Taxonomy | Declared `subClassOf`, plus parents implied by compound names (`storage backend` → `backend`) |
| Instances | Table rows, definition lists, named records, tools, jobs, parameters and symbols, joined across sources |
| Relations | Ownership, dependencies, schema references, job order, table columns that name other entries, code mentions and page links |
| Axioms | Declared constraints and allowed values, plus regularities observed in the data |
| Annotations | Definitions, data types, defaults, alternative names and source offsets |
| Issues | Conflicting defaults or types, defaults outside the allowed values, missing usual properties, overlapping, similar or empty classes, names used as both class and entry, entries of classes that should share nothing, cycles and disputed claims |

Each entry has a status. `manual` records a reviewer's assertion. `documented` and
`structural` entries cite their sources. `imported` entries come from a
[file that someone imported](#import-an-ontology). A `candidate` needs further verification.
`derived` entries come from other entries and have no quotation. Structural matches
consider the project, owner, class, type and default.
The model uses wiki-wide identity decisions for both ends of a relationship.
A rejection or correction retires the original structural assertion on its own
page. A correction stays manual, and independent sources keep their evidence.

Read it with `operation=ontology.model`. Set `view` to `classes`, `concepts`, `taxonomy`, `instances`,
`relations`, `properties`, `axioms`, `documents`, `issues` or `detail` (with `id`). Without a
`view` it returns quality figures. `operation=ontology.export` writes Turtle using OWL, SKOS and
PROV, or JSON. Turtle includes claim status and provenance for relationships.
The export never states derived parents and regularities as OWL facts. Both formats can be
[imported](#import-an-ontology) into another wiki.

Each completed refresh is compared with the previous one. `ontology.model` with `view=changes`
lists the classes, concepts, entries and relations that were added, removed or retyped, newest
first. Manual edits appear with the next refresh that changes a page. The last 20 comparisons are
kept in `.mini-a-wiki-state/ontology-history.json`, with up to 200 entries each. Names of removed
entries stay there until the comparison expires or you delete the ontology. `rulesChanged` marks a
refresh after an upgrade that reads pages differently.

The comparison builds the whole model, so it adds time to a refresh that changed something: about
two seconds with 9,000 entries. It stops after ten seconds. The refresh is then still saved, its
result has `history.error`, and the next comparison covers both refreshes.

`ontology.explore` answers questions about single entries. Agents get it as the read-only
`ontology` tool of `mcps/mcp-wiki.yaml` when `wikiontology=true`:

| `operation` | Returns |
| --- | --- |
| `describe` | Definition, classes, properties, issues, up to three source lines of `name` and its `peers` |
| `neighbors` | Direct links of `name`. Limit them with `predicate`, `limit` and `offset` |
| `path` | The shortest route from `name` to `to`, up to `depth` links (default 4, at most 6) |

`peers` lists other entries with the same link to the same thing, such as every service on one
cluster or everyone with the same manager. They are derived when you ask and never stored.

Names must match exactly. If several entries match, the result is `ambiguous` and lists them, so
the caller can choose with `id` or `page` (`toId` or `toPage` for the other end). Every link has
its status and page. `weak: true` marks a route that needs candidate links or page links.
`sameDirection: false` marks a route whose links do not all point the same way. The two entries may
then only share something, such as a database. Sharing
a class is not a connection. These results are leads. Use `wiki.answer` for cited proof.

#### In a Mini-A session: `wiki_ontology` or `graph`

With `usewiki=true wikiontology=true`, the agent has its own `wiki_ontology` action (also a tool with
`useutils=true`). It needs no MCP server. It differs from `graph` in what it works on:

| | `graph` | `wiki_ontology` |
| --- | --- | --- |
| Works on | Pages and topics | Named things and their typed facts |
| You give it | A page path or a query | A name, or an entry id |
| Good for | What to read next, how two pages connect | What Billing depends on, who owns it |
| Operations | `neighbors`, `path`, `query` and others | `describe`, `links`, `connect`, `facts` |

When both are enabled, the prompt tells the agent which one to use. `neighbors` and `path` are still
accepted by `wiki_ontology`, as `links` and `connect`.

With `wikiaccess=rw` there are two more operations, for the primary wiki only:

- `edit` saves one decision: `add`, `correct`, `reject`, `restore`, `approve`, `dismiss`, `reopen`, `merge` or
  `separate`. It shows you the change and asks first, every time. With nobody to ask, the edit is refused.
  Pages are not changed. Use WikiMan or Studio for rollback, imports and the class vocabulary.
- `refresh` reads changed pages again, for up to a minute.

When no ontology sources are saved or configured, up to eight completed runs are
included in the model and export. A saved selection always wins. `wiki.answer`
uses documented claims for proof.

Check `partial` and `coverage` on `ontology.status`, `ontology.model` and
`ontology.export`, or `review.coverage` on `dream.ontology`. Counts are in pages.
For `stalePages`, reindex the changed wiki and then run `ontology.reconcile`.
Typed proofs pause while an authorized page revision is unverifiable or awaiting
reconciliation. Another refresh can finish `pending` structural pages and repair
unavailable page files. `declarationTruncated` counts pages that exceeded the
literal declaration limit. `truncated`, `invalid` and `unreadable` describe
structural extraction. `trimmed` counts pages with more mentions or links than the
model keeps. Their statements are complete, so it does not set `partial`. Dream
stops when no refresh work remains, even if a page still exceeds an extraction
limit. Such a page no longer postpones model proposals.

Identifiers depend on the wiki, name, owner, project and class of an entry. Adding an
unrelated page does not change them, and exports of different wikis do not overlap.

A table cell becomes a relation when its column names a class and its value is one known
entry of that class. With a `Service | Database` table, `Billing | orders-db` gives
`Billing database orders-db` if `orders-db` is listed as a database elsewhere. Columns such
as **Depends on**, **Uses** and **Owned by** accept any described entry. A value that
matches several entries stays unlinked.

"A relay is a network device" below a **Relay** heading suggests a parent class with
`candidate` status. "The relay is…" and "Kafka is…" describe one entry.

Some structures need no class name. Their entries get the placeholder class `entry` until a page or
a Discovery run names a better one:

- A table with a column that mostly names other rows, such as `Name | Reports to` or
  `Part | Mounted on`, links those rows under the column name.
- A nested list links an indented entry to the one above it as `childOf`, only when both are
  already entries. Lists under words such as "former", "planned" or "example" are ignored.
- A plain sentence such as "The Brake Disc sits behind the Main Frame" links two known entries
  with its verb. Past, denied, conditional and quoted sentences are ignored.

Lists and sentences give `candidate` relations. A proper name of two or more words is one entry in
every folder, unless two rows of one table share it or an identifying value, class or definition
differs. A shortened name is reported as a `possible_same_entry` issue and never joined.

Rows of a glossary, such as a `Term | Meaning` table, explain concepts or an entry with the
same name. They are never entries of a class called "term". Turtle exports write concepts as
`skos:Concept`, not as OWL classes.

Class names can use any alphabet. Portuguese, Spanish, French, German and Chinese pages
also get translated column meanings, such as `Descrição` or `类型`. Set `lang` in the page
header if the language is not detected. Definitions in sentences are read in English only.

Plain English ownership sentences suggest an owner: "Basket owns Checkout and Pricing", "Freight looks
after Shipment", "Checkout is maintained by the Basket team". Both names must already be described
entries, and an unclear name stays unlinked. The relation is `ownedBy`, from the thing to its owner, and
its status is `candidate` until a table states it or a reviewer adds it. Sentences that deny, limit or
question ownership are skipped. So are sections about past or planned ownership and examples. Verbs
other than "owns" need an owner such as a team, person or company.

Sentences about jobs, scripts, tasks, workers, pipelines, workflows and processes are read the same way:
"The refresh-rates job reads the feed and fills rates-db". They suggest `reads`, `writes`, `removesFrom`,
`calls` and `starts` relations to known entries. An identifier such as `refresh-rates` also becomes a
candidate entry if nothing else has that name and the sentence links it to a known entry. Descriptions
such as "the long-running job" are not names. Put an unusual name in backticks to make it clear.

The model leaves out folded or hidden HTML sections, such as `<details>`, and reads the rest
of the page. `withheld` counts these pages. If the end of a section is uncertain, or the page
has a script or style sheet, the whole page is left out and counted in `hidden`. Neither count
sets `partial`. Discovery and documented claims skip any page with such sections.

A manual relationship for the whole wiki names no page, so an equal name is never
joined automatically. Set `subjectPage` and `objectPage` when adding it to choose the
described entries. Accepted model proposals keep the pages they cite. An
`unresolved_endpoint` issue marks a relationship that could mean several entries.

Large projections use per-page files beside the ontology manifests in
`.mini-a-wiki-state`. Reconciliation migrates existing caches as they grow.
The 4,096-relationship budget for Discovery overlays is independent of page
storage. Full claim inventory reads have a 65,536-observation ceiling. Exact
direct questions on partitioned wikis can select relevant pages and validate
their passages within the answer budget. Broader reasoning and linked sources
can require more pages and return a partial answer.

### Class vocabulary

Pages often name one kind of thing in several ways, such as `option`, `CLI setting` and
`parameter`. A reviewed class vocabulary gives each kind one name:

```yaml
classes:
  - name: Configuration parameter
    definition: A named value that changes behaviour.
    parent: Setting
    labels: [option, CLI setting, parameter]
  - name: Setting
```

The model then groups entries of all these labels under one class, with the reviewed definition
and parent. Two entries become one only if their names match and the vocabulary gives them the
same class. Pages, statements, `wiki.answer` proofs and exact-name lookups do not change.

| Operation | Use |
| --- | --- |
| `ontology.vocabulary` | Show the current classes as text, and earlier versions |
| `ontology.importPreview` | Compare the model before and after. Pass `content`, optional `format` (`yaml`, `json` or `turtle`) and `mode` (`merge` or `replace`) |
| `ontology.importApply` | Save the preview. Pass the same values with its `token`, an `author` and a `note` |
| `ontology.importUndo` | Return to the previous version. Pass the `id` and `revision` from `ontology.vocabulary` |
| `ontology.induce` | Suggest classes with the main model. Optional `guidance` and `maxCalls` (1–8, default 4) |

With `merge`, the imported text wins over the current vocabulary. It can turn a label into a
class, or a class into a label. The preview lists every added, changed, removed and skipped class.

Turtle can hold OWL or RDFS classes and SKOS concepts. Labels, alternative labels, definitions,
comments, `subClassOf`, `broader` and `narrower` are read. Everything else is ignored and counted.
An exported model can be read too, but only for its classes. To import its entries, relations and
rules, [import the whole ontology](#import-an-ontology). Limits are 500 classes and 1 MB of text.

The last 20 versions are kept in `.mini-a-wiki-state/ontology-vocabulary.json`. Restarting or
deleting the ontology leaves this file intact. Back it up with your wiki.

`ontology.induce` needs `wikiontologyadvisor=true`. It sends class names, up to five example entries
per class, short definitions and parents, not whole pages. It returns text to edit and saves nothing.
Only labels that the wiki uses are kept. `omitted` counts labels that did not fit into the calls.
Once a vocabulary is saved, the ontology advisor also receives its class names. This changes the
advisor prompt, so its cached proposals are generated again.

WikiMan offers the same steps in **Ontology → Class vocabulary**, and Studio in
**Ontology → Class vocabulary**.

### Import an ontology

Both formats that `ontology.export` writes can be imported: JSON and Turtle. OWL, RDFS and SKOS
Turtle from other tools works too. Use the import operations with `scope=model`:

1. Call `ontology.importPreview` with `scope=model` and the file's text in `content`. It returns
   what the file adds, which existing entries it joins, new issues and everything it left out.
2. Call `ontology.importApply` with the same values, its `token`, an `author` and a `note`.
3. To remove an import, take its `id` and `importRevision` from `ontology.vocabulary`. Pass them to
   `ontology.importUndo` as `id` and `revision`, with `scope=model`.

| Read | Left out |
| --- | --- |
| Classes and concepts, with labels, definitions and declared parents | Wiki pages, page classes and links to pages |
| Entries, with classes, properties and allowed values | Derived parents and observed regularities, which this wiki works out itself |
| Relations between entries, including candidates | `owl:sameAs` and links to anything the file does not describe |
| Domain, range, inverse, transitive, symmetric, disjoint, `maxCardinality` and `notMapsTo` rules | OWL restrictions and other axioms |

An import is added after the wiki's own pages, so it never changes what they mean. Its statements
have the status `imported`, or stay `candidate`. They appear in the model, `ontology.explore` and later
exports. They are never proof for `wiki.answer`, and exact-name lookups ignore them.

An imported entry joins an existing one with the same identifier. Otherwise it joins only if exactly
one entry has the same name and a matching class. Parameters, fields and other owned entries never
join by name. Entries that stay separate keep the identifier from the file. Predicates and properties
keep only the last part of their IRI, so `http://example.org/v#runsOn` becomes `runsOn`.

What this wiki's pages and earlier decisions already state is not saved again. Importing a wiki's own
export therefore adds nothing, and an old copy only adds what has since been removed. Check that part
of the preview before you save it.

Limits are 16 MB, 2,000 classes, 20,000 entries, 50,000 relations and 10 active imports. JSON is
smaller and faster than Turtle. Imports are kept in `.mini-a-wiki-state/ontology-imports.json`.
Restarting or deleting the ontology leaves this file intact. Undo removes the content from it, so
import the file again to restore it.

#### Use an import as the basis

Add `authority=primary` to `ontology.importPreview` and `ontology.importApply` to make the file the
basis that pages fit into. Without it, an import only supplements the wiki (`authority=supplement`).
WikiMan asks **How to use this file**, and Studio offers the same choice in the import preview.

| Order | Source |
| --- | --- |
| 1 | Manual edits, including rejections and corrections of the same statement on any page |
| 2 | The reviewed class vocabulary |
| 3 | The primary import |
| 4 | Pages and Discovery runs |
| 5 | Other imports |

- Labels of its classes work like vocabulary labels: a page's "Service" becomes the file's "Application".
- A page entry joins the entry with the same name and a matching class, in any folder. If several
  fit, it stays separate and the model reports `ambiguous_import_match`. Two folders that use one
  name for different things of one class also join, so check the `joined` list of the preview.
- Parameters, fields and other owned entries never join by name.
- Page statements that differ are kept after the file's own, and reported as `differs_from_import`.
  `unmentioned_import` lists entries that no page mentions.
- Items carry `authority: primary`. Their `status` still says how each statement is supported.
- `wiki.answer` proofs and exact-name lookups ignore a primary import as well.

Only one import can be primary. Importing the same file with the other authority replaces the first
import. The preview shows `folded` labels, `overruled` statements, `conflicts` and `ownEntries`: how
many items came from this wiki. Importing the wiki's own export this way would treat extracted
statements as reviewed.

A Discovery merge that contradicts the primary import is blocked until someone accepts it: pass the
claim in `disputed`, or choose **Merge anyway and keep both** in Studio. Its `contradicts` value
gives the reason. These checks cover the class hierarchy, disjoint classes, `maxCardinality`,
`notMapsTo` and aliases of two different entries. A class that is merely different is no
contradiction, because equal names can mean different things.

Model proposals that repeat or contradict the primary import are filtered out. A reviewer can still
edit a proposal and accept it. With `wikiontologyadvisor=true`, up to 100 class names from the
vocabulary and the import are sent to the model with each request. Adding or changing these classes
makes the next advisor run ask about each page again, within its budget. `ontology.induce` keeps
the import's class names and never puts them under another name.

WikiMan offers these steps in **Ontology → Import an ontology or vocabulary → Whole ontology**, and
Studio in **Ontology → Import ontology**.

### Unattended maintenance

Beyond interactive `/wiki` commands, maintenance work can also run unattended via
`mini-a dream=true usewiki=true dreamwikimode=<mode>`. Dedicated utility jobs also
provide batch operations, including `utils/wikiCompact.yaml` for local compaction
and the [graph/inspection utilities](#utility-ojobs-utils). Built-in console commands like `/wiki reindex` are interactive-only:
`exec="/wiki reindex"` is rejected (`exec=` only supports custom commands/skills, not built-ins).

| Operation | Console command | Agent tool op | Batch (`dream=true`) | Uses LLM? |
| --- | --- | --- | --- | --- |
| Rebuild search index | `/wiki reindex` | `reindex` | `dreamwikimode=reindex` | No |
| Rebuild knowledge graph | `/graph build` (if `usewikigraph`) | `graph` op `build` | `dreamwikimode=graph` | No (Yes if `wikigraphsemantic=true`) |
| Regenerate index.md pages | — | — | `dreamwikimode=indexes` | No |
| Refresh the ontology | `/dream wiki ontology` | — | `dreamwikimode=ontology` (requires `wikiontology=true`) | No (Yes with `wikiontologyadvisor=true wikiontologyadvisordream=true`) |
| Fix lint issues (links, indexes, headings) | `/wiki lint` (report only) | `lint` | `dreamwikimode=repair` | No |
| Full deterministic pass | — | — | `dreamwikimode=apply` (default) | Yes if `usewikigraph=true` (defaults `wikigraphsemantic=true`; pass `wikigraphsemantic=false` to opt out) — otherwise No |
| Structural reorg (LLM agent) | — | — | `dreamwikimode=reorg` (requires `dreamwikireorg=true`) | Yes |
| Dry-run proposal | — | — | `dreamwikimode=plan` | Model-free structural preview only if `usewikigraph=true`; requested semantic work is reported separately and never executed |

`repair`, `reindex`, `graph`, and `indexes` are the isolated building blocks that `apply` composes: `repair`
fixes lint-flagged issues only; `reindex` rebuilds only the Lucene search index; `graph` rebuilds only the
`usewikigraph` knowledge graph; `indexes` unconditionally regenerates every section/root `index.md` from
current structure. Run them individually — e.g. a cheap nightly `reindex`, a separate weekly `graph` pass —
or let `apply` run all of them together. None of these four modes call an LLM by default. `reindex`/`graph`/`indexes`
all require a `wikiaccess=rw`-capable backend (archive/http roots stay read-only regardless).

```sh
# Nightly search reindex only
mini-a dream=true usewiki=true wikiroot=/shared/wiki dreamwikimode=reindex

# Weekly knowledge-graph rebuild only
mini-a dream=true usewiki=true usewikigraph=true wikiroot=/shared/wiki dreamwikimode=graph
```

See [`USAGE.md`](../USAGE.md#dreams-sleep-pass) for the full dream-mode reference (gating rules, all
`dreamwikimode` values, the `/dream` console table, and complete standalone examples).

### What each operation affects

| Operation | Reads | Writes / rebuilds | Leaves untouched |
| --- | --- | --- | --- |
| `reindex` | Every page's raw content | `.mini-a-wiki-lucene/` search index; also refreshes `MiniAWikiManager`'s lightweight internal graph-hint index used for related-page search hints | Page content, `index.md` files, lint issues, `.mini-a-wiki-graph/graph.json` |
| `graph` | Every page's raw content, plus the existing `.mini-a-wiki-graph/graph.json` (to preserve prior LLM-derived edges across structural rebuilds) | `.mini-a-wiki-graph/graph.json` — document/concept nodes, structural edges, communities; also adds/refreshes LLM-derived semantic edges when `wikigraphsemantic=true` | Lucene search index, page content, `index.md` files |
| `indexes` | Current page tree | Every section/root `index.md` — content is regenerated from live directory structure, independent of what lint flags | Lucene search index, `.mini-a-wiki-graph/graph.json`, non-index page content |
| `repair` | `lint()` findings | Only the pages lint flagged: broken-link targets get corrected, missing/stale index links get added, heading-hierarchy violations get fixed | Lucene search index, `.mini-a-wiki-graph/graph.json`, pages lint didn't flag |
| `apply` (default) | Everything above | `repair`'s page-level fixes, then the deterministic finalize pass: full `index.md` regeneration, `reindex()`, and — when `usewikigraph=true` — a `graph build` that now defaults `wikigraphsemantic=true` (an explicit `wikigraphsemantic=false` still opts back out) | Nothing structural — `apply` never moves, merges, or deletes pages |
| `reorg` | A full read/write agent loop over the whole wiki (hierarchy, backlinks, lint, near-duplicates) | Any page it moves, merges, deletes, or corrects, then the same finalize pass as `apply` — but `wikigraphsemantic` stays opt-in here (defaulting the finalize pass's semantic edges is only done for `apply`/`plan`, not the already-LLM-driven `reorg`) | Nothing — this is the only mode that performs structural moves/merges/deletes |
| `plan` | Same reads as `repair` plus a structural graph preview when `usewikigraph=true` | Nothing on disk — model-free dry-run. The proposal records requested semantic work separately from executed structural work; `graph.json` is never written | All wiki state, including `graph.json` and the Lucene index |

`wikigraphsemantic` (default `false`) gates the one LLM-touching part of graph rebuilds — extracting cross-page
concept relationships via an LLM call per changed page. It stays strictly opt-in for `graph` and `reorg`. For
`apply` and `plan`, it now defaults to `true` whenever `usewikigraph=true` (pass `wikigraphsemantic=false`
explicitly to keep those two modes structural-only). This applies uniformly whether you invoke `apply`/`plan`
from the CLI (`mini-a dream=true ...`) or from an interactive console's `/dream apply`/`/dream plan`. Note that
`plan` remains model-free regardless of that setting. Its `graph_preview.semantic`
and `semanticExecuted` are false; `semanticRequested` records the effective
apply/plan request, and `semanticOmissionReason: "model-free-dry-run"` explains
why extraction was not executed. No model is created or called by the preview.

The dream pass resolves its own LLM the same way `model=`/`OAF_MODEL` works for memory dreams (see
[Parameters](../USAGE.md#dreams-sleep-pass)). If neither is set when a semantic pass runs, extraction silently
falls back to a deterministic regex/heuristic extractor (headings, `[[links]]`, markdown links, capitalized
phrases) instead of erroring — the graph still gets semantic-style edges, just not LLM-derived ones. This is
also what `graph`/`reorg` use if you opt them into `wikigraphsemantic=true` without a model configured.

### Graph link resolution and grounding

- **Links resolve to real pages.** When the graph is built or a page is written, markdown links resolve relative to the
  page (with `.md` and `/index.md` fallbacks), and `[[wiki]]` links resolve by exact path, unique basename, or unique
  title/alias. Unresolved targets keep their raw spelling; `graph stats` reports them as `danglingLinks`.
  Ingest now offers the model the *destination* paths of the pages being written, so `[[path.md]]` links resolve.
- **Partial section acceptance.** During semantic builds each model relationship is checked on its own: its quote must
  appear in the section (any letter case) and contain both endpoints. Grounded relationships are kept and the rest
  dropped (`relationshipsAccepted` / `relationshipsRejected` in the build report). A response with no grounded
  relationship still falls through to the next model and fails the section.
- **Measuring lift.** `WIKI_EVAL_GRAPH=off|structural|semantic WIKI_EVAL_SPLIT=graph-lift oaf -f tests/wikiRetrievalQuality.js`
  prints recall and MRR per mode; `ojob tests/graphLift.yaml` asserts that the graph never lowers them. Note that under
  Retrieval V2 `reindex` publishes passages only, so run `graph build` to populate the graph.

### Maintenance examples

Renaming a page safely — check what points at it first, move it, then confirm nothing broke:

```
/wiki backlinks guides/old-setup.md
/wiki move guides/old-setup.md guides/setup.md
/wiki lint
```

Publishing structural edits — lint before and after, so you can see exactly what a batch of writes introduced:

```
/wiki lint
/wiki write guides/new-topic.md
... (finish content with a line containing only """)
/wiki lint
/wiki reindex
```

Previewing a full maintenance pass before committing to it, then running it for real:

```
/dream plan
/dream apply
```

Rebuilding just the search index after a bulk external edit (e.g. pages changed outside the console), without
touching the graph or `index.md` files:

```
/wiki reindex
```

Rebuilding just the knowledge graph, with semantic (LLM-derived) edges, after `usewikigraph=true`:

```
/graph build semantic=true
```

Attaching a shared read-only reference wiki alongside your writable one, using it, then detaching it:

```
/wiki attach docs backend=fs root=/shared/reference-wiki
/wiki search "rate limiting"
/wiki detach docs
```

Both `/wiki reindex` and `/graph build` are interactive-only; unattended equivalents use `dream=true` from the
CLI (see the table above and the `sh` examples earlier in this section) — e.g. `mini-a dream=true usewiki=true
wikiroot=/shared/wiki dreamwikimode=reindex` for a cron job that only needs the search index refreshed.

## Search and graph state

V2 search generations live in `.mini-a-wiki-serving/`; legacy search uses `.mini-a-wiki-lucene/`. Writable wikis can also maintain graph data in `.mini-a-wiki-graph/`. The index powers lexical search; graph state powers community information and optional related-page search hints. V2 reverse-link postings support backlinks independently of the optional graph. `wikilexical` selects language and optional explicit enhancements. Consume `nativeScore`, `rankScore`, `scoreComponents` and `retrievalMethod` when available instead of assuming the compatibility `score` is native Lucene relevance. Scan fallback has no native lexical score. See [v2 score and capability contracts](WIKI-RETRIEVAL-V2.md).

Read-only wikis consume an existing Lucene index without taking a writer lock. If no index is available, local backends can fall back to scanning page contents. Static HTTP has no directory listing, so it requires the published artifact bundle described below for catalog and search.

## Cross-wiki graph connections

Mounts (`wikimounts`, see "Core operations" above) already let `search`, `read`, `grep`, `tree`, `browse`, and `list` span every attached wiki. When both the local wiki and a mount have a graph (`usewikigraph=true`), that graph traversal spans mounts too, at query time only — nothing is ever merged or persisted across wikis.

Two mechanisms feed this, controlled by `wikigraphcross` (default `true`, requires `wikigraphmounts=true`):

- **Explicit `@name/` links.** A Markdown or `[[wiki]]` link to `@team/setup.md` already becomes a graph edge to the mounted page; cross-wiki expansion resolves it against the mount's own graph so it carries a real title and summary instead of a bare path, and (`wikigraphcrossdepth=2`) can pull that page's own related pages one hop further.
- **Shared join keys.** A page's `tags:`/`aliases:` front matter, and any `concept:` nodes from a semantic graph build (`wikigraphsemantic=true`), are wiki-agnostic names. If both wikis use the same tag, alias, or concept, cross-wiki expansion joins on it — even when the query never lexically matched anything in the mount. A key present on more than `wikigraphcrossmaxdf` (default `0.25`, i.e. 25%) of a mount's pages is skipped as too generic to be a useful join (e.g. a boilerplate tag like `docs`).

Relevant settings: `wikigraphcross`, `wikigraphcrossjoin` (CSV of `link,tag,alias,concept`), `wikigraphcrosscap` (default `5`), `wikigraphcrossdepth` (default `1`), `wikigraphcrossmaxdf` (default `0.25`), `wikigraphcrossminkeylen` (default `3`).

Results appear as `[Related pages (graph @name)] ...` hints in search (same prefix as an ordinary mount-graph hint — `mcp-wiki-safe.yaml` opaques both identically), in `related()`'s `cross` field, and via `/graph cross <path>` / the `graph` agent action's `op:"cross"`.

Cross-wiki expansion touches no backend: it only reads each mount's already-loaded, TTL-cached (`wikimountgraphttlms`) read-only graph state, so it does not consume the search scan budget described below. Mounts stay strictly directional and read-only — a wiki traverses into what it mounts, never the reverse, and cross-wiki edges are never written back into either wiki's `graph.json`.

**FalkorDB is not a cross-wiki mechanism.** Pointing two wikis at the same FalkorDB instance does not connect their graphs — `falkor` sync (`/graph falkor`) begins by deleting the target graph before rewriting it, and the default graph name (`wikigraphfalkor.graph`, `"mini_a_wiki"`) is shared across configs unless set explicitly per wiki. Two wikis sharing a FalkorDB graph name will clobber each other's data, not merge it.

## Publishing a static HTTP wiki

Publish the Markdown pages at the same relative paths used by the wiki, then publish `mini-a-wiki-index.zip` at the static root (or specify `wikihttpindexurl`). A legacy lexical bundle contains these generated paths:

```
.mini-a-wiki-lucene/
.mini-a-wiki-graph/graph.json
```

V2 bundles additionally contain `.mini-a-wiki-serving/current.json`, its immutable
generation directory (catalogue, Lucene files and raw evidence blocks), and, after
an update, one optional `previous.json` plus its validated predecessor generation.
The Lucene directory must be copied as binary files; do not convert segment files
through a text encoder. Mini-A downloads and atomically installs the bundle into
its local `wikiindexdir` cache. A v2 static HTTP reader serves validated immutable
passage text from that bundle; it does not invent per-page GET/HEAD validation for
a server that exposes only the bundle. Artifact authentication and refresh control
that view. Legacy page reads remain live HTTP GET requests, while `list`, search,
tree, and browse use the catalog stored in Lucene. Consequently, pages excluded
from indexing are not visible in an HTTP catalog.

Set `wikihttptimeout` (milliseconds, default `30000`) for HTTP request timeouts. Set `wikiaccesskey` plus `wikisecret` for Basic authentication, or only `wikisecret` for Bearer authentication. If unset, `wikisecret` may come from `OAF_MINI_A_WIKI_SECRET`.

At process startup Mini-A compares HTTP `ETag` or `Last-Modified` metadata with the local bundle sidecar and only downloads a changed bundle. Set `wikiartifactrefreshsecs` to a positive number to repeat that metadata check at most once per interval between wiki requests; a changed bundle is atomically installed and the local Lucene/graph readers reopen. The default `0` retains startup-only hydration.

## S3 artifact bundles

S3 continues to support `wikis3artifactprefix` containing individual Lucene and graph objects. Set `s3artifactbundle=true` to instead consume one `<wikis3artifactprefix>/mini-a-wiki-index.zip`. Mini-A checks S3 object metadata before downloading it, making this useful for read-only consumers with many Lucene segment files. `wikiartifactrefreshsecs` also supports this bundle form; individual artifact trees remain startup-only to avoid mixing Lucene generations. S3 itself still uses native object listing for page catalogs.

## Exporting a wiki to a ZIP

`wiki.export` packages a local filesystem wiki as one ZIP: every page and attachment plus the validated Retrieval V2 serving generations (current and previous) and, when present, the graph (`.mini-a-wiki-graph/graph.json`). The wiki is never modified, and read-only sessions can export. It is available in `wikiman=true` (Indexes & storage → *Export wiki to ZIP*), in Wiki Studio (Maintenance → Export), and noninteractively:

```
ojob utils/wikiOps.yaml wikiroot=/path/to/wiki operation=wiki.export 'params={"output":"/path/export.zip"}'
```

| Layout | How to get it | Contents |
| --- | --- | --- |
| Bundle (default) | `params={"output":"…"}` | Pages plus a single `mini-a-wiki-index.zip` |
| Loose (opt-in) | add `"nobundle":true` | Pages plus the index folders stored directly (`.mini-a-wiki-serving/…`, `.mini-a-wiki-graph/graph.json`); no `mini-a-wiki-index.zip` |

Both layouts carry identical, checksum-verified index content (the same builder as `bundlePath` publication, which compacts delta generations); only the packaging differs. Engine-internal state (`-meta`, `-state`, `-ingest`, locks) is deliberately not exported because other instances reject it. Use the result as follows:
- **S3**: unzip and upload everything to one prefix, then read with `wikibackend=s3 wikiprefix=<prefix> wikis3artifactprefix=<prefix> s3artifactbundle=true` (bundle layout).
- **HTTP**: publish the unzipped files; the bundle is fetched from `<wikiurl>/mini-a-wiki-index.zip`.
- **Directly**: either layout opens as an archive wiki, `wikiroot=export.zip wikiindexdir=<cache> wikiretrievalv2=true`.

Export refuses, with a hint, when the wiki has no published Retrieval V2 index (`no-retrieval-publication`: run `/wiki reindex`), an ingestion is pending (`ingest-pending`: resume or discard it), the destination exists or lies inside the wiki, a page changes while exporting (`wiki-changed-during-export`), or a root page is named `mini-a-wiki-index.zip` in bundle layout. The same size/file-count budgets as bundle hydration apply.

## Search scan budget, read cache, and parallel scan

The `wikisearch*` settings in this section configure direct `MiniAWikiManager` instances. They are currently not forwarded by the shared CLI configuration adapter.

`wiki search` normally answers from the Lucene index (no per-page backend reads). It falls back to scanning pages one at a time whenever `forceScan` is set, `regex` is used, a scoped `path` is given, or no usable index exists — and that scan reads every candidate page via `backend.read()` until it finds enough matches or runs out of pages. For a local filesystem that's cheap; for `s3` or `http` backends each read is a network round-trip, individually capped by `wikihttptimeout` but with no cap on the total number of reads a rare-match query might trigger.

Two settings bound that cost, and apply across a search **and** its mount fan-out as one shared budget, not one per mount:
- `wikisearchscanbudget` (default `1000`): max pages scanned.
- `wikisearchscanmaxms` (default `15000`): max wall-clock milliseconds spent scanning.

When either limit is hit, the search returns early with whatever it already found. Direct JS callers (the `MiniAWikiManager` API, not the serialized MCP tool text) can check `.truncated === true`, `.scanned`, and `.scanBudget` on the returned array to detect a short-stopped search; the MCP `wiki search`/`grep` tool appends a `[NOTE]` line to its text output when this happens.

Scan-fallback reads are also cached per `MiniAWikiManager` instance (`wikisearchcache`, default `true` for `s3`/`http`/`es` backends and `false` for `fs`/archive, TTL `wikisearchcachettlms`, default `15000`ms, capped to `wikisearchcachemaxsize` entries, default `500`), so repeated searches against a slow backend don't keep re-fetching unchanged pages; `fs`/archive default to uncached since a local read has no latency to amortize. `write()` and `delete()` invalidate the whole per-instance cache (not a per-page unset — OpenAF's `$cache` per-key `.set()`/`.unset()` do not reliably invalidate its own `.get()` state, confirmed empirically), so neither is served stale within the TTL window.

`wikisearchparallel` (default `false`, opt-in) parallelizes the scan-fallback path's `backend.read()` calls via OpenAF's `pForEach`. **Read this before enabling it in a long-lived process:** an earlier, unrelated `pForEach`-based read path in the wiki manager (the shared read pass behind `reindex()`) deadlocked OpenAF's shared thread pool, reproducing only on the *second* consecutive full test-suite run within the same JVM — a `jstack` capture showed a worker thread from an earlier `pForEach` batch that never returned, permanently occupying a pool slot and starving a later, unrelated call. That incident's root cause was never conclusively isolated, and a companion investigation found the literal explanation in the original code comment ("blocked on the same pool") doesn't cleanly match the runtime, since the specific call implicated actually runs on a separate virtual-thread executor. A fix to `pForEach` itself is proposed upstream (see the `openaf` project's `PFOREACH_PLAN.md`), but until that lands, `wikisearchparallel` should be treated as carrying the same class of unconfirmed risk. If you enable it, validate with two consecutive full `ojob tests/wiki.yaml` runs in one JVM process before trusting it in production.

## Utility oJobs (`utils/`)

Standalone oJobs export graphs and report statistics on an existing wiki's on-disk state without going through `mini-a` or the `MiniAWikiManager` API. The utilities read wiki data without changing its indexes (no writer lock is taken). For the statistics jobs, add `top=<n>` to change how many entries each ranked list includes (default `10`); `__format=json` prints machine-readable output instead of the default table/text rendering.

### `utils/indexStats.yaml`

Given a wiki root folder (or its `.mini-a-wiki-meta` folder directly), reports page-level statistics assembled from the meta shards — counts by type, tag frequency, link totals and top inbound-referenced pages, pages with no outbound links (`noOutboundLinks`; also exposed as `orphans` for compatibility), heading/alias counts, oldest/newest `updated` timestamps, and the largest pages by size. It also summarizes the sibling `.mini-a-wiki-lucene`, `.mini-a-wiki-graph`, and `.mini-a-wiki-ingest` folders (file counts, total size, and — where readable — graph node/edge counts and ingest ledger entry counts).

```sh
ojob utils/indexStats.yaml dir="/path/to/wiki"
ojob utils/indexStats.yaml dir="/path/to/wiki" top=5 __format=json
```

V2 serving-only roots and direct `.mini-a-wiki-serving` paths are also accepted. `indexes.serving` reports current/previous pointer status, schema/parser versions, generation IDs, lexical/index contracts, artifact sizes, and catalogue page/passage counts, lineage depth and shard counts. `indexes.state` includes knowledge versions/counts and persisted retrieval telemetry (outcomes, stop reasons, work/stage counters and restricted operations when recorded); query samples are omitted. Folder sizes include nested files. `pages.source: page-metadata` identifies `.mini-a-wiki-meta`, which is also used by freshly built V2 wikis; it does not identify the active retrieval mode. Page, link, heading, tag and alias statistics come from that metadata store and may differ from the V2 serving catalogue. When `pages.present` is false, zero metadata counts do not establish that the wiki is empty. `pages.recordVersions` counts metadata record formats, while `pages.versions` counts page frontmatter `version` values. These are offline snapshots: `manifest-present` does not establish integrity, freshness, runtime compatibility or successful fallback, and telemetry excludes unflushed activity. Missing telemetry does not mean zero queries. Unreadable metadata is reported in `warnings`.

Serving status labels describe the files inspected: `pointer-absent` means the requested current/previous pointer is missing; `schema-version-mismatch` and `parser-version-mismatch` compare the manifest with the versions expected by this utility (schema 3, parser 6). They do not test the active runtime. `artifactIntegrity: not-checked` makes the inspection limit explicit. These replace the older `v2-build-required`/`absent`, `reindex-required` and `incompatible-generation` labels; `pages.source` replaces `legacy-meta`. Existing count fields are retained.

### `utils/graphStats.yaml`

Also reports graph format version, deleted edge count, stored summary counts and semantic cache entries.

Given a `.mini-a-wiki-graph/graph.json` file, reports node/edge/community/surprise-link statistics — node counts by type, edge counts by type and provenance (`EXTRACTED`/`INFERRED`/`AMBIGUOUS`), per-node degree (top-N, average, max, isolated-node count, graph density), the largest communities, and the top cross-document surprise links by score.

```sh
ojob utils/graphStats.yaml file="/path/to/.mini-a-wiki-graph/graph.json"
ojob utils/graphStats.yaml file="/path/to/graph.json" top=5 __format=json
```

`graphStats.yaml` also accepts `key=<channel-key>` instead of `file` to read graph data already loaded into an oJob pipeline/channel (falls back to `__pm`/`__pm._map` when neither `file` nor `key` is given), which is how `utils/indexStats.yaml`-style tooling can chain into it in a larger pipeline.

### `utils/wikiGraph.yaml`

Export a wiki into a single, self-contained HTML constellation atlas. Open the file directly in a modern browser; it works offline without a server, CDN, model, or additional assets.

```sh
# Writes wiki-graph.html in the current working directory
ojob utils/wikiGraph.yaml dir="/path/to/wiki"

# Choose an output file (or an existing output directory) and title
ojob utils/wikiGraph.yaml dir="/path/to/wiki" output="/tmp/my-wiki.html" title="My knowledge atlas"
```

The atlas includes a starfield and force layout, wheel/pinch zoom, panning, draggable nodes, type colors and filters, relationship filtering, search, high-degree entry points, a node inspector with directional connection jumps, navigation history, neighborhood focus, random discovery, shareable node fragments, and PNG export. Inferred relationships use dashed lines. Pause/resume controls and reduced-motion preferences control layout animation. Search results and connection buttons provide keyboard navigation; shortcuts are `/` to search, `+`/`-` to zoom, `F` to fit, and `Esc` to clear selection when focus is outside an input or button. Search highlights matching stars without removing their context.

When `.mini-a-wiki-graph/graph.json` exists, the exporter reads that snapshot, retaining node types, properties, edge types, and provenance. Deleted records and dangling edges are excluded. An invalid graph fails with an error rather than silently switching sources. Regenerate the wiki graph first if you need current graph data; the exporter does not rebuild it.

Without a graph snapshot, it scans Markdown files recursively, reads YAML frontmatter titles/types/tags, and builds document links from `[[wiki links]]` and inline Markdown links. Wiki links prefer root-relative targets; Markdown links prefer paths relative to their source page. Extensionless links and folder `index.md` targets are supported. Hidden files/directories and symbolic links are skipped. This lightweight fallback ignores unresolved/external links and fenced/inline code; it does not perform semantic extraction, mount resolution, alias resolution, or full Markdown parsing. It embeds up to 1,200 characters of each page body for inspection. Graph exports embed all node properties, so the HTML contains that source data.

Rendering and layout run locally in the browser. Large graphs can take time to settle; pause the layout and use filters to explore them. Output parent directories must already exist; an existing output HTML file is replaced.

Validation:

```sh
python3 tests/wikiGraph.py
node tests/wikiGraphUI.js /tmp/my-wiki.html
```

The first command tests real oJob exports, output locations, graph filtering, safe JSON embedding, Markdown fallback, and empty/invalid input. The second uses DOM/canvas stubs to smoke-test interaction handlers; it is not visual browser verification. For manual QA, open the export, zoom/pan/drag, search and jump between connections, toggle filters and neighborhood focus, use Back, pause/resume, save a PNG, and check a narrow/mobile viewport.


### Importing public documentation and datasets

For a site whose controllers directory contains `deployment.md`, map the site
prefix to the root of the imported source directory.

```sh
ojob utils/wikiHydrate.yaml wikiroot=./wiki source=./controllers ingestmode=raw 'ingesturlroots={"/docs/controllers/":""}'
```

Keys are slash-delimited site prefixes. Values are source-relative directories.
The longest matching prefix wins. A unique file or directory index becomes
a local Markdown link. Fragments survive. The graph resolves the page once.
External, ambiguous and unknown destinations stay unchanged. No HTTP request
is made by the mapping. Authored landing pages remain protected.

CSV ingestion expects comma-separated records with a header row. Blank column
names become `column_1`, by position, and repeated names gain a suffix such as
`name_2`. Short rows get empty fields, extra fields get generated columns, and the
ingest log reports how many rows were uneven.
Quoted commas, multi-line fields and leading zeroes survive conversion.
Header-only files produce an empty array. A malformed record fails the source
and leaves its previous page intact. Rehydrate the original input to repair
old empty conversions, then reindex and reconcile the ontology. Historical
sealed Discovery snapshots are immutable. Use a fresh private state directory
to reacquire previously broken CSV snapshots.

With V2 indexing enabled, ontology reconciliation recognizes intact converted
JSON pages up to 2 Mi UTF-16 units. OpenAPI 3 operations, response codes and
local schema references yield at most 192 evidence spans per page. Flat
records with unique id, code or uid values yield up to 96 field spans per page.
Record IDs are scoped to the page. A country code alone does not establish a
cross-dataset identity. JSON pointers and enclosing prose headings are stored
in passage support. Suggestions remain candidates pending review. Use
`oaf -f tests/wikiPublicSources.js` and `python3 tests/wikiDiscoveryCoverage.py`
for the compact regression cases.

### `utils/wikiHydrate.yaml` and `utils/wikiDream.yaml`

Unlike the read-only utilities above, these two jobs **write** to a local filesystem wiki. They wrap the full ingestion and dream pipelines, followed by an offline compaction of the serving index, so the only required parameters are the wiki root and, for hydration, the source folder. Stop other readers and writers of the wiki before running them.

```sh
# Ingest ./docs into okts/docs (created when missing), then compact
ojob utils/wikiHydrate.yaml wikiroot=okts/docs source=./docs
ojob utils/wikiHydrate.yaml wikiroot=okts/docs source=./docs prune=true dream=true

# Reorganize an existing wiki (zip backup first), then compact
ojob utils/wikiDream.yaml wikiroot=okts/docs
ojob utils/wikiDream.yaml wikiroot=okts/docs semantic=true mode=ollama organize=topics
ojob utils/wikiDream.yaml wikiroot=okts/docs dreamwikimode=plan
```

- **Model**: `mode=` applies a mode preset (default `poweruser`; `mode=none` skips it), resolved exactly as the console does, from `mini-a-modes.yaml` plus `~/.openaf-mini-a_modes.yaml` and `~/.openaf-mini-a/modes.yaml`. An explicit `model=` overrides the preset, and `OAF_MODEL` is the fallback.
- **Semantic graph**: off unless `semantic=true`. Both jobs always pass an explicit `wikigraphsemantic`, because dream `apply`/`plan` would otherwise enable it implicitly. On hydrate, `semantic` applies to the graph build at ingestion finalization, and `dreamsemantic=` overrides it for a chained `dream=true`.
- **Dream modes**: `dreamwikimode` defaults to `reorg`, with `dreamwikireorg=true` and `dreamwikiapproval=auto`. `auto`, `plan`, `apply`, `repair`, `reindex`, `graph`, `indexes` and `ontology` are also accepted. `plan` and `ontology` skip compaction.
- **Backup**: before a mutating dream (`reorg`, `apply`, `repair`, `auto`), the whole wiki, including its hidden index and state folders, is zipped to `<wikiroot>.predream-<timestamp>.zip` beside it. If the backup fails, the dream does not start. Use `backup=false` to skip it.
- **Defaults**: `usewikigraph=true`, `wikiretrievalv2=true`, `wikitelemetry=true`, and `wikilexical` from `OAF_MINI_A_WIKI_LEXICAL` (otherwise English with ngrams, shingles, query expansion and pseudo-relevance feedback). `wikiretrievalconfig` comes from `OAF_MINI_A_WIKI_RETRIEVAL_CONFIG`. Hydrate also defaults to `ingestmode=auto`, `ingestlayout=source` and `wikimaxprompttokens=200000`.
- Other `mini-a-ingest` and Mini-A wiki/dream arguments (`ingestinclude`, `dreammaxsteps`, `dreamreport`, ...) pass through. `wikiaccess=rw` and `wikibackend=fs` are enforced. `dryrun=true` previews without writing, backing up or compacting. `compact=false` leaves the serving index as it is.
- The jobs load the `mini-a-*.js` libraries from the copy that contains them, so `ojob /path/to/mini-a/utils/wikiDream.yaml ...` uses that checkout from any working directory.
- Readers must use the same `wikiretrievalv2=true` and `wikilexical` settings; the jobs print a reminder.

### `utils/wikiQuery.yaml`

The read side of the same lifecycle (see the [quickstart](WIKI-QUICKSTART.md)). It opens an existing wiki **read-only** with the `wiki` mode preset and the retrieval defaults the two jobs above publish with, then starts the console, the web UI (`web=true` or `onport=`) or a one-shot `goal=`. It never creates a wiki and refuses an empty one.

```sh
ojob utils/wikiQuery.yaml wikiroot=okts/docs
ojob utils/wikiQuery.yaml wikiroot=okts/docs web=true onport=8888
ojob utils/wikiQuery.yaml wikiroot=okts/docs goal="How does compaction work?"
```

All three jobs are also reachable from the `mini-a` command: `mini-a wikihydrate=true ...`, `mini-a wikidream=true ...` and `mini-a wikiquery=true ...` (aliases `--wiki-hydrate`, `--wiki-dream`, `--wiki-query`). They take the same arguments, and cannot be combined with each other or with `wikiman`, `modelman`, `memoryman`, `dream`, `workermode`, `exec` or `agent`; `web`, `onport` and `goal` are accepted only by `wikiquery`.

Validation: `ojob tests/wikiUtilsJobs.yaml`.
## Examples

```sh
# Local writable wiki
mini-a usewiki=true wikiaccess=rw wikibackend=fs wikiroot=./wiki

# Static read-only wiki
mini-a usewiki=true wikibackend=http \
  wikiurl=https://docs.example/wiki wikiindexdir=/var/cache/mini-a/wiki

# Static wiki with a bearer token kept out of command history
export OAF_MINI_A_WIKI_SECRET='...'
mini-a usewiki=true wikibackend=http wikiurl=https://docs.example/wiki

# S3 read-only consumer using a single artifact bundle
mini-a usewiki=true wikiaccess=ro wikibackend=s3 wikibucket=team-wiki \
  wikis3artifactprefix=published/ s3artifactbundle=true
```
## Ingest repository documentation and code

Prepare a directory containing one subdirectory per repository. Use reviewed source
snapshots, without credentials, private configuration, dependencies or build products.
For a single repository root, add `ingestreponame=my-project`. Otherwise the first
component of each relative source path identifies its project. Keep the same root,
layout and project names across refreshes.

A question that names one configured `ingestreponame` searches only that repository.
A name taken from a folder favors that folder without excluding others, because
words such as `docs` or `test` can have their ordinary meaning. To limit searches
to one repository in a collection, ingest each repository separately with its own
`ingestreponame`. Reindex an existing wiki once to record its configured names.

```sh
ojob mini-a-ingest.yaml ingestsource=./snapshots wikiroot=./knowledge \
  ingestrepository=true ingestsection=repos ingestmode=raw ingestmaxfilekb=4096 \
  ingestdryrun=true
```

Check the proposed files and size exclusions. Remove `ingestdryrun=true` to apply.
For subsequent refreshes, preview with `ingestprune=true ingestdryrun=true` before
applying deletions. Missing files must represent genuine removals from a complete
snapshot. Source refresh does not fetch updates to local Git checkouts.

Repository mode is opt-in. It keeps Java, Go, JavaScript, TypeScript, Python,
Ruby, Rust, C/C++, shell, Dockerfile and YAML sources in literal fences. It also
accepts extensionless names under `bin/` as shell sources. Files with binary
content are skipped and logged. YAML is preserved as
code instead of converted to records. The default 512 KiB per-file limit still
applies unless overridden. Each page retains its relative source and source hash.
A new authored `index.md` becomes a searchable `source-index.md`, leaving folder
navigation to the wiki. Explicit `ingestindexpolicy=preserve` keeps the standard
navigation-only behavior. Existing owned landing pages stay in place when changing
policy. Review `retained_managed_indexes` or build a fresh wiki for migration.

```sh
ojob utils/wikiOps.yaml wikiroot=./knowledge wikiaccess=rw confirm=true \
  operation=graph.build wikigraphreconcile=lexical
ojob utils/wikiOps.yaml wikiroot=./knowledge wikiaccess=rw confirm=true \
  operation=ontology.reconcile
```

Repeat reconciliation until pending reaches zero. Inspect skipped pages and remaining
dangling links. Graph reports distinguish processed inventory, cached pages and
`structuralProcessed` extraction work. Reconciliation checks the complete vocabulary
for affected neighbors. Search reserves bounded passage candidates for named projects
and code identifiers. Project hints affect ranking only. They never grant access.

For one-shot [CLI retrieval and optional model reranking](WIKI-DISCOVERY.md#use-repository-retrieval-from-mini-ayaml),
set `usewiki=true wikirepositoryretrieve=local`.
For the full local scoring profile, use the [repository retrieval options](WIKI-DISCOVERY.md#enable-repository-scoring)
on `wiki.retrieve`. Repository-only V2 indexes automatically use repository,
structured and lexical scoring for primary passage retrieval. Set
`repositoryBlocks` and `repositoryNeighbors` to `true` for additional context. Use the same options for
collection and final retrieval. Model planning and excerpt ranking require
separate calls and authorization.

The page ontology suggests up to five declarations plus one dependency and one
literal mapping per code page. Recognizers cover Go, Java, JavaScript, C headers
and sources, shell and YAML. These are syntax-based candidates with passage offsets.
Review the quoted lines before promotion. Comments, shadowed names, overloads and
conditional imports can be ambiguous. No source code is executed. LLM-assisted
Discovery is separate and requires an authorized model and profile. Wiki model
calls have a 60-second timeout capped by the remaining run budget.

Run `oaf -f tests/wikiRepository.js` to exercise capture, retrieval, edits and deletion.

# Wiki incremental knowledge

Wiki stores its private, content-addressed manifest under the index cache as
`.mini-a-wiki-state/manifest.json`; it is excluded from page search. Sources are split at
headings (then paragraphs only when a section is too large), so hashes, provenance and token
estimates are tracked per section. A later ingest reuses matching normalized chunks even when
they moved in the document. Missing/corrupt state safely starts fresh; read-only wikis never
attempt to create it.

`ingestmode=auto` is deterministic-first and is the default: well-structured Markdown is
normalized without a model call. Use `normalize` or `raw` to avoid distillation calls, and
`distill` to preserve legacy LLM distillation. `wikillmbudget`, `wikiingestbudget`,
and a positive `wikimaxprompttokens` defer over-budget ingestion work. With the default
`wikimaxprompttokens=0`, a context-limit error triggers bounded split-and-synthesize
recovery, controlled by `wikiingestmaxcalls` (default 32; 0 disables recovery).
The ingest source reader also extracts text from DOCX/DOC, XLSX/XLS, PPTX/PPT, RTF and PDF
through Tika, and describes PNG/JPEG through the configured vision model. Extraction
failures and truncated documents leave their source pages untouched. The default
`ingestmaxfilekb=512` input limit applies to these formats.
Other passive structured formats advertised by oafp are converted to Markdown with
a JSON code block before the normal wiki writer stores a `.md` page. Uncached image inspection
uses the vision model even in `normalize` and `raw` modes. Images and later
distillation share one operation budget and actual-call count. A zero budget defers
uncached images; dry-run never calls a provider or writes extraction caches. Deferral
preserves the last destination page.

Copilot image inspection and wiki ingestion use a fresh session with built-in tools
disabled and no registered custom tools. Mini-A strips tool request parameters and
configured skill directories from nested Copilot `options`. Image requests use the
default agent mode and preserve the original model configuration and Copilot
managed-settings preference.

Successful image descriptions are cached privately under
`.mini-a-wiki-ingest/extractions/<scope>/<sourceKey>.json`, using the raw image digest,
effective non-secret visual-model settings and extraction version. Credential changes
alone do not invalidate this cache. Image bytes are checked before and after extraction
and again before publication or pruning; prune checks never invoke vision. The existing
extracted-text hashes and page ownership signatures remain unchanged. `ingestforce=true`
refreshes an image once per source per run and still obeys budgets and edit protection.

Vision input estimates use the wiki token estimator over the prepared prompt, detail
and transmitted image representation, plus a one-fifth output reserve. These are budget
estimates, not provider-billed token usage. `wikimaxprompttokens` applies separately to
the textual prompt, so an encoded image does not consume that text-only cap. Factory-created
vision and distillation clients are closed after use; caller-injected clients retain their
conversations and remain open.

```sh
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=/tmp/wiki ingestmode=auto
mini-a dream=true usewiki=true dreamwikimode=plan
```

### YouTube captions and MCP tool results

A supported YouTube video URL imports existing captions. Set `ingestlang` to choose
the caption language (English by default). Use `ingesttype=youtube` with a bare
video ID, or `ingesttype=url` to read the webpage. Repeated imports of the same
video and language update one wiki page.

```bash
ojob mini-a-ingest.yaml ingestsource='<youtube-video-url>' ingestlang=pt wikiroot=/tmp/wiki
ojob mini-a-ingest.yaml wikiroot=/tmp/wiki ingesttype=mcp ingestsource=math \
  'mcp=(id:math,type:ojob,options:(job:mcps/mcp-math.yaml))' \
  ingesttool=calculate 'ingestargs={"operation":"add","values":[10,5]}' ingestmode=normalize
```

For MCP, `ingestsource` selects a configured connection ID and `ingesttool` selects
an advertised tool. Supply arguments as a JSON or SLON object. The whole result is
imported by default. To keep specific fields, provide an array of Studio field
paths such as `ingestselection='[[0,"rows","title"]]'`. The first path component
selects a content block. A path through an array selects fields from every item.

MCP dry-run validates the connection, tool and arguments without invoking the
tool. The result size, available fields and page changes are known only after a
call. Each explicit import can affect the connected system. After a timeout,
check that system before calling again. Equivalent arguments and selection use
the same page. Set `ingestsourceid` to keep one page while changing the arguments.

The console, TUI and web sessions use the same command with launch-configured
connections. For example, enter
`/ingest math type=mcp tool=calculate args='{"operation":"add","values":[10,5]}' dryrun`
or `/ingest "<youtube-video-url>" lang=pt`.
For `wikiOps` operation `ingest.run`, pass `source`, `type`, `lang`, `tool`,
`args` and `selection` in the operation parameters. `wikiHydrate` takes
`source` plus the same prefixed job options shown above.

### S3 and HTTP Browse ingestion

Use a bucket and prefix directly with the S3 oPack, or use the HTTP Browse API
provided by oJob-common for a generic `S3Browse` mount. The HTTP API serves
directory listings and original bytes. The browser URL in `ingestsourcelinks`
is the URL readers use to open the original, including any external proxy path.

```sh
ojob mini-a-ingest.yaml ingestsource=s3://my-bucket/engineering/manuals/ \
  ingestsourceid=engineering wikiroot=./wiki ingestmode=normalize \
  'ingestexcluderegex=["(^|/)drafts/","[.]bak$"]' \
  'ingestsourcelinks={"browser":"https://docs.example.com/files","prefix":"engineering","raw":true}'

ojob mini-a-ingest.yaml ingesttype=s3browse \
  ingestsource=https://internal.example.com/api/browse ingestbrowsemount=/files \
  ingestbrowseprefix=manuals ingestsourceid=engineering-browser wikiroot=./wiki \
  'ingestsourcelinks={"browser":"https://docs.example.com/files","raw":true}'
```

With direct S3, optional `ingestendpoint` and `ingestregion` configure the
source connection. Set `MINIA_INGEST_ACCESS_KEY` and `MINIA_INGEST_SECRET` as
a pair for explicit credentials. Omit the endpoint to use AWS S3 and omit the
credentials to use the S3 oPack's AWS provider chain or anonymous access for a
custom S3-compatible endpoint. Use `MINIA_INGEST_AUTHORIZATION` for an
authenticated Browse API. S3 access settings for the destination wiki use the
separate `wiki*` arguments.

Use `ingestexcluderegex` for a JSON or SLON array of regular expressions on
source-relative paths. Both examples match draft directories and backup files.

```sh
# JSON
ingestexcluderegex='["(^|/)drafts/","[.]bak$"]'

# SLON
ingestexcluderegex='["(^|/)drafts/" | "[.]bak$"]'
```

`ingestexclude` continues to accept comma-separated substrings. Remote sources evaluate exclusions before fetching object bytes.
Direct S3 rechecks the live inventory before pruning. Browse API imports retain
pages whose source is absent from the listing because that API can hide
objects through route restrictions.

In Wiki Studio, choose **S3 bucket** or **oJob Browse API** under **Add source**.
Use **Advanced options** to edit the regex array or enter optional connection
credentials. Preview and import use the same staged revision. To refresh, use
**Update source** in the source library. Configure `MINIA_STUDIO_SOURCE_SECRET`
on the server if Studio should retain supplied credentials in its encrypted
secret store between updates. For a private endpoint or a development HTTP
server, set `MINIA_STUDIO_SOURCE_ORIGINS` to a comma-separated list of trusted
origins, including ports where applicable. When enabled in the import form,
raw links use the S3 browser's `?raw=true` behavior.

### AsciiDoc and relative includes

Install the Asciidoc and Tika (20261217 or newer) oPacks to import `.adoc`, `.asciidoc`, or
`.asc` as Markdown. For an extensionless document URL use
`ingestformat=asciidoc` or select **AsciiDoc** as the Studio webpage format.
Relative `include::` directives resolve from the including file within the
selected collection. A single plain-text MCP result can also be marked as
AsciiDoc when preparing it in Studio. Excluded files cannot supply includes. The parent
reprocesses when an included file changes, including nested dependencies.
A missing required file, excluded include or cycle keeps the previous wiki
page and reports the include chain. To include siblings in Studio, upload
the containing folder or a ZIP with their relative paths.

### Original file and artifact citations

Unrestricted wiki MCP search, read, and Retrieval V2 evidence use the original
source path to build `sourceUrl`. The path is relative to the selected browser
mount. For direct S3, `ingestsourcelinks.prefix` is the bucket prefix that
the browser serves. For Browse API ingestion, it is relative to the API's
configured mount. Enable `raw` only for routes that allow direct downloads.
The links use the original extension, case and encoded filename. Restricted
MCP retrieval uses opaque references.

Set `OAF_MINI_A_WIKI_SOURCE_LINKS` to a JSON/SLON map on the serving MCP
process to override browser settings or attach artifact links without
reingesting. Use the ingestion result's `source_mapping_id` as the map key.
For Studio sources the key is `<wiki-id>--<source-id>`. Artifact entries use
the original path, including the ingestion prefix.

```json
{
  "engineering": {
    "browser": "https://docs.example.com/files",
    "prefix": "engineering/",
    "raw": true,
    "ecr": {
      "prefix": "engineering/registry-docs/",
      "browser": "https://docs.example.com/ecr"
    },
    "artifacts": {
      "engineering/manuals/package.adoc": {
        "type": "codeartifact",
        "browser": "https://docs.example.com/packages",
        "domain": "builds",
        "repository": "releases",
        "format": "maven",
        "namespace": "org.example",
        "package": "example-app",
        "version": "1.0"
      }
    }
  }
}
```

The same source mapping in SLON.

```text
(engineering: (
  browser: "https://docs.example.com/files",
  prefix: "engineering/",
  raw: true,
  ecr: (prefix: "engineering/registry-docs/", browser: "https://docs.example.com/ecr"),
  artifacts: ("engineering/manuals/package.adoc": (
    type: codeartifact,
    browser: "https://docs.example.com/packages",
    domain: builds,
    repository: releases,
    format: maven,
    namespace: org.example,
    package: example-app,
    version: "1.0"
  ))
))
```

The ECR prefix rule follows the browser's S3 description convention
`<prefix><repository>.md`. For an exact ECR entry, supply `type: "ecr"`,
`repository`, and optionally `digest`. CodeArtifact also accepts `asset`
when `version` is supplied. For a mapped artifact, `sourceUrl` is the
artifact page and `originalUrl` opens the source document. `rawUrl` is the
optional download. Existing `wikisourceurl` templates still supply citations
for pages without an original or artifact URL.

### Dream planning

Dream plans are strictly zero-LLM: they report dirty/affected candidates and estimated calls
and tokens. Runtime semantic extraction starts with title, headings, tags, links, identifiers,
and section digests; it asks for selected context only when the extractor requests it. Search
retains page compatibility while adding deterministic title/path/heading/recency score details
with `debug=true`; `assembleContext()` returns token-bounded chunk context. With
v2 off, these can be ingestion inputs rather than quotations from the distilled
page: `origin`, `evidenceRole`, `quotationStatus` and `sourceLocatorStatus` make
that boundary explicit. Legacy `path`/`anchor` remain navigation mappings, and
`scoreOrigin` identifies the inherited parent-page score. No wiki line/revision
citation is invented for source text. Search/state failures return an explicit
failure envelope with `chunks: []`. V2 defaults to exact current wiki-page passages.
Set
`wikitelemetry=true` to retain separate aggregate search/result counters (no query hashes or text by
default). V2 can explicitly opt into bounded question samples through its validated
advanced configuration; see the retrieval v2 privacy and retention contract.
# Bounded agentic retrieval

`wiki op="retrieve" query="..."` composes the established Wiki primitives
into a bounded Query → Search → Inspect → Expand → Synthesize-preparation workflow. It
returns compact evidence entries, source citations, line ranges, ranking score
components, and used-versus-configured budgets; it does not return whole Wiki
content or generate an ungrounded answer.

Optional bounds are `maxCandidates`, `maxInspected`, `maxGraphExpansion`, and
`maxBytes`. Set `expandGraph=true` to spend the separate graph-expansion budget
on backlinks, graph neighbors, and eligible mounted Wiki relations. Native
Lucene score is retained where available; structural relevance is shown
separately, so selection remains deterministic and inspectable.

## Safe repeated ingestion

If ingestion reports `serving-verification-failed: invalid-backlink-postings`, inspect
`verification.details` in the operation result. It identifies the first mismatching
generation, target, source page, and top-level fields, with expected/actual values
capped at 2,048 characters each. These diagnostics also appear when resuming a
pending recovery; no debug flag is required. Keep the wiki and its recovery journal
for investigation. `debugch` records model traffic, and the direct console `/ingest`
path does not initialize the agent audit channel, so an ingestion with no model
calls need not produce either `debugch` or `auditch` files.

Ingestion is an upsert by default. `ingestprune=false` reports missing sources and
preserves their pages; a successful upsert does not claim that the wiki mirrors the
source. `ingestprune=true` reconciles only artifacts owned by the same destination,
origin and section. Individual URL sources reject prune because they are not a site
inventory. `ingestsourceid` supplies a stable logical origin when moving a folder;
keep the destination section stable too. Repository commits are version information,
not new origin identities.

Preview, reconcile, and explicitly authorize a confirmed empty source:

```sh
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=normalize ingestprune=true ingestdryrun=true
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=normalize ingestprune=true
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=normalize ingestprune=true ingestallowemptyprune=true
```

A missing/inaccessible folder is never an empty inventory. Listing errors, changed
filters or size limits, local edits, failed writes and budget deferrals block prune.
Present excluded, oversized, empty or unreadable files are preserved. The additional
empty authorization applies only after complete discovery of an empty folder.
Inventory revalidation detects changes before deletion; it does not make the source
filesystem an atomic snapshot. Do not modify the source during reconciliation.

All modes rebuild complete pages. For text sources, `normalize`, `raw`, and structured
`auto` use no model. Distillation receives every current source chunk, including after section
removals or `ingestforce=true`. Prompt overhead counts toward `wikimaxprompttokens`
and `wikiingestbudget`/`wikillmbudget`. By default, a context-limit error
triggers split-and-synthesize recovery; if recovery cannot finish, ingestion
defers the source without replacing its page. Force does not authorize deletion, bypass read-only
access, override edits, or waive budgets.

Mappings and meaningful page signatures protect manual edits and dream changes.
Conflicts preserve pages, prevent destructive work, and return unsuccessful results.
Resolve a conflict by reviewing and restoring the last ingestion-managed version,
or preserve the edited page separately and remove the managed destination using wiki
tools before retrying. Never discard the manifest to bypass ownership protection.

For non-model text imports (`raw`, `normalize`, and the deterministic branch of
`auto`), retain the source's front-matter `description` when present. Otherwise
use a short excerpt of the first prose sentence, up to 160 characters; headings,
lists, tables and code do not become summaries. The generated index's **Summary**
column reads that description. The page body and model-generated descriptions
are unaffected.

Choose **Folder indexes** in Wiki Studio or pass `indexpolicy=preserve|manage`
to `/ingest` (`ingestindexpolicy` for the standalone job). This choice is
independent of how ordinary pages are processed.

- **Preserve source indexes** (default): a supplied `index.md` is its folder's
  landing page. Keep the Markdown body and links verbatim and fill in missing
  wiki metadata. Mini-A generates catalogs for folders without a source index.
  Preserved indexes retain their folder paths even if ordinary pages are
  flattened. Preview reports relative links that may no longer work; it does not
  rewrite them. Re-ingestion and Dream do not rework these links or regenerate
  the authored index.
- **Let Mini-A manage indexes**: Mini-A builds and refreshes the navigation.
  Incoming `index.md` files are ordinary pages, not landing pages. Changing
  this setting does not remove or convert a previously imported landing page.

If an existing destination index would be replaced, preview reports
`index_replacements`. In an interactive console, `/ingest` can ask to approve
each replacement. For an explicit command, preview and pass the reported IDs:

```text
/ingest "./docs" "Docs" dryrun
/ingest "./docs" "Docs" replaceindex=<preview-id>
```

For the standalone job, use `ingestreplaceindex=<preview-id>`; separate multiple
IDs with commas. Approval is specific to the source, target path, and both
revisions. Preview again after a change. `ingestforce` alone never overwrites an
index conflict. Indexes owned by another import require a different section or
manual resolution. A local edit does not block unrelated imports while the
source index is unchanged. If an older import used a suffixed filename, the
prior copy is reported as retained; it is not deleted or rewritten.
The result reports the backup ID; the previous Markdown is
stored in the `content` field of
`<wiki index root>/.mini-a-wiki-ingest/index-backups/<id>.json`. To restore it,
use the wiki editor to replace that exact page with the saved Markdown. Removing a
source index does not prune the landing page automatically.

For ordinary pages, ingestion tracks resolved source links as well as source content. Adding a missing
link target refreshes unchanged referring pages under the normal transformation
budgets and ownership checks. Unrelated new sources do not trigger those refreshes.
Older manifest records with resolved local links refresh once to establish tracking;
this can require model calls for distilled pages. Manual edits remain conflicts.

Moved pages with a unique unchanged ingestion binding are located and rebound;
rewritten content or multiple bindings remain conflicts. New naming collisions use
deterministic suffixes; a source index may occupy its exact landing path only under the ownership rules above.

The versioned manifest is the applied-state authority. The old ledger is read only
for conservative migration; it is not updated as a separate authority. Present legacy
records migrate only when the old origin key, expected destination and page provenance
match. Full-source reprocessing repairs partial legacy chunk lists. A pre-migration
state copy is kept under `.mini-a-wiki-ingest/pre-migration.json`. Ambiguous legacy
records remain unresolved and are never automatically deleted. Corrupt manifests
fail closed: restore a verified backup and retry after review.

A journal records prepared operations, page application, manifest commitment and
pending finalization. Re-run ingestion after an interruption to retry safely;
already applied replacements and absent deletions are recognized. Finalization
failure is retried without redistilling committed sources. The journal contains source
text and wiki metadata: protect it with the same filesystem access as the wiki.
Do not edit managed pages or state while recovery is pending; changed preconditions
cause a conflict rather than silently overwriting them. State replacement requires
atomic rename support; unsupported filesystems return a persistence failure.

Ingestion and other Mini-A writers sharing the same local wiki or index
directory use the same filesystem lock. Ingestion rechecks ownership at each
page mutation. S3 and Elasticsearch use native conditions for individual pages.
Each remote index directory still holds its own manifest and recovery journal,
so use one ingestion owner for a remote wiki when writers use independent index
directories. Direct filesystem writes can bypass Mini-A's lock.
The console's existing manager is reused and never closed by ingestion.

Dry-run reports `planned_writes`/`planned_removals`, conflicts and budget estimates;
`written`/`removed` contain only applied operations. It calls no LLM and creates no
filesystem destination files, logs, timestamps or migration state. Standalone remote
dry-run requires an already supplied manager; it refuses to initialize a remote
artifact cache. Temporary source clones/downloads are isolated and cleaned.

Results expose `status` (`complete`, `noop`, `planned`, `partial`, `blocked`, `failed`),
`ok`, `sync_complete`, scope, discovery completeness, missing sources, blocked prune,
conflicts, deferrals, invalidated derivatives and recovery state. Wrappers return a
nonzero exit status for unsuccessful requested work. Dry-run never claims applied
synchronization. Explicit `wikiaccess=ro` is preserved by all entry points.

Current chunk membership and generation checks prevent retired ingestion chunks from
returning through context assembly. Pending journals suppress affected page chunks.
Reference-aware cleanup preserves shared records. Known dependent summaries and facts
are invalidated; graph page hooks clear page-owned semantic caches. Artifacts without
sufficient provenance, manual links, and copied facts in legacy pages are preserved:
this is not a guarantee of removing every historical semantic copy. No global semantic
consolidation is launched to perform deterministic reconciliation.

A legacy source hash proves source provenance, not the absence of later manual edits.
Migration adopts a page signature only from a saved last-write signature or a complete
reproducible deterministic page with matching generated metadata. Legacy distillations
without such proof remain replacement conflicts. Review and preserve the legacy page
separately, remove the old mapped destination with wiki tools, and retry to reconstruct
from the complete source. This conservative conflict is necessary because historical
LLM output cannot be reproduced reliably to prove ownership of its current contents.


See [retrieval v2 status](WIKI-RETRIEVAL-V2.md) for contract repairs and outstanding architecture work.

## Compacting a local wiki for read-only use

Stop other processes reading or writing this wiki before applying compaction.
With `wikiaccess=rw` and `wikiretrievalv2=true`, use:

```text
/wiki compact
/wiki compact offline=true
```

The first command previews currently unreachable generation directories and blocks
without rebuilding or deleting them. The second rebuilds the active index as a
base generation, then reclaims unreachable serving artifacts. Preview candidates
can differ from the post-rebuild collection. Publication locking coordinates
writers, but does not track readers in other processes; `offline=true` confirms
they have stopped. Read-only managers and non-local/archive backends are rejected.

The same maintenance is available without a model, from the package directory:

```sh
ojob utils/wikiCompact.yaml dir=/path/to/wiki
ojob utils/wikiCompact.yaml dir=/path/to/wiki apply=true offline=true
```

Pass the same `wikilexical` and `wikiretrievalconfig` settings used by the publisher
for this writable maintenance operation. Check `ok: true` before reopening with
`wikiaccess=ro`. Read-only V2 readers adopt the published index analysis by default;
`wikiretrievalconfig="(readPolicy: strict)"` instead requires matching reader settings.
Compaction retains the previous generation and its complete dependency lineage,
as well as locally tracked readers. It preserves Markdown, graph, metadata,
knowledge/ingestion state, legacy indexes and downloaded bundle caches. Pending
or corrupt ingestion journals block compaction. This is conservative serving-index
compaction, not a smallest-possible archive or general hidden-folder purge; no
Lucene force-merge is performed. Failed collection reports its error and can be
retried; the rebuilt index may already have been activated.

## Programmatic compatibility APIs

Some helpers are available to embedded OpenAF consumers without a console command:
`knowledgeStats`, `knowledgeRecordDerivative`, `knowledgeGetDerivative`, and
`knowledgeReconcileDerivatives`. They remain tested APIs; absence of a console or
MCP caller does not make their persisted state disposable. Derivative registration
requires valid source support; reconciliation defaults to a report and requires
explicit approval to apply. These APIs do not replace ingestion or Dream workflows.

`MiniAWikiRetrievalV2.lookupMoveLinks(snapshot, path)` remains a low-level lookup
for callers holding an acquired generation. Its `moveReverse` data is also used by
managed moves. `/graph answer` remains a compatibility wrapper around graph
retrieval: prefer `/graph retrieve` when requesting evidence; neither synthesizes
an answer with an LLM.

Context reuses valid page metadata for mount descriptions and skips page reads
when a description is explicitly configured. Page counts still use current backend
listings so newly added, unpublished pages are not hidden by an old search generation.
S3 existence checks use metadata-only HEAD requests when the installed S3 client
supports them, with GET compatibility for older clients. Direct page reads still
fetch the current body before slicing; the scan cache described above does not
change that freshness contract.


## Model prompt and operation limits

These settings appear in console help and in `ojob mini-a-ingest.yaml -jobhelp`.
Operation budgets cover vision extraction and distillation estimates, including
prompt overhead and estimated output. The distillation call limit is per source;
these settings do not cap all model activity across a session.

| Parameter | Type | Default | Behavior |
| --- | --- | --- | --- |
| `wikimaxprompttokens` | number | `0` | Zero/unset tries the complete source then splits on provider context overflow. Positive values impose a hard estimated input cap and defer oversized sources. |
| `wikiingestmaxcalls` | number | `32` | Maximum distillation model calls per source, including failed attempts and synthesis. `0` disables recovery after the initial call. |
| `wikillmbudget` | number | `-1` | Fallback estimated input-plus-output token budget for one ingestion invocation; negative/unset means unlimited. |
| `wikiingestbudget` | number | fallback | A nonnegative value overrides `wikillmbudget` for ingestion; `0` defers uncached image extraction and distillation work. Negative/unset values use the fallback. |
| `wikidreambudget` | number | not enforced | Reserved by the budget helper; the current dream runner does not use it. Use `dreammaxsteps` for the auto/reorg step budget. |
| `dreamwikimaxaffected` | number | `100` | Bounds the affected-page set in dream plan/dry-run previews. |
| `wikimetacache` | boolean | `true` | Cache parsed page metadata; `false` reads metadata afresh. |
| `wikigraphautosave` | string | `always` | Graph persistence policy: `always`, `debounced`, or `off`. |
| `wikigraphsavedebouncems` | number | `5000` | Delay in milliseconds for debounced graph saves. |

These examples run ingestion with automatic recovery, an explicit prompt cap, or
recovery disabled. Add `ingestdryrun=true` to preview without model calls or page writes:

```sh
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=distill wikimaxprompttokens=0 wikiingestmaxcalls=32
# Enforce a hard prompt cap instead:
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=distill wikimaxprompttokens=12000
# Try the complete source once with recovery disabled:
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=distill wikiingestmaxcalls=0
```

The budget is local to each ingestion invocation, rather than shared across
independent ingestion or dream operations. `ingestforce=true` does not bypass it.
The source contains `wikilintstreamthreshold` and `wikilintmaxpairs` configuration
plumbing, but current lint does not consume those values. They are not supported
lint tuning controls. `dreamwikilevel` has no implementation; select supported
operations with `dreamwikimode`. The legacy `dreamwikiminpages` option is ignored;
index finalization runs regardless of page count.

## Optional incremental graph reconciliation

`wikigraphreconcile=lexical` connects grounded concepts across ingestion batches.
The default is `off`; `wikigraphsemantic` keeps its existing extraction meaning.
`graph upgrade` reconstructs and enriches the graph from current wiki Markdown
without original sources, using a verified staging graph and retained predecessor.
See [Wiki Graph v2](WIKI-GRAPH-V2.md) for settings, diagnostics, budgets, preview,
resume, rollback and the independent embedding/LLM opt-ins.
