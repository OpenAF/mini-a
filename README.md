# OpenAF mini-a

![/.github/version.svg](/.github/version.svg)

Mini-A is a minimalist autonomous agent that uses LLMs, shell commands and/or MCP servers to achieve user-defined goals. Simple, flexible, and easy to use as a library, CLI tool, or embedded interface.

JavaScript implementations are grouped by functionality under `js/` (`core`,
`session`, `web`, `memory`, `skills`, `wiki`, and `studio`). The root keeps the public
`mini-a.js` library and the console, model manager, memory manager, MCP tester,
wiki manager, and dreams entry points. YAML jobs and shell launchers retain their
existing paths. Direct users of other libraries should use their new paths, for
example `loadLib((getOPackPath("mini-a") || ".") + "/js/wiki/mini-a-wiki.js")`.
Internal dependencies resolve from the executing package so a checkout can coexist
with another installed Mini-A version.


[Wiki Studio](docs/WIKI-STUDIO.md) provides a separate authenticated local browser
for filesystem wikis, Markdown editing, graph exports, staged imports, jobs and
verified recovery. Start with `ojob mini-a-wiki-studio.yaml studiohome=/data/studio
studioallowroots='["/data/wikis"]'`. Browsing requires no model. For both
configuration formats, see [wiki roots](docs/WIKI-STUDIO.md#start-without-a-model)
and [server-side import directories](docs/WIKI-STUDIO.md#import-an-allowlisted-server-directory).
See the Studio guide for capabilities and disabled outbound adapters. The usage guide pairs [JSON and SLON examples for other parameters](USAGE.md#json-and-slon-parameter-examples).

![/.github/mini-a-web-screenshot1.jpg](/.github/mini-a-web-screenshot1.jpg)

![/.github/mini-a-con-screenshot.png](/.github/mini-a-con-screenshot.png)

> **⚡ New Performance Optimizations!** Mini-A now includes automatic optimizations that reduce token usage by 40-60% and costs by 50-70% with zero configuration. [Learn more →](docs/WHATS-NEW.md)

```mermaid
flowchart LR
  User((You)) -->|Goal & Parameters| MiniA[Mini-A Orchestrator]
  MiniA -->|Reasoning & Planning| LLM["LLM Models (Main & Low-Cost)"]
  MiniA -->|Tool Invocations| MCP["MCP Servers (Time, Finance, etc.)"]
  MiniA -->|Shell Tasks| Shell["Optional Shell"]
  MCP -->|Structured Data| MiniA
  Shell -->|Command Output| MiniA
  LLM -->|Thoughts & Drafts| MiniA
  MiniA -->|Final Response| User
  classDef node fill:#2563eb,stroke:#1e3a8a,stroke-width:2px,color:#fff
  classDef peripheral fill:#bfdbfe,stroke:#1d4ed8,color:#1e3a8a
  class User node
  class MiniA node
  class LLM,MCP,Shell peripheral
```

## Quick Start

Two steps to use:

1. Set `OAF_MODEL` environment variable to the model you want to use:
   ```bash
   export OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000, temperature: 1)"
   ```
   Optional: add `OAF_LC_MODEL` for a low-cost helper model and `OAF_VAL_MODEL` to use a dedicated validation model in deep research mode. You can also override them per run with `modellc=...` and `modelval=...`. Set `OAF_VISUAL_MODEL` or `modelvisual=...` for a dedicated image-analysis model (otherwise the main model is used). Use `modeldec=...` to override `OAF_DECIDE_MODEL` for decision calls.

   Use the built-in model manager when you prefer to store encrypted
   definitions instead of exporting raw environment variables:
   ```bash
   mini-a modelman=true
   ```
   The manager lets you create, import, rename, export, and delete reusable
   definitions that can then be exported as `OAF_MODEL`/`OAF_LC_MODEL` values or copied as raw SLON/JSON for sharing.

   For working-memory operations, launch the memory manager:
   ```bash
   mini-a memoryman=true usememory=true memoryuser=true
   ```
   It provides global/session memory summaries, entry inspection, search,
   selective delete, and age-based pruning.

2. Run the console:
   ```bash
   opack exec mini-a
   ```
   Type your goal at the prompt, or pass it inline:
   ```bash
   opack exec mini-a goal="your goal"
   ```
   If you enabled the optional alias displayed after installation, you can use `mini-a ...` instead.

Shell access is disabled by default for safety; add `useshell=true` when you explicitly want the agent to run commands.

## Next Steps

### Helpful first commands

- Show all console/web/planning flags and defaults:
  ```bash
  mini-a -h
  ```
- Run one custom slash command/skill template without entering interactive mode:
   ```bash
   opack exec mini-a exec="/my-command first second"
   ```
- Print starter templates for reusable console assets:
   ```bash
   mini-a --agent
   mini-a --skill
   mini-a --command
   mini-a --hook
   ```

`exec=` resolves a slash template from `~/.openaf-mini-a/commands/` or `~/.openaf-mini-a/skills/`, renders placeholders, runs the resulting goal (including hooks), and exits.

### Console templates and hooks

- Custom commands: `~/.openaf-mini-a/commands/*.md` (`extracommands=<path1>,<path2>`)
- Skills: `~/.openaf-mini-a/skills/<name>/SKILL.md`, `~/.openaf-mini-a/skills/<name>/SKILL.yaml|yml|json`, or `~/.openaf-mini-a/skills/<name>.md|yaml|yml|json` (`extraskills=<path1>,<path2>`).
- Hooks: `~/.openaf-mini-a/hooks/*.{yaml,yml,json}` with events `before_goal`, `after_goal`, `before_tool`, `after_tool`, `before_shell`, `after_shell` (`extrahooks=<path1>,<path2>`)
- Agent Plugins ([agent-plugins.org](https://agent-plugins.org)): `plugins=<dir1,dir2>` or `pluginsroot(s)=<dir>` — see [docs/AGENT-PLUGINS.md](docs/AGENT-PLUGINS.md)
- Starter generators: `mini-a --command`, `mini-a --skill`, `mini-a --hook`, `mini-a --agent`

With `useskills=true`, Mini-A also discovers bundled skills including
`mini-a-wiki-retrieval`, `mini-a-skill-authoring`, and
`mini-a-runtime-diagnostics`. For example:

```bash
opack exec mini-a useskills=true skillsautosearch=false goal='Use $local:mini-a-skill-authoring to draft a local review skill.'
```

The bundle follows the running checkout or installed package, including when
launched from another directory; `utilsroot` does not redirect it. Local roots
are ordered user/default, `extraskills`, plugin, then bundled, with the first
matching name winning. Collision diagnostics identify the winning and ignored
paths. Use `$local:<name>` when a virtual skill has the same name.

Bundling preserves `useskills=false` and the conditional `skillsautosearch`
default. It adds no selection calls by itself. Instructions and supporting
references ship locally; execution still requires the relevant tools and sources.
Normal `fileallow`, tool filters, access modes, and skill budgets apply.

For visual responses, the bundled `mini-a-visual-output` skill provides on-demand
guides and examples for Chart.js, Mermaid, LaTeX math, and Leaflet. Enable the
relevant renderer and request the skill explicitly, for example:

```bash
opack exec mini-a useskills=true skillsautosearch=false usemath=true goal='Use $local:mini-a-visual-output to explain the quadratic formula.'
```

Use `usecharts`, `usediagrams` (alias `usemermaid`), or `usemaps` for the other
formats. Rich rendering happens in the web UI; console transcripts preserve
their source. See [visual-output skill guidance](USAGE.md#visual-output-skill)
for loading, validation, and browser asset requirements.

- Override the base home directory: `homedir=<path>` (reads `.openaf-mini-a` from `<path>` instead of `~`)

See [USAGE.md](USAGE.md) for full template placeholders, precedence rules, and examples.

### Console productivity tips

- `/show` lists active parameters (`/show use` filters by prefix)
- `/skills [prefix]` lists discovered skills
- `/compact [n]` and `/summarize [n]` condense history
- `/last [md]` reprints the previous final answer
- `/sources` lists its citations, `/sources 2` shows the saved excerpt and `/sources 2 open` reads the current wiki page. In the web view, select `[2]` or expand **Sources**. See [Checking numbered citations](USAGE.md#checking-numbered-citations) for batch output and the default `citations=auto`.
- `/save <path>` writes the previous final answer to disk
- `@path/to/file` inlines file content into goals; use `\@token` for a literal `@token` and `\$token` for a literal `$token`

### Web UI quick start

Start the browser UI:
```bash
./mini-a-web.sh onport=8888
```

Then open `http://localhost:8888`.

For the console-oriented **Advanced** mode, add `webadvanced=true`. When `webtoken`
is omitted, Mini-A generates a fresh token, prints the access URL, and tries to open
the operating system browser on the configured port. To supply your own token, add
`webtoken=<secret>` and open `http://localhost:8888/#token=<secret>`. It adds shared console slash commands,
settings/presets, detailed activity and debug traces, and subsystem operation screens.
Slash commands open dedicated panes with readable results, searchable Help,
answer/wiki readers, and paginated previous results. Progress remains in Live activity.
See [Advanced web console](USAGE.md#advanced-web-console).

For application integration, see [iframe context and same-origin prompt handoff](docs/WEB-EMBED.md).
The opt-in bridge accepts validated parameters and can expand a parent input box into a conversation.

For history/attachments and S3-backed history examples, see [USAGE.md](USAGE.md#web-ui-quick-start).

**Security note**: by default the web UI has no authentication — anyone who can reach the port can submit goals, and with `useshell=true` that is equivalent to remote code execution. Set `webtoken=<secret>` to require an `x-mini-a-token` header (or a `?token=` query param, used automatically by the bundled UI) on every request, and prefer binding the port to localhost or placing it behind a reverse proxy/VPN rather than exposing it directly. Optional math rendering (KaTeX) is loaded from a public CDN, so it degrades gracefully but is unavailable in fully offline deployments.

### Running in Docker

Mini-A can run in Docker containers for isolated execution and portability.

To run the entire agent inside a local Docker Sandbox, see [Run Mini-A in Docker Sandboxes (`sbx`)](USAGE.md#run-mini-a-in-docker-sandboxes-sbx). The guide covers the interactive console and a single goal with read-only project access.

#### Simple Docker Usage (Recommended)

The `openaf/mini-a` image comes with Mini-A pre-installed for immediate use:

**CLI console:**
```bash
docker run --rm -ti \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/mini-a
```

**Console with MCP servers and custom rules:**
```bash
docker run --rm -ti \
  -e OAF_MODEL=$OAF_MODEL \
  -e OAF_LC_MODEL=$OAF_LC_MODEL \
  openaf/mini-a \
  mcp="(cmd: 'ojob mcps/mcp-time.yaml')" \
  rules="- the default time zone is Asia/Tokyo"
```

**Console with knowledge and rules loaded from files:**
```bash
docker run --rm -ti \
  -e OAF_MODEL=$OAF_MODEL \
  -v $(pwd):/work -w /work \
  openaf/mini-a \
  knowledge="$(cat KNOWLEDGE.md)" \
  rules="$(cat RULES.md)"
```

**Web interface:**
```bash
docker run -d --rm \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  -p 12345:12345 \
  openaf/mini-a onport=12345
```

**Web interface with streaming:**
```bash
docker run -d --rm \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  -p 12345:12345 \
  openaf/mini-a onport=12345 usestream=true
```

**Goal execution:**
```bash
docker run --rm \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/mini-a \
  goal="your goal here" useshell=true
```

#### Advanced Docker Usage

For custom OpenAF installations or specific oPack combinations, use the base image:

**CLI console:**
```bash
docker run --rm -ti \
  -e OPACKS=mini-a -e OPACK_EXEC=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/oaf:edge
```

**Web interface:**
```bash
docker run -d --rm \
  -e OPACKS=mini-a -e OPACK_EXEC=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  -p 12345:12345 \
  openaf/oaf:edge onport=12345
```

**Goal execution:**
```bash
docker run --rm \
  -e OPACKS=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/oaf:edge \
  ojob mini-a/mini-a.yaml goal="your goal here" useshell=true
```

See [USAGE.md](USAGE.md#running-mini-a-in-docker) for comprehensive Docker examples including multiple MCPs, AWS Bedrock, planning workflows, and more.

### Simple Examples

**List files:**
```bash
mini-a goal="list all JavaScript files in this directory" useshell=true
```

**Using MCP servers:**
```bash
mini-a goal="what time is it in Sydney?" mcp="(cmd: 'ojob mcps/mcp-time.yaml', timeout: 5000)"
```

`mcp-web` also includes `http-request` for direct HTTP verbs (`GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`); use `readwrite=true` when you need mutating verbs.

```bash
mini-a goal="inspect rust-lang.org response headers" \
  mcp="(cmd: 'ojob mcps/mcp-web.yaml', timeout: 5000)"
```

**Testing MCP servers interactively:**
```bash
mini-a mcptest=true mcp="(cmd: 'ojob mcps/mcp-time.yaml')"
```

**Aggregate MCP tools via proxy (single tool exposed):**
```bash
mini-a goal="compare release dates across APIs" \
  usetools=true mcpproxy=true \
  mcp="[(cmd: 'ojob mcps/mcp-time.yaml') | (cmd: 'ojob mcps/mcp-fin.yaml')]" \
  useutils=true
```
This keeps the LLM context lean by exposing a single `proxy-dispatch` tool even when multiple MCP servers and the Mini Utils Tool are active. For large tool payloads, `proxy-dispatch` can also load arguments from `argumentsFile` and save results to a temporary JSON `resultFile` (`resultToFile=true`) to avoid context bloat. Prefer this pattern when `useutils=true` (recommended) or `useshell=true readwrite=true` and payloads are expected to be large. See [docs/MCPPROXY-FEATURE.md](docs/MCPPROXY-FEATURE.md) for a deep dive.

For some tool-calling runs with `gpt-oss-120b`, enabling `usejsontool=true` can improve reliability:

```bash
mini-a goal="what is the current time?" usetools=true mcpproxy=true usejsontool=true
```

This adds a compatibility shim for accidental `json` tool calls and feeds the payload back into Mini-A's normal action flow.

**Chatbot mode:**
```bash
mini-a goal="help me plan a vacation in Lisbon" chatbotmode=true
```

**Real-time streaming:**
```bash
mini-a goal="explain the history of computing" usestream=true
```

## Installation

1. Install OpenAF from [openaf.io](https://openaf.io)
2. Install oPack:
   ```bash
   opack install mini-a
   ```
3. Set your model configuration (see Quick Start above)
4. Start using Mini-A via `opack exec mini-a` (or the `mini-a` alias if you added it)!

## Parameter Help

Run `mini-a help` (or `mini-a --help`) to see launch shortcuts followed by
parameters grouped by category and subcategory:

| Category | Subcategories |
| --- | --- |
| Session | Goals and prompts; history and attachments; context management; durable runs; console and editor |
| Models and execution | Model selection; decisions and advisors; budgets and limits; planning; research and validation; prompt and tool routing |
| Tools and permissions | Shell and sandbox; tools and utilities; MCP connections; MCP proxy and programmatic calls; skills and extensions |
| Memory and knowledge | Memory stores and retention; wiki graph; wiki retrieval and maintenance; wiki storage and access; ingestion and absorption; dream consolidation |
| Delegation and servers | Delegation and subtasks; worker registry; web interface |
| Output and diagnostics | Display and visualizations; files and logging |

Parameters are alphabetical within each subcategory, with their type, default,
and description. See [USAGE.md](USAGE.md) for the full parameter reference.

## Testing MCP Servers

Mini-A includes an interactive MCP server testing tool that helps you test and debug MCP servers before integrating them into your workflows.

### Using the MCP Tester

Open the standalone browser tester with a configured connection, or omit `mcp=` and enter a server URL in the browser.

```bash
mini-a mcptest=true onport=8888 'mcp=(type: ojob, options: (job: mcps/mcp-math.yaml))'
```

The browser captures up to 6 MiB per response by default. Add `mcptestmaxresultmib=32` to raise the cap to 32 MiB or `mcptestmaxresultmib=0` to disable it for testing.

Choose a tool in the request sidebar, fill in its arguments and select **Send**. Each request tab keeps its draft and latest response together. **Save** keeps a named request in the sidebar for the current connection. The response offers Raw, a tree and four source formats for recognized documents. Open **History** to preview a previous exchange, or **Edit as new** to try it in a separate tab. Select calls to preview their combined context cost before saving a group. **Server** contains capabilities and verified skills. **History** includes timing statistics and the recorded flow. The tester and its offline simulations run without a model key. [MCP browser tester guide](USAGE.md#mcp-browser-tester)

Launch the MCP tester console:
```bash
mini-a mcptest=true
```

Or connect to an MCP server directly:
```bash
mini-a mcptest=true mcp="(cmd: 'ojob mcps/mcp-time.yaml')"
```

For HTTP remote MCP servers:
```bash
mini-a mcptest=true mcp="(type: remote, url: 'http://localhost:9090/mcp')"
```

For SSE-based MCP servers:
```bash
mini-a mcptest=true mcp="(type: sse, url: 'http://localhost:9090/mcp')"
```

The tester negotiates the protocol revision automatically and reports whether tasks, elicitation, skills, resources and prompts are available (with the reason when they are not). Use **Show capabilities**, **Tasks**, **Skills** (list, read and verify file digests), **Resources** and **Prompts** from the menu. Tool calls follow task handles and answer server input requests (forms and URLs) interactively. For automation, add `mcptestreport=true` to print a feature report, verify every skill manifest and exit non-zero on failure:

```bash
mini-a mcptest=true mcptestreport=true mcp="(cmd: 'ojob examples/mcp-report-preview.yaml')"
```

Remote MCP connections also support OpenAF OAuth2 through `auth: (type: oauth2, ...)`, including client credentials and browser authorization-code login with optional protected token persistence. See [remote MCP OAuth2 configuration](USAGE.md#oauth2-authentication-for-remote-mcp-servers) for complete examples and runtime requirements.

### MCP Tester Features

The interactive tester provides:

- **Connection Management** - Connect to STDIO, HTTP Remote, HTTP SSE, oJob, dummy, or raw `$mcp(...)` configurations
- **Tool Discovery** - List all available tools from the connected MCP server
- **Tool Inspection** - View detailed information about tool parameters, types, and descriptions
- **Interactive Tool Calling** - Call any MCP tool with custom parameters through guided prompts
- **Advanced Config Support** - Merge extra `$mcp` options such as `shared`, `clientInfo`, `auth`, `strict`, `blacklist`, or future transport flags via JSSLON/JSON
- **Configuration Options** - Adjust settings like debug mode, tool selection display size, and result parsing
- **Reusable `mcp=` Output** - "Show mcp= parameter string" prints the active connection's config as a SLON string ready to paste into `mini-a mcp="..."` (mirrors how `modelman=true` prints `OAF_MODEL`/`OAF_LC_MODEL`)
- **Library Loading** - Load additional OpenAF libraries for extended functionality using `libs=` parameter

### Available Options

- `mcp` - MCP server configuration (SLON/JSON string or object)
- `libs` - Comma-separated list of libraries to load (e.g., `libs="@mini-a/custom.js,helper.js"`)
- `debug` - Enable debug mode for detailed MCP connection logging (can be toggled in the interactive menu)

### Example Session

```bash
# Launch the tester
mini-a mcptest=true

# 1. Choose "New connection"
# 2. Select "HTTP SSE" or "Raw $mcp config" when you need newer transport/options support
# 3. Enter the URL or the full JSSLON config
# 4. Optionally merge extra $mcp options such as "(shared: true, clientInfo: (name: 'Mini-A MCP Tester'))"
# 5. Choose "List tools" to see available tools
# 6. Choose "Call a tool" to test a specific tool
```

The tester includes automatic cleanup with shutdown handlers to properly close MCP connections when exiting.

## Features

- **Multi-Model Support** - Works with OpenAI, Google Gemini, GitHub Models, AWS Bedrock, Ollama, and more
- **Dual-Model Cost Optimization** - Use a low-cost model for routine steps with smart escalation (see [USAGE.md](USAGE.md#dual-model-setup-cost-optimization))
- **Advisor Strategy Mode** - Optional `modelstrategy=advisor` keeps LC as executor while consulting the main model for difficult steps with centralized gating, strict advisor JSON validation, lightweight no-tool enforcement, and budget-aware consult limits (default mode remains unchanged)
- **Built-in Performance Optimizations** - Automatic context management, dynamic escalation, and parallel action support deliver 40-60% token reduction and 50-70% cost savings (see [docs/OPTIMIZATIONS.md](docs/OPTIMIZATIONS.md))
- **Real-Time Streaming** - Display LLM tokens as they arrive with markdown-aware buffering for smooth rendering (`usestream=true`)
- **MCP Integration** - Seamless integration with Model Context Protocol servers (STDIO & HTTP)
  - **Decision Model** - `OAF_DECIDE_MODEL` enables semantic selection in dynamic/capability modes and ambiguous complexity assessment; `usedecide=false` opts out. A generic decision MCP is also available. See [Decisions](docs/DECISIONS.md#where-mini-a-uses-the-decision-api) for every place Mini-A uses it.
  - **Embedding Model** - `OAF_EMBED_MODEL` adds hybrid ranking to history search, skill discovery and wiki graph reconciliation, when those features are enabled. See [Embedding model uses](docs/EMBEDDINGS.md).
  - **Dynamic Tool Selection** - Intelligent filtering of MCP tools using stemming, synonyms, n-grams, and fuzzy matching (`mcpdynamic=true`)
  - **Tool Caching** - Smart caching for deterministic and read-only tools to avoid redundant operations
  - **Circuit Breakers** - Automatic connection health management with cooldown periods
  - **Lazy Initialization** - Deferred MCP connection establishment for faster startup (`mcplazy=true`)
  - **Proxy Aggregation** - Collapse all MCP connections (including Mini Utils Tool) into a single `proxy-dispatch` tool to minimize context usage (`mcpproxy=true`)
  - **Programmatic Tool Calling** - Optional per-session localhost HTTP bridge for calling MCP tools from scripts executed by the agent (`mcpprogcall=true`, requires `useshell=true`)
- **Built-in MCP Servers** - Database, file system, network, time/timezone, email, S3, RSS, Yahoo Finance, SSH, office documents, and more
- **MCP Self-Hosting** - Expose Mini-A itself as a templatable MCP server via `mcps/mcp-mini-a.yaml`; customize server name, title, tool description, and tool prefix at launch time (`servername=`, `servertitle=`, `tooldesc=`, `toolprefix=`) so a single YAML serves multiple personas without duplication
- **A2A Agent Bridge** - Consume any Google A2A-protocol agent (LangGraph, Vertex AI ADK, CrewAI, …) as MCP tools via `mcps/mcp-a2a.yaml`; discovers skills from `/.well-known/agent.json` Agent Cards and routes tasks via JSON-RPC 2.0
- **Optional Shell Access** - Execute shell commands with safety controls and sandboxing
- **Web UI** - Lightweight embedded chat interface for interactive use with clipboard controls for Markdown and static HTML exports
- **Planning Mode** - Generate and execute structured task plans for complex goals
  - **Simple Plans by Default** - Flat sequential planning is now the default (`planstyle=simple`) for better model compliance
  - **Plan Validation** - LLM-based critique validates plans before execution
  - **Dynamic Replanning** - Automatic plan adjustments when obstacles occur
  - **Legacy Compatibility** - Keep phase-based behavior when needed (`planstyle=legacy`)
  - **Mode Presets** - Quick configuration bundles (shell, chatbot, web, etc.) - see [USAGE.md](USAGE.md#mode-presets); set `OAF_MINI_A_MODE` to pick a default when `mode=` is omitted
- **Sub-Goal Delegation** - Hierarchical task decomposition with concurrent child agents
  - **Local Delegation** - Spawn child Mini-A agents in the same process for parallel subtask execution (`usedelegation=true`)
  - **Remote Worker Routing** - Route delegated subtasks by worker `/info` capabilities/limits plus A2A-compatible `skills`, with round-robin tie-breaks for equivalent workers (set `workers=http://worker1:8080,http://worker2:8080`)
  - **Optional A2A Transport** - Use A2A HTTP+JSON/REST worker endpoints instead of the legacy `/task` protocol (`usea2a=true`)
  - **Dynamic Worker Registration** - Workers can self-register/heartbeat/deregister through a dedicated parent registration server (`workerreg`, `workerregurl`, `workerevictionttl`)
  - **Worker API** - Headless HTTP API for distributed agent workloads across processes/containers/hosts (`mini-a-worker.yaml`)
  - **Autonomous Delegation** - LLM decides when to delegate via `delegate-subtask` tool
  - **Manual Delegation** - Console commands for interactive control (`/delegate`, `/subtasks`, `/subtask`)
  - **Depth Tracking** - Configurable nesting limits with automatic retry and deadline enforcement
- **Conversation Persistence** - Save and resume conversations across sessions (`conversation=...`; in `mini-a-con`, combine `usehistory=true`, `historykeep=true`, and `resume=true` to pick and continue prior console threads stored under `~/.openaf-mini-a/history/`; use `historykeepperiod=` and/or `historykeepcount=` for retention)
- **Rate Limiting** - Built-in rate limiting for API usage control
- **Metrics & Observability** - Comprehensive runtime metrics for monitoring and cost tracking
- **ASCII Sketch Guidance** - Encourage text-based sketch outputs in responses (`useascii=true`)
- **Interactive Maps** - Ask the agent to return Leaflet map snippets for geographic prompts, rendered directly in the console transcript and web UI (`usemaps=true`)
- **Math Formula Rendering** - Encourage LaTeX formulas rendered with KaTeX in the web UI (`usemath=true`)
- **Dreams (Sleep Pass)** - Off-line consolidation with explicit modes: memory `plan|apply`, wiki `auto|plan|apply|reorg|repair|reindex|graph|indexes`, proposal-first dry runs, and optional JSON reports — run via `/dream` or `mini-a dream=true`

## Documentation

- **[Mini-A Website](https://mini-a.ai)** - Project home, guides, and announcements
- **[Mini-A Toolkit](https://tk.mini-a.ai)** - Online toolkit and utilities
- **[What's New](docs/WHATS-NEW.md)** - Latest performance improvements and migration guide
- **[Quick Reference Cheatsheet](CHEATSHEET.md)** - Fast lookup for all parameters and common patterns
- **[Additional Parameter Reference](USAGE.md#additional-public-parameter-reference)** - Types, defaults and entry-point-specific options; use with the main usage reference
- **[Performance Optimizations](docs/OPTIMIZATIONS.md)** - Built-in optimizations for token reduction and cost savings
- **[Delegation Guide](docs/DELEGATION.md)** - Hierarchical task decomposition with local and remote delegation
- **[MCP Proxy Guide](docs/MCPPROXY-FEATURE.md)** - How to consolidate multiple MCP connections behind one `proxy-dispatch` tool
- **[Usage Guide](USAGE.md)** - Comprehensive guide covering all features
  - [Getting Started](USAGE.md#basic-usage)
  - [Model Configuration](USAGE.md#model-configuration)
  - [Mode Presets](USAGE.md#mode-presets)
  - [Advanced Features](USAGE.md#advanced-features)
  - [Planning Workflow](USAGE.md#planning-workflow)
  - [MCP Integration Deep Dive](USAGE.md#mcp-integration-deep-dive)
  - [Security Considerations](USAGE.md#security-considerations)
  - [Metrics and Observability](USAGE.md#metrics-and-observability)
- **[MCP Documentation](mcps/README.md)** - Built-in MCP servers catalog
- **[Creating MCPs](mcps/CREATING.md)** - Build custom MCP integrations
- **[External MCPs](mcps/EXTERNAL-MCPS.md)** - Community MCP servers
- **[Contributing Guide](CONTRIBUTING.md)** - Join the project
- **[Code of Conduct](CODE_OF_CONDUCT.md)** - Community standards

## Project Components

Mini-A ships with complementary components:

- **`mini-a.yaml`** - Core oJob definition that implements the agent workflow
- **`mini-a-con.js`** - Interactive console available through `opack exec mini-a` (or the `mini-a` alias)
- **`mini-a-mcptest.js`** - Interactive MCP server tester for testing and debugging MCP servers — launched via `mini-a mcptest=true`
- **`mini-a-memoryman.js`** - Interactive working-memory manager for inspecting and maintaining persisted global/session memories — launched via `mini-a memoryman=true`
- **`mini-a-wikiman.js`** - Guided wiki, graph, Dream and ingestion maintenance menus with replayable CLI commands; run `mini-a wikiman=true wikiroot=/path/to/wiki wikiaccess=rw` (see [usage](USAGE.md#wiki-operations-manager))
- **`mini-a-modelman.js`** - Interactive model/config manager, also reachable from the console via `/model` — launched via `mini-a modelman=true`
- **`js/wiki/mini-a-wiki-maintenance.js`** - Shared local writer lock and durable maintenance journal persistence.
- **`mini-a-dreams.js`** - Dream engine for memory/wiki consolidation with mode routing, reorg gates, and structured output/reporting — launched via `mini-a dream=true` or `/dream`
- **`mini-a.sh`** - Shell wrapper script for running directly from a cloned repository
- **`mini-a.js`** - Reusable library for embedding in other OpenAF jobs
- **`js/core/mini-a-progcall.js`** - Per-session localhost HTTP bridge used by programmatic MCP tool calling (`mcpprogcall=true`)
- **`js/core/mini-a-subtask.js`** - SubtaskManager for local child-agent delegation and remote worker delegation
- **`mini-a-web.sh` / `mini-a-web.yaml`** - Lightweight HTTP server for browser UI — launched via `mini-a web=true` or `mini-a onport=<port>` (or directly with `./mini-a-web.sh onport=<port>`)
- **`mini-a-worker.yaml`** - Headless HTTP API server for programmatic agent delegation (launch with `mini-a workermode=true`)
- **`mini-a-modes.yaml`** - Built-in configuration presets for common use cases (can be extended with `~/.openaf-mini-a_modes.yaml` or `~/.openaf-mini-a/modes.yaml`)
- **`utils/`** - Standalone oJobs for offline constellation HTML exports (`ojob utils/wikiGraph.yaml dir=... output=atlas.html`), wiki index/graph statistics (`ojob utils/indexStats.yaml dir=...`, `ojob utils/graphStats.yaml file=...`), and wiki hydration and dream reorganization with compaction (`ojob utils/wikiHydrate.yaml wikiroot=... source=...`, `ojob utils/wikiDream.yaml wikiroot=...`) — see [Wiki Guide](docs/WIKI.md#utility-ojobs-utils) and the [wiki quickstart](docs/WIKI-QUICKSTART.md) (also `mini-a wikihydrate=true|wikidream=true|wikiquery=true`)
- **`public/`** - Browser interface assets

## Common Configuration Options

| Option | Description | Default |
|--------|-------------|---------|
| `goal` | Objective the agent should achieve | Required |
| `fileallow` | Comma-delimited list or JSON/SLON array of files or directories allowed for built-in file access; directories include descendants. `[]` denies access. Server-controlled in Advanced web sessions. See [configuration and scope](USAGE.md#built-in-file-access-allowlist). | Unset (existing behavior) |
| `youare` | Override the opening persona sentence in the system prompt (inline text or `@file` path) to craft specialized agents | `"You are a goal-oriented agent running in background."` (Mini-A still appends the step-by-step directive, and adds the no-feedback remark for `mini-a-con`/`mini-a-web`) |
| `chatyouare` | Override the chatbot persona sentence when `chatbotmode=true` (inline text or `@file` path) | `"You are a helpful conversational AI assistant."` |
| `useshell` | Allow shell command execution | `false` |
| `hitl` | [Human review](USAGE.md#human-review) for selected checkpoints. Choose `off`, `policy`, `auto` or `strict`. | `off` |
| `hitlcheckpoints` | Comma-separated clarification, plan, action and result checkpoints | `action` |
| `hitltimeout` | Approval lifetime in milliseconds | `300000` |
| `hitlsign` | Send approved MCP calls a signed JWT as `hitl-approval-id` (secret from `hitlsignkeyenv`) | `false` |
| `hitlsignkeyenv` | Environment variable with the HS256 signing secret (32+ bytes) | `MINI_A_HITL_SIGN_KEY` |
| `hitlsignttl` | Signed approval token lifetime in milliseconds | `60000` |
| `shellguard` | Decision-based shell risk guard: `auto`, `off`, or `decide`; auto activates with a configured decision model unless `usedecide=false` | `auto` |
| `shellguardask` / `shellguarddeny` | Minimum risk requiring approval / denial (`low`, `medium`, `high`, `critical`); hard restrictions still win | `medium` / `critical` |
| `shellguardtimeout` | Decision transport timeout in milliseconds; failed assessment asks interactively or blocks headlessly | `5000` |
| `usesandbox` | Apply built-in OS sandbox presets for shell commands (`off`,`auto`,`linux`,`macos`,`windows`); warns and may degrade when the backend is unavailable | `off` |
| `sandboxprofile` | Optional macOS profile path for `sandbox-exec`; when omitted, Mini-A generates a restrictive temporary `.sb` profile | - |
| `sandboxnonetwork` | Disable network inside the built-in sandbox when supported; Windows remains best-effort | `false` |
| `readwrite` | Allow file system modifications | `false` |
| `mcp` | MCP server configuration (single or array) | - |
| `agent` | Path (or inline markdown) containing YAML frontmatter metadata (`model`, `capabilities`, `tools`, `constraints`, `knowledge`, `youare`, `mini-a`). `mini-a` can set any Mini-A args from the file. | - |
| `usetools` | Register MCP tools with the model | `false` |
| `usetoolslc` | Register MCP tools only on the low-cost model | `false` |
| `usejsontool` | Use JSON action dispatch instead of native tools on both model tiers; overrides `mcpproxynative=true` | `false` |
| `useutils` | Auto-register Mini Utils Tool utilities as an MCP connection (`init`, `filesystemQuery`, `filesystemModify`, `markdownFiles`, [`readDocument` and `inspectImage`](USAGE.md#reading-documents-and-images), plus console-only helpers like `userInput` when running `mini-a-con`) | `false` |
| `usestdutils` | When `useutils=true`, expose standard aliases (`read`, `glob`, `grep`, `webfetch`, `question`, `skill`, `todowrite`, and `bash` for shell) instead of legacy Mini Utils names | `false` |
| `useskills` | Expose the Mini Utils `skills` operation; when `useutils=false`, only the skills tool is registered | `false` |
| `useskillswiki` | Enable the on-demand [virtual skill library](docs/VIRTUAL-SKILLS.md); separate from local `useskills` | `false` |
| `skillsautosearch` | Discover/select enabled local/wiki skills via decide → low-cost → main; explicit overrides win | `false`, or `true` with `usedecide=true` and `OAF_DECIDE_MODEL` set |
| `skillsautolimit` | Combined skill candidate limit | `5` |
| `skillsmaxloaded` / `skillsmaxchars` | Shared per-run skill count / guidance character limits | `3` / `12000` |
| `skillwikiroot` | Directory for a dedicated virtual skill library; omit dedicated source settings to reuse `usewiki` | - |
| `utilsroot` | Root directory for Mini Utils Tool file operations (only when `useutils=true`) | `.` |
| `utilsallow` | Comma-separated allowlist of Mini Utils Tool names to expose (only when `useutils=true`) | unset |
| `utilsdeny` | Comma-separated denylist of Mini Utils Tool names to hide; applied after `utilsallow` (only when `useutils=true`) | unset |
| `mini-a-docs` | When `true` (and `utilsroot` is unset), sets `utilsroot` to `getOPackPath("mini-a")`; the `markdownFiles` tool description includes the resolved docs root so the LLM can navigate Mini-A documentation directly | `false` |
| `mcpproxy` | Aggregate all MCP connections (and Mini Utils Tool) under a single `proxy-dispatch` tool to save context; supports `argumentsFile` + `resultToFile` for large payload handoff | `false` |
| `adaptiverouting` | Enable adaptive rule-based route selection (direct/MCP/proxy/shell/utility/delegation) with fallback chains and trace output | `false` |
| `routerorder` | Comma-separated preferred route order (e.g. `mcp_direct_call,mcp_proxy_path,shell_execution`) | built-in default |
| `routerallow` | Comma-separated route allowlist applied by the adaptive router | unset |
| `routerdeny` | Comma-separated route denylist applied by the adaptive router | unset |
| `routerproxythreshold` | Payload-size threshold (bytes) where proxy routes are preferred for large requests | falls back to `mcpproxythreshold` |
| `mcpproxytoon` | When `mcpproxythreshold>0`, serialize proxy-spilled results as TOON text (`af.toTOON`) to improve search/read efficiency on large payloads | `false` |
| `contextguard` | Enable generic context/tool-output guardrails when `maxcontext=0`, including proactive compression and bounded `readresult` extraction | `false` |
| `contextguardbudget` | Explicit context ceiling when `maxcontext=0`; `0` uses automatic compaction and provider-overflow recovery | `0` |
| `toolresultmaxinline` | Max inline bytes kept from large tool or `readresult` outputs before spill/truncation under `contextguard` | `4096` when `contextguard=true` |
| `readresultmaxmatches` | Max matching regions returned by `proxy-dispatch` `readresult` `op='grep'` under `contextguard` | `20` when `contextguard=true` |
| `historyvm` | Persist exact conversation events in a conversation-owned journal and replace eligible old large provider messages with bounded, retrievable references | `false` |
| `historyvmmode` | History VM policy mode (`safe` is the only supported mode) | `safe` |
| `historyvmshadow` | Capture canonical events and estimate projection savings while leaving model requests unchanged | `false` |
| `contextvirtualization` | Enable opt-in Phase 2 multi-resolution ContextObjects, typed graph retrieval, consumer-specific assembly, and active progressive provider projection; requires `historyvm=true` | `false` |
| `contextvirtualizationshadow` | Dry-run and measure the same Phase 2 projection while continuing to send the Phase 1 provider context; requires `historyvm=true contextvirtualization=true` | `false` |
| `mcpprogcall` | Start a per-session localhost HTTP bridge so generated scripts can list/search/call MCP tools programmatically; requires `useshell=true` for script execution | `false` |
| `mcpprogcallport` | Port for the programmatic tool-calling bridge (`0` = auto-assign free port) | `0` |
| `mcpprogcallmaxbytes` | Max inline JSON response size before storing oversized tool results under `/result/{id}` | `4096` |
| `mcpprogcallresultttl` | Time-to-live in seconds for oversized stored results returned by `/result/{id}` | `600` |
| `mcpprogcalltools` | Optional comma-separated allowlist for bridge discovery and execution (downstream names in proxy mode) | `""` |
| `mcpprogcallbatchmax` | Max calls accepted per `/call-tools-batch` request | `10` |
| `chatbotmode` | Conversational assistant mode | `false` |
| `promptprofile` | System prompt verbosity profile (`minimal`, `balanced`, `verbose`). `balanced` omits examples/step-by-step tool-call walkthroughs and trims tool-schema descriptions to their essential clause; `verbose` restores full examples and schema detail | `minimal` in chatbot mode; `verbose` with `debug=true` outside chatbot mode; otherwise `balanced` |
| `lcreplytool` | Use a capture-only MCP tool for LC reply recovery on OpenAI-compatible/Ollama adapters, within `lcjsonretries` | `false` |
| `lcjsonretries` | Extra same-step low-cost retries for invalid reply JSON before main-model fallback; retries consume tokens and calls. See [reply JSON troubleshooting](docs/REPLY-JSON.md) | `1` |
| `systempromptbudget` | Maximum estimated system-prompt token budget before low-priority sections are dropped | - |
| `useplanning` | Enable task planning workflow with validation and dynamic replanning | `false` |
| `planstyle` | Planning style (`simple` flat steps by default, or `legacy` phase-based) | `simple` |

### Outer Loop Autonomous Coding

Mini-A now supports an optional durable autonomous loop with `outerloop=true`. This keeps per-session state under `~/.openaf-mini-a/sessions/<session-id>/`, reruns fresh agent cycles, persists plan/validation artifacts, and stops only when completion + validation succeed (or safety limits are reached).

For a single resumable run without enabling the outer loop, use `durable=true`. It writes redacted state and structured JSONL events to `~/.openaf-mini-a/runs/<runid>/`; resume with `resumerun=<runid>` and inspect with `runstatus=<runid>`. The existing `resume=true` conversation option retains its original meaning.

Example with external instructions:

```bash
mini-a "Implement the feature described in ./TASKS.md" \
  outerloop=true \
  useplanning=true \
  outerloopinstructions=./TASKS.md \
  valgoal="All implementation tasks are complete and the configured validation checks pass" \
  outerloopmaxcycles=8
```

Example without external instructions file:

```bash
mini-a "Refactor the parser and keep iterating until validation passes" \
  outerloop=true \
  valgoal="Parser tests pass and no regression is introduced" \
  outerloopmaxcycles=6
```

To resume an interrupted session, pass the same `outerloopsessionid` used in the original run. Mini-A will reuse the existing session directory (under `~/.openaf-mini-a/sessions/`) and continue from where it left off:

```bash
mini-a "Refactor the parser and keep iterating until validation passes" \
  outerloop=true \
  outerloopsessionid=session-20240601-120000-abc123 \
  valgoal="Parser tests pass and no regression is introduced" \
  outerloopmaxcycles=6
```
| Option | Description | Default |
|--------|-------------|---------|
| `usememory` | Enable structured working memory (`facts`, `evidence`, `openQuestions`, `hypotheses`, `decisions`, `artifacts`, `risks`, `summaries`) maintained across the run | `false` |
| `memoryscope` | Memory scope selector: `session`, `global`, or `both` (session-first lookup when combined) | `both` |
| `memorysessionid` | Optional session id used to isolate ephemeral session memory (defaults to `conversation` or runtime id) | - |
| `memorych` | JSSLON definition for an OpenAF channel used to persist and reload global working memory across runs (e.g. `{type:'file',options:{file:'/tmp/memory.json'}}`). With `memoryscope=both`, default writes go to global when a channel is configured; use explicit session scope for ephemeral entries. This is the durable/semantic side of Mini-A memory, while `memorysessionch` carries session/episodic state. | - |
| `memoryuser` | Convenience shorthand: enables `usememory` and sets `memorych`/`memorysessionch` to file channels under `~/.openaf-mini-a/` (only channels not already defined; directory auto-created). Also defaults `memorypromote=facts,decisions,summaries` and `memorystaledays=30`. | `false` |
| `toolargcheck` | Preflight-reject schema-declared missing parameters and unknown parameters only when `additionalProperties=false`. | `true` |
| `toolargrepair` | Before dispatch, repair obvious parameter-key typos, a single `arguments`/`params`/`input` wrapper, and parseable JSON object/array strings. | `true` |
| `memoryusersession` | Convenience shorthand: enables `usememory`, defaults `memoryscope=session`, and sets `memorysessionch` to a file-backed store under `~/.openaf-mini-a/` (only when not already defined; directory auto-created). | `false` |
| `memoryinject` | Controls what reaches the model: `summary` (counts only), `relevant` (adds a score-ranked, budget-capped block of durable memory), or `full` (the whole compact store every step) | `relevant` when `usememory=true`, else `summary` |
| `memoryreflect` | After a successful, non-trivial run, makes one extra LLM call that extracts durable memories from it (the main source of durable knowledge, since the model rarely calls `memory_write` unprompted) | `true` when `usememory=true` |
| `memoryreflectmodel` | Model config for the reflection pass, so it can use a cheaper model than the main run (falls back to `OAF_REFLECT_MODEL`, then the low-cost model, then the main model) | - |
| `metricsch` | JSSLON definition for an OpenAF channel used to record periodic Mini-A metrics snapshots (for example `{name:'mini-a-metrics',type:'mvs',options:{file:'/tmp/mini-a-metrics.db'}}`). By default Mini-A stores only the `mini-a` metric; optional `period`, `some`, and `noDate` fields mirror `ow.metrics.startCollecting`. | - |
| `memorymaxpersection` | Per-section memory cap before compaction | `80` |
| `memorymaxentries` | Total memory-entry cap across all sections | `500` |
| `memorycompactevery` | Run compaction/summarization every N memory mutations | `8` |
| `memorydedup` | Deduplicate near-identical memory entries before append | `true` |
| `memoryartifactttldays` | TTL for normalized tool/network observations before expiry removal | `7` |
| `memoryindexttldays` | TTL for list/search/index observation snapshots | `1` |

See [USAGE.md](USAGE.md#working-memory-structured-runtime-state) for the full memory reference, including candidate/active promotion (`memorycandidatedays`), the `memory_search`/`memory_write` actions, context-injection budgets (`memoryrelevantcap`, `memorybudget`, `memorysearchbudget`), session namespace GC (`memorysessionmaxdays`), and persistence cadence (`memorypersistevery`).

| `usewiki` | Enable persistent Markdown wiki knowledge base (`wiki` action and `/wiki` console commands) | `false` |
| `wikiaccess` | Wiki access mode (`ro` or `rw`) | `ro` |
| `wikibackend` | Wiki backend: `fs`, `s3`, `s3fs`, `es`, or read-only `http` (`https` alias) | `fs` |
| `wikiroot` | Filesystem wiki directory or local `.zip`/`.okt` archive when `wikibackend=fs`; archives are always read-only | `.` |
| `wikibucket` | S3 bucket for `s3`/`s3fs` wiki backends | - |
| `wikiprefix` | S3 key prefix for `s3`/`s3fs`, or Elasticsearch index name for `es` | `wiki/` (S3) / `mini_a_wiki` (ES) |
| `wikiurl` | S3 endpoint, Elasticsearch/OpenSearch base URL, or static page-server base URL when `wikibackend=http` | - |
| `wikiaccesskey` | S3 access key, or Elasticsearch username when `wikibackend=es` | - |
| `wikisecret` | S3 secret key, or Elasticsearch password when `wikibackend=es` | - |
| `wikiregion` | S3 region for `s3`/`s3fs` wiki backends | - |
| `wikiuseversion1` | Use S3 signature v1/path-style compatibility for wiki access | `false` |
| `wikiignorecertcheck` | Disable TLS certificate checks for wiki S3 access | `false` |
| `wikiindexdir` | Override local index/cache root for non-filesystem wiki indexes | - |
| `wikiretrievalconfig` | V2 budgets and read policy. `readPolicy: "auto"` adopts each published generation's index analysis for read-only wikis and mounts; `"strict"` requires configured analysis to match. Query preferences remain reader-controlled; writable build settings are unchanged. | `{ readPolicy: "auto" }` |
| `wikilexical` | SLON/JSON lexical configuration for Lucene (`language` defaults to `english`; inline `synonyms` and optional `synonymsFile` rules supported; enhanced build/query features are opt-in; read-only V2 index analysis follows the published generation by default) | `{ language: "english" }` |
| `wikisourceurl` | Optional Handlebars template rendering a page's canonical citation URL onto retrieval results (field `sourceUrl`, or `wikisourcefield`); never applied under `mcp-wiki-safe.yaml` restriction | - |
| `wikisourcefield` | Result field name the rendered citation URL is written to | `sourceUrl` |
| `wikisourceinline` | Also append the rendered URL into search results' description text | `false` |
| `wikis3artifactprefix` | Optional S3 prefix containing a published `.mini-a-wiki-lucene/` cache and, for `mcp-wiki`, `.mini-a-wiki-graph/graph.json`; downloaded into `wikiindexdir` on startup | - |
| `s3artifactbundle` | Use `<wikis3artifactprefix>/mini-a-wiki-index.zip` for S3 cache hydration | `false` |
| `wikihttpindexurl` | Optional HTTP artifact-bundle URL; defaults to `<wikiurl>/mini-a-wiki-index.zip` | - |
| `wikihttptimeout` | HTTP wiki request timeout in milliseconds | `30000` |
| `wikiartifactrefreshsecs` | Recheck HTTP or bundled-S3 artifact metadata between wiki requests; `0` disables periodic refresh | `0` |

Static HTTP wikis are read-only: pages are fetched live from `wikiurl`, while `list`, search, and graph use a published `mini-a-wiki-index.zip` containing `.mini-a-wiki-lucene/` and optionally `.mini-a-wiki-graph/graph.json`. Set `wikiartifactrefreshsecs` to refresh a long-running server after republishing; `0` retains startup-only checks. The Lucene-derived catalog excludes pages omitted from the search index.

See [the complete wiki guide](docs/WIKI.md) for backends, console/MCP operations, mounts, graphs, and publishing static bundles.
| `wikirestrictprofile` | `mcp-wiki-safe` restricted retrieval defaults profile (`tight`, `moderate`, or `relaxed`); `tight` preserves legacy defaults and individual `wikirestrict*` settings override profile values | `tight` |
| `wikimetacache` | Enable sharded wiki page metadata cache | `true` |
| `wikisearchscanbudget` | Max pages the wiki search scan-fallback path reads (shared across mounts) | `1000` |
| `wikisearchscanmaxms` | Wall-clock budget in milliseconds for the scan-fallback path (shared across mounts) | `15000` |
| `wikisearchcache` | Cache `backend.read()` results used by wiki search's scan-fallback path | `true` for `s3`/`http`/`es`, `false` for `fs`/archive |
| `wikisearchcachettlms` | TTL in milliseconds for the wiki search read cache | `15000` |
| `wikisearchcachemaxsize` | Max entries retained in the wiki search read cache | `500` |
| `wikisearchparallel` | Parallelize scan-fallback backend reads via `pForEach` (opt-in; see [the wiki guide](docs/WIKI.md) for the risk caveat) | `false` |
| `wikilintstaleddays` | Stale-page age threshold used by wiki lint | `90` |
| `wikilintstreamthreshold` | Page-count threshold that switches lint into streaming mode | `2000` |
| `wikilintmaxpairs` | Max near-duplicate pairs checked during streaming lint | `250000` |
| `usewikigraph` | Enable wiki knowledge-graph layer and `graph` action (auto-enabled when `wikigraphfalkorhost` is set) | `false` |
| `wikigraphsemantic` | Enable semantic extraction during graph build | `false` |
| `wikigraphcommunity` | Community algorithm for graph clustering | `louvain` |
| `wikigraphsearchhints` | Add graph-related page hints to wiki search | `true` |
| `wikigraphmounts` | Include attached wiki graph hints when mount graphs are available | `true` |
| `wikigraphhintcap` | Max related graph hints per search | `5` |
| `wikimountgraphttlms` | TTL for cached mount `graph.json` loads | `60000` |
| `wikigraphautosave` | Graph autosave mode: `always`, `debounced`, or `off` | `always` |
| `wikigraphsavedebouncems` | Debounce interval for graph autosave | `5000` |
| `wikigraphfalkorhost` | FalkorDB host for graph-backed wiki state/query; uses FalkorDB instead of the local wiki graph cache | - |
| `wikigraphfalkorport` | FalkorDB port | `6379` |
| `wikigraphfalkorgraph` | FalkorDB graph name | `mini_a_wiki` |
| `wikigraphfalkoruser` | FalkorDB user | - |
| `wikigraphfalkorpass` | FalkorDB password | - |

With `wikiretrievalv2=true` (the default; unpublished wikis retain legacy retrieval
with a warning), trusted search/retrieve calls can opt into one-hop
graph discovery using `expandGraph=true`, `maxGraphExpansion` (default 5, max 10)
and `maxGraphEdges` (default 256, max 4096). Graph evidence is source-revision
validated; cross-wiki links and shared keys stay within the selected federation
and share request budgets. Cross traversal honours the `wikigraphcross*` settings.
See [retrieval contracts](docs/WIKI-RETRIEVAL-V2.md).

Wiki folders become browsable sub-wikis when they contain `index.md`. Agents can use `wiki` ops `tree`, `browse`, and `backlinks` before selective `read`; read-write wikis also support `move` for link-repaired page relocation and `init path=<folder/>` for section indexes.

| Option | Description | Default |
|--------|-------------|---------|
| `useascii` | Encourage ASCII sketch outputs in agent responses | `false` |
| `usemaps` | Encourage Leaflet-based interactive map outputs for geographic data | `false` |
| `usemath` | Encourage LaTeX-style math formulas (`$...$`, `$$...$$`) for KaTeX rendering in the web UI | `false` |
| `usestream` | Enable real-time token streaming as LLM generates responses | `false` |
| `mode` | Apply preset from `mini-a-modes.yaml`, `~/.openaf-mini-a_modes.yaml`, or `~/.openaf-mini-a/modes.yaml` (supports comma-separated names, later presets win, and `include` inheritance) | - |
| `modelman` | Launch the interactive model definitions manager | `false` |
| `memoryman` | Launch the interactive working-memory manager (inspect/list/search/delete/prune global+session stores) | `false` |
| `workermode` | Launch the Worker API server (`mini-a-worker.yaml`) from the console entrypoint | `false` |
| `workers` | Comma-separated list of worker URLs for remote delegation (`workers=http://host1:8080,http://host2:8080`) | - |
| `usea2a` | Use A2A HTTP+JSON/REST binding (`/message:send`, `/tasks`, `/tasks:cancel`) for remote delegation | `false` |
| `workerreg` | Start dynamic worker registration server on the parent instance (port number) | - |
| `workerregtoken` | Bearer token for dynamic worker registration endpoints | - |
| `workerevictionttl` | Heartbeat TTL in milliseconds before dynamic worker eviction | `60000` |
| `workerregurl` | Parent registration endpoint(s) for worker self-registration (`workermode=true`) | - |
| `delegationstalltimeout` | Idle time before a delegated subtask is considered stalled; active subtasks keep running | `300000` |
| `delegationhardtimeout` | Optional absolute delegated subtask timeout regardless of activity | - |
| `workerskills` | JSON/SLON array of A2A-style worker skills exposed by `workermode=true` | - |
| `workertags` | Comma-separated tags appended to the default worker skill in `workermode=true` | - |
| `workerreginterval` | Worker registration heartbeat interval in milliseconds | `30000` |
| `workerurl` | Public base URL a worker advertises when self-registering (`workermode=true`) | `http://<host address>:<onport>` |
| `maxsteps` | Maximum *consecutive* steps without a successful action before forcing a final answer (default is `15` via `mini-a.sh`/ojob, `50` when using the `MiniA` class programmatically) | `15` |
| `maxtotalsteps` | Hard ceiling on *total* steps regardless of progress; forces a final answer the same way `maxsteps` does. `0` disables it | `0` |
| `rpm` | Rate limit (requests per minute) | - |
| `tpm` | Rate limit (tokens per minute across prompt + completion) | - |
| `maxcontext` | Context budget in tokens before proactive summarization | `0` |
| `contextguard` | Enable a generic small-window safety budget and bounded tool-output handling when `maxcontext=0` | `false` |
| `contextguardbudget` | Explicit context ceiling when `maxcontext=0`; `0` uses automatic compaction and provider-overflow recovery | `0` |
| `toolresultmaxinline` | Max inline bytes kept from large tool or `readresult` outputs before spill/truncation under `contextguard` | `4096` when `contextguard=true` |
| `readresultmaxmatches` | Max matching regions returned by `proxy-dispatch` `readresult` `op='grep'` under `contextguard` | `20` when `contextguard=true` |
| `historyvm` | Enable durable bounded conversation history; requires a writable `conversation=` path; web S3 history includes recoverable canonical snapshots | `false` |
| `historyvmmode` | History VM policy mode (`safe` is the only supported mode) | `safe` |
| `historyvmshadow` | Measure the VM projection without changing requests or registering retrieval tools | `false` |
| `contextvirtualization` | Enable opt-in lazy L0-L4 representations, typed relationships, stale suppression, structured paging, consumer-specific utility-per-token budgeting, local reuse, and active provider projection; requires `historyvm=true` | `false` |
| `contextvirtualizationshadow` | Dry-run the Phase 2 working-set projection without replacing the Phase 1 provider context; requires `historyvm=true contextvirtualization=true` | `false` |
| `compressgoal` | Automatically compress oversized goal text before execution | `false` |
| `compressgoaltokens` | Estimated token threshold before goal compression is considered | `250` |
| `compressgoalchars` | Character threshold before goal compression is considered | `1000` |
| `maxcontent` | Alias for `maxcontext` | `0` |
| `outfile` | Path to save final answer output | - |
| `outfileall` | Deep-research-only path to save full cycle output (verdicts/learnings/history) | - |
| `shellprefix` | Override the prefix appended to each shell command in stored plans | - |
| `shelltimeout` | Maximum shell command runtime in milliseconds before timeout | - |
| `shellmaxbytes` | Maximum shell output size (chars) before truncating to a head/tail excerpt with guidance | - |
| `toollog` | JSSLON definition for a dedicated tool-log channel capturing MCP tool inputs/outputs | - |
| `showthinking` | Surface XML-tagged thinking blocks from model responses as thought logs | `false` |
| `secpass` | Password used to unlock OpenAF sBucket model secrets for stored model definitions | - |
| `noagentsmd` | Disable automatic discovery and injection of the nearest `AGENTS.md` file as a rule | `false` |
| `verbose` / `debug` | Enable detailed logging | `false` |

For the complete list and detailed explanations, see the [Usage Guide](USAGE.md#configuration-options).

## Setting the Model

Examples for different providers:

**OpenAI:**
```bash
export OAF_MODEL="(type: openai, model: gpt-5-mini, key: ..., timeout: 900000, temperature: 1)"
```

**Google Gemini:**
```bash
export OAF_MODEL="(type: gemini, model: gemini-2.5-flash-lite, key: ..., timeout: 900000, temperature: 0)"
# Optional override: Mini-A auto-enables this behavior for Gemini main models when unset.
export OAF_MINI_A_NOJSONPROMPT=true
```

**GitHub Models:**
```bash
export OAF_MODEL="(type: openai, url: 'https://models.github.ai/inference', model: openai/gpt-5-nano, key: $(gh auth token), timeout: 900000, temperature: 1, apiVersion: '')"
```

**AWS Bedrock (requires OpenAF AWS oPack):**
```bash
export OAF_MODEL="(type: bedrock, timeout: 900000, options: (model: 'amazon.nova-pro-v1:0', temperature: 0))"
```

**Ollama (local):**
```bash
export OAF_MODEL="(type: ollama, model: 'gemma3', url: 'http://ollama.local', timeout: 900000)"
```

**Dual-model for cost optimization:**
```bash
# High-capability model for complex reasoning
export OAF_MODEL="(type: openai, model: gpt-5, key: '...')"
# Low-cost model for routine operations
export OAF_LC_MODEL="(type: openai, model: gpt-5-mini, key: '...')"
# Optional validation model for deep research scoring
export OAF_VAL_MODEL="(type: openai, model: gpt-4o-mini, key: '...')"
```

For more model configurations and recommendations, see [USAGE.md](USAGE.md#model-configuration).

## Security

Mini-A includes built-in security features:

- **Command Filtering** - Dangerous commands blocked by default
- **Interactive Confirmation** - Optional approval for each command (`checkall=true`)
- **Read-Only Mode** - File system protection enabled by default
- **Shell Isolation** - Shell access disabled by default
- **Sandboxing Support** - Use `usesandbox=...` presets for built-in host restrictions, or `shell=...` for Docker/Podman/custom sandboxes with stronger isolation
- **Hook-based Guardrails** - Add `before_shell`/`after_shell` hooks to enforce organization-specific policy
- **Centralized Policies** - Opt-in `policy=`/`policyfile=` rules consistently constrain shell, MCP tools, delegation, Wiki mutations, filesystem access, and HTTP domains; decisions are recorded in the run trace

Built-in sandbox presets now report their real protection level:
- `linux`: uses `bwrap` when available; otherwise Mini-A warns and runs unsandboxed.
- `macos`: uses `sandbox-exec` with either your `sandboxprofile` or a generated restrictive temporary profile.
- `windows`: applies best-effort PowerShell restrictions with isolated temp/home paths, but does not provide Linux-equivalent filesystem isolation.
- `sandboxnonetwork=true`: disables network access in the built-in Linux/macOS sandboxes and applies best-effort proxy/network clamps on Windows.
- `readwrite=true`: relaxes the built-in sandbox only for the current working directory and temp paths when the backend supports it.

**Example with Docker sandbox:**
```bash
docker run -d --rm --name mini-a-sandbox -v "$PWD":/work -w /work ubuntu:24.04 sleep infinity
mini-a goal="analyze files" useshell=true usesandbox=linux
# or keep custom wrappers
mini-a goal="analyze files" useshell=true shell="docker exec mini-a-sandbox"
```

See [USAGE.md](USAGE.md#security-considerations) for detailed security information and sandboxing strategies.

## Contributing

We welcome contributions! Please see our [Contributing Guide](CONTRIBUTING.md) for details on:

- Code contribution process
- Development setup
- Pull request guidelines
- Community standards

### Running Tests

Run the test suite from the repository root:

```bash
ojob tests/autoTestAll.yaml
```

Mini-A also supports reusable YAML/JSON evaluation suites: run
`mini-a eval=true evalfile=evals/core.yaml` (or `ojob mini-a.yaml ...`) to
collect normalized execution metrics, assertions, and optional baseline
comparison. History VM runs also expose normalized working-set, representation,
rehydration, effective-context, and shadow-projection measurements. See
[USAGE.md](USAGE.md#evaluation-suites) for the scenario schema.

For conservative automatic strategy selection, add `orchestration=auto` to a
goal. It reuses Mini-A's existing planning, advisor, and validation paths;
manual remains the default and explicit flags always take precedence.
For ordinary OpenAF test jobs, include `mini-a-eval.yaml` and call `MiniA Eval`
with inline scenarios or a suite file. See the [oJob eval guide](USAGE.md#evals-in-ojob-tests)
and [complete YAML example](examples/eval-ojob.yaml).

The run generates an `autoTestAll.results.json` file with detailed results—inspect it locally and delete it before your final commit.

## Community

- **Website**: https://mini-a.ai
- **Toolkit**: https://tk.mini-a.ai
- **Issues**: [GitHub Issues](https://github.com/openaf/mini-a/issues)
- **Discussions**: [GitHub Discussions](https://github.com/openaf/mini-a/discussions)
- **Email**: openaf@openaf.io

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

## License

This project is licensed under the Apache License 2.0 - see the [LICENSE](LICENSE) file for details.

### Inter-agent communication (opt-in)

Use `agentcomms` to declare bounded parent relay, peer messages, topic subscriptions,
and versioned shared state for local or remote delegated agents. Isolation remains
the default. Communication reuses OpenAF channels, worker polling, and existing
audit/metrics outputs. See [configuration, examples, limits and guarantees](USAGE.md#opt-in-inter-agent-communication).

### Local wiki ingestion

Wiki ingestion uses `wikimaxprompttokens=0` by default: it tries each full source,
then splits and synthesizes after a model context-limit error.
`wikiingestmaxcalls=32` bounds calls per source; set it to `0` for one attempt,
or set a positive `wikimaxprompttokens` to defer oversized prompts.
See [wiki ingestion limits](docs/WIKI.md#model-prompt-and-operation-limits).

### Local wiki absorption

Use `/absorb plan <spec.json>` to propose selected knowledge from several local wikis,
`/absorb show <id>` to review, and `/absorb apply <id>` to apply exact saved changes.
See [ABSORB.md](docs/ABSORB.md) for source selection, repeat runs, job arguments and recovery.

Microsoft 365 work context is available through the [WorkIQ MCP connector](docs/WORKIQ.md),
with browser sign-in, SBucket credential persistence and read-only tools by default.

### Supervised execution

Opt in with `modelstrategy=supervised` to prepare a protected contract with main and execute with LC. `savecontract=true` and `reusecontract=true` separately enable accepted-contract persistence and exact-goal reuse. See [supervised contracts](docs/SUPERVISED.md) for configuration, validation and evaluation.

With `orchestration=auto`, Mini-A tracks progress independently of successful tool calls and checks task results before accepting them. Delegated work can declare dependencies, acceptance criteria, and resource scopes; optional `runmaxtokens` and `runmaxtimems` control aggregate admission across the agent tree. Durable runs reconcile prior remote work before resubmission. See [reliable automatic orchestration](USAGE.md#reliable-automatic-orchestration) for contracts, defaults, and verification commands.

### Download SVG answers

Simple and Advanced display supported SVG answer blocks as images. A compact
“⋯” menu in the top-right corner of each graphic contains shrink/enlarge/reset
controls, SVG and PNG download buttons, and a full-screen action. Each menu
option has a small icon. In full screen, all controls remain available in a
floating toolbar with tooltips. SVG downloads preserve the sanitized source
viewport and Unicode text. PNG downloads render the complete diagram at 2×
or 4× its displayed width at the current zoom, with a transparent background.
The menu shows the output dimensions after applying the 8192-pixel side limit
and approximately 16-megapixel area limit. Both exports run entirely in the browser. This does not
require `usesandbox` and does not read files from the server. Invalid or unsupported
SVG remains available as source. Active elements, external resources, embedded
HTML, animation and stylesheet blocks are not supported; passive inline
presentation styles are preserved.

Mermaid diagrams provide the same SVG and PNG download options in their “⋯”
menu, including in full-screen mode. Exports include the complete diagram with
its current theme. PNG dimensions follow preview zoom, and panning does not
crop either export.

Chart.js response charts also have a collapsed “⋯” menu with zoom in/out,
reset, PNG download and full-screen controls. Zoom enlarges the chart within a
scrollable viewport while preserving its data and axis limits. The live canvas
keeps native tooltips, legend toggles and click interactions in both views.
PNG downloads capture the complete current canvas. Unchanged charts keep their
state during streamed response updates.

### Optional document-generation libraries

The container image is maintained in `openaf-dockers/mini-a`. Document-generation
libraries are optional and are not installed by this feature:

| Output | OpenAF support |
| --- | --- |
| PDF, DOCX | `mdconvert` oPack, using its Markdown conversion APIs |
| XLSX | `plugin-XLS` oPack and the `XLS` plugin |
| PPTX | Apache POI XSLF (`org.apache.poi.xslf.usermodel.XMLSlideShow`) bundled with `plugin-XLS`; use the Java API directly |
| PNG, JPEG | Java ImageIO and Java2D; provide fonts and a headless-compatible JRE |
| SVG | UTF-8 XML text; no additional oPack needed |

Generation libraries are not security validators. Installing them does not provide
an isolated worker or authorize publication of server files. Server-generated
file publication uses the separate restricted worker and artifact broker. See
[generated-file downloads](docs/GENERATED-FILES.md) for setup and limits; browser-only
SVG export remains independent of that facility.

Wiki graph extraction, model budgets, saved defaults and resume controls are documented in [Graph builds](docs/GRAPH-BUILDS.md).
