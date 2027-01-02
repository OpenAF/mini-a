# MCPs

## Catalog

| Name       | Description                     | Type             | oPack      | Location                           |
|------------|---------------------------------|------------------|------------|------------------------------------|
| mcp-decide | Stateless choice, boolean and ordinal score decisions | STDIO/HTTP | Updated OpenAF | [mcp-decide.yaml](mcp-decide.yaml), [Guide](../docs/DECISIONS.md) |
| mcp-db     | Database access MCP             | STDIO/HTTP       | (included) | [mcp-db.yaml](mcp-db.yaml)         |
| mcp-email  | Email sending MCP               | STDIO/HTTP       | (included) | [mcp-email.yaml](mcp-email.yaml)   |
| mcp-es-search | ElasticSearch/OpenSearch full-text search MCP | STDIO/HTTP | ElasticSearch | [mcp-es-search.yaml](mcp-es-search.yaml) |
| mcp-file   | Local file management MCP       | STDIO/HTTP       | (included) | [mcp-file.yaml](mcp-file.yaml)     |
| mcp-notify | Notification MCP (Pushover)     | STDIO/HTTP       | ```opack install notifications``` | Provided by the `notifications` oPack (see its documentation) |
| mcp-net    | Network utility MCP             | STDIO/HTTP       | (included) | [mcp-net.yaml](mcp-net.yaml)       |
| mcp-fin    | Yahoo Finance market data MCP   | STDIO/HTTP       | (included) | [mcp-fin.yaml](mcp-fin.yaml)       |
| mcp-kube   | Kubernetes management MCP       | STDIO/HTTP       | (included) | [mcp-kube.yaml](mcp-kube.yaml)     |
| mcp-time   | Time and timezone utility MCP   | STDIO/HTTP       | (included) | [mcp-time.yaml](mcp-time.yaml)     |
| mcp-random | Random data generation MCP      | STDIO/HTTP       | (included) | [mcp-random.yaml](mcp-random.yaml) |
| mcp-ch     | Data channel MCP (STDIO/HTTP)   | STDIO/HTTP       | (included) | [mcp-ch.yaml](mcp-ch.yaml)         |
| mcp-ssh    | SSH execution MCP (secure exec) | STDIO/HTTP       | (included) | [mcp-ssh.yaml](mcp-ssh.yaml)       |
| mcp-shell  | Local shell execution MCP       | STDIO/HTTP       | (included) | [mcp-shell.yaml](mcp-shell.yaml)   |
| mcp-mini-a | Mini-A agent runner MCP         | STDIO/HTTP       | (included) | [mcp-mini-a.yaml](mcp-mini-a.yaml) |
| mcp-wiki   | Mini-A wiki knowledge base MCP with hierarchy navigation (discovery/read) | STDIO/HTTP | (included) | [mcp-wiki.yaml](mcp-wiki.yaml) |
| mcp-wiki-safe | Mini-A wiki MCP restricted to opaque-reference search and bounded read excerpts (safe for untrusted clients) | STDIO/HTTP | (included) | [mcp-wiki-safe.yaml](mcp-wiki-safe.yaml) |
| mcp-wiki-edit | Read and edit one Mini-A wiki, with a revision check on every page change | STDIO/HTTP | (included) | [mcp-wiki-edit.yaml](mcp-wiki-edit.yaml) |
| mcp-wiki-ops | Mini-A wiki maintenance MCP (lint and readwrite operations) | STDIO/HTTP | (included) | [mcp-wiki-ops.yaml](mcp-wiki-ops.yaml) |
| mcp-skills | [Virtual skill library](../docs/VIRTUAL-SKILLS.md) with context/search/recommend/open/read/related/compose and optional [revision-bound native retrieval](../docs/NATIVE-SKILLS.md#direct-lookup-on-openaf-t8) (`skillsmcpdirect=true`) | STDIO/HTTP | (included) | [mcp-skills.yaml](mcp-skills.yaml) |
| mcp-skills-safe | Virtual skill-library MCP restricted to opaque-reference search/open/read/related (safe for untrusted clients) | STDIO/HTTP | (included) | [mcp-skills-safe.yaml](mcp-skills-safe.yaml) |
| mcp-a2a    | A2A agent bridge MCP (consume external A2A agents as tools) | STDIO/HTTP | (included) | [mcp-a2a.yaml](mcp-a2a.yaml) |
| mcp-aws-athena | AWS Athena query MCP (run queries sync or async, poll status, fetch results) | STDIO/HTTP | AWS | [mcp-aws-athena.yaml](mcp-aws-athena.yaml) |
| mcp-workiq | Microsoft WorkIQ with delegated OAuth and protected credentials | STDIO/HTTP | Updated OpenAF | [Setup](../docs/WORKIQ.md) |
| mcp-proxy  | MCP proxy aggregating multiple downstream MCP connections | STDIO/HTTP | (included) | [mcp-proxy.yaml](mcp-proxy.yaml) |
| mcp-oaf    | OpenAF / oJob / oAFp documentation MCP | STDIO/HTTP | (included) | [mcp-oaf.yaml](mcp-oaf.yaml)       |
| mcp-oaf-browse | Generic browse MCP backed by the oJob-common HTTP Browse API | STDIO/HTTP | (included) | [mcp-oaf-browse.yaml](mcp-oaf-browse.yaml) |
| mcp-oafp   | OpenAF processor (oafp) runner & docs MCP | STDIO/HTTP | (included) | [mcp-oafp.yaml](mcp-oafp.yaml)   |
| mcp-office | Office file utilities (XLSX/DOCX via plugin-XLS) | STDIO/HTTP | plugin-XLS | [mcp-office.yaml](mcp-office.yaml) |
| mcp-pass   | MCP passthrough/merge server    | STDIO/HTTP       | (included) | [mcp-pass.yaml](mcp-pass.yaml)     |
| mcp-rss    | RSS discovery and retrieval MCP | STDIO/HTTP       | (included) | [mcp-rss.yaml](mcp-rss.yaml)       |
| mcp-s3     | S3 object storage MCP           | STDIO/HTTP       | (included) | [mcp-s3.yaml](mcp-s3.yaml)         |
| mcp-telco  | Telecommunications utilities MCP (country codes, phone number info) | STDIO/HTTP | (included) | [mcp-telco.yaml](mcp-telco.yaml)   |
| mcp-weather | Weather information MCP (wttr.in)         | STDIO/HTTP | (included) | [mcp-weather.yaml](mcp-weather.yaml) |
| mcp-ollama-web-search | Ollama web search API MCP      | STDIO/HTTP       | (included) | [mcp-ollama-web-search.yaml](mcp-ollama-web-search.yaml) |
| mcp-web    | Web search and URL fetching MCP | STDIO/HTTP       | (included) | [mcp-web.yaml](mcp-web.yaml)       |
| mcp-math   | Mathematical operations and unit conversions | STDIO/HTTP | (included) | [mcp-math.yaml](mcp-math.yaml)     |

See [CREATING.md](CREATING.md) for instructions on creating new MCPs and contribution guidelines.

### Examples

#### mcp-mini-a

`mcp-mini-a` exposes the Mini-A agent as an MCP server. Use the `run-goal` tool to execute goals and retrieve the final answer plus runtime metrics. Launch-time arguments control sensitive capabilities (for example `useshell`, `mcp`, or model overrides); remote callers can only adjust the goal alongside formatting and planning flags. Provide shared knowledge or default rules at startup via `knowledge=` or `rules=` arguments when launching `ojob`.

The server identity and tool description are **templatable** at launch time using Handlebars `{{varname}}` substitution (powered by `tplDesc`):

| Parameter | What it controls | Default |
|---|---|---|
| `servername` | `serverInfo.name` advertised to MCP clients | `mini-a-agent` |
| `servertitle` | Human-readable server title | `OpenAF mini-a MCP agent runner server` |
| `tooldesc` | Description of the `run-goal` tool shown to the model | *(built-in description)* |
| `toolprefix` | Prefix prepended to every exposed tool name | *(none)* |

```bash
# Default launch — single run-goal tool, no customization
oafp in=mcp data="(cmd: 'ojob mcps/mcp-mini-a.yaml', tool: run-goal, params: (goal: 'summarize README.md', format: 'md', useplanning: true))"

# Persona: coding assistant with a renamed tool and scoped knowledge
ojob mcps/mcp-mini-a.yaml \
  servername="coder-agent" \
  servertitle="Mini-A Coding Assistant" \
  tooldesc="Ask the coding agent to write, review, or fix code" \
  knowledge="You are an expert software engineer. Prefer concise idiomatic code." \
  mode=code \
  onport=9000

# Add a prefix so the tool appears as devops-run-goal to the client
ojob mcps/mcp-mini-a.yaml toolprefix="devops-" rules="[no-shell]" onport=9001

# STDIO persona — used as mcp= inside another Mini-A instance
mini-a goal="..." \
  mcp="(cmd: 'ojob mcps/mcp-mini-a.yaml servername=reviewer tooldesc=Review this code for quality issues')" \
  usetools=true
```

#### mcp-wiki

`mcp-wiki` exposes a Mini-A wiki through read-friendly tools. Start a targeted lookup with `search`. Use `context` to find a wiki and its optional guide, or `tree` and `browse` to explore its structure. Folders with `index.md` act as section sub-wikis.

Read and discovery tools include: `context` (compact overview), `search` (full-text search), `read` (page content and frontmatter), `open` (read with link validation), `navigate` (link-relative traversal), `grep` (regex search), `related` (related pages), `browse` (section structure), `tree` (full folder hierarchy), `backlinks` (incoming page links), and `list` (enumerate pages).

To serve several wikis (and a skill library via `mcp-skills`) from containers, see [Serving wikis and skills from containers](../docs/WIKI-CONTAINERS.md).

`audit=true` (or `OJOB_MCP_AUDIT=true`) logs every MCP tool call (tool name plus its call arguments — page paths, search queries, and so on) via OpenAF's `log()` function. It is off by default. See [Auditing MCP tool calls](#auditing-mcp-tool-calls) below — this works the same way for every MCP in this catalog, not just `mcp-wiki`/`mcp-wiki-safe`.

See the [wiki MCP quickstart](../docs/WIKI.md#serve-a-new-wiki-over-mcp) to create a wiki,
publish a navigation skill, and try it with a client.

#### mcp-wiki-safe

`mcp-wiki-safe` is a standalone companion server for exposing a wiki to an untrusted MCP client that has no direct access to the wiki backend. Unlike `mcp-wiki`, restricted retrieval is on by default and there is no individual argument that disables it — only the explicit `wikirestrictprofile=off` escape hatch (below) does. It advertises only `search` and `read`: search returns bounded title/description metadata plus opaque, short-lived references, and read returns one bounded, single-use excerpt. It intentionally makes browsing and inventory collection difficult; it is not DRM and cannot prevent a client from retaining text it is legitimately shown.

```sh
ojob mcps/mcp-wiki-safe.yaml label="Team wiki" wikiroot=./wiki
ojob mcps/mcp-wiki-safe.yaml onport=8888 label="Team wiki" wikiroot=./wiki \
  wikirestrictstate=/var/lib/mcp-wiki/restriction-ledger.json
```

Restricted retrieval defaults are controlled by `wikirestrictprofile` (`tight`, `moderate`, `relaxed`, or `off`, case-insensitive). `tight` is the default and preserves the previous behavior exactly. The `tight`/`moderate`/`relaxed` profiles change disclosure limits only; they do not make the server writable, disable opaque/single-use references, or expose any tools beyond `search` and `read`. Existing individual settings still override the selected profile, and hard ceilings remain enforced independently of profile choice (including `wikirestrictsearchlimit <= 10`, `wikirestrictreadlines <= 100`, and `wikirestrictreadchars <= 16000`). Use a persistent ledger outside `wikiroot` for HTTP deployments; protect it with normal filesystem permissions and share it between processes that must share a budget. Authentication, TLS, network ACLs, and backend permissions remain necessary.

`wikirestrictprofile=off` is different in kind: it turns restricted retrieval off entirely — raw, unbounded `search`/`read`, no opaque references, no per-window budgets, no page cooldowns — leaving a read-only server with unrestricted `search` and `read`. All individual `wikirestrict*` settings are ignored in this mode since there is no restriction state to apply them to. Only use it for clients you already trust; it defeats the purpose of running the "safe" server in the first place.

| Profile | searchlimit | minquerychars | metachars | readlines | readchars | refttl | maxsearches | maxreads | maxchars | window | pagecooldown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tight` (default, legacy) | 3 | 4 | 300 | 40 | 6000 | 120 | 30 | 15 | 60000 | 3600 | 3600 |
| `moderate` | 5 | 3 | 600 | 70 | 10000 | 300 | 60 | 30 | 150000 | 3600 | 900 |
| `relaxed` | 10 | 2 | 1200 | 100 | 16000 | 600 | 120 | 60 | 400000 | 3600 | 0 |
| `off` | unbounded | — | — | — | — | — | — | — | — | — | — |

```sh
ojob mcps/mcp-wiki-safe.yaml \
  wikiroot=./wiki \
  label="Internal documentation" \
  wikirestrictprofile=moderate

ojob mcps/mcp-wiki-safe.yaml \
  wikiroot=./wiki \
  label="Internal documentation" \
  wikirestrictprofile=relaxed \
  wikirestrictmaxreads=25
```

In the second example, `wikirestrictmaxreads=25` overrides the relaxed profile's default of 60 while the other relaxed defaults remain in effect.

```sh
ojob mcps/mcp-wiki-safe.yaml \
  wikiroot=./wiki \
  label="Internal documentation" \
  wikirestrictprofile=off
```

By default the opaque references returned by `search` (and the per-page issuance cooldown) live only in that one process's memory — fine for a single instance, but a problem if `mcp-wiki-safe` runs as multiple replicas behind a load balancer (e.g. a Kubernetes `Deployment`): the `read` call that consumes a reference can land on a different replica than the `search` call that issued it, and would incorrectly see `invalid-or-expired-reference`. Set `wikirestrictrefch` to a SLON/JSON OpenAF channel definition (same conventions as `auditch`, see `github.com/openaf/docs/openaf.md`) to move that state out of the process, so any replica can consume a reference issued by any other one:

```sh
ojob mcps/mcp-wiki-safe.yaml \
  onport=8888 \
  label="Engineering wiki" \
  wikiroot=./wiki \
  wikiid=engineering \
  wikirestrictrefch='(type: redis, options: (host: "redis.svc", port: 6379))'
```

The equivalent JSON argument is
`wikirestrictrefch='{"type":"redis","options":{"host":"redis.svc","port":6379}}'`.

`wikiid` is the logical wiki namespace. Every replica serving Engineering must use `wikiid=engineering`; a separate deployment may use `wikiid=customer-acme` with the same Redis infrastructure and will not share opaque references or page cooldowns. If omitted, Mini-A derives a deterministic `auto-...` identifier from safe effective backend identity (for example, the canonical filesystem root or S3 bucket/prefix), so existing single-wiki setups continue to work. Explicit IDs are recommended for replicated/containerized production deployments, where paths or deployment details may differ across replicas. The effective namespace is included once in restricted-retrieval startup output.

Use a channel type with real per-key operations across concurrent writers for multi-replica deployments — `redis` or `mongo` are appropriate; `simple` (the default, in-memory) and `file` are single-writer stores, fine for one instance but unsafe shared by concurrent replicas (whole-ledger overwrite races). Entries (references and page cooldowns) are discarded once their TTL/cooldown elapses, via lazy expiry on read plus a background sweep rate-limited to roughly once per `wikirestrictrefttl` seconds. Sweeping only removes expired entries in the current `wikiid` namespace. `wikirestrictstate` (usage/budget counters) is independent of `wikirestrictrefch` and remains a local, per-process ledger. Pre-namespace shared-channel entries from older versions are not consumed and are allowed to expire naturally.

#### mcp-wiki-edit

`mcp-wiki-edit` lets a client read and edit a wiki through one server. Use `mcp-wiki` for clients that should only read, and `mcp-wiki-ops` for graph builds and repairs.

```sh
ojob mcps/mcp-wiki-edit.yaml wikiroot=./wiki label="Team wiki"
ojob mcps/mcp-wiki-edit.yaml wikiroot=./wiki label="Team wiki" wikiontology=true onport=8888 authtoken=s3cr3t
```

| Tools | Use |
|---|---|
| `context`, `search`, `read`, `grep`, `browse`, `list`, `backlinks`, `lint` | Find and check pages |
| `create`, `edit`, `replace`, `move`, `delete`, `create_section`, `reindex` | Change the wiki |
| `ontology`, `ontology_query`, `ontology_curate`, `ontology_refresh` | Browse and edit the ontology, with `wikiontology=true` |

- `edit`, `replace`, `move` and `delete` need the `revision` that `read` returned. If the page changed in the meantime, the change is refused. Each `edit` returns the next revision.
- `edit` replaces exact text, replaces the text below one exact heading, or appends. Unclear matches are refused.
- `create` and `move` never overwrite a page. `delete` lists the pages whose links break.
- Mounted wikis, archives and static sites stay read-only. If the main wiki is read-only, the editing tools are not offered.
- The ontology tools need an indexed wiki. Run `reindex` once for a new one.

**The server does not ask a person before it changes something.** The tools are marked as changing data, so that clients can ask. Keep the wiki in version control, and set `authtoken` when you use `onport`.

#### mcp-wiki-ops

`mcp-wiki-ops` is a standalone companion server for wiki operations that are intentionally not part of the read-first `mcp-wiki` surface.

It exposes operations tools:

- `context`: compact overview of wiki pages, sections, mounts, and operational stats.
- `lint`: run wiki health checks (`broken_link`, `orphan`, `missing_index`, `index_missing_links`, `stale_index`, and related checks).
- `edit` (deprecated, use [`mcp-wiki-edit`](#mcp-wiki-edit)): full page write plus partial edit modes (`append`, `lineInsert`, `lineStart/lineEnd`, `section`). `section` needs the exact heading.
- `maintain`: `repair_heading`, plus `init`, `move` and `delete` (these three are deprecated, use `mcp-wiki-edit`). `move` repairs internal links and supports redirect stubs.
- `reindex`: rebuild the wiki Lucene search index.
- `graph_build`: build or refresh the wiki knowledge graph (`graph.json`).
- `graph_falkor`: sync or query wiki graph state with FalkorDB.

`edit`, `move` and `delete` accept an optional `revision` and refuse a page that changed since it was read. Without one they overwrite it. The deprecated operations still work and will be removed in a later release.

`mcp-wiki-ops` defaults to writable mode. To force lint-only mode, set `wikiopsreadonly=true` (or `wikiaccess=ro` together with `wikiopsreadonly=true`).

#### mcp-a2a

`mcp-a2a` bridges any external **Google A2A-protocol** agent into Mini-A as MCP tools. At startup it fetches each agent's `/.well-known/agent.json` Agent Card, registers its skills, and exposes two tools:

- **`a2a-agents`** — lists all registered agents and their declared skills; pass `refresh=true` to re-fetch cards live.
- **`a2a-task`** — sends a task to a named agent via JSON-RPC 2.0 (`tasks/send`) and polls (`tasks/get`) until the task reaches a terminal state, then returns the text artifacts.

Key launch parameters:

| Parameter | Description | Default |
|---|---|---|
| `agents` | Comma-separated base URLs of A2A agents to connect to | *(required)* |
| `apitoken` | Bearer token sent with every A2A HTTP request | *(none)* |
| `pollinterval` | Polling interval in ms while awaiting task completion | `1000` |
| `timeout` | Default task timeout in seconds | `120` |

```bash
# Start as an HTTP MCP server bridging two A2A agents
ojob mcps/mcp-a2a.yaml \
  agents="http://agent1:9000,http://agent2:9000" \
  onport=8888

# Use as mcp= inside Mini-A to give it access to external A2A agents
mini-a goal="use the data-analyst agent to summarize last quarter sales" \
  mcp="(cmd: 'ojob mcps/mcp-a2a.yaml agents=http://analyst:9000')" \
  usetools=true

# With authentication and a shorter poll interval
ojob mcps/mcp-a2a.yaml \
  agents="https://secure-agent.example.com" \
  apitoken="my-bearer-token" \
  pollinterval=500 \
  timeout=60 \
  onport=8888
```

#### mcp-aws-athena

`mcp-aws-athena` wraps the OpenAF `AWS` opack's `aws_athena.js` helpers so the agent can run Amazon Athena SQL queries either synchronously (wait for completion and get the results back in one call) or asynchronously (start, then poll status and fetch results separately). It uses the same lightweight AWS request signing as the rest of the `AWS` opack (no heavy AWS Java SDK).

Key arguments:

- `accessKey`, `secret`, `sessionToken`, `region`: AWS credentials/region (fall back to the environment or an instance role when omitted).
- `database`, `catalog`, `workGroup`, `outputLocation`: Defaults used when a tool call doesn't provide them.
- `readwrite`: Enable state-mutating/destructive operations — cancelling a query and deleting its results (`false` by default).

Primary tools:

- `athena-query`: Synchronous helper — starts a query, polls until it finishes and returns the results (unless `fetchResults=false`).
- `athena-start-query-execution`: Asynchronous — starts a query and immediately returns its `QueryExecutionId`.
- `athena-get-query-execution`: Retrieves status/statistics for a query execution (poll this after an async start).
- `athena-get-query-results`: Fetches all (paginated) result rows for a finished query execution as an array of column-labelled objects.
- `athena-stop-query-execution`: Cancels a running query execution (requires `readwrite=true`).
- `athena-delete-query-results`: Deletes the query's S3 result object(s), since Athena has no native delete API (requires `readwrite=true`).
- `athena-list-query-executions`: Lists recent query execution IDs, optionally scoped to a work group.

Example — run a query synchronously and get the results back directly:

```bash
mini-a goal="how many orders were placed last month" \
  mcp="(cmd: 'ojob mcps/mcp-aws-athena.yaml region=eu-west-1 database=sales workGroup=primary', timeout: 5000)" rpm=20
```

Example — fire-and-forget an async query, then poll for status and fetch results:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-aws-athena.yaml region=eu-west-1 database=sales', tool: athena-start-query-execution, params: (query: 'SELECT count(*) FROM orders'))"

oafp in=mcp data="(cmd: 'ojob mcps/mcp-aws-athena.yaml region=eu-west-1', tool: athena-get-query-execution, params: (queryExecutionId: '<id-from-above>'))"

oafp in=mcp data="(cmd: 'ojob mcps/mcp-aws-athena.yaml region=eu-west-1', tool: athena-get-query-results, params: (queryExecutionId: '<id-from-above>'))"
```

#### mcp-proxy

`mcp-proxy` aggregates multiple downstream MCP connections (STDIO or HTTP remote) into a single unified MCP server. This enables you to expose a consolidated set of tools from various MCP sources through one endpoint, simplifying integration with LLMs and other MCP clients.

Key arguments:

- `mcp` (required): JSSLON string describing one MCP connection or an array of MCP connection descriptors. Each descriptor follows the same format used with Mini-A's `mcp=` parameter.
- `onport` (optional): Start an HTTP MCP server on the specified port.
- `libs` (optional): Comma-separated libraries or `@oPack/library.js` references to preload before connecting (useful for custom helpers or drivers).

The proxy exposes a single powerful tool:

- `proxy-dispatch`: Interact with downstream MCP connections. Supports three actions:
  - `list`: List all registered connections and their tools (optionally filter by connection).
  - `search`: Search for tools across connections using a text query that matches against tool names, descriptions, and annotations.
  - `call`: Invoke a specific tool on a target connection (automatically resolves which connection hosts the tool if unambiguous).

Available parameters for `proxy-dispatch`:

- `action` (required): One of `list`, `search`, or `call`.
- `connection` (optional): Connection identifier or alias to scope the action.
- `query` (optional): Search text for `search` action.
- `tool` (optional): Tool name for `call` action.
- `arguments` (optional): Input arguments to forward to the downstream tool when calling.
- `meta` (optional): Metadata object forwarded to the downstream MCP call.
- `limit` (optional): Maximum number of results for `search` actions.
- `includeTools`, `includeInputSchema`, `includeAnnotations` (optional): Control verbosity of returned metadata.
- `refresh` (optional): Refresh tool metadata from downstream MCPs before executing the action.

Example — aggregate multiple STDIO MCPs and call remotely:

```bash
# Start the proxy as an HTTP server aggregating mcp-time and mcp-net
ojob mcps/mcp-proxy.yaml onport=9090 \
  mcp="[(cmd: 'ojob mcps/mcp-time.yaml') | (cmd: 'ojob mcps/mcp-net.yaml')]"

# List all available connections and their tools
oafp in=mcp data="(type: remote, url: 'http://localhost:9090/mcp', tool: proxy-dispatch, params: (action: list))"

# Search for tools related to 'time'
oafp in=mcp data="(type: remote, url: 'http://localhost:9090/mcp', tool: proxy-dispatch, params: (action: search, query: 'time'))"

# Call a specific tool through the proxy
oafp in=mcp data="(type: remote, url: 'http://localhost:9090/mcp', tool: proxy-dispatch, params: (action: call, tool: 'current-time'))"
```

Example — mix STDIO and remote MCPs:

```bash
# Aggregate a local MCP and a remote one
ojob mcps/mcp-proxy.yaml onport=8080 \
  mcp="[(cmd: 'ojob mcps/mcp-time.yaml') | (type: remote, url: 'http://external.mcp.local:1234/mcp')]"
```

Example — use with Mini-A to access aggregated tools:

```bash
# The proxy can simplify mcp= configuration by consolidating multiple sources
mini-a goal="what time is it in Tokyo and what is my public IP?" \
  mcp="(type: remote, url: 'http://localhost:9090/mcp')" rpm=20
```

#### mcp-db

`mcp-db` provides JDBC-backed database access over STDIO or HTTP. Configure it with the following arguments:

- `jdbc` (required): JDBC connection string.
- `user` / `pass` (optional): credentials to authenticate with the database.
- `rw` (optional, default `false`) enables the DML tool. The regular query tool still accepts caller-supplied SQL. Enforce database permissions independently. `readonly=` does not select a restricted tool set.
- `metadataonly=true` replaces **all** regular tools with four fixed JDBC catalog reads. Set both `metadataschema` and `metadatatables` at startup. Conflicting `rw=true`, incomplete grants and wildcards are rejected.
- `libs` (optional): comma-separated libraries or `@oPack/library.js` references to preload before creating the connection (useful for helper functions or vendor drivers already available on disk).
- `onport` (optional): start an HTTP MCP server on the specified port.

##### Metadata-only access for Wiki Discovery

Use an isolated machine and a least-privileged database account. Supply the
password through the process environment (`pass`) or your existing secret
runner. With the PostgreSQL driver available, start the server from its own
working directory (the descriptor uses a per-directory PID file).

```bash
ojob mcps/mcp-db.yaml metadataonly=true onport=8123 \
  jdbc='jdbc:postgresql://127.0.0.1:5432/harbor?readOnly=true&readOnlyMode=always&socketTimeout=3' \
  user=explorer metadataschema=shop \
  metadatatables=customers,products,orders,order_lines,payments,shipments
```

The metadata listener binds to `127.0.0.1`. Local processes with access to
that port can read the approved identifiers. Omit `onport` for STDIO.
Use the [Discovery source example](../docs/WIKI-DISCOVERY.md#jdbc-metadata)
to authorize individual reads in the wiki profile. Preview inventories tools
without reading the catalog. The four tools take an empty object and return
`structuredContent.rows` with `subject` and `object`.

| Tool | Directed result |
|---|---|
| `db-tables` | Base table → `Table` |
| `db-columns` | `table-column` → containing table |
| `db-foreign-keys` | Referencing table → referenced table, deduplicated |
| `db-column-links` | Referencing column → referenced column, one pair per key component |

The grant covers column names for 1–32 exact table names in one schema
of the current catalog. Both ends of every key must be in scope. Names
start with an ASCII letter and contain only letters, digits and underscores.
Identifiers, including `table-column`, must fit 64 characters. Use the
driver's exact case. Row values, comments, SQL, connection details and
aggregates are excluded. The endpoint requires a driver reporting a
read-only connection and catalog. Missing catalog or schema information
on a metadata row excludes that row.

One read at a time scans at most 32 JDBC cursors. Results exceeding 100
metadata rows or the two-second processing deadline are withheld in full.
Configure database-side timeouts and driver I/O limits before authorizing
Discovery. The processing check cannot interrupt a blocked JDBC call.
To return to normal operation, stop the server, remove its Discovery grant
and restart without the three metadata options.

##### Regular SQL access

```bash
ojob mini-a.yaml goal="create a 'test' table with all union european countries and cities" \
  mcp="(cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data user=sa pass=sa rw=true libs=db/helpers.js', timeout: 5000)" \
  knowledge="- generate H2 compatible SQL"
```

```bash
ojob mini-a.yaml goal="build a markdown table with the contents of the 'test' table" \
  mcp="(cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data user=sa pass=sa libs=db/helpers.js', timeout: 5000)" \
  knowledge="- generate H2 compatible SQL" debug=true
```

#### mcp-email

```bash
ojob mini-a.yaml goal="send an email reminding the team about today's standup" mcp="(cmd: 'ojob mcps/mcp-email.yaml smtpserver=smtp.example.com from=bot@example.com user=bot@example.com pass=<app_password> tls=true html=false', timeout: 5000)"
```

#### mcp-file

`mcp-file` exposes file system operations (read, list, search, write, delete) restricted to a configurable root directory. By default all write/delete tools are disabled until you opt in with `readwrite=true`.

- `root` (optional): absolute or relative base directory for all requests (defaults to the working directory). The MCP will reject paths that resolve outside of this root.
- `readwrite` (optional, default: `false`): enable write/delete capabilities. Without it, only read-only tools are available.

```bash
ojob mini-a.yaml goal="summarize the README in ./docs" \
  mcp="(cmd: 'ojob mcps/mcp-file.yaml root=docs', timeout: 5000)"
```

```bash
ojob mini-a.yaml goal="create a TODO.md placeholder inside ./notes" \
  mcp="(cmd: 'ojob mcps/mcp-file.yaml root=notes readwrite=true', timeout: 5000)" \
  knowledge="- ensure confirm=true is set when deleting files"
```

#### mcp-notify

```bash
ojob mini-a.yaml goal="send a notification saying 'Hello World from OpenAF MCP!'" \
    mcp="(cmd: 'ojob notifications/mcp-notify.yaml pushoverkey=<your_pushover_key> userid=<your_user_id>', timeout: 5000)"
```

#### mcp-net

```bash
ojob mini-a.yaml goal="get the public IP address of this machine" mcp="(cmd: 'ojob mcps/mcp-net.yaml', timeout: 5000)"
```

#### mcp-time

```bash
ojob mini-a.yaml goal="tell me the current time in Tokyo and convert it to New York time" mcp="(cmd: 'ojob mcps/mcp-time.yaml', timeout: 5000)" knowledge="- prefer ISO 8601 timestamps"
```

Key tools exposed by `mcp-time` include:

- `current-time`: Provides detailed information about the current moment for an optional timezone.
- `timezone-tools`: Executes timezone utilities by passing `operation` as `convert`, `difference`, or `list` alongside the relevant parameters.
- `sleep`: Pauses execution for a specified number of milliseconds using OpenAF's `sleep` function.

#### mcp-random

`mcp-random` offers a collection of reproducible-friendly random data helpers covering integers, sequences, fractions, selections and Gaussian sampling. All tools accept an optional numeric `seed` to generate deterministic output when desired.

Key tools include:

- `random-integer`: Returns a random integer within an inclusive range.
- `random-sequence`: Produces a shuffled range of integers, optionally truncated to a requested length.
- `random-integer-set`: Generates a sorted set of unique integers drawn from a range.
- `gaussian-sample`: Creates normally distributed samples using `java.util.Random#nextGaussian` with configurable mean and standard deviation.
- `random-fraction`: Emits fractions between 0 and 1 rounded to configurable decimal places.
- `random-choice`: Picks one or more elements from a provided array, with optional uniqueness guarantees.
- `random-boolean`: Generates booleans with an optional bias probability for `true`.
- `random-hex`: Builds hexadecimal strings of a specific length.
- `random-password`: Generates secure random passwords with configurable length and character sets.

#### mcp-ch

This MCP exposes OpenAF data channels over STDIO or as an HTTP remote server. It accepts the following arguments:

- `onport` (optional): start an HTTP MCP server on the specified port.
- `chs` (optional): a JSON/SLON array or map describing channels. Each channel object may include `_name`, `_type`, `_rw` (boolean read/write) and type-specific options (for example `file: my-data.json`). Example: `( _name: my-data, _type: file, _rw: true, file: my-data.json )` or as an array.
- `libs` (optional): comma-separated libraries or `@oPack/library.js` references to preload before channel initialization; use it to bring additional helpers into scope.

Available tools (functions) exposed by `mcp-ch`:

- `ch-size`     : Returns the size of a data channel (input: `dataCh`).
- `ch-keys`     : Returns keys of a data channel (input: `dataCh`, optional `extra`).
- `ch-values`   : Returns all values of a data channel (input: `dataCh`, optional `extra`).
- `ch-get`      : Get a value from a data channel (input: `dataCh`, `key`, optional `value`).
- `ch-set`      : Set a value in a data channel (input: `dataCh`, `key`, `value`). Requires channel to be writable.
- `ch-unset`    : Unset a value in a data channel (input: `dataCh`, `key`). Requires channel to be writable.
- `ch-set-all`  : Set multiple values using `keyFieldsList` and `valuesList` (requires writable channel).
- `ch-unset-all`: Unset multiple values using `keyFieldsList` and `valuesList` (requires writable channel).
- `ch-list`     : List all configured data channels.

Example: start as HTTP remote server on port 12345 with two channels (one simple read-only and one file-backed writable):

```bash
ojob mcps/mcp-ch.yaml onport=12345 libs="@mini-a/utils.js" \
  chs='[(_name: readonly, _type: simple, _rw: false) | (_name: my-data, _type: file, _rw: true, file: "my-data.json")]'
```

The same configuration in JSON.

```bash
ojob mcps/mcp-ch.yaml onport=12345 libs="@mini-a/utils.js" \
  chs='[{"_name":"readonly","_type":"simple","_rw":false},{"_name":"my-data","_type":"file","_rw":true,"file":"my-data.json"}]'
```

Call `ch-get` via STDIO MCP (example using `oafp` to call a tool):

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-ch.yaml', tool: ch-get, params: (dataCh: 'my-data', key: (id: 1)))"
```

Call `ch-keys` remotely against an HTTP MCP server:

```bash
oafp in=mcp data="(type: remote, url: 'http://localhost:12345/mcp', tool: ch-keys, params: (dataCh: 'my-data'))"
```
 
#### mcp-ssh

This MCP provides a secure SSH-based executor. It exposes two main tools:

- `shell-exec`: execute a single shell command over SSH and receive stdout, stderr and exit code.
- `shell-batch`: execute a batch of commands over SSH and receive an array of results for each command.

Important notes:

- The `ssh` argument is mandatory and must be an OpenAF SSH URL (for example: `ssh://user:pass@host:22/identKey?timeout=12345`).
- By default the MCP is read-only; set `readwrite=true` to allow commands that are normally blocked by the security policy.
- Fine-tune command filtering with `shellallow` (allow specific commands), `shellbanextra` (add more banned commands), and `shellallowpipes` (permit pipes/redirection).

Example — run a single command via STDIO MCP:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-ssh.yaml ssh=ssh://user:pass@host:22/ident readwrite=false', tool: shell-exec, params: (command: 'uptime'))"
```

Example — start `mcp-ssh` as a remote HTTP MCP server on port 8888:

```bash
ojob mcps/mcp-ssh.yaml onport=8888 ssh=ssh://user:pass@host:22/ident readwrite=false
```

Example — call `shell-batch` remotely:

```bash
oafp in=mcp data="(type: remote, url: 'http://localhost:8888/mcp', tool: shell-batch, params: (commands: ['echo hello','date']))"
```

#### mcp-es-search

`mcp-es-search` exposes a focused read-only interface over an ElasticSearch or OpenSearch index. It is designed for documentation or knowledge-base retrieval, with optional `toolPrefix` support so multiple indexes can coexist in the same agent session without name collisions.

Key arguments:

- `url` and `index` (required): endpoint and default index to query.
- `toolPrefix` (optional): prepends tool names, for example `docs-` creates `docs-search`, `docs-get`, `docs-read`, `docs-info`.
- `label` (optional): human-readable description injected into tool metadata.
- `user` / `password` (optional): HTTP Basic authentication.
- `pathField`, `contentField`, `titleField` (optional): map the document schema when your index does not use the defaults.

Tools:

- `search`: full-text search with optional metadata filters and native highlights.
- `get`: fetch a document by `_id` or by exact `pathField` value.
- `read`: read a controlled slice of document content (`head`, `tail`, explicit line ranges, or regex matches).
- `info`: inspect index statistics and field mappings.

Example — search an indexed documentation corpus:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-es-search.yaml url=http://localhost:9200 index=docs toolPrefix=docs- label=\"Project docs\"', tool: docs-search, params: (query: 'authentication token', size: 5))"
```

Example — read just the first lines of a matched document:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-es-search.yaml url=http://localhost:9200 index=docs', tool: read, params: (id: 'README.md', mode: 'head', lines: 40))"
```

#### mcp-oaf

This MCP serves OpenAF, oJob and oAFp documentation and cli utilities over STDIO or as an HTTP remote server. It exposes tools such as:

- `openaf-doc`     : search and return OpenAF help entries or the full help (cli mode returns oaf -h output)
- `ojob-doc`       : return oJob help or reference documentation
- `openaf-version` : return OpenAF version and distribution
- `oafp-doc`       : return aOFp help/readme topics

Example — run locally and list OpenAF help (stdio mode):

```bash
ojob mcps/mcp-oaf.yaml
```

Example — request OpenAF help remotely (HTTP mode on port 8888):

```bash
oafp in=mcp data="(type: remote, url: 'http://localhost:8888/mcp', tool: openaf-doc, params: (search: 'help'))"
```

#### mcp-oaf-browse

`mcp-oaf-browse` turns an existing oJob-common HTTP Browse API into MCP tools. This is useful when you already have a browse-style HTTP endpoint and want Mini-A to explore it through stable `list`/`get`/`search` operations instead of custom prompt logic.

Key arguments:

- `browseAPIURL` and `browseUri` (required): base Browse API endpoint and the target browse root.
- `label` (optional): descriptive label shown in tool descriptions.
- `toolPrefix` (optional): prefixes tool names to avoid collisions.
- `headers` (optional): HTTP headers sent on every Browse API request.
- `defaultParams` (optional): query parameters merged into every Browse API request.

Tools:

- `list`: enumerate entries beneath the configured browse root.
- `get`: retrieve a single object by relative path.
- `search`: recursively search browse results using a regex with configurable depth and result limits.

Example — expose a local Browse API subtree as MCP tools:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-oaf-browse.yaml browseAPIURL=http://127.0.0.1:8091/api/browse browseUri=/files label=\"Workspace files\" toolPrefix=files-', tool: files-list, params: (path: 'docs'))"
```

#### mcp-kube

`mcp-kube` exposes selected Kubernetes management operations powered by the [`Kube` oPack](https://github.com/OpenAF/openaf-opacks/tree/master/Kube). It works either as a STDIO MCP or as an HTTP remote MCP. Configure connection credentials to your cluster through the startup arguments (`url`, `user`, `pass`, `token`, `namespace`, etc.). Set `readwrite=true` to enable operations that modify cluster resources. Use `kubelib` when you need to point at a specific `kube.js` location.

Available tools include:

- `list-namespaces`  : List all namespaces in the cluster.
- `get-resource`     : Retrieve Kubernetes objects or metrics via a single tool. Supported `resource` values include `pods`, `deployments`, `statefulsets`, `clusterroles`, `clusterrolebindings`, `roles`, `rolebindings`, `ingresses`, `networkpolicies`, `resourcequotas`, `storageclasses`, `services`, `service-accounts`, `secrets`, `replicasets`, `persistent-volume-claims`, `persistent-volumes`, `nodes`, `configmaps`, `jobs`, `daemonsets`, `cronjobs`, `endpoints`, `pod`, `events`, `pods-metrics`, `nodes-metrics`, and `node-metrics` (with optional `namespace`, `full`, and `name`/`node` parameters as applicable).
- `get-log`          : Retrieve logs from a pod (optionally container/stream specific).
- `apply-manifest`   : Apply a manifest (requires `readwrite=true`).
- `delete-manifest`  : Delete resources described by a manifest (requires `readwrite=true`).
- `scale-resource`   : Scale a workload resource (requires `readwrite=true`).

Example — list pods in the default namespace using STDIO MCP:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-kube.yaml url=https://k8s.example.com:6443 token=<bearer_token> namespace=default', \
  tool: get-resource, params: (resource: pods, namespace: default, full: false))"
```

Example — run as an HTTP MCP server on port 9000 and fetch node metrics remotely:

```bash
ojob mcps/mcp-kube.yaml onport=9000 url=~/.kube/config readwrite=false

oafp in=mcp data="(type: remote, url: 'http://localhost:9000/mcp', tool: get-resource, params: (resource: nodes-metrics))"
```

Small excerpt from `mcp-oaf.yaml` showing purpose and tools (truncated):

```yaml
# Author: Nuno Aguiar
help:
	text: A STDIO/HTTP MCP OpenAF tools documentation server
	expects:
		- name: onport
			desc: If defined starts a MCP server on the provided port

jobs:
- name: OpenAF documentation
	exec: | #js
		if (args.cli) {
			return "```" + $sh(getOpenAFPath() + "oaf -h").get(0).stderr + "```"
		} else {
			if (isUnDef(args.search)) {
				return global.oaf_docs
			} else {
				return searchHelp(args.search)
			}
		}
```

#### mcp-oafp

`mcp-oafp` wraps the OpenAF processor (oafp) so that you can both execute transformations and inspect the embedded documentation. Key tools include:

- `run-oafp`: invoke the `oafp` function directly with arbitrary parameters and optional inline data.
- `list-commands`: parse the usage table into structured option metadata (supports filtering).
- `get-doc`: retrieve the usage, filters, template helper or examples markdown.
- `search-doc`: perform keyword searches across all documentation sections.
- `discover-capabilities`: expose the dynamic inputs/transforms/outputs list (respecting optional `libs`).

Example — call oafp to convert CSV into JSON:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-oafp.yaml', tool: run-oafp, params: (params: (in: csv, out: json), data: 'name\\nage\\nJohn,42'))"
```

Example — search for filters documentation mentioning SQL:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-oafp.yaml', tool: search-doc, params: (query: 'sql'))"
```

#### mcp-office

`mcp-office` wraps `plugin-XLS` helpers so Mini-A can read or write XLSX and DOCX files within a restricted root directory. It defaults to read-only mode; start it with `readwrite=true` to enable the write tools.

Arguments:

- `root` (optional, default current directory): base directory that all office file operations must stay inside.
- `readwrite` (optional, default `false`): enables write operations.
- `onport` (optional): expose the MCP over HTTP instead of STDIO.

Tools:

- `xlsx-read-table`: read a worksheet region into a JSON table.
- `xlsx-write-table`: write an array of objects into an XLSX/XLS sheet.
- `docx-read-paragraphs`: extract ordered paragraphs from a DOCX file.
- `docx-write-paragraphs`: create or append DOCX paragraphs and an optional table.

Example — read the first worksheet rows from a workbook:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-office.yaml root=./data', tool: xlsx-read-table, params: (path: 'report.xlsx', sheet: 'Finance', startColumn: 'A', startRow: 1, maxRows: 10))"
```

Example — write a DOCX summary (requires `readwrite=true`):

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-office.yaml root=./docs readwrite=true', tool: docx-write-paragraphs, params: (path: 'summary.docx', paragraphs: ['Weekly summary', (text: 'Status green', style: 'Heading2')], createMissingDirs: true))"
```

#### mcp-pass

`mcp-pass` is a passthrough MCP combiner. You point it at one `mainmcp` plus zero or more `othermcps`, and it republishes the union of their tools through a single MCP surface. Unlike `mcp-proxy`, it does not expose a dispatcher tool; it forwards the downstream tools directly.

Arguments:

- `mainmcp` (required): primary MCP connection descriptor.
- `othermcps` (optional): array of extra MCP connection descriptors whose tools should be merged in.
- `usesse` (optional): when serving over HTTP, return responses as Server-Sent Events.
- `uri` (optional): custom HTTP route prefix when serving remotely.

Example — republish one remote MCP plus extra helpers under a single endpoint:

```bash
ojob mcps/mcp-pass.yaml onport=9091 \
  mainmcp='(type: remote, url: "http://localhost:8080/mcp")' \
  othermcps='[(cmd: "ojob mcps/mcp-time.yaml") | (cmd: "ojob mcps/mcp-random.yaml")]'
```

The equivalent JSON arguments.

```sh
mainmcp='{"type":"remote","url":"http://localhost:8080/mcp"}'
othermcps='[{"cmd":"ojob mcps/mcp-time.yaml"},{"cmd":"ojob mcps/mcp-random.yaml"}]'
```

#### mcp-shell

`mcp-shell` provides a controlled execution environment for local shell commands. It mirrors Mini-A's built-in allow/deny lists and lets you opt into additional binaries or shell features.

Startup flags:

- `readwrite` (default `false`): Allow commands that may change system state.
- `shellallow`: Comma-separated allow-list of commands to unblock.
- `shellbanextra`: Additional commands to forbid even if normally allowed.
- `shellallowpipes`: Permit pipes, redirects, and control operators.
- `cwd`, `timeout`, `env`: Set defaults for commands invoked through the MCP.

Exposed tools:

- `shell-exec`: Run a single command with optional stdin, cwd, timeout, env, and `parseJson` toggles.
- `shell-batch`: Execute an array of commands (strings or maps) sequentially, inheriting top-level cwd/timeout/env values.

Example — run disk usage diagnostics with an explicit allow-list:

```bash
mini-a goal="summarize disk usage" \
  mcp="(cmd: 'ojob mcps/mcp-shell.yaml shellallow=df,du timeout=4000', timeout: 5000)" rpm=20
```

#### mcp-s3

`mcp-s3` wraps the OpenAF `S3` library so the agent can browse buckets, read objects, upload new payloads, or generate pre-signed URLs. The server is read-only unless you explicitly opt into write/delete support.

Key arguments:

- `url`, `accessKey`, `secret`, `region`: Connection details for your S3-compatible endpoint (all optional for public buckets).
- `bucket`: Default bucket when the tool input omits one.
- `readwrite`: Enable write/delete operations (`false` by default).
- `useversion1`, `ignorecertcheck`: Compatibility flags for legacy or self-hosted endpoints.

Primary tools:

- `s3-list-buckets`, `s3-list-objects`: Enumerate accessible buckets or bucket contents.
- `s3-get-object`: Retrieve object data with optional range reads or metadata fetches.
- `s3-put-object`, `s3-delete-object`: Manage objects when `readwrite=true`.
- `s3-presign-get`: Produce temporary GET URLs for sharing or ingestion pipelines.
- `s3-select-object`: Query structured object content (CSV/JSON/Parquet) using SQL expressions.

Example — list JSON reports under a prefix:

```bash
mini-a goal="audit nightly reports" \
  mcp="(cmd: 'ojob mcps/mcp-s3.yaml bucket=ops-data prefix=reports/nightly/', timeout: 5000)" rpm=20
```

Example — upload a processed artifact (write mode):

```bash
mini-a goal="publish sanitized metrics" \
  mcp="(cmd: 'ojob mcps/mcp-s3.yaml bucket=ops-data readwrite=true', timeout: 5000)" \
  knowledge="- encode uploads as base64 when calling s3-put-object" rpm=20
```

#### mcp-telco

`mcp-telco` provides telecommunications utilities including country information lookup by calling code and detailed phone number parsing using Google's libphonenumber library.

Arguments:

- `onport` (optional): start an HTTP MCP server on the specified port.

Tools:

- `country-by-code`: Retrieve country information for a given calling code.
  - Input: `code` (string, required) - The country calling code without the leading '+' (e.g., "1" for US/Canada).
- `phone-number-info`: Parse and analyze phone numbers to extract region, carrier, validity, and formatting details.
  - Input: `number` (string, required) - Phone number in E.164 or national format (e.g., "+14155552671").
  - Input: `country` (string, optional, default "US") - The country/region code from which the number is dialed.

Example — look up country information by calling code:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-telco.yaml', tool: country-by-code, params: (code: '44'))"
```

Example — analyze a phone number:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-telco.yaml', tool: phone-number-info, params: (number: '+14155552671', country: 'US'))"
```

Example — use with Mini-A to validate phone numbers:

```bash
mini-a goal="validate and format the phone number +442071234567" \
  mcp="(cmd: 'ojob mcps/mcp-telco.yaml', timeout: 5000)" rpm=20
```

#### mcp-fin

`mcp-fin` pulls market intelligence from Yahoo Finance. It lazily initialises the bundled `apiYFinance.js` helper and exposes two deterministic tools:

- `get-ticker-data`: Fetch historical price series, ranges, and technical indicators for a given `symbol` (set `raw=true` to inspect the untouched Yahoo response).
- `get-ticker-fundamentals`: Retrieve company fundamentals (income statement, balance sheet, etc.) with the same optional `raw` flag.

Example — compare revenue growth across two tickers:

```bash
mini-a goal="chart revenue for NVDA vs AMD" \
  mcp="(cmd: 'ojob mcps/mcp-fin.yaml', timeout: 5000)" rpm=20
```

#### mcp-ollama-web-search

`mcp-ollama-web-search` forwards web queries to Ollama's `web_search` API. It is useful when you want a managed search provider exposed as a simple MCP tool instead of scraping search engines directly.

Arguments:

- `apiKey` (required unless `OLLAMA_API_KEY` is set): Ollama API key.
- `baseUrl` (optional, default `https://ollama.com`): alternate Ollama API base URL.
- `onport` (optional): expose the MCP over HTTP.

Tool:

- `web-search`: submit a `query` and optional extra payload `options` to Ollama's API.

Example — run a search through Ollama:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-ollama-web-search.yaml apiKey=<ollama_api_key>', tool: web-search, params: (query: 'OpenAF MCP server examples'))"
```

#### mcp-rss

`mcp-rss` simplifies monitoring blogs and news feeds. It ships with a curated catalogue (AWS, OpenAI, TechCrunch, etc.) and allows both direct fetches and discovery lookups.

Tools:

- `get-rss-feed`: Download and normalise feed items. Accepts `nodesc=true` to strip descriptions, `path` to override the item array location, and `userAgent` to customise the HTTP header.
- `find-rss-url`: Search the bundled catalogue for feeds whose names include a `query` substring.

Example — locate an official feed and pull the latest posts:

```bash
mini-a goal="summarize the most recent Azure announcements" \
  mcp="(cmd: 'ojob mcps/mcp-rss.yaml', timeout: 5000)" rpm=20
```

#### mcp-web

`mcp-web` provides web search, URL retrieval, and generic HTTP request capabilities. It performs searches via DuckDuckGo, fetches web pages using jsoup, and can execute direct HTTP requests with `$rest`.

Arguments:

- `onport` (optional): start an HTTP MCP server on the specified port.
- `readwrite` (optional, default: `false`): allows mutating `http-request` methods (`POST`, `PUT`, `PATCH`, `DELETE`). Without it, only `GET` and `HEAD` are allowed.

Tools:

- `web-search`: Search the web and return an array of results with `title`, `description`, and `link`.
  - Input: `query` (string, required), `limit` (number, default 12), `searchEngine` (string, default `duckduckgo`/`ddg`).
- `get-url`: Fetch and process a single URL.
  - Input: `url` (string, required), `style` (enum `html` | `basic` | `text` | `map`, default `html`). Omitting `style` returns the raw `$rest().get(url)` response; `html` also returns the raw response, while `basic`, `text`, and `map` process it with jsoup.
- `http-request`: Execute a direct HTTP request and return the raw `$rest` response map.
  - Input: `url` (string, required), `method` (enum `GET` | `HEAD` | `POST` | `PUT` | `PATCH` | `DELETE`, default `GET`), `data` (object, optional for `POST`/`PUT`/`PATCH`), `headers` (object, optional), `throwExceptions` (boolean, default `false`).
  - `POST`/`PUT`/`PATCH`/`DELETE` require starting the MCP with `readwrite=true`.

Example — search the web (STDIO MCP):

```bash
mini-a goal="find the official Rust language blog and summarize the latest post" \
  mcp="(cmd: 'ojob mcps/mcp-web.yaml', timeout: 5000)" rpm=20 __format=md
```

Example — fetch a URL as text:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-web.yaml', tool: get-url, params: (url: 'https://www.rust-lang.org/', style: 'text'))"
```

Example — HTTP HEAD request:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-web.yaml', tool: http-request, params: (url: 'https://www.rust-lang.org/', method: 'HEAD'))"
```

Example — HTTP PATCH request (requires `readwrite=true`):

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-web.yaml readwrite=true', tool: http-request, params: (url: 'https://example.com/api/item/1', method: 'PATCH', data: (status: 'done')))"
```

Example — run as HTTP MCP server and call remotely:

```bash
ojob mcps/mcp-web.yaml onport=9999

oafp in=mcp data="(type: remote, url: 'http://localhost:9999/mcp', tool: web-search, params: (query: 'site:openaf.io jsoup', limit: 5))"
```

#### mcp-weather

`mcp-weather` fronts [wttr.in](https://wttr.in) to provide structured weather data (or ANSI forecasts when desired).

Available tool:

- `get-weather`: request weather data for a location with optional `ansi`, `oneline`, `format`, or `options` tweaks.

Example — retrieve the JSON forecast for Lisbon:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-weather.yaml', tool: get-weather, params: (location: 'Lisbon, Portugal'))"
```

#### mcp-math

`mcp-math` provides mathematical operations, statistical analysis, unit conversions, and number properties. All tools are deterministic and read-only.

Available tools:

- `calculate`: Perform basic and advanced mathematical operations (add, subtract, multiply, divide, power, sqrt, abs, sin, cos, tan, log, ln, exp, ceil, floor, round).
  - Input: `operation` (string), `values` (array of numbers), optional `precision` (decimal places).
- `statistics`: Calculate statistical measures for a dataset (mean, median, mode, stddev, variance, min, max, sum, count, range).
  - Input: `values` (array of numbers), optional `metrics` (array of metric names to return).
- `convert-unit`: Convert values between units of measurement (length, mass, temperature, volume).
  - Input: `value` (number), `fromUnit` (string), `toUnit` (string), optional `precision`.
  - Supported units: m, km, mi, ft, in, cm, mm, yd (length); kg, g, lb, oz (mass); c, f, k (temperature); l, ml, gal, qt, pt, cup (volume).
- `number-info`: Analyze number properties including prime check, factors, prime factorization, and more.
  - Input: `value` (number).

Example — perform calculations:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-math.yaml', tool: calculate, params: (operation: 'add', values: [10, 20, 30]))"
```

Example — calculate statistics:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-math.yaml', tool: statistics, params: (values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))"
```

Example — convert units:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-math.yaml', tool: convert-unit, params: (value: 100, fromUnit: 'km', toUnit: 'mi', precision: 2))"
```

Example — analyze number properties:

```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-math.yaml', tool: number-info, params: (value: 42))"
```

Example — use with Mini-A for complex math tasks:

```bash
mini-a goal="Calculate the mean and standard deviation of temperatures [20, 22, 19, 23, 21] and convert the mean from Celsius to Fahrenheit" \
  mcp="(cmd: 'ojob mcps/mcp-math.yaml', timeout: 5000)" rpm=20 __format=md
```

## Using MCPs as STDIO or HTTP Remote Server

All MCPs in this catalog can be used in two modes:

- **STDIO mode**: The MCP is executed directly and communicates via standard input/output.
- **HTTP remote server mode**: By providing the `onport` argument, the MCP will start an HTTP server on the specified port, allowing remote calls.

### Example: Running as HTTP remote server

```bash
ojob mcps/mcp-db.yaml onport=12345
```

This will start the MCP on port 12345. You can then interact with it remotely using HTTP requests or by configuring tools to use the remote MCP endpoint.

You can use the same approach for any MCP in the catalog (e.g., `mcp-email.yaml`, `mcp-notify.yaml`, `mcp-net.yaml`).

## Authenticating HTTP MCP servers

When a MCP is exposed with `onport`, anyone who can reach the port gets full tool access — there is
no authentication by default, so HTTP mode is normally only safe on `localhost` or a trusted network.
Every MCP in this catalog (built on `oJobMCP.yaml`'s `httpdMCP`) supports an **optional** shared
bearer token to lock this down, with no changes required to the MCP's own yaml.

STDIO mode is unaffected — the client already owns the process, so there's nothing to authenticate.

Enable it by setting `OJOB_MCP_AUTH_TOKEN` before starting the server:

```bash
OJOB_MCP_AUTH_TOKEN=s3cr3t ojob mcps/mcp-file.yaml onport=8080
```

With no token set, the server behaves exactly as before (fails open — this is a purely opt-in
feature). Once a token is set, every request to the MCP endpoint (`/mcp` by default) must include a
matching `Authorization: Bearer s3cr3t` header, or it receives a `401 Unauthorized`. The `/healthz`
and `/metrics` endpoints stay unauthenticated (they're liveness probes/scrape targets); if you need
those protected too, use oJob-common's `httpdDefaultAuth` shortcut.

Related environment variables (all optional):

| Variable | Purpose | Default |
|---|---|---|
| `OJOB_MCP_AUTH_TOKEN` | The shared bearer token. Unset = auth disabled. | *(none)* |
| `OJOB_MCP_AUTH_HEADER` | Header to read the credential from. | `authorization` |
| `OJOB_MCP_AUTH_SCHEME` | Scheme prefix expected before the token. | `Bearer` |
| `OJOB_MCP_AUTH_REALM` | Realm reported in the `WWW-Authenticate` challenge. | the MCP's server name |
| `OJOB_MCP_AUTH_CHALLENGE` | Whether 401 responses include a `WWW-Authenticate` header. | `true` |

The same `authtoken`/`authheader`/`authscheme`/`authrealm`/`authchallenge` arguments can be passed
directly to `httpdMCP` in a custom yaml instead of using environment variables, but the env var is
the recommended way to configure the catalog's MCPs: it keeps the token out of the process's
command-line arguments (and therefore out of `ps` output and other jobs' args).

### Client configuration examples

Start the server in the [wiki quickstart](../docs/WIKI.md#serve-a-new-wiki-over-mcp)
for HTTP, or use the STDIO launch arguments below and let the client start it.
Replace `/absolute/path/to/ojob`, `/absolute/path/to/mini-a`, and
`/absolute/path/to/team-wiki` with your paths. Use `command -v ojob` in your
shell to find the launcher. Select either transport for the `team-wiki` entry.
For the restricted reader, use `mcp-wiki-safe.yaml` and omit `wikiguide`.

**Mini-A.** Connect by URL and inspect the server and its skill manifests.

```sh
mini-a mcptest=true mcptestreport=true \
  "mcp=(type: remote, url: 'http://127.0.0.1:8888/mcp')"
mini-a useskills=true "mcp=(type: remote, url: 'http://127.0.0.1:8888/mcp')"
```

For authenticated HTTP, add `auth: (type: bearer, token: 'YOUR_TOKEN')`
to the remote connection map.

For STDIO, pass the executable and arguments as an array.

```sh
mini-a useskills=true 'mcp=[(id: "team-wiki", type: stdio, cmd: ["/absolute/path/to/ojob", "/absolute/path/to/mini-a/mcps/mcp-wiki.yaml", "wikiroot=/absolute/path/to/team-wiki", "label=Team Handbook", "wikiguide=team-handbook-guide/", "modern=true"])]'
```

List the MCP skills, select the server-qualified `team-handbook-guide`, and
approve the manifest when prompted. Use `/skills remote team-handbook-guide`
to find the ID, then put `$` followed by that ID at the start of the goal.
Ask it to consult
`references/terminology.md` for the delayed-dispatch question.

**VS Code with GitHub Copilot.** Use **MCP: Add Server** in the Command
Palette. Choose HTTP and enter `http://127.0.0.1:8888/mcp`, or choose Command
(STDIO) and enter the launcher and arguments from the example below. Select
the configuration destination for your Copilot session. The guided flow can
write Copilot Global or workspace-root `.mcp.json` where available. For an
editor-managed workspace configuration, use `.vscode/mcp.json` with a
`servers` map. These are two transport examples for that map.

```json
{
  "servers": {
    "team-wiki": {
      "type": "stdio",
      "command": "/absolute/path/to/ojob",
      "args": ["/absolute/path/to/mini-a/mcps/mcp-wiki.yaml", "wikiroot=/absolute/path/to/team-wiki", "label=Team Handbook", "wikiguide=team-handbook-guide/", "modern=true"]
    }
  }
}
```

For HTTP, use `"team-wiki": {"type": "http", "url": "http://127.0.0.1:8888/mcp"}`
inside `servers`. For shared bearer authentication, add
`"headers": {"Authorization": "Bearer ${input:wiki-token}"}` and a matching
password input with ID `wiki-token` in the top-level `inputs` array.
Check **Agent Customizations → MCP Servers** for the connection. VS Code
1.147 enables Skills over MCP by default. Approve this server's skills when
prompted and check **Agent Customizations → Skills** for the guide.
[VS Code setup](https://code.visualstudio.com/docs/agent-customization/mcp-servers) ·
[Configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) ·
[Skills over MCP](https://code.visualstudio.com/updates/v1_147/)

**Claude Code.** Choose one command and verify the connection with `/mcp`.

```sh
claude mcp add --transport http team-wiki http://127.0.0.1:8888/mcp
claude mcp add --transport stdio team-wiki -- /absolute/path/to/ojob \
  /absolute/path/to/mini-a/mcps/mcp-wiki.yaml \
  wikiroot=/absolute/path/to/team-wiki 'label=Team Handbook' \
  wikiguide=team-handbook-guide/ modern=true
```

For authenticated HTTP, add `--header "Authorization: Bearer $MCP_WIKI_TOKEN"`
using your token. Claude Code documents MCP skills for supported sessions as
of v2.1.331. Check its account, model, and organization requirements if
`/team-wiki:team-handbook-guide` is missing. [Claude Code MCP and skills](https://code.claude.com/docs/en/mcp#use-skills-from-mcp-servers)

**Claude Desktop.** For a local server, open **Settings → Developer → Edit Config**
(`claude_desktop_config.json`) and merge the following entry. Restart the app
and check for the wiki tools. Use `context` and `read` to consult the guide.

```json
{
  "mcpServers": {
    "team-wiki": {
      "command": "/absolute/path/to/ojob",
      "args": ["/absolute/path/to/mini-a/mcps/mcp-wiki.yaml", "wikiroot=/absolute/path/to/team-wiki", "label=Team Handbook", "wikiguide=team-handbook-guide/", "modern=true"]
    }
  }
}
```

For a remote custom connector, enter the server's reachable HTTPS URL in
**Customize → Connectors**. Claude connects from Anthropic's cloud, so a
loopback URL is only suitable for clients connecting from your machine.
[Local Desktop setup](https://modelcontextprotocol.io/docs/develop/connect-local-servers) ·
[Remote connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

**Codex.** Choose one command. Check `codex mcp list` and ask Codex to search
the wiki to verify tool access.

```sh
codex mcp add team-wiki --url http://127.0.0.1:8888/mcp
codex mcp add team-wiki -- /absolute/path/to/ojob \
  /absolute/path/to/mini-a/mcps/mcp-wiki.yaml \
  wikiroot=/absolute/path/to/team-wiki 'label=Team Handbook' \
  wikiguide=team-handbook-guide/ modern=true
```

The equivalent HTTP entry in `~/.codex/config.toml` is below. Set
`bearer_token_env_var = "MCP_WIKI_TOKEN"` there for an authenticated server.
For STDIO use `command` and `args` with the same values as the CLI command.

```toml
[mcp_servers.team-wiki]
url = "http://127.0.0.1:8888/mcp"
```

[Codex MCP setup](https://developers.openai.com/learn/docs-mcp)

#### OpenCode V2

Run `opencode --version` to confirm you are using 2.x. From your OpenCode
project, choose one command. For HTTP, start the server from the wiki
quickstart first. For STDIO, OpenCode starts the server.

```sh
opencode mcp add team-wiki --url http://127.0.0.1:8888/mcp

opencode mcp add team-wiki -- /absolute/path/to/ojob \
  /absolute/path/to/mini-a/mcps/mcp-wiki.yaml \
  wikiroot=/absolute/path/to/team-wiki 'label=Team Handbook' \
  wikiguide=team-handbook-guide/ modern=true
```

The CLI adds the server to your project configuration. Add `--global` before
the URL option or the `--` separator for a user-wide entry. To configure a
project manually, merge one of the following examples into `opencode.json`
or `opencode.jsonc`. [OpenCode V2 CLI](https://opencode.ai/docs/cli/commands#mcp)

**Streamable HTTP**

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "team-wiki": {
        "type": "remote",
        "url": "http://127.0.0.1:8888/mcp",
        "protocol": "auto"
      }
    }
  }
}
```

**STDIO**

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "team-wiki": {
        "type": "local",
        "command": [
          "/absolute/path/to/ojob",
          "/absolute/path/to/mini-a/mcps/mcp-wiki.yaml",
          "wikiroot=/absolute/path/to/team-wiki",
          "label=Team Handbook",
          "wikiguide=team-handbook-guide/",
          "modern=true"
        ],
        "protocol": "auto"
      }
    }
  }
}
```

If you used the CLI, add `"protocol": "auto"` to the generated server
entry to try the 2026-07-28 protocol with legacy fallback. For HTTP bearer
authentication, add `"oauth": false` and
`"headers": {"Authorization": "Bearer {env:MCP_WIKI_TOKEN}"}` to the server
entry. Set `MCP_WIKI_TOKEN` in the environment that launches OpenCode.
[OpenCode V2 MCP configuration](https://opencode.ai/docs/mcp-servers/)

Run `opencode mcp list` and look for `team-wiki` marked **connected**.
OpenCode's protocol setting controls the connection revision. Native
MCP skill discovery depends on the client. To use the guide through wiki
tools, ask OpenCode to call `context`, read its `guidePath`, then follow
`references/terminology.md`. When the server publishes skill resources, you
can also ask OpenCode to list its MCP resources and open
`skill://team-handbook-guide/references/terminology.md`.
[OpenCode V2 MCP resources](https://opencode.ai/docs/mcp-servers/#resources)

#### OpenCode V1

OpenCode V1 uses server entries directly below `mcp`. Omit `protocol` in V1
and use the wiki tools to open the guide.
[OpenCode V1 setup](https://opencode.ai/v1/docs/mcp-servers/)

#### Try the wiki

**Try it in any client.** Ask “Where do I check a delayed dispatch?” with
the `team-wiki` tools enabled. To test native MCP skill support, check whether
the client lists `team-handbook-guide` and can open
`references/terminology.md`. If it only lists tools, ask it to call
`context`, read the returned `guidePath` and its terminology reference,
then search for *scheduler* and cite the runbook. For the restricted reader,
use `search` followed by `read` with the returned reference.

The shared bearer token authenticates requests to the bundled MCP server. For outbound connections, Mini-A also supports generic OAuth2 through OpenAF's `$mcp` client; see [remote MCP OAuth2 configuration](../USAGE.md#oauth2-authentication-for-remote-mcp-servers).

For production deployments of these bundled servers beyond a single shared token (mTLS, per-user OAuth, IP allowlisting), put
a reverse proxy (e.g. Caddy, nginx, oauth2-proxy) in front of the MCP port instead.

**Agent Plugins**: a downloaded [Agent Plugins](https://agent-plugins.org) directory's `mcp.json`
servers (`plugins=`/`pluginsroot=`) are auto-converted into these same `$mcp` config shapes — `stdio`
servers become an array-form `cmd`, `streamable-http`/`sse` servers become `type: remote`/`sse`. The
same limitation applies here as above: only a `streamable-http`/`sse` server's `Authorization: Bearer
<token>` header converts to the `auth:` form; any other declared header is dropped with a warning. See
[docs/AGENT-PLUGINS.md](../docs/AGENT-PLUGINS.md).

## Auditing MCP tool calls

Every MCP in this catalog (built on `oJobMCP.yaml`'s `httpdMCP`/`stdioMCP`) supports an **optional**
audit log of every tool call, with no changes required to the MCP's own yaml. Unlike bearer-token
auth, this works in both HTTP and STDIO mode.

Enable it by setting `OJOB_MCP_AUDIT` before starting the server:

```bash
OJOB_MCP_AUDIT=true ojob mcps/mcp-file.yaml onport=8080
```

With it unset (or `false`), the server behaves exactly as before (off by default — this is a purely
opt-in feature). Once enabled, every `tools/call` request logs one line via OpenAF's `log()` function
before the tool's job runs: `[audit] <server name> tool=<name> args=<json>`.

The same `audit` argument can be passed directly to `httpdMCP`/`stdioMCP` in a custom yaml (or via
each MCP's own `audit=true` CLI arg, where documented) instead of using the environment variable, but
the env var is the recommended way to configure the catalog's MCPs, consistent with `OJOB_MCP_AUTH_TOKEN`.

## How to unit test a MCP

### STDIO based

List tools: 

```bash
oafp in=mcp data="(cmd: 'docker run --rm -i mcp/wikipedia-mcp')" inmcptoolslist=true
```

Call a tool:

```bash
oafp in=mcp data="(cmd: 'docker run --rm -i mcp/wikipedia-mcp', tool: extract_key_facts, params: (title: 'Portugal'))"
```

### Remote based

List tools:

```bash
oafp in=mcp data="(type: remote, url: 'http://wikipedia.mcps.local:1234/mcp')" inmcptoolslist=true
```

Call a tool:

```bash
oafp in=mcp data="(type: remote, url: 'http://wikipedia.mcps.local:1234/mcp', tool: extract_key_facts, params: (title: 'Portugal'))"
```

Remember to adjust hostnames, ports, and authentication parameters to match the MCP instance you are testing against.

## Repository tests

To execute the full Mini‑A test suite, run the following from the main repository folder:

```
ojob tests/autoTestAll.yaml
```

This uses oJob to orchestrate all tests; running from the repo root ensures relative paths resolve correctly.

The test run will produce an `autoTestAll.results.json` file in the repository. Review it for outcomes and remove it before your final commit.
