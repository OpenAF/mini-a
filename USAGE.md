# Mini-A Usage Guide

Mini-A (Mini Agent) is a goal-oriented autonomous agent that uses Large Language Models (LLMs) and various tools to achieve specified goals. It can execute shell commands, interact with Model Context Protocol (MCP) servers, and work step-by-step towards completing objectives.

> **💡 New to Mini-A?** Check out [docs/OPTIMIZATIONS.md](docs/OPTIMIZATIONS.md) to learn about built-in performance features that automatically reduce token usage by 40-60% and costs by 50-70%.

## Prerequisites

For the standalone [Wiki Studio](docs/WIKI-STUDIO.md), use
`ojob mini-a-wiki-studio.yaml onport=8890 studiohome=/data/studio
studioallowroots='["/data/wikis"]'`. No model is required for browsing, raw editing,
structural graphs or maintenance plans. Model-dependent operations are opt-in.
See the JSON and SLON examples for [wiki roots](docs/WIKI-STUDIO.md#start-without-a-model)
and [server-side import directories](docs/WIKI-STUDIO.md#import-an-allowlisted-server-directory).
The following model prerequisites apply to agent sessions.

- **OpenAF**: Mini-A is built for the OpenAF platform
- **OAF_MODEL Environment Variable**: Must be set to your desired LLM model configuration
- **OAF_DECIDE_MODEL Environment Variable** (optional): Automatically enables decision-assisted selection in existing dynamic/capability selection modes and ambiguous complexity assessment. `useutils=true usedecide=true` also exposes the bounded `decide` consultation tool. Disable with `usedecide=false`; see [Decision integration and MCP](docs/DECISIONS.md).
- **OAF_LC_MODEL Environment Variable** (optional): Low-cost model for cost optimization
- **OAF_VISUAL_MODEL Environment Variable** (optional): Dedicated vision model for image inspection and wiki image ingestion; falls back to the main model.
- **OAF_VAL_MODEL Environment Variable** (optional): Dedicated model for deep research validation
- **OAF_MINI_A_CON_HIST_SIZE Environment Variable** (optional): Set the maximum console history size (default is JLine's default)
- **OAF_MINI_A_LIBS Environment Variable** (optional): Comma-separated list of libraries to load automatically
- **OAF_MINI_A_NOJSONPROMPT Environment Variable** (optional): Disable promptJSONWithStats and force promptWithStats for the main model (default: false). For Gemini main models, Mini-A now auto-enables this behavior when the variable is unset.
- **OAF_MINI_A_LCNOJSONPROMPT Environment Variable** (optional): Disable promptJSONWithStats and force promptWithStats for the low-cost model (default: false). For Gemini low-cost models, Mini-A automatically enables this behavior when the variable is unset. Allows different settings for main and low-cost models (e.g., Gemini low-cost with Claude main)

```bash
export OAF_MODEL="(type: openai, model: gpt-4, key: 'your-api-key')"
# Optional: Set a low-cost model for routine operations
export OAF_LC_MODEL="(type: openai, model: gpt-3.5-turbo, key: 'your-api-key')"
# Optional: Set a dedicated validation model for deep research scoring
export OAF_VAL_MODEL="(type: openai, model: gpt-4o-mini, key: 'your-api-key')"
# Optional: Set console history size
export OAF_MINI_A_CON_HIST_SIZE=1000
# Optional: Set libraries to load automatically
export OAF_MINI_A_LIBS="@AWS/aws.js,custom.js"
# Optional: Disable JSON prompt methods (Gemini main models auto-enable this when unset)
export OAF_MINI_A_NOJSONPROMPT=true
# Optional: Disable JSON prompt methods for low-cost model (required for Gemini low-cost model)
export OAF_MINI_A_LCNOJSONPROMPT=true
```

## Command-Line Execution

Use the [optional parameter reference](#optional-parameters) and the [additional public parameter reference](#additional-public-parameter-reference) together for the complete catalog. For a compact lookup, see [CHEATSHEET.md](CHEATSHEET.md).

Mini-A now ships with an interactive console so you can start the agent directly from the installed oPack:

- `opack exec mini-a` — launches the console; append arguments such as `goal="summarize the logs" useshell=true`, or type the goal at the prompt.
- `mini-a goal="summarize the logs" useshell=true` — same console when you add the optional alias printed after installation.
- `mini-a exec="/my-command repo-a --fast"` — executes one custom slash command/skill template non-interactively and exits (different from `goal=...`).
- `./mini-a.sh goal="summarize the logs" useshell=true` — wrapper script when running from a cloned repository.
- `ojob mini-a.yaml goal="summarize the logs" useshell=true` — direct invocation of the oJob definition.
- `ojob mini-a-web.yaml onport=8888` — launches the HTTP server that powers the browser UI found in `public/`.

All command-line flags documented below work with the console (`opack exec mini-a` / `mini-a`) as well as `mini-a.sh` and `mini-a.yaml`.

Need a quick reference of every option? Run `mini-a -h` (or `mini-a --help`) to print the colorized console help followed by a table of shared Mini-A arguments sourced directly from `mini-a.js`. That listing mirrors the parameter catalog below, so it is always up to date with the agent’s runtime defaults.

Need starter files quickly? Use the built-in template printers:

- `mini-a --agent` — print a starter agent profile markdown file
- `mini-a --skill` — print a starter skill markdown template
- `mini-a --skills` — print a starter self-contained skill YAML template
- `mini-a --command` — print a starter slash-command markdown template
- `mini-a --hook` — print a starter hook YAML template

Inside the console, use slash commands for quick configuration checks. `/show` prints every parameter, and `/show plan` (for example) narrows the list to options whose names start with `plan`. Use `/debug` in the console or **Debug** in Advanced to inspect the latest goal or direct decision. The **LLM prompts** and **LLM responses** filters include decision requests (shared state and typed questions) and their structured answers. **MCP and tool calls** and **MCP and tool answers** show the originating model role, such as `main` or `lc`, when available. The console accepts a filter directly, for example `/debug calls`. Use `/skills [prefix]` to list discovered skills and optionally filter by skill name prefix.

For long prompts, start the console with `useeditor=true` (or run `/set useeditor true`). Each goal opens in the command from `editor=...`, then `$EDITOR`, then `vi`. Alternatively, run `/edit` (or `/editor`) to compose just the next goal externally; `/edit last` opens the previous goal for revision. The editor is launched directly rather than through a shell; quoted arguments such as `editor="vim -f"` are supported. Closing the editor without changing the text, including Vim's `:q!`, cancels that goal.

Custom slash commands are supported through markdown templates in `~/.openaf-mini-a/commands/`. Typing `/<name> ...args...` looks for `~/.openaf-mini-a/commands/<name>.md`, renders placeholders, and submits the result as the goal text.

To print a starter command template instead of writing one from scratch, run:

```bash
mini-a --command
```

To load commands from additional directories, pass `extracommands=<path1>,<path2>`. Commands in the default directory always win on name conflicts; among extra directories, earlier entries take precedence:

```bash
mini-a extracommands=/path/to/team-commands,/path/to/project-commands
```

Skill slash templates support both formats in `~/.openaf-mini-a/skills/`:
- Claude Code-style folder skills: `~/.openaf-mini-a/skills/<name>/SKILL.md`
- Legacy single-file skills: `~/.openaf-mini-a/skills/<name>.md`
- Folders whose names end with `.disabled` are ignored during skill discovery

To print a starter skill template, run:

```bash
mini-a --skill          # markdown format (SKILL.md)
mini-a --skills         # self-contained YAML format (SKILL.yaml)
mini-a --skill=virtual  # virtual wiki Markdown skill (also: --skills=virtual)
```

For a full guide to the YAML skill format including schema reference, `refs` styles, `@`-reference resolution, and migration from `SKILL.md`, see **[docs/SKILLS-YAML-FORMAT.md](docs/SKILLS-YAML-FORMAT.md)**.

Both are invoked with `/<name> ...args...`, and skills also support `$<name> ...args...`. If both directories define the same slash name, the skill template in `~/.openaf-mini-a/skills/` takes precedence over `~/.openaf-mini-a/commands/`.

To load skills from additional directories, pass `extraskills=<path1>,<path2>`. The default skills directory wins on name conflicts. When `useskills=true`, the extra paths are also forwarded to the MiniUtilsTool skills operation:

```bash
mini-a extraskills=/path/to/shared-skills,/path/to/project-skills
```

### Virtual skills

Manage wiki skills in **Wiki Studio → Skills** or run
`mini-a wikiman=true wikiroot=/path/to/wiki wikiaccess=rw` and select **Skills**.
Both interfaces support editing, validation, model-free task previews and
[batch import and export](docs/VIRTUAL-SKILLS.md#manage-skills-in-wiki-studio-and-wikiman).
For command-line imports, follow the [oJob guide to skill ingestion and batch Git update checks](docs/VIRTUAL-SKILLS.md#ingest-skills-and-check-for-updates-with-ojobs).
Studio's automatic Web test enables both wiki tools when it detects skills.

To consult a wiki-backed library in a regular Mini-A session, enable **virtual skills** separately.

```bash
opack exec mini-a useskillswiki=true skillwikiroot=/absolute/path/to/team-skills
```

Use `/skills context` to check the library, `/skills search <query>` to discover
skills, and `/skills open <ref>` followed by `/skills read <ref> [section]` to
consult one. Plain `/skills` still lists local templates. `useskills=true` does
not enable virtual skills, and a local `skills=0` count says nothing about the
wiki library. See the [Virtual Skills guide](docs/VIRTUAL-SKILLS.md) for a sample
page, shared-wiki setup, limits, MCP access and troubleshooting.

### Automatic skill use

Bundled tool-usage skills (`mini-a-files`, `mini-a-planning`, `mini-a-memory`, `mini-a-shell`, `mini-a-visual-output`) declare `requires.tools`/`anyTools`/`anyFlags` in their frontmatter and are hidden unless the matching tools or options (for example `useutils=true`, `useshell=true`, `usecharts=true`) are enabled. Bundled roots come last, so listing caps in the `minimal`/`balanced` profiles drop them first.

With `useskills=true` or `useskillswiki=true`, automatic search defaults to off.
It defaults to on only when `usedecide=true` and `modeldec` or `OAF_DECIDE_MODEL` is set.
Explicit `skillsautosearch=true` or `false` overrides that default. When enabled,
Mini-A discovers compact candidates and tries the decision model (if
`usedecide=true` and configured), then the configured low-cost model, then the
main model. Errors or invalid responses advance to the next tier; a valid
selection of no skills stops there. Exhausting all available tiers reports a
selection failure. Provider failures can therefore increase selection latency.
Explicit `$name` requests skip selection. Use `$local:name` or a `$wiki:path.md`
reference to disambiguate sources. `skillsautosearch=false` keeps model-led or
explicit loading.

`skillsautolimit=5` bounds combined candidates; `skillmaxautoload=1` bounds automatic
selection. `skillsmaxloaded=3` and `skillsmaxchars=12000` bound all local/wiki
consultation in the run. `skillcontextchars=8000` limits the initial local page.
Long procedures expose pending complete sections and supporting references for
on-demand loading. Local reference reads default to 4,000 characters per call.
Local guidance already in active context returns a compact notice and uses no
additional skill budget. Read results report the remaining shared budget.
If a local section lookup fails, use the returned headings to retry against
the correct document. A failed supporting reference read leaves prior guidance
active. Skip procedures whose required instructions are still unavailable.
Missing explicit skills, incomplete required instructions,
and changed source revisions block affected work with a reported reason.
Activity records show discovery, selection, activation and blocking; loading
alone does not prove compliance. See [Virtual Skills](docs/VIRTUAL-SKILLS.md).

### Visual-output skill

The bundled `mini-a-visual-output` skill helps author Chart.js charts, Mermaid
diagrams, LaTeX math expressions, and Leaflet maps in Mini-A responses. Enable
`useskills=true` and the relevant renderer: `usecharts=true`, `usediagrams=true`
(alias `usemermaid=true`), `usemath=true`, or `usemaps=true`. Math alone makes the
skill available. Existing `usesvg`, `useasciiviz`, and `printChart` availability
also satisfy its prerequisites. The skill does not enable these capabilities.

```bash
opack exec mini-a useskills=true skillsautosearch=false usecharts=true goal='Use $local:mini-a-visual-output. Plot these supplied order counts: North 12, South 18.'
opack exec mini-a useskills=true skillsautosearch=false usemath=true goal='Use $local:mini-a-visual-output. Explain the arithmetic mean with a displayed equation.'
```

Explicit selection works with automatic search disabled. The main procedure
directs the agent to read only the relevant `references/chartjs.md`,
`references/mermaid.md`, `references/latex-math.md`, or `references/leaflet.md`
through `skills operation=read name=mini-a-visual-output reference=<path>`.
These local references use the existing shared skill budget and access rules.
They include common patterns, data checks, and useful fallbacks; standalone
applications and full LaTeX documents are outside their scope.

The Mermaid reference is a capability index for the 12.0.0 compatibility
baseline, matching the web CDN fallback. It points to six separate example files
for flows/schedules, software structures, planning, data/layout, analysis, and
railroad grammars. Read the index and only the relevant family file, rather than
loading the whole catalogue. These are examples, not a fixed whitelist: other
types or newer syntax can be used when support is established for the deployed
renderer. The rolling Mermaid website can describe a newer minor release.

The other web renderer pins are Chart.js 4.6.1, KaTeX 0.19.1, and Leaflet
1.9.4 (latest stable releases checked on 2026-11-08). An older local Chart.js
bundle is replaced by the pinned CDN engine before loading its adapter/plugins.
KaTeX uses matching engine, CSS/fonts and official auto-render assets; the
Markdown bridge does not bundle an older math engine. Leaflet 2 remains beta,
so maps retain the stable 1.9.4 API and matching assets.

Chart/map fences contain static JSON; Mermaid fences contain diagram syntax;
math uses `$...$` or `$$...$$` outside code fences. Use supplied or retrieved
data. Keep a complete display equation on one source line, with blank lines
around it, for compatibility with the current Markdown math extension. Label
illustrative data when explicitly requested. Compatible formats may be combined when they explain complementary points.

Rich rendering occurs in the web UI; console transcripts preserve source
text, with console charts available separately through `useasciiviz`.
Instructions ship locally, but chart adapters/plugins, fallback libraries,
Leaflet, and KaTeX use CDN assets, and maps use OpenStreetMap tiles. Offline
instructions therefore do not guarantee offline rendering. JSON validation,
library parsing, visible rendering, and model adherence are separate checks.
If rendering is unavailable, retain useful source and provide a table, textual
explanation, or readable formula.

### Agent Plugins

Mini-A can also load skills (and MCP servers) bundled as an [Agent Plugins](https://agent-plugins.org) directory (`plugin.json` + `skills/` + `mcp.json`). Use `plugins=<dir1,dir2>` for explicit plugin directories, or `pluginsroot=<dir>` / `pluginsroots=<dir1,dir2>` for directories that each contain many plugin subfolders (default: `.openaf-mini-a/plugins`). These compose with `extraskills`/`mcp=` — they don't replace them — and a plugin's skills never win a name conflict over the default/extra skill directories. See **[docs/AGENT-PLUGINS.md](docs/AGENT-PLUGINS.md)** for the full directory layout, the `PLUGIN_ROOT`/`PLUGIN_DATA` contract, and current limitations.

```bash
mini-a goal="..." plugins=/path/to/my-plugin
mini-a goal="..." pluginsroot=/path/to/plugins-folder
```

To invoke one template directly from the command line (without entering the console), use `exec=`:

```bash
mini-a exec="/my-command repo-a --fast \"include docs\""
```

`exec=` is not the same as `goal=`:
- `goal=` sends your text directly as the user goal.
- `exec=` resolves and renders a slash command/skill template first, then runs the rendered goal with normal hook integration.

Supported placeholders inside each template:
- `{{args}}` → raw argument string
- `{{argv}}` → parsed argument array as JSON
- `{{argc}}` → argument count
- `{{arg1}}`, `{{arg2}}`, ... → positional arguments

Example template file `~/.openaf-mini-a/commands/my-command.md`:

```markdown
Follow these instructions exactly.

Primary target: {{arg1}}
Extra flags: {{args}}
Parsed list: {{argv}}
```

Then run:

```bash
mini-a ➤ /my-command repo-a --fast "include docs"
```

Notes:
- Built-in commands take precedence, so custom files cannot override `/help`, `/show`, etc.
- If a referenced command file is missing or unreadable, Mini-A reports a hard error and does not execute a goal.
- In the TUI console, `/help` shows regular help; `/help custom` lists discovered commands, skills, and hooks. Command and skill templates also appear in Tab completion.
- Skill packs downloaded from catalogs such as `skillsmp.com` can be copied directly as folders under `~/.openaf-mini-a/skills/` as long as each skill folder contains `SKILL.md` (or `skill.md`).
- Append `.disabled` to a skill folder name to keep it installed but excluded from discovery (for example `reviewer.disabled/`).
- Alternative self-contained skill formats are supported via `SKILL.yaml|yml|json` (metadata, `body` markdown, and embedded refs/children), alongside existing markdown skill templates.
- Skill templates resolve relative `@file.md` attachment paths against the skill folder, and relative markdown links to `.md` files are auto-inlined as additional reference content.

### Console Hooks (`~/.openaf-mini-a/hooks`)

The console can run local hooks before/after goals, tool calls, and shell commands. Hook definitions are loaded from `~/.openaf-mini-a/hooks/*.yaml`, `*.yml`, or `*.json`.

To print a starter hook definition, run:

```bash
mini-a --hook
```

To load hooks from additional directories, pass `extrahooks=<path1>,<path2>`. Hooks from all directories are merged additively — every matching hook fires regardless of which directory it came from:

```bash
mini-a extrahooks=/path/to/team-hooks,/path/to/project-hooks
```

Supported `event` values:
- `before_goal`
- `after_goal`
- `before_tool`
- `after_tool`
- `before_shell`
- `after_shell`

Hook fields:
- `event` (required): Hook event name.
- `command` (required): Local shell command to execute.
- `toolFilter` (optional): Comma-separated tool names (applies only to tool events).
- `injectOutput` (optional, default `false`): Include hook `stdout` in agent context (currently consumed by `before_goal` and `before_tool`).
- `timeout` (optional, default `5000`): Hook command timeout in milliseconds.
- `failBlocks` (optional, default `false`): Block the associated action when the hook exits non-zero or fails.
- `env` (optional): Static environment variables merged with runtime hook variables.

Runtime variables exposed to hooks include:
- `MINI_A_HOOK_NAME`, `MINI_A_HOOK_EVENT`
- `MINI_A_GOAL`, `MINI_A_RESULT`
- `MINI_A_TOOL`, `MINI_A_TOOL_PARAMS`, `MINI_A_TOOL_RESULT`
- `MINI_A_SHELL_COMMAND`, `MINI_A_SHELL_OUTPUT`

Example `~/.openaf-mini-a/hooks/block-dangerous-shell.yaml`:

```yaml
event: before_shell
command: "echo \"$MINI_A_SHELL_COMMAND\" | grep -E '(rm -rf|mkfs|dd if=)' >/dev/null && exit 1 || exit 0"
timeout: 1500
failBlocks: true
```

Example `kubectl-readonly.yaml` — restricts the agent to read-only `kubectl` subcommands only:

```yaml
name: kubectl-readonly
event: before_shell
failBlocks: true
injectOutput: false
timeout: 3000
command: |
  bash -c '
    cmd="$MINI_A_SHELL_COMMAND"
    if ! echo "$cmd" | grep -qE "(^|[|;&[:space:]])kubectl([[:space:]]|$)"; then
      exit 0
    fi
    subcmd=$(echo "$cmd" | grep -oP "kubectl\s+\K\S+")
    readonly_cmds="get describe logs explain top version api-resources api-versions cluster-info diff"
    for allowed in $readonly_cmds; do
      [ "$subcmd" = "$allowed" ] && exit 0
    done
    echo "BLOCKED: kubectl \"$subcmd\" is not a read-only command" >&2
    exit 1
  '
```

This hook fires on every shell command. It exits 0 (allow) if `kubectl` is not present, or if the subcommand is in the read-only allowlist (`get`, `describe`, `logs`, `explain`, `top`, `version`, `api-resources`, `api-versions`, `cluster-info`, `diff`). Any other subcommand (`apply`, `delete`, `exec`, `rollout`, etc.) causes it to exit 1 and block execution.

To use this hook from a custom directory without placing it in `~/.openaf-mini-a/hooks/`, launch mini-a with `extrahooks`:

```bash
mini-a extrahooks=/path/to/my-hooks
```

Or combine with other hook directories:

```bash
mini-a extrahooks=/path/to/my-hooks,/path/to/team-hooks
```

Where `/path/to/my-hooks/kubectl-readonly.yaml` contains the definition above. Hooks from all directories are merged — the kubectl guard fires alongside any other hooks already loaded from `~/.openaf-mini-a/hooks/`.

**Overriding the base home directory:**

By default, Mini-A reads all configuration (commands, skills, hooks, modes, history, memory) from the `.openaf-mini-a` folder under the user home directory. Pass `homedir=<path>` to use a different base directory instead:

```bash
mini-a homedir=/opt/shared/mini-a-config goal="..."
```

This replaces `~` in all `.openaf-mini-a` lookups — custom commands, skills, hooks, modes, agent profiles, history, and memory files all resolve relative to the provided path. The `extracommands`, `extraskills`, and `extrahooks` parameters continue to work as additional directories on top of whichever base is active. It also affects the default Agent Plugins `pluginsroot` and where per-plugin `PLUGIN_DATA` directories are created (see [docs/AGENT-PLUGINS.md](docs/AGENT-PLUGINS.md)).

For conversation management, two history compaction commands mirror the behavior implemented in [`mini-a-con.js`](mini-a-con.js):

- `/compact [n]` — Summarizes older user/assistant messages into a single "Context summary" entry while preserving up to the last `n` exchanges (defaults to 6). System and developer instructions stay untouched. When enough history exists, Mini-A always leaves at least one older entry eligible for summarization. Use this when you want to reclaim tokens but keep the high-level context available to the agent.
- `/summarize [n]` — Requires an active agent session. It asks the model for a detailed recap of the earlier conversation, replaces that portion of the history with the generated summary, prints confirmation in the console, and then keeps up to the most recent `n` messages appended to the summary (also defaults to 6). When enough history exists, Mini-A always leaves at least one older entry eligible for summarization. Choose this when you want a human-readable digest before moving on.

To view conversation token usage:

- `/context` — Shows the latest conversation request's model-reported token usage and the remaining space when a configured or discovered limit is available. The terminal and Advanced web **Context** charts share the same labels and counts. System instructions, Prompt messages, Tool context, and Other input are estimates that add up to reported input. Generated output uses reported output. Other input includes earlier assistant turns.
- `/context details` — Shows estimated tool definitions and results for the latest request when available, plus the conversation's per-role estimates, message counts, and history file. Open **Tool context details** under the web chart to see the same tool split.
- `/context llm` or `/context analyze` — Asks an isolated model to estimate the breakdown by message role. It prefers the configured low-cost model and requires an active session.
- `/stats memory` — Displays working-memory statistics for the current console session when `usememory=true`, including resolved/session/global entry totals, activity counters, and per-section counts across `facts`, `evidence`, `openQuestions`, `hypotheses`, `decisions`, `artifacts`, `risks`, and `summaries`.
- `/stats wiki` shows session wiki operations and errors, Lucene query attempts by index type, scan searches, graph operations and retrieval lookups, and ontology operations. A single wiki request can query multiple indexes or look up multiple graph seeds. Use `out=<file.json>` for the full breakdown, or open **Advanced → Statistics → Wiki** in the web interface. These counters are collected in memory.
- `/stats detailed memory` — Prints the regular detailed metrics tree plus the focused memory tables. Add `out=<file.json>` to save the exported data.

Ask a decision model directly with `/decide`: compose scope/evidence and typed questions in the console or Advanced web **Decisions** screen, or pass `/decide <JSON/SLON>` with `state` and `questions`. `/decide interactive` asks for each input individually, including choice/score criteria, using console prompts or web dialogs. `/decide help` shows an example. It uses `modeldec` or `OAF_DECIDE_MODEL`, requires no agent goal or utility tools, and respects `usedecide=false`. Calls appear in session statistics; see [Direct decision requests](docs/DECISIONS.md#direct-console-and-advanced-web-requests).

Need to revisit or store the most recent response? `/last [md]` reprints the previous final answer so you can copy it (add `md` to emit the raw Markdown instead of the formatted view), and `/save <path>` writes that answer straight to a file. When providing a path, press <kbd>Tab</kbd> to leverage the console's new filesystem auto-completion for slash commands.

Paths containing spaces can be quoted with double or single quotes in console commands:

```text
/ingest "/path/My Docs" "Team Reference" dryrun
/wiki attach reference root="/path/My Wiki.zip"
/wiki read "Team Reference/a page.md"
/wiki write "Team Reference/a page.md" Content keeps its original spacing.
/wiki move "Team Reference/a page.md" "Team Reference/new page.md"
/graph path "Team Reference/a page.md" "Team Reference/new page.md"
/skills read "wiki:skills/my skill.md" "Usage examples"
/save "/path/My Response.md"
/stats out="/path/My Stats.json"
/set conversation="/path/My Conversation.json"
Read @"/path/My Document.md" and summarize it.
```

For multi-operand commands such as `/ingest` and `/wiki move`, quote each complete
path separately (or escape spaces with a backslash). Single-path commands such as
`/save` and `/wiki read` also retain their existing unquoted-path support. Use
`./force` or `./dryrun` if an ingestion source is named like a flag. Skill templates
can use `@"references/my notes.md"` and Markdown links such as
`[notes](<references/my notes.md>)`. Startup shell arguments need shell quoting,
for example `ojob mini-a.yaml wikiroot="/path/My Wiki"`; JSON/YAML tool arguments
should contain the path as a string without extra literal quote characters.
Comma-separated directory options still use commas as separators, not spaces.


Need to inspect available skills quickly? `/skills` prints all discovered skills (name, type, description, and source file), and `/skills <prefix>` filters the list.

### Checking numbered citations

Each answer has its own source list. In an answer ending in `[2][3]`, select **[2]** to see the second source for that answer. Another answer can assign **[2]** to a different passage. Mini-A records available wiki paths, line ranges, revisions, observation IDs, public URLs and bounded excerpts from the evidence supplied for the goal.

- **Web, Simple and Advanced** — Click a number or expand **Sources**. **Copy reference** copies the locator. **Open original** appears for a supplied HTTP(S) link. **Open page** reads the current page through the active wiki session and warns if the saved revision differs. The preview is limited to 1,000 lines and 100,000 characters. After a session expires or when importing history, use the saved excerpt if the page is unavailable.
- **Console, TUI and Advanced commands** — Use `/sources` for the latest list, `/sources 2` for its saved passage, `/sources 2 open` for the current wiki page, or `/sources all` for all recorded evidence, including uncited entries. `/last md` and `/save answer.md` include the list. The explicit `/wiki answer` and WikiMan answer operations also display their own numbered evidence.
- **Batch** — Ordinary Markdown output includes the list once after the final answer, including when streaming. Raw and structured formats keep their payload intact. Request a separate report or a JSON envelope when a program needs the sources.

| Setting | Effect on generated answers |
|---|---|
| `citations=auto` (default) | List cited records with their original numbers. Flag unmatched references when wiki retrieval was attempted or sources were recorded. Ordinary answers without retrieval stay unchanged. |
| `citations=always` | Include uncited entries, or indicate that no sources were recorded. |
| `citations=strict` | Buffer the answer. Require at least one resolved citation and reject any unmatched marker. A failed batch check exits with status 1 before writing the answer. |
| `citations=off` | Disable automatic source collection and display. The model may still include literal bracketed numbers. |

This setting controls source handling. Enable retrieval separately, for example with `usewiki=true wikiroot=./wiki wikiunifiedretrieval=true` on an indexed wiki. Mini-A can also number supported wiki tool results and structured MCP citation records. It cannot reconstruct arbitrary model references or recover mappings from older transcripts that contain only numbers. A matching number confirms the record exists. Read the passage to check whether it supports the claim.

```sh
mini-a goal="How do I enable ontology?" usewiki=true wikiroot=./wiki wikiunifiedretrieval=true
mini-a goal="How do I enable ontology?" usewiki=true wikiroot=./wiki wikiunifiedretrieval=true citationsenvelope=true > result.json
mini-a goal="List the options as JSON" usewiki=true wikiroot=./wiki wikiunifiedretrieval=true format=json outfile=options.json citationsfile=sources.json
```

`citationsenvelope=true` buffers stdout as a single JSON object with `answer`, `citations` and `unresolvedCitations`. Use stdout redirection with this option. `citationsfile` writes just the report to a separate JSON path and omits the inline list. Each record includes `number`, `type`, `cited` and the available source fields. For example, `jq '.citations[] | select(.number == 2)'` works on either file. Check `truncated` on the report and `clipped` on excerpts. Each goal retains up to 128 entries and 96,000 excerpt characters, with up to 16,000 per entry.

Saved conversation metadata and JSON reports can contain **uncited excerpts** even in auto mode. Protect them like the underlying wiki. Web history and console resume retain recorded excerpts separately from the answer text. Markdown copies and exports include locators. A new search can produce different rankings, so use the original saved list to verify a past answer.

### Attaching Files in the Console

The console supports inline file attachments using the `@path/to/file` syntax. When you include file references in your goal, Mini-A automatically reads and includes the file contents as part of the submitted goal.

**Features:**
- Attach multiple files in a single goal: `@file1.md @file2.json`
- Embed file references within sentences: `Follow these instructions @docs/guide.md and also check @config/settings.json`
- Files are wrapped with clear delimiters showing the file path
- Non-existent or unreadable files produce error messages without blocking the goal
- Escape literal mentions with `\@token` when you do not want Mini-A to treat them as attachments
- Escape leading skill-like tokens with `\$token` when you want literal text instead of `$skill` invocation

**Examples:**

```bash
# Single file attachment
mini-a ➤ Review the code in @src/main.js and suggest improvements

# Multiple files
mini-a ➤ Compare @config/dev.json with @config/prod.json

# Files embedded in natural language
mini-a ➤ I need you to follow these instructions @docs/guidelines.md and then apply the rules from @policies/standards.md to create a new feature
```

Each attached file is displayed with a `📎 Attached: <filepath>` confirmation message, and the file contents are formatted as:

```
--- Content from <filepath> ---
<file contents>
--- End of <filepath> ---
```

## Model Configuration

### Single Model Setup

For basic usage, only set the main model:

```bash
export OAF_MODEL="(type: openai, model: gpt-4, key: 'your-api-key')"
```

### Recommended Model Tiers

- **All uses (best)**: Claude Sonnet 4.5, OpenAI GPT-5, Google Gemini 2.5, OpenAI OSS 120B
- **Low cost (best)**: OpenAI GPT-5 mini, Amazon Nova Pro/Mini, OpenAI OSS 20B
- **Simple agent shell tool**: Gemma 3, Phi 4
- **Chatbot**: Mistral 7B, Llama 3.2 8B

### Dual-Model Setup (Cost Optimization)

Mini-A supports intelligent dual-model usage to optimize costs while maintaining quality:

```bash
# High-capability model for complex reasoning and initial planning
export OAF_MODEL="(type: openai, model: gpt-4, key: 'your-api-key')"

# Low-cost model for routine operations
export OAF_LC_MODEL="(type: openai, model: gpt-3.5-turbo, key: 'your-api-key')"
```

**Benefits:**
- **Cost Savings**: Use cheaper models for routine tasks (summarization, simple actions)
- **Quality Assurance**: Automatic escalation to the main model for complex scenarios
- **Transparency**: Clear logging shows which model is being used for each operation

**When Mini-A uses each model:**

| Operation | Model Used | Reason |
|-----------|------------|--------|
| Initial planning (Step 0, simple goals) | Low-Cost Model | Simple goals don't require heavy reasoning on step 0 |
| Initial planning (Step 0, medium/complex goals) | Main Model | Complex goals need best reasoning from the start |
| Routine operations | Low-Cost Model | Cost-effective for simple tasks |
| Context summarization | Low-Cost Model | Simple text condensation task |
| Error recovery | Main Model | After 2+ consecutive errors |
| Complex reasoning | Main Model | When thinking loops or stuck patterns detected |
| Invalid JSON fallback | Main Model | When low-cost model produces invalid responses |
| Context window overflow | Main Model | When context exceeds `lccontextlimit` (if set) |
| After sustained recovery | Low-Cost Model | De-escalates automatically after `deescalate` clean steps |

**Smart Escalation Triggers:**
- Context token count ≥ `lccontextlimit` (when set via `lccontextlimit=N`)
- 2+ consecutive errors
- 3+ consecutive thoughts without action
- 5+ total thoughts (thinking loop detection)
- 4+ steps without meaningful progress
- Repeating similar thoughts detected

**Automatic De-escalation:**
After escalating to the main model, Mini-A tracks successful steps. Once `deescalate` consecutive clean steps are completed (default: 3), it automatically reverts to the low-cost model. Override with `deescalate=N`.

### Managing Model Definitions Interactively

Use the built-in model manager whenever you want to securely store multiple
LLM definitions and load them on demand:

```bash
mini-a modelman=true
```

Key capabilities:

- **Encrypted storage** — Definitions are saved under the `mini-a/models`
  secure store, optionally protected with a password.
- **Provider-aware prompts** — The manager understands the specific fields
  required by OpenAI, Gemini, Anthropic, Ollama, and Bedrock and guides you
  through the setup.
- **Reusable exports** — After selecting a saved definition, the manager
  prints ready-to-copy `export OAF_MODEL="..."` and `export OAF_LC_MODEL="..."`
  commands.
- **Quick sharing** — Use the dedicated **Export definition** action to print
  the encrypted definition's SLON/JSON payload for backup or transfer.
- **Import/rename/delete** — Quickly migrate existing definitions, update
  their names, or prune unused entries. Renaming to the same name leaves the
  definition unchanged; renaming to another saved name is rejected. Importing
  saves a definition without selecting it as the active console model.

The flag works with `opack exec mini-a`, the optional `mini-a` alias, and all
oJob wrappers (for example `ojob mini-a.yaml modelman=true`).

### Managing Working Memory Interactively

Use the memory manager TUI to inspect and maintain session/global memory
stores configured with `usememory`, `memorych`, and `memorysessionch`:

```bash
mini-a memoryman=true usememory=true memoryuser=true
```

You can also point directly to existing channels:

```bash
mini-a memoryman=true usememory=true \
  memorych=\"{type:'file',options:{file:'/tmp/mini-a-global.json'}}\" \
  memorysessionch=\"{type:'file',options:{file:'/tmp/js/session/mini-a-session.json'}}\" \
  memorysessionid=\"demo-session\"
```

Key capabilities:

- **Dual-scope visibility** — inspect both `global` and `session` stores with
  per-section counts, stale totals, unresolved totals, and revision metadata.
- **List + inspect workflow** — filter by section/stale/unresolved, then open
  full entry payloads (including provenance/meta/evidence refs).
- **Selective delete** — remove individual entries by `section/id`.
- **Age-based pruning** — delete entries older than a relative time (`30d`,
  `12h`, `90m`) or absolute timestamp (ISO date/epoch).
- **Operational helpers** — keyword search, compaction, stale sweep, full
  snapshot export, and optional full-store clear with confirmation.

## Mode Presets

Mini-A ships with reusable argument bundles so you can switch behaviors without remembering every flag. Pass `mode=<name>` with `opack exec mini-a`, `mini-a`, `mini-a.sh`, `mini-a.yaml`, or `mini-a-main.yaml` and the runtime will merge the corresponding preset from [`mini-a-modes.yaml`](mini-a-modes.yaml) and optionally from `~/.openaf-mini-a_modes.yaml` and `~/.openaf-mini-a/modes.yaml` (custom modes override built-in ones, and `~/.openaf-mini-a/modes.yaml` overrides the legacy file when both exist) before applying any explicit flags you provide on the command line.

Set `OAF_MINI_A_MODE=<name>` to pick a default preset when you do not supply `mode=` on the command line (helpful when using the `mini-a` alias). Explicit `mode=` arguments continue to take precedence over the environment variable.

Pass a comma-separated list to combine presets directly, for example:

```bash
opack exec mini-a mode=shell,utils goal="your goal here"
```

`mode=a,b,c` merges presets in the same order as `include: [a, b, c]`: later presets override earlier values, including values inherited through `include`. Explicit CLI flags still win. Names are case-insensitive; whitespace and empty comma-separated entries are ignored. If any name or include cannot be resolved, no presets from the list are applied. `OAF_MINI_A_MODE` also accepts a comma-separated list.

Modes can now inherit from other modes using `include`. Use `include: <mode>` (or an array / comma-separated list) to merge one or more base presets first, then override only the settings you need in the current mode.

### Built-in Presets

- **`shell`** – Read-only shell access (`useshell=true`).
- **`shellrw`** – Shell with write access enabled (`useshell=true readwrite=true`, includes `shell`).
- **`utils`** – Utilities mode (`useutils=true mini-a-docs=true usetools=true`).
- **`shellutils`** – Shell plus the Mini Utils Tool MCP utilities with docs-aware defaults (`useutils=true mini-a-docs=true usetools=true`, includes `shell`).
- **`internet`** – Tool mode with web-access MCP presets (time, web, weather, net) plus docs-aware utils (`usetools=true mini-a-docs=true mcpproxy=true mcp=...`).
- **`news`** – News from the internet mode, inheriting `internet` with time, web, and RSS MCP tools (`mcpproxy=true mcp=...`).
- **`poweruser`** – Power user mode enabling shell read-write, utils, skills, streaming, MCP proxying, history retention, advisor strategy, delegation, and standard utils (`useshell=true readwrite=true useutils=true useskills=true usestream=true ...`).
- **`wiki`** – Read-only wiki Q&A (`usewiki=true wikiaccess=ro wikiretrievalv2=true usewikigraph=true`, no shell, writes or delegation); used by `mini-a wikiquery=true`. See the [wiki quickstart](docs/WIKI-QUICKSTART.md).
- **`chatbot`** – Lightweight conversational mode (`chatbotmode=true usestream=true`).
- **`web`** – Browser UI with tools, diagrams, charts, maps, vectors, math, history, attachments, and MCP proxying (`usetools=true usediagrams=true usecharts=true usemaps=true usevectors=true usemath=true usehistory=true useattach=true mcpproxy=true mcp=...`).
- **`webfull`** – Web UI inheriting `web`, adding streaming, extended history retention, complexity estimation, and expanded MCPs (`rss`, `fin`, `oaf`, `oafp`), with planning and ASCII sketches explicitly disabled (`useplanning=false useascii=false usestream=true historykeep=true ...`).

### Creating Custom Presets

Create your own presets by creating either a `~/.openaf-mini-a_modes.yaml` file or a `~/.openaf-mini-a/modes.yaml` file in your home directory. Custom modes are automatically merged with the built-in presets from `mini-a-modes.yaml`, with custom definitions taking precedence. If both custom files exist, `~/.openaf-mini-a/modes.yaml` overrides the legacy file. The agent loads these YAML files on each run, so custom additions and overrides are immediately available.

**Example custom preset:**

```yaml
# In ~/.openaf-mini-a/modes.yaml
modes:
  mybase:
    params:
      useshell: true
      maxsteps: 30

  mypreset:
    include: mybase
    params:
      readwrite: true
      knowledge: "Always use concise responses"
```

**Usage:**

```bash
mini-a mode=mypreset goal="your goal here"
```

## Reliability features

Mini-A now includes resilience primitives so long-running sessions can absorb transient failures without manual babysitting:

- **Exponential backoff on every LLM and MCP call** smooths over throttling and flaky network hops by spacing retries with an increasing delay.
- **Automatic checkpoints** snapshot the agent state after each successful step; if a transient error strikes, Mini-A restores the last checkpoint and keeps working instead of abandoning the goal.
- **Error categorization** separates transient hiccups (network, rate limits, timeouts) from permanent problems (invalid tool payloads, unsupported actions) so retries are only attempted when they make sense.
- **MCP circuit breakers** pause connections that repeatedly fail and log a warning, preventing noisy integrations from derailing the rest of the plan. Mini-A will automatically retry after the cooldown expires.
- **Early stop mechanism** detects repeated failure patterns and gracefully halts execution before exhausting retry budgets. The threshold dynamically adjusts based on model tier: the default is 3 identical consecutive errors, but automatically increases to 5 when using low-cost models before escalation (giving them more recovery opportunities). Use `earlystopthreshold=N` to override this behavior. When triggered, the system sets `runtime.earlyStopTriggered=true` and records the reason (e.g., "repeated failures") in `runtime.earlyStopReason`. Execution notes are automatically extracted and included in the final response to document what was attempted and why the agent stopped.
- **Persistent error summaries** prepend the latest recovery notes to the context whenever it is summarized, keeping operators informed about what went wrong and how it was resolved. The `_extractExecutionNotes()` method collects recent errors, early stop signals, and other runtime events to provide comprehensive troubleshooting context.

All of these behaviors are enabled by default. Use verbose or debug logging (`verbose=true` or `debug=true`) to watch the retry, recovery, circuit-breaker, and early stop messages in real time.

The interactive console, `goal=` launcher and web server share the same agent core. All three apply `goalprefix` once before running the submitted goal and preserve visual Markdown fences. The `goal=` launcher also uses the retained original answer when OpenAF formatting returns no value. Hook file parsing and execution are shared by the console and `goal=` launcher; the web server does not automatically load local shell hooks. See [entry-point comparison](docs/ENTRY-POINT-PARITY.md) for scope and verification.

## Web UI quick start

Web sessions apply `goalprefix` once per submitted goal and bind the memory-session header and initial browser context before constructing instructions. Later turns refresh goal-relevant memory and tool contracts while preserving conversation and tool results. Only one prompt runs per session UUID; overlapping prompts, clear, and history-load requests return `session busy`. Stop remains available. Idle clear and expiry close agent resources even when history is retained.

Web Markdown responses encourage relevant photographs and images using `![alt text](image-url)` directly in the answer. For photo requests, the agent is instructed to retain the conversation topic, use available search or URL-fetch tools to find verified image URLs, and include captions and source links. Retrieval failures should be explained specifically instead of claiming photos cannot be displayed. This guidance applies only to web Markdown sessions (`mini-a-web` or `onport` startup); console sessions, headless workers, and structured output formats do not receive it.

Mini‑A includes a simple web UI you can use from your browser. The static page lives in `public/index.md` and is served by a small HTTP server defined in `mini-a-web.yaml`.

Scrolling over an inline Mermaid diagram moves the conversation. Use the **⋯** menu to zoom or reset the inline view. Choose **Open full screen** (⛶) to zoom with the mouse wheel, trackpad or a two-finger pinch and drag to pan. Close with **×** or **Escape** to return to the conversation with the inline view preserved.

Leaflet maps also let the page scroll by default. Use the map's **+** and **−** buttons to zoom. A map can explicitly enable wheel zoom with `"options": {"scrollWheelZoom": true}`.

Chart.js response charts have a **⋯ Chart actions** menu with zoom in/out, reset, PNG download and full-screen controls. Zoom enlarges the live chart inside a scrollable viewport; it keeps the configured data and axis limits. Tooltips, legend toggles and chart click interactions remain available, including in full screen. Close with **×** or **Escape** to return to the inline chart. Unchanged charts retain their instance and view while the response streams. PNG downloads capture the complete current canvas, including the current legend visibility, with a transparent background unless the chart itself paints one.

Quick steps:

1) Export your model config

```bash
export OAF_MODEL="(type: openai, model: gpt-4, key: 'your-api-key')"
# Optional: use a cheaper model for routine steps
export OAF_LC_MODEL="(type: openai, model: gpt-3.5-turbo, key: 'your-api-key')"
```

2) Start the Mini‑A web server

Recommended:

```bash
./mini-a-web.sh onport=8888
```

Alternative:

```bash
ojob mini-a-web.yaml onport=8888
```

3) Open the UI in your browser

```text
http://localhost:8888/
```

Optional flags when starting the server:

- `showexecs=true` to show executed commands in the interaction stream
- `logpromptheaders=origin,referer` to log selected incoming headers for debugging
- `mcpheaders=authorization,x-tenant` to bind required gateway headers to a session’s HTTP MCP connections (disabled by default)
- `usediagrams=false` / `usecharts=false` / `useascii=false` / `usemaps=false` / `usemath=false` to disable Mermaid, Chart.js, ASCII sketch, Leaflet map, or math-rendering guidance when running headless
- `usestream=true` to enable real-time token streaming via Server-Sent Events (SSE) for live response display
- `usehistory=true` to expose the history side panel and persist conversations on disk
- `historypath=/tmp/mini-a-history` / `historyretention=600` / `historykeep=true` to manage history storage (see comments in `mini-a-web.yaml`)
- `historys3bucket=my-bucket historys3prefix=sessions/` to mirror history JSON files, including canonical VM snapshots when `historyvm=true` or `historyvmshadow=true`, to S3 (requires `usehistory=true`; supports `historys3url`, `historys3accesskey`, `historys3secret`, `historys3region`, `historys3useversion1`, `historys3ignorecertcheck`). History is uploaded at optimized checkpoints: immediately after user prompts and when final answers are provided, rather than on every interaction event
- `useattach=true` to enable the file attachment button in the browser UI (disabled by default)
- `maxpromptchars=120000` to set the maximum accepted prompt size in characters (default: 120,000). Applies to the user-supplied `prompt` field in each `/prompt` request body. Requests whose prompt field exceeds this limit are rejected with an error before any LLM call is made. Reduces risk from very large or malformed inputs.

Endpoints used by the UI (served by `mini-a-web.yaml`): `/prompt`, `/result`, `/clear`, and `/ping`.

### Forwarding web headers to MCP servers

Configure `mcpheaders` on the web server. For example, a gateway that authenticates the user and supplies `Authorization` and `X-Tenant` can use either SLON or JSON for the same MCP connection.

```bash
./mini-a-web.sh onport=8888 mcpheaders=authorization,x-tenant \
  mcp="(type: remote, url: 'https://tools.example.org/mcp', options: (requestHeaders: (X-App: mini-a)))"

./mini-a-web.sh onport=8888 mcpheaders=authorization,x-tenant \
  mcp='{"type":"remote","url":"https://tools.example.org/mcp","options":{"requestHeaders":{"X-App":"mini-a"}}}'
```

- Have the gateway replace untrusted client headers and supply every configured value on every session request, including result polling, streaming, history, downloads and Advanced actions. The first accepted request binds the trimmed values in memory to the session UUID. A missing, blank or changed value rejects the request. Start a new session when credentials change.
- When sessions can persist, Mini-A stores a per-session digest in `.mcp-owners` under `webadvancedpath` (Advanced) or `historypath` (Simple). Protect and retain this directory with the history, including when using S3. Expiry and restarts discard the raw headers. Only matching headers can reopen a saved session. Older sessions without a verifier cannot be resumed.
- Every matching HTTP connection in the server’s `mcp=` receives the same values. Only configure trusted destinations. Supported forms include `remote`, `http`, `sse`, `streamable-http` and a URL without a command. Local tools, plugins and new or modified Advanced destinations receive no forwarded values. Forwarded requests do not follow redirects.
- Names match case-insensitively. Values replace matching `options.requestHeaders` entries and preserve other headers such as `X-App`. Forwarding `Authorization` overrides configured authentication. Mini-A excludes these names from `logpromptheaders` and keeps the values out of settings, history and review records.
- Protocol and control headers such as `Host`, `Mcp-Session-Id`, `Mcp-Protocol-Version`, `X-Mini-A-Token` and `hitl-approval-id` are reserved. Keep `memorysessionheader` separate. Only a reviewed call receives an approval ID.

## Running Mini-A in Docker

Mini-A can run inside a Docker container for isolated execution, portability, and consistent deployment across environments. The container supports three main usage patterns: CLI console, web interface, and goal-based execution.

### Simple Docker Usage (Recommended)

For most use cases, the `openaf/mini-a` image provides the simplest way to run Mini-A as it comes with Mini-A pre-installed:

**Basic CLI console:**
```bash
docker run --rm -ti \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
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
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  -p 12345:12345 \
  openaf/mini-a onport=12345
```

**Goal execution:**
```bash
docker run --rm \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  openaf/mini-a \
  goal="your goal here" useshell=true
```

**With volume mounts for file access:**
```bash
docker run --rm -ti \
  -v $(pwd):/work \
  -w /work \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  openaf/mini-a \
  goal="analyze all JavaScript files" useshell=true
```

**Multiple MCP servers with proxy aggregation:**
```bash
docker run --rm -ti \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  openaf/mini-a \
  goal="compare time zones and financial data" \
  mcp="[(cmd: 'ojob mcps/mcp-time.yaml') | (cmd: 'ojob mcps/mcp-fin.yaml')]" \
  usetools=true mcpproxy=true
```

### Run Mini-A in Docker Sandboxes (`sbx`)

Use Docker's [shell sandbox](https://docs.docker.com/ai/sandboxes/agents/shell/) to run the `openaf/mini-a` image inside a local sandbox. This puts the whole agent inside the sandbox. Mini-A's `shell=` option only redirects shell commands.

**On the host**, install [Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) and sign in with `sbx login`. If `sbx` reports that the global network policy is uninitialized, choose a policy once. Docker recommends `sbx policy init balanced`. The policy must allow Docker Hub and your model provider.

From the project directory, start a temporary sandbox. Use a directory that contains only files you want the agent to read, including hidden files.

```bash
sbx run --rm --name "mini-a-$(date +%s)" shell "${PWD}:ro"
```

**Inside the sandbox**, configure the model and start the interactive console. This Bash example reads an OpenAI key without putting it in your command history. The key is available to processes that can read the model environment variable.

```bash
read -rsp 'OpenAI API key: ' api_key
echo
export OAF_MODEL="(type: openai, model: gpt-5-mini, key: '$api_key', timeout: 900000)"
unset api_key

docker run --rm -it -e OAF_MODEL \
  -v "${PWD}:/work:ro" -w /work \
  openaf/mini-a
```

For a **single goal**, run this in the same sandbox shell after setting `OAF_MODEL`. Here `useshell=true` lets Mini-A inspect the mounted files with shell commands.

```bash
docker run --rm -it -e OAF_MODEL \
  -v "${PWD}:/work:ro" -w /work \
  openaf/mini-a useshell=true \
  goal="List the top-level files in /work and summarize the project structure."
```

To let Mini-A edit the project, remove `:ro` from **both** the `sbx run` workspace and the Docker volume when starting a new session. Writes then affect the host project. Type `exit` at the sandbox shell prompt when finished. The outer `--rm` removes the sandbox and its cached images. Changes to a writable host directory persist.

### Advanced Docker Usage (Custom oPack Combinations)

For advanced scenarios requiring custom OpenAF installations or specific oPack combinations beyond mini-a, use the `openaf/oaf:edge` base image with the `OPACKS` environment variable.

#### Docker Container Usage Patterns

#### Pattern 1: CLI Console Mode

Run Mini-A as an interactive console inside a container. This is useful for quick experimentation or when you want the console interface without installing OpenAF locally.

**Basic console:**
```bash
docker run --rm -ti \
  -e OPACKS=mini-a \
  -e OPACK_EXEC=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000, temperature: 1)" \
  openaf/oaf:edge
```

**Console with shell access and volume mount:**
```bash
docker run --rm -ti \
  -v $(pwd):/work \
  -w /work \
  -e OPACKS=mini-a \
  -e OPACK_EXEC=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  openaf/oaf:edge \
  useshell=true
```

**Console with AWS Bedrock:**
```bash
docker run --rm -ti \
  -v $(pwd):/work \
  -e OPACKS=aws,mini-a \
  -e OPACK_EXEC=mini-a \
  -e OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: 'openai.gpt-oss-20b-1:0', temperature: 0), timeout: 900000)" \
  -e AWS_ACCESS_KEY_ID=$AWS_ACCESS_KEY_ID \
  -e AWS_SECRET_ACCESS_KEY=$AWS_SECRET_ACCESS_KEY \
  -e AWS_SESSION_TOKEN=$AWS_SESSION_TOKEN \
  openaf/oaf:edge \
  useshell=true libs="@AWS/aws.js"
```

#### Pattern 2: Web Interface Mode

Start Mini-A as a web server for browser-based interaction. This provides a rich UI with support for diagrams, charts, file attachments, and conversation history.

**Basic web interface:**
```bash
docker run -d --rm \
  -e OPACKS=mini-a \
  -e OPACK_EXEC=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  -p 12345:12345 \
  openaf/oaf:edge \
  onport=12345
```

**Web interface with multiple MCPs and full features:**
```bash
docker run -d --rm \
  -e OPACKS="Mermaid,mini-a" \
  -e OPACK_EXEC="mini-a" \
  -e mcp="[(type:ojob,options:(job:mcps/mcp-web.yaml))|(type:ojob,options:(job:mcps/mcp-weather.yaml))|(type:ojob,options:(job:mcps/mcp-fin.yaml))|(type:ojob,options:(job:mcps/mcp-math.yaml))|(type:ojob,options:(job:mcps/mcp-net.yaml))|(type:ojob,options:(job:mcps/mcp-time.yaml))]" \
  -e OAF_FLAGS="(MD_DARKMODE: 'auto')" \
  -e OAF_MODEL="(type: openai, key: '...', url: 'https://api.groq.com/openai', model: openai/gpt-oss-20b, timeout: 900000, temperature: 0)" \
  -p 12345:12345 \
  openaf/oaf:edge \
  onport=12345 usecharts=true usediagrams=true usemaps=true usetools=true mcpproxy=true
```

**Web interface with history and attachments:**
```bash
docker run -d --rm \
  -v $(pwd)/history:/tmp/history \
  -e OPACKS=mini-a \
  -e OPACK_EXEC=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  -p 12345:12345 \
  openaf/oaf:edge \
  onport=12345 chatbotmode=true \
  usehistory=true historykeep=true historypath=/tmp/history \
  useattach=true usediagrams=true usecharts=true usemaps=true
```

#### Pattern 3: Goal-Based Execution

Run Mini-A to achieve a specific goal and exit. This is ideal for automation, CI/CD pipelines, or scheduled tasks.

**Simple goal execution:**
```bash
docker run --rm \
  -e OPACKS=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  openaf/oaf:edge \
  ojob mini-a/mini-a.yaml \
  goal="generate a report of system metrics" \
  useshell=true
```

**Goal with file access:**
```bash
docker run --rm \
  -v $(pwd):/work \
  -w /work \
  -e OPACKS=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  openaf/oaf:edge \
  ojob mini-a/mini-a.yaml \
  goal="analyze all JavaScript files and create a summary" \
  useshell=true outfile=/work/summary.md
```

**Goal with MCP integration:**
```bash
docker run --rm \
  -e OPACKS=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000)" \
  openaf/oaf:edge \
  ojob mini-a/mini-a.yaml \
  goal="what time is it in Sydney and Tokyo?" \
  mcp="(cmd: 'ojob mcps/mcp-time.yaml', timeout: 5000)"
```

**Goal with planning and multiple MCPs:**
```bash
docker run --rm \
  -v $(pwd):/work \
  -w /work \
  -e OPACKS=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-4, key: 'your-key', timeout: 900000)" \
  openaf/oaf:edge \
  ojob mini-a/mini-a.yaml \
  goal="research latest tech trends and create a comprehensive report" \
  mcp="[(cmd: 'ojob mcps/mcp-web.yaml') | (cmd: 'ojob mcps/mcp-time.yaml')]" \
  useplanning=true planfile=/work/plan.md \
  outfile=/work/report.md usetools=true mcpproxy=true
```

`mcp-web` now exposes both `get-url` (jsoup processing) and `http-request` (direct HTTP verbs).  
`http-request` supports `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`; mutating verbs require starting `mcp-web` with `readwrite=true`.

Example (`HEAD`, read-only):
```bash
mini-a goal="check response headers for rust-lang.org" \
  mcp="(cmd: 'ojob mcps/mcp-web.yaml', timeout: 5000)"
```

Example (`PATCH`, read-write enabled):
```bash
mini-a goal="call http-request PATCH on my API endpoint" \
  mcp="(cmd: 'ojob mcps/mcp-web.yaml readwrite=true', timeout: 5000)"
```

### Web UI via Docker (Provider-Specific Examples)

Run the Mini‑A browser UI inside a container by passing the proper `OAF_MODEL` configuration for your LLM provider and exposing port `12345`. The following examples mount a `history/` directory from the host so conversation transcripts persist across runs.

> **Tip:** Replace secrets like API keys or session tokens with values from your shell environment or a secure secret manager. The `OPACKS` and `libs` flags load the provider- and Mini‑A-specific OpenAF packs and helper scripts. When you always need the same helpers (for example `@AWS/aws.js` for Bedrock), set `OAF_MINI_A_LIBS` so Mini‑A picks them up automatically without having to pass `libs="..."` every time.

#### AWS Bedrock (Mistral 7B Instruct)

```bash
docker run --rm -ti \
  -e OPACKS=aws,mini-a \
  -e OAF_MODEL="(type: bedrock, timeout: 900000, options: (model: 'mistral.mistral-7b-instruct-v0:2', region: eu-west-1, temperature: 0.7, params: ('top_p': 0.9, 'max_tokens': 8192)))" \
  -e AWS_ACCESS_KEY_ID=$AWS_ACCESS_KEY_ID \
  -e AWS_SECRET_ACCESS_KEY=$AWS_SECRET_ACCESS_KEY \
  -e AWS_SESSION_TOKEN=$AWS_SESSION_TOKEN \
  -v $(pwd)/history:/tmp/history \
  -e OJOB=mini-a/mini-a-web.yaml \
  -p 12345:12345 \
  openaf/oaf:edge \
  onport=12345 chatbotmode=true \
  usehistory=true historykeep=true historypath=/tmp/history \
  useattach=true \
  libs="@AWS/aws.js"  # optional if OAF_MINI_A_LIBS is set
```

#### AWS Bedrock (OpenAI OSS 20B)

```bash
docker run --rm -ti \
  -e OPACKS=aws,mini-a \
  -e OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: 'openai.gpt-oss-20b-1:0', temperature: 0), timeout: 900000)" \
  -e AWS_ACCESS_KEY_ID=$AWS_ACCESS_KEY_ID \
  -e AWS_SECRET_ACCESS_KEY=$AWS_SECRET_ACCESS_KEY \
  -e AWS_SESSION_TOKEN=$AWS_SESSION_TOKEN \
  -v $(pwd)/history:/tmp/history \
  -e OJOB=mini-a/mini-a-web.yaml \
  -p 12345:12345 \
  openaf/oaf:edge \
  onport=12345 chatbotmode=true \
  usehistory=true historykeep=true historypath=/tmp/history \
  useattach=true \
  libs="@AWS/aws.js"  # optional if OAF_MINI_A_LIBS is set
```

#### OpenAI (GPT‑5 Mini)

```bash
docker run --rm -ti \
  -e OPACKS=mini-a \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-openai-key', temperature: 1, timeout: 900000)" \
  -v $(pwd)/history:/tmp/history \
  -e OJOB=mini-a/mini-a-web.yaml \
  -p 12345:12345 \
  openaf/oaf:edge \
  onport=12345 chatbotmode=true \
  usehistory=true historykeep=true historypath=/tmp/history \
  useattach=true
```

#### Custom Providers

Adapt the examples above by changing the `OAF_MODEL` tuple to match your provider (e.g., Anthropic, Azure OpenAI, Together). If the provider requires extra SDKs or credentials, extend the `OPACKS` list, add new `libs`, and export the relevant environment variables as `-e` flags.

### Attaching files in the browser UI

> **Prerequisite:** start the web server with `useattach=true` to display the paperclip control.

- Click the paperclip button to the left of the prompt to choose one or more text-based files (Markdown, source code, CSV, JSON, etc.). Each file can be up to **512 KB**.
- Every attachment appears above the prompt as a rounded chip showing the file name; remove any file before sending by selecting the **✕** icon.
- When you submit the prompt, Mini-A automatically appends the file name and contents as Markdown code blocks. In the conversation stream the files show up as collapsible buttons—click one to open a preview modal with syntax highlighting.
- Both Simple and Advanced modes also accept PNG/JPEG images, Word (`.doc`, `.docx`), Excel (`.xls`, `.xlsx`), PowerPoint (`.ppt`, `.pptx`) and PDF files. Enter a question or instruction before submitting binary files; Advanced slash and skill commands do not accept them.
- Submitted images keep a small clickable thumbnail below your prompt in the answer pane in both modes. The larger preview uses a reduced JPEG copy (up to 768 pixels on its longest side), retained with saved conversation history. Older conversations without saved previews continue to show filenames.
- Binary attachments allow **four files**, **10 MiB per image**, **20 MiB per document**, and **20 MiB combined**. Unsupported or oversized files are skipped with a warning. Images retain the existing 25-megapixel limit.
- Upload validation scans base64 without allocating regex match states for the full payload. With an OpenAF OpenAI provider advertising `supportsImageMimeTypes`, PNG attachments are sent unchanged with the correct media type; older runtimes retain JPEG conversion. Update both Mini-A and OpenAF in your web container, rebuild it and restart it to receive both memory improvements.
- `useattach=true` enables isolated, read-only processing without requiring `useutils=true`, `useshell=true` or `readwrite=true`. Office/PDF files use the existing Tika `readDocument` reader (30,000 extracted characters per document); images use `inspectImage` with your question and `modelvisual` / `OAF_VISUAL_MODEL` (falling back to the main model). A vision-capable provider/model is required for images. See [Reading documents and images](#reading-documents-and-images) for Tika installation and runtime requirements; preinstall Tika for offline use.
- The answer pane shows your original query and the attached file names. Extracted document text and image analysis remain in model context for follow-up questions.
- Processing progress and errors identify the file. If any file fails, no agent goal runs from partial results. Truncated extraction is marked; the combined expanded prompt must fit `maxpromptchars`.
- Temporary originals are deleted after processing. Only extracted text/image analysis enters normal conversation history, so follow-ups use those results and cannot reprocess the original file. Scanned PDFs need OCR, which is not enabled; embedded document images, layout rendering and spreadsheet formula evaluation are not included.
- Binary data travels as base64 in the JSON request. Reverse proxies must permit requests up to 29 MiB for the largest allowed submissions.

## Basic Usage

### Creating and Starting a Mini-A Agent

```javascript
// Create a new Mini-A instance
var agent = new MiniA()

// Start the agent with a goal
var result = agent.start({
    goal: "Find all JavaScript files in the current directory and count the lines of code"
})

log(result)
```

### Stopping a Mini-A Agent

```javascript
// Stop an in-flight agent run (optionally with a reason)
agent.stop("User requested cancellation")
```

Call `stop()` to halt execution and transition the agent to the `stop` state. If the agent already completed successfully, the stop call logs the request without counting it as a stopped goal.

## Configuration Options

See [JSON and SLON parameter examples](#json-and-slon-parameter-examples) for structured launcher arguments.

The `start()` method accepts various configuration options:

### Required Parameters

- **`goal`** (string): The objective the agent should achieve

### Optional Parameters

#### Basic Configuration
- **`maxsteps`** (number, default: 15 via `mini-a.sh`/ojob, 50 when using the `MiniA` class programmatically): Maximum consecutive steps without a successful action before the agent forces a final answer
- **`maxtotalsteps`** (number, default: 0/disabled): Hard ceiling on total steps regardless of progress. When reached, forces a final answer the same way `maxsteps` does — use this to bound goals that keep making "successful" progress but never call `final`.
- **`earlystopthreshold`** (number, default: 3, auto-adjusts to 5 with low-cost models): Number of identical consecutive errors before the early stop guard activates. The system automatically increases this threshold when using low-cost models before escalation to give them more recovery opportunities. Set explicitly to override automatic behavior.
- **`youare`** (string): Override the opening "You are ..." sentence in the agent prompt (inline text or an `@file` path); Mini-A always appends the default "Work step-by-step..." directive, and adds the "No user interaction..." remark for non-interactive surfaces (including Simple web sessions without an Advanced input adapter, and `mini-a-con` unless the `userInput` utils tool is available)
- **`chatyouare`** (string): Override the opening chatbot persona sentence when `chatbotmode=true` (inline text or an `@file` path) without touching the rest of the conversational instructions
- **`verbose`** (boolean, default: false): Enable verbose logging
- **`debug`** (boolean, default: false): Enable debug mode with detailed logs
- **`debugfile`** (string, optional): Redirect all debug output to a file as NDJSON instead of printing colored blocks on screen. Implies `debug=true`. Each line is a JSON object with a `ts` (ISO timestamp) and either `type:"event"` (with `event` and `message` fields, one per agent event) or `type:"block"` (with `label` and `content` fields, for raw LLM prompt/response payloads). Use `$from(io.readFileNDJSON("debug.log")).equals("label","STEP_PROMPT").select()` to filter specific block types.
- **`debugtrace`** (boolean, default: true): Capture the latest goal or direct decision in a temporary NDJSON file for console `/debug` and Advanced **Debug**. Each new trace replaces the previous one. Session shutdown removes the file.
- **`debugch`** (string, optional): SLON/JSON definition of a debug channel for main LLM debugging (requires `$llm.setDebugCh` support). Example: `"(type: file, options: (file: '/tmp/mini-a-llm-debug.log'))"`.
- **`debuglcch`** (string, optional): SLON/JSON definition of a debug channel for low-cost LLM debugging. Same format as `debugch`.
- **`debugdecch`** (string, optional): SLON/JSON debug channel definition or native file path for the decision model (`OAF_DECIDE_MODEL` or `modeldec`). Same format as `debugch`; attached to each fresh decision client (requires `$llm.setDebugCh` support).
- **`debugvisualch`** (string, optional): SLON/JSON channel definition or native file path for image-analysis debugging, including wiki ingestion. Attached to each image client, including when using the main-model fallback; requires `$llm.setDebugCh` support. Example: `debugvisualch=/tmp/mini-a-visual-debug.log`.
- **`debugvalch`** (string, optional): SLON/JSON definition of a debug channel for the validation LLM. Same format as `debugch`. Example: `"(type: file, options: (file: '/tmp/mini-a-val-llm-debug.log'))"`. When a dedicated `modelval` is configured, the channel is attached to that LLM instance. When using the main LLM for validation (no `modelval`), validation prompts and responses are written directly to this channel.
- **`raw`** (boolean, default: false): Return raw string instead of formatted output
- **`nologtrunc`** (boolean, default: false): Disable truncation of long log output lines (show full content)
- **`showthinking`** (boolean, default: false): Use raw prompt calls to surface XML-tagged thinking blocks (for example `<thinking>...</thinking>`) as thought logs
- **`chatbotmode`** (boolean, default: false): Replace the agent workflow with a lightweight conversational assistant prompt
- **`promptprofile`** (string): Control system prompt verbosity. `balanced` (the default) omits worked examples and the step-by-step "how to call MCP tools" walkthroughs, includes full plan-schema guidance only while a plan is first being generated, and trims MCP/utils tool-schema descriptions to their essential clause — this is a meaningfully leaner prompt than earlier releases while keeping all functional guidance. `minimal` goes further: no examples, no tool-schema descriptions for optional parameters, terse planning reminders only, and at most 8 skills listed. `verbose` restores the full worked examples, complete tool-schema descriptions, and detailed planning guidance at all times — use it if you hit unexpected tool-calling mistakes and want the richer guidance back. When unset, Mini-A defaults to `minimal` in chatbot mode, `verbose` with `debug=true` outside chatbot mode, and `balanced` otherwise.
- **`systempromptbudget`** (number, optional): Maximum estimated system-prompt token budget. When the rendered prompt exceeds it, Mini-A automatically drops lower-priority sections in this order: examples, skill descriptions, detailed tool reference, extended planning guidance, then excess skill entries.
- **`useplanning`** (boolean, default: false): Load (or maintain) a persistent task plan in agent mode. When no pre-generated plan is available Mini-A falls back to the adaptive in-session planner and disables the feature for trivial goals.
- **`usememory`** (boolean, default: false): Enable Mini-A structured working memory during execution. Memory schema sections are: `facts`, `evidence`, `openQuestions`, `hypotheses`, `decisions`, `artifacts`, `risks`, and `summaries`.
- **`memoryscope`** (string, default: `both`): Select memory lookup scope: `session`, `global`, or `both` (session first, global fallback).
- **`memorysessionid`** (string, optional): Session id for ephemeral memory isolation. Defaults to `conversation` when provided, otherwise the current runtime id.
- **`memorych`** (string, optional): JSSLON definition for an OpenAF channel used to persist and reload global working memory across runs. Supports any channel type (e.g. `file`, `remote`, `mvs`, `simple`). Example: `memorych="{type:'file',options:{file:'/tmp/memory.json'}}"`. When combined with `memoryscope=both`, Mini-A now defaults runtime writes to the global store so they survive reloads; use `memoryScope: "session"` for ephemeral per-session entries. When omitted, memory is in-process only and not persisted between runs.
- **`metricsch`** (string, optional): JSSLON definition for an OpenAF channel used to record periodic Mini-A metrics snapshots. Supports any channel type accepted by `$ch().create(...)`. Example: `metricsch="{name:'mini-a-metrics',type:'mvs',options:{file:'/tmp/mini-a-metrics.db'}}"`. By default Mini-A collects only the `mini-a` metric every `1000` ms; optional `period`, `some`, and `noDate` fields map directly to `ow.metrics.startCollecting(ch, period, some, noDate)`.
- **`memoryuser`** (boolean, default: false): Convenience shorthand that activates `usememory`, pre-configures `memorych` and `memorysessionch` as file-backed channels under `~/.openaf-mini-a/`, and sets `memorypromote=facts,decisions,summaries` + `memorystaledays=30`. Only sets channels not already explicitly defined. The directory is auto-created if absent.
- **`memoryusersession`** (boolean, default: false): Convenience shorthand that activates `usememory`, defaults `memoryscope=session`, and pre-configures `memorysessionch` as a file-backed channel under `~/.openaf-mini-a/`. Only sets the session channel when it is not already explicitly defined. The directory is auto-created if absent.
- **`memorysessionch`** (string, optional): JSSLON definition for an OpenAF channel used to persist and reload session-scoped working memory. When both `memorych` and `memorysessionch` are set, default writes under `memoryscope=both` go to the session store; knowledge is promoted to global automatically at session end via `memorypromote`. Same format as `memorych`.
- **`memorymaxpersection`** (number, default: 80): Max entries retained per memory section before compaction.
- **`memorymaxentries`** (number, default: 500): Global cap across all sections; compaction preserves decisions/evidence preferentially.
- **`memorycompactevery`** (number, default: 8): Trigger compaction every N memory mutations.
- **`memorydedup`** (boolean, default: true): Deduplicate near-identical, unexpired entries during append. Restoring a saved memory snapshot preserves distinct record IDs, keys, and scopes even when their text is identical.
- **`memoryartifactttldays`** (number, default: `7`): Expiry window for normalized tool and network observations. Expired entries are excluded from search and prompt injection, then removed during maintenance.
- **`memoryindexttldays`** (number, default: `1`): Shorter expiry window for list, search, and index snapshots.
- **`memorypromote`** (string, default: `""`): Comma-separated list of memory sections to auto-promote from the session store to the global store at session end. Uses a refresh-or-append strategy: near-duplicate global entries have their `confirmedAt` and `confirmCount` updated rather than duplicated; entirely new entries are appended. `memoryuser=true` sets this to `facts,decisions,summaries`. Set to `""` to disable promotion.
- **`memorystaledays`** (number, default: `0`): Number of days after which a global memory entry that has not been re-confirmed by any session is marked `stale=true`. The sweep runs automatically after each auto-promotion pass. Stale entries are not deleted immediately — they are evicted by compaction when a section overflows `memorymaxpersection`, giving recently confirmed entries priority. Set to `0` to disable staleness tracking. `memoryuser=true` sets this to `30`.
- **`memoryinject`** (string, one of `"summary"`, `"relevant"`, or `"full"`; defaults to `"relevant"` when `usememory=true`, otherwise `"summary"`): Controls how working memory reaches the model. `summary` injects only section entry counts (e.g. `{facts:12,decisions:3}`); the model must call `memory_search` to see anything. `relevant` (the default under `usememory=true`) adds a one-time, token-budgeted block of goal-relevant durable knowledge injected into the system rules at run start, ranked by score across sections rather than a fixed per-section slice — see "Durable Knowledge" below. `full` embeds every compact entry in every step prompt; `memory_search` remains available in all three modes.
- **`memoryrelevantcap`** (number, default: `8`): Maximum number of durable entries in the `relevant`-mode injection block.
- **`memorybudget`** (number, default: `1500`): Token budget for the `relevant`-mode injection block; entries are added by score until either this or `memoryrelevantcap` is hit, and each value is truncated to 300 characters.
- **`memorysearchbudget`** (number, default: `1200`): Token budget for a single `memory_search` action's results; matches beyond the budget are reported as omitted rather than dropped silently, with a hint to narrow the query or fetch one full entry with `{"id":"..."}`.
- **`memoryreflect`** (boolean, default: `true` when `usememory=true`): After a successful run that used at least `memoryreflectmin` tool calls, makes one extra LLM call that extracts 0-5 durable memories (typed the same as `memory_write`) from the run — the primary source of durable knowledge in practice, since the model rarely calls `memory_write` unprompted. Never runs on a missing-final-answer, error, or shutdown exit.
- **`memoryreflectmode`** (string, default: `background`): Schedule eligible post-run memory reflection in the background, or use `sync` to finish reflection before the run returns. Synchronous reflection can delay completion. Only `background` and `sync` are accepted.
- **`memoryreflectmodel`** (string, optional): SLON/JSON model config for the reflection pass, so it can use a cheaper model than the main run. Falls back to `OAF_REFLECT_MODEL`, then the low-cost model (`modellc`/`OAF_LC_MODEL`) if configured, then the main model.
- **`memoryreflectmin`** (number, default: `2`): Minimum total tool/shell calls a run must have made before it qualifies for reflection.
- **`memorycandidatedays`** (number, default: `30`): Expiry window for an unconfirmed candidate promoted to global storage (see "Durable Knowledge" below) before a second session confirms it.
- **`memorysessionmaxdays`** (number, default: `14`): Session namespaces under `memorysessionch` older than this (and not the current session) are garbage-collected once per process on `_initWorkingMemory`.
- **`memorypersistevery`** (number, default: `1`): Persist the memory store to its channel every Nth mutation instead of after every single append/upsert. `1` (the default) preserves the original synchronous-every-write behavior; a higher value trades a small durability window (flushed unconditionally at run end, promotion, an explicit `memory_write`, or `/clear`) for fewer full-channel rewrites on long runs.
- **`toolargcheck`** (boolean, default: true): Rejects a tool call before dispatch when schema-declared required keys are missing, or when unknown keys are present and the schema explicitly sets `additionalProperties: false`. Loose schemas and type mismatches remain pass-through.
- **`toolargrepair`** (boolean, default: true): Before checking, repairs an unambiguous near-typo, unwraps a sole `arguments`/`params`/`input` object, and parses JSON strings for object/array parameters. Repairs are traced so they remain visible to diagnostics.

Embedded utility calls that fail argument validation return targeted corrections for the offending fields. Feedback includes up to three issues, with nested field paths, expected types or allowed values, and small examples where needed. This guidance is returned after a rejected call and adds no standing prompt instructions or mandatory skill loading. Existing accepted argument coercions and aliases remain supported. Permission, file-access and provider failures retain their original meaning; failed writes are not automatically retried.

Tool policy is checked at the shared direct-call boundary, including the target
of a `proxy-dispatch` call. When a restrictive policy is active, pass proxy call
arguments inline: `argumentsFile` is rejected because its contents cannot be
classified at that boundary. Calls without a restrictive policy retain the file
handoff behavior.
- **`usewiki`** (boolean, default: `false`): Enable the persistent Markdown wiki knowledge base.
- **`wikiaccess`** (string, default: `ro`): Wiki access mode, `ro` or `rw`.
- **`wikibackend`** (string, default: `fs`): Wiki backend, one of `fs`, `s3`, `s3fs`, `es` (Elasticsearch/OpenSearch), or read-only `http` (`https` is accepted as an alias).
- **`wikiroot`** (string, default: `.`): Filesystem directory or local `.zip`/`.okt` archive for `wikibackend=fs`. Archive roots are always read-only, even with `wikiaccess=rw`. When `usewikigraph=true`, an archive may provide its existing `.mini-a-wiki-graph/graph.json` for read-only graph commands and search hints; Mini-A never rebuilds or writes it.
- **`wikibucket`** (string, optional): S3 bucket for `wikibackend=s3` or `wikibackend=s3fs`.
- **`wikiprefix`** (string, optional): S3 key prefix for `s3`/`s3fs`; Elasticsearch index name for `es` (defaults to `mini_a_wiki`).
- **`wikiurl`** (string, optional): S3-compatible endpoint URL for `s3`/`s3fs`; Elasticsearch/OpenSearch base URL for `es` (this is the CLI-facing equivalent of the internal `esurl`).
- **`wikiaccesskey`** (string, optional): S3 access key for `s3`/`s3fs`; Elasticsearch username for `es`.
- **`wikisecret`** (string, optional): S3 secret key for `s3`/`s3fs`; Elasticsearch password for `es`.
- **`wikiregion`** (string, optional): S3 region for `s3`/`s3fs`.
- **`wikiuseversion1`** (boolean, default: `false`): Use S3 path-style/signature-v1 compatibility for `s3`/`s3fs`.
- **`wikiignorecertcheck`** (boolean, default: `false`): Disable TLS certificate checks for the S3 endpoint.
- **`wikiindexdir`** (string, optional): Override the local index/cache directory used for non-filesystem wiki indexes.
- **`wikilexical`** (SLON/JSON, optional): Lucene lexical configuration. It defaults to `{ language: "english" }`; choose another supported Lucene language and add explicit synonym rules. See [JSON and SLON examples](#wiki-and-ingestion). To keep a larger dictionary outside command-line configuration, set `synonymsFile` (for example `{ synonymsFile: "synonyms.txt" }`); relative paths resolve from a filesystem wiki root, while other backends require an absolute path. The file may be a SLON/JSON array of rules or plain text with one comma-separated rule per line; blank lines and lines beginning with `#` are ignored. File rules are added to any inline `synonyms`. `shingles`, `ngrams`, `queryExpansion`, and `pseudoRelevanceFeedback` are disabled unless explicitly enabled. The matching configuration is recorded in `.mini-a-wiki-lucene/mini-a-lexical.json`; run writable `/wiki reindex` after changing it. Read-only or hydrated legacy indexes continue ordinary Lucene retrieval and log one publisher-reindex warning.
- **`wikiretrievalconfig`** (SLON/JSON, optional): V2 passage, cache, artifact and query budgets. `readPolicy` defaults to `"auto"`: read-only V2 readers adopt the published generation's language/analyzer, accent folding, shingles and character n-gram settings, including sizes. This overrides differing startup index settings independently for each wiki mount. Synonyms, query expansion, relevance feedback and resource budgets remain reader-controlled. Use `wikiretrievalconfig='(readPolicy: strict)'` to require the published index to match configured analysis. Writable wikis always use configured build settings and still require explicit reindexing to change their contract. Mounts inherit the parent's retrieval configuration unless a mount supplies its own `wikiretrievalconfig` object.
  Supported existing manifests need no migration. Readers validate integrity, parser/format versions, Lucene compatibility and analyzer capabilities before adopting settings; unsupported generations still require a compatible runtime or publisher reindex. Published shingle/n-gram sizes must be integers within 2–1024 / 1–1024 respectively. Generation switches and predecessor recovery retain the analyzer settings belonging to each pinned snapshot. Unpublished and explicitly legacy wikis keep their existing behavior.
  `page-metadata-binding-failure` means an indexed page's outline, frontmatter, title or description disagrees with its immutable Markdown block. Object-key ordering is ignored; array order and changed values remain checked. Reindex failures include `bindingFailure.page` and `bindingFailure.fields`, and `/wiki reindex` prints those details. Keep the source pages, restart with the updated Mini-A and the intended lexical settings, then reindex. Lint checks source structure independently and may pass even when serving metadata is invalid.
  Wiki control pages (`AGENTS.md`, `index.md`, `log.md`, including section-local copies) stay excluded from passage search. Explicit `open`, `navigate`, `read` and `grep` use the source-reading path for these pages, so agents can read contribution rules before writing. Reads retain character limits, section/range selection, mount routing and revision-checked continuations. Ordinary content pages still require valid V2 serving bindings.
  `wiki op="context"` (optionally `wiki="mount-name"`) exposes `retrieval.analysis`, and V2 search/retrieve source diagnostics include `analysis`: `policy`, `generation`, `source` (`generation` or `configured`), `effective` index settings, and `differingFields`. A strict mismatch retains `incompatible-generation` and includes field details. Under small response budgets, per-source `analysisOmitted: "output-budget"` replaces the detailed settings to preserve evidence; full settings remain available through context.
  A `manifest-merkle-failure` means the serving manifest failed its content-hash check; the accompanying `source-unavailable` is a search status, not proof that Markdown is missing. New publications use `merkleFormat: canonical-json-v1`, which sorts object keys recursively and preserves array order so JSON map ordering cannot change the hash after restart. Unmarked manifests retain their original hash contract. Upgrade all readers and writers before rebuilding with this format; older Mini-A readers do not support it. To recover an affected local wiki, keep its Markdown, start the updated version with `wikiaccess=rw` and the intended lexical settings, then run `/wiki reindex`. Do not edit stored checksums or delete the wiki.

- **`OAF_MINI_A_WIKI_LEXICAL`** (environment variable, optional): Environment equivalent of `wikilexical`; an explicit runtime `wikilexical` value takes precedence.
- **`wikisourceurl`** (Handlebars string, optional): Renders a page's canonical citation URL (a published docs site, a GitHub blob URL, etc.) onto `search`/`read`/`open`/`grep`/`related` results, e.g. `wikisourceurl="https://docs.example.com/{{$encodePath pathNoExt}}"`. Available variables: `path`, `pathNoExt`, `encodedPath`, `backend`, `root`, `bucket`, `prefix`, `url`, `mount`, `section`, `anchor`, `title`. mini-a registers `ow.template.addOpenAFHelpers()` and `ow.template.addConditionalHelpers()` for this template, plus `$encodeURI`/`$encodeURIComponent`/`$encodePath` URL-encoding helpers — prefer `{{$encodePath ...}}` over triple-brace escaping, since Handlebars HTML-escapes `{{x}}` by default and neither form percent-encodes on its own. A `wikimounts` entry may set its own `wikisourceurl`, so a mounted page cites its own wiki rather than the parent's URL space; a mount without one carries no citation URL for its pages. Off by default; never applied when `mcp-wiki-safe.yaml` restriction is active (it would leak the real page path that server exists to hide), and `mcp-wiki-safe.yaml` does not accept this argument at all. See `docs/WIKI.md`'s "Citation URLs" section.
- **`wikisourcefield`** (string, default: `sourceUrl`): Result field name the rendered citation URL is written to.
- **`wikisourceinline`** (boolean, default: `false`): Also append the rendered URL into search results' `description`/`summary` text (`[sourceUrl: <url>]`), for models that attend to prose more reliably than to a sibling JSON key.
- **`OAF_MINI_A_WIKI_SOURCE_URL`** (environment variable, optional): Environment equivalent of `wikisourceurl`; an explicit runtime `wikisourceurl` value takes precedence.
- **`wikis3artifactprefix`** (string, optional): For an `s3` wiki, download a separately published artifact tree into `wikiindexdir` at startup. Place Lucene files below `.mini-a-wiki-lucene/`; `mcp-wiki` can also consume `.mini-a-wiki-graph/graph.json` when `usewikigraph=true`. The MCP servers remain read-only and never publish artifacts back to S3.
- **`s3artifactbundle`** (boolean, default: `false`): Use one `<wikis3artifactprefix>/mini-a-wiki-index.zip` artifact bundle instead of individual S3 objects.
- **`wikihttpindexurl`** / **`wikihttptimeout`**: Optional HTTP bundle URL (default `<wikiurl>/mini-a-wiki-index.zip`) and request timeout in milliseconds (default `30000`). HTTP wikis fetch page content live, but require a published bundle containing `.mini-a-wiki-lucene/` and `.mini-a-wiki-graph/graph.json` for catalog/search/graph. The catalog only contains indexed pages.
- **`wikiartifactrefreshsecs`** (number, default: `0`): For HTTP bundles and S3 bundles (`s3artifactbundle=true`), probe bundle metadata at most once per interval between wiki requests. A changed ETag/last-modified value downloads and atomically replaces the local cache, then reopens Lucene/graph state. `0` retains startup-only hydration. Individual S3 artifact trees are intentionally not refreshed because a partial update could mix Lucene generations.
- **`wikirestrictprofile`** (string, default: `tight`): For `mcp-wiki-safe`, selects restricted retrieval defaults: `tight`, `moderate`, or `relaxed` (case-insensitive). `tight` preserves the previous defaults; individual `wikirestrict*` settings override profile values; hard disclosure ceilings remain enforced and the safe server stays read-only with only `search` and `read`.
- **`wikimetacache`** (boolean, default: `true`): Enable the sharded metadata cache used by wiki search/list/read helpers.
The following `wikisearch*` options configure direct `MiniAWikiManager` instances. The shared launcher adapter currently does not forward them from CLI arguments.

- **`wikisearchscanbudget`** (number, default: `1000`) / **`wikisearchscanmaxms`** (number, default: `15000`): Cap how many pages, and how many milliseconds, `wiki search`'s scan-fallback path (triggered by `forceScan`, `regex`, a scoped `path`, or an unavailable Lucene index) may spend reading pages one at a time. The budget is shared across a search and its mount fan-out — it is not reset per mount. When either cap is hit, the search returns early with whatever results were already found; direct JS callers (not the serialized MCP tool text) can check `.truncated`/`.scanned`/`.scanBudget` on the returned array to see whether it stopped short.
- **`wikisearchcache`** (boolean, default: `true` for `s3`/`http`/`es` backends, `false` for `fs`/archive) / **`wikisearchcachettlms`** (number, default: `15000`) / **`wikisearchcachemaxsize`** (number, default: `500`): Cache scan-fallback `backend.read()` results per `MiniAWikiManager` instance for the given TTL (capped to `wikisearchcachemaxsize` entries), so repeated searches against slow S3/HTTP backends don't re-fetch unchanged pages; `fs`/archive backends default to uncached since a local read has no latency to amortize and caching would only add staleness for pages edited outside the manager. Set `wikisearchcache` explicitly to override the default either way. On write or delete, the whole per-instance cache is invalidated and lazily rebuilt (not a per-page unset) — coarser than per-key invalidation, but writes/deletes are rare relative to reads.
- **`wikisearchparallel`** (boolean, default: `false`): Parallelize the scan-fallback path's `backend.read()` calls via `pForEach`, opt-in. A prior `pForEach`-based read path elsewhere in the wiki manager deadlocked OpenAF's shared thread pool under repeated same-JVM runs, and that failure's root cause was never fully isolated (see `docs/WIKI.md` and the code comment above the `wikisearchparallel` branch in `js/wiki/mini-a-wiki.js`) — leave this off unless you've validated it against your own workload with two consecutive full test-suite runs in one JVM.
- **`wikilintstaleddays`** (number, default: `90`): Age threshold used by wiki lint stale-page checks.
- **`wikilintstreamthreshold`** / **`wikilintmaxpairs`**: Inactive configuration plumbing; current lint does not consume either setting.
- **`wikimounts`** (SLON/JSON, optional): Read-only wiki mounts. Array of `{name, backend, root|bucket|prefix|url|accessKey|secret|region}`. An `fs` root may be a local directory or a local `.zip`/`.okt` archive; archives expose their entry root and are always read-only. Each mount's pages appear under `@<name>/path.md` in search, read, browse, and tree. See [JSON and SLON mount examples](#wiki-and-ingestion).
- **`wikimountshint`** (boolean, default `false`): Opt-in. Adds one line listing the mounted wikis (`@name`, label, and description; a mount without a configured `description` falls back to its `index.md` front-matter `description`) to the wiki section of the agent-mode system prompt (chatbot mode has no wiki prompt section, so it is unaffected), so the model can tell which topics the wikis cover before it calls `context`. The same flag on `mcps/mcp-wiki.yaml` and `mcps/mcp-wiki-ops.yaml` appends the line to the `context` (and, on `mcp-wiki.yaml`, `search`) tool descriptions. It costs prompt tokens and is a snapshot: the agent reads it when the prompt is built, and the MCP server when it renders `tools/list`. `mcp-wiki-safe.yaml` and `wikirestrict=true` never emit it.
- **`wikimountshintmax`** (number, default `12`): Maximum mounts listed by `wikimountshint`; the rest are summarized as `(+N more; call context())`. Each description is truncated to 120 characters.
- **`usewikigraph`** (boolean, default: `false`): Enable wiki knowledge-graph layer and `graph` action. Also enabled automatically when `wikigraphfalkorhost` is set.
- **`wikigraphsemantic`** (boolean, default: `false`): Enable semantic extraction during `graph op=build`. Inside a dream pass (`dream=true`), `dreamwikimode=apply`/`plan` default this to `true` whenever `usewikigraph=true` instead of leaving it opt-in — pass `wikigraphsemantic=false` explicitly to keep those two modes structural-only. See [Wiki dream internals](#wiki-dream-internals).
- **`wikigraphcommunity`** (string, default: `louvain`): Graph community detection algorithm.
- **`wikigraphsearchhints`** (boolean, default: `true`): Add graph-related page hints to `wiki search`.
- **`wikigraphmounts`** (boolean, default: `true`): Add graph-related hints from attached wikis when their cached `graph.json` is available.
- **`wikigraphhintcap`** (number, default: `5`): Maximum related-page hints from graph per search.
- **`wikimountgraphttlms`** (number, default: `60000`): TTL for cached attached-wiki graph loads.
- **`wikigraphautosave`** (string, default: `always`): Graph autosave policy: `always`, `debounced`, or `off`.
- **`wikigraphsavedebouncems`** (number, default: `5000`): Debounce interval when `wikigraphautosave=debounced`.
- **`wikigraphfalkorhost`** (string, optional): FalkorDB host for graph-backed wiki state/query. When set, Mini-A uses FalkorDB instead of the local wiki graph cache.
- **`wikigraphfalkorport`** (number, default: `6379`): FalkorDB port.
- **`wikigraphfalkorgraph`** (string, default: `mini_a_wiki`): FalkorDB graph name.
- **`wikigraphfalkoruser`** / **`wikigraphfalkorpass`** (string, optional): FalkorDB credentials.

A brand-new wiki bootstraps three pages: `AGENTS.md` (contribution rules, schema, ingestion workflow, writing style), `index.md` (catalog with summaries and section links), and `log.md` (append-only journal). Folders become browsable sub-wikis when they contain a local `index.md`.

**Repository retrieval** — Use `ojob mini-a.yaml usewiki=true wikiroot=./knowledge wikirepositoryretrieve=local goal="Where is the server configured?"` for a model-free primary-wiki lookup. See the [complete CLI options and model release workflow](docs/WIKI-DISCOVERY.md#use-repository-retrieval-from-mini-ayaml).

**Recommended trusted wiki ops sequence:** `context` → `search` → `read` (with `section=` for long pages) → `write`/`lint`. `context` supplies a compact overview; use it once to orient before search. `search` returns metadata by default; add `contextLines>0` for snippets. Use `nativeScore` for engine relevance and `rankScore` for final ranking when available. The compatibility `score` is engine relevance on direct lexical adapters and final ranking on knowledge-ranked/v2 results; it is not a probability. Scan fallback never supplies native lexical relevance. `wiki op="retrieve" query="..."` returns a bounded cited evidence packet. `wikiretrievalv2=true` (the default) uses the shared passage engine when V2 artifacts exist; unpublished wikis retain legacy retrieval with a warning until an explicit writable reindex. Published but incompatible or corrupt artifacts remain errors. V2 runs with explicit scope, generation and budget reporting; V2 automatically tries bounded graph hints when `wikigraphsearchhints=true` and lexical coverage is weak; `expandGraph=true` requests expansion explicitly and `expandGraph=false` disables it. Expansion requires a current enabled graph and follows local or cross-wiki links/shared keys within the selected federation using source-revision validation. Cross traversal honours `wikigraphcross*`; `wikigraphcrossdepth=2` adds at most one local hop after an explicit cross link. `maxGraphExpansion` (default 5, maximum 10) and `maxGraphEdges` (default 256, maximum 4096) share the request budgets; zero disables candidate expansion or traversal. Legacy graph expansion remains explicit and bounded. `list withMeta=true` returns page metadata. Mounted reads use `@name/path.md`; writes target the primary wiki. Restricted MCP exposes only bounded search/read with opaque references, not this trusted structural sequence. See [retrieval contracts and limits](docs/WIKI-RETRIEVAL-V2.md).

Search without a `wiki` selector searches the selected federation automatically, including mounts-only catalogs. Published V2 sources get a base lexical pass before optional expansion; promising sources can receive remaining candidates without repeating already-found pages. Native agent search shows at most five compact candidates in a 4,000-character envelope, including incomplete-coverage warnings. Programmatic search retains detailed scores and source/budget diagnostics. Partial coverage cannot establish that a package or feature does not exist.

V2 updates automatically rebuild their serving base after 32 incremental generations, keeping repeated ingestion and edits searchable. Failed publication staging is removed automatically; full builds also remove incomplete abandoned staging. Complete older generations can still be reclaimed with `/wiki compact offline=true` after stopping other readers and writers. If ingestion's configured serving-bundle export fails, ingestion reports failure and retains its recovery journal; rerunning ingestion or resuming that recovery retries the export without rewriting committed pages.

Writable graph indexing also derives bounded title/source-identifier keys for cross-wiki discovery. These joins follow the existing `alias` entry in `wikigraphcrossjoin`, frequency/depth/work limits, and revision checks. Read-only sessions never add links to pages or rebuild graphs. Existing graphs retain their existing links; derived keys appear on the next authorized graph rebuild/reindex. See the [V1/V2 compatibility assessment](WIKI-FEDERATION-ASSESSMENT.md) for verified behavior and limits.

Dynamic (runtime) mount management: `wiki op="attach" name=ext backend=fs root=/path`, `wiki op="detach" name=ext`, `wiki op="mounts"`. For an archive mount, use `root=/path/reference.zip` or `.okt`; its `index.md` and pages must be at the archive entry root. In console: `/wiki attach ext root=/path`, `/wiki detach ext`, `/wiki mounts`.
Graph runtime operations: `graph op="build|query|neighbors|path|communities|surprise|stats|export|falkor|retrieve|answer"` and in console `/graph ...`.

For the Elasticsearch/OpenSearch wiki backend, there is no separate top-level `esurl=` runtime argument; use `wikiurl=` with `wikibackend=es`.
- **`mode`** (string): Apply a preset or comma-separated list of presets from [`mini-a-modes.yaml`](mini-a-modes.yaml), `~/.openaf-mini-a_modes.yaml`, or `~/.openaf-mini-a/modes.yaml` to prefill a bundle of related flags
- **`agent`** (string): Path to a markdown agent profile (or inline markdown text) with YAML frontmatter metadata. Supported keys include `model`, `capabilities` (`useshell`, `readwrite`, `useutils`, `usetools`), `tools` (MCP entries such as `type: ojob`, `type: stdio` + `cmd`, `type: remote`, or `type: sse`), `constraints` (appended to `rules`), `knowledge`, `youare`, and `mini-a` (map of direct Mini-A arg overrides). When the profile uses Markdown front matter, any text after the closing `---` is used as the default `goal=` input unless you pass `goal=` explicitly. (`agentfile` remains a backward-compatible alias.)

#### Dual-Model Controls
- **`modeldec`** (string): Override `OAF_DECIDE_MODEL` with a SLON/JSON configuration for this run. Select interactively with `/model dec`; `/models` displays the decision slot. See [Decisions](docs/DECISIONS.md).

- **`modellc`** (string): Override the low-cost model configuration at runtime (same format as `OAF_LC_MODEL`). Useful for quick per-run model selection without changing environment variables.
- **`modelvisual`** (string): SLON/JSON vision-model configuration for all image analysis, including wiki ingestion. Precedence: `modelvisual`, `OAF_VISUAL_MODEL`, then the existing main model. Select with `/model visual`; `/models` shows the visual slot.
- **`modelval`** (string): Override the validation model configuration at runtime (same format as `OAF_VAL_MODEL`). Useful when you want a dedicated validation model for one run without changing environment variables.
- **`deescalate`** (number, default: 3): Number of consecutive successful steps required after an escalation before Mini-A automatically reverts to the low-cost model. Set to a higher value for more conservative de-escalation or `0` to disable de-escalation entirely.
- **`lccontextlimit`** (number, default: 0 = disabled): Maximum context token count before escalating to the main model. When the estimated context size reaches this threshold, Mini-A switches to the main model for that step. Useful when the low-cost model has a smaller context window than the main model. Set to `0` to disable context-based escalation.
- **`modellock`** (string, one of `"main"`, `"lc"`, or `"auto"` = default): Select a model tier for normal steps, bypassing score-based escalation and de-escalation. Recovery paths (including invalid-JSON fallback) can still call the main model, so this is not a strict spending or provider-isolation boundary. Use `modellock=main` to select the main model (`OAF_MODEL`), `modellock=lc` to select the low-cost model (`OAF_LC_MODEL`), or leave unset/`auto` for the default adaptive behaviour. A one-time info message is logged at startup when a lock is active.
- **`modelstrategy`** (string, one of `"default"`, `"advisor"`, `"delegate"`, `"supervised"` or `"auto"`, default: `"default"`): Select the model orchestration profile. `auto` resolves once per run (in `init()`, before the system prompt is built) to a concrete strategy: resumed runs keep theirs, contract options pick `supervised`, no LC model or `modellock=main|lc` picks `default`, eligible complex batch execution goals with a deliverable and verification signal pick `supervised`, while interactive and other complex goals pick `advisor`, medium low-risk goals with `lcbudget>0` pick `delegate`, otherwise `default`. Medium goals are refined by the decision model when configured. `orchestration=auto` uses the same resolver when `modelstrategy` is not set explicitly. Subtasks of an `auto` run resolve for their own goal. `default` keeps current LC-first behavior with escalation. `advisor` keeps LC as the executor and selectively calls the main model as an internal advisor for difficult steps.
- **`advisormaxuses`** (number, default: `2`): Maximum advisor consultations per run when `modelstrategy=advisor`.
- **`advisorenable`** (boolean, default: `true`): Master toggle for advisor consultations inside `modelstrategy=advisor` runs.
- **`advisoronrisk`** (boolean, default: `true`): Allow advisor consults on risk signals.
- **`advisoronambiguity`** (boolean, default: `true`): Allow advisor consults on ambiguity signals.
- **`advisoronharddecision`** (boolean, default: `true`): Allow advisor consults for hard-decision checkpoints.
- **`advisorcooldownsteps`** (number, default: `2`): Minimum step distance between advisor consultations when `modelstrategy=advisor`.
- **`advisorbudgetratio`** (number, default: `0.20`): Fraction of session token budget that advisor calls can consume before low-value consults are declined.
- **`emergencyreserve`** (number, default: `0.10`): Portion of advisor budget reserved for higher-value/high-risk consults.
- **`harddecision`** (string, one of `"require"`, `"warn"`, `"off"`, default: `"warn"`): Controls hard-decision checkpoints for high-impact actions. `require` blocks hard actions unless advisor consultation succeeds.
- **`evidencegate`** (boolean, default: `false`): Enable lightweight evidence gating for non-trivial actions and final claims.
- **`evidencegatestrictness`** (string, one of `"low"`, `"medium"`, `"high"`, default: `"medium"`): Tuning level for evidence gate heuristics.
- **`lcescalatedefer`** (boolean, default: `true`): When enabled, if an escalation trigger fires but the current LC model response has a confidence score ≥ 0.7 (based on JSON validity, completeness, and action specificity), Mini-A defers the escalation by one additional step. If the next step also triggers escalation, it escalates immediately. Set to `false` to disable deferral and escalate as soon as the trigger fires.
- **`lcbudget`** (number, default: `0` = unlimited): Maximum total LC model token usage for the session. When the cumulative LC token count reaches this threshold, Mini-A permanently locks to the main model for the remainder of the session, logging a warning. Set to `0` to disable the budget cap.
- **`lcreplytool`** (boolean, default: `false`): Replace corrective LC JSON retries with a capture-only `submit_reply` MCP tool call on OpenAI-compatible (`type=openai`) and Ollama adapters. Enable with `lcreplytool=true lcjsonretries=1`. OpenAI recovery requests force that tool; Ollama receives only that tool plus explicit instructions. One valid single-action payload returns to the normal dispatcher; missing, malformed, or multiple calls leave recovery unsuccessful. Unsupported adapters keep the text retry. This uses the existing `lcjsonretries` budget and LC token accounting; it requires neither `usetools=true` nor `usejsontool=true`. See [reply recovery details](docs/REPLY-JSON.md).

- **`lcjsonretries`** (number, default: `1`): Number of extra same-step attempts to give the low-cost model when its response fails to parse as valid JSON, before falling back to the main model. Each retry re-prompts the low-cost model with a concrete response example and formatting instructions and does not consume a step from `maxsteps`. It does consume tokens and counts toward `lcbudget` and call/token limits. Text, already-parsed objects, and arrays are accepted; retries preserve provider JSON-mode compatibility settings. Set to `0` to restore the previous behavior of falling back to the main model immediately on the first invalid-JSON response.
- **`llmcomplexity`** (boolean, default: `false`): When enabled, if the static heuristic assessment returns `"medium"` complexity, Mini-A fires a single short LC model call to validate the result before selecting escalation thresholds. This adds a small upfront cost but may improve threshold accuracy for ambiguous goals.
  Optional complexity requests are capped at five seconds (shorter model timeouts win). Decision-model failures reuse the heuristic for the rest of that goal instead of retrying during later startup phases or invoking a second model; a new submission may try again.
- **`secpass`** (string): Password used to unlock OpenAF sBucket model secrets when loading saved model definitions (for example, encrypted entries managed through `modelman=true`).
- **`memoryman`** (boolean, default: false): Launch the interactive working-memory manager TUI (`mini-a-memoryman.js`) instead of the normal console. Designed for operators using `usememory=true` with `memorych`/`memorysessionch`.

Advisor mode contract (internal-only, never user-facing):
- Advisor responses must be strict JSON that must include: `assessment` (string), `recommended_next_step` (string), `risk_flags` (array), `escalate_to_main` (boolean), `confidence` (number), `stop_or_continue` (`"stop"` or `"continue"`).
- Responses that include execution intent (`tool`, `tool_calls`, `function_call`, or textual "run tool"/"invoke tool") are rejected.
- Invalid advisor payloads are ignored safely, counted in telemetry, and executor flow continues with stricter guardrails.

Default behavior note:
- If you keep `modelstrategy=default` (the default), runtime behavior remains unchanged. New advisor/evidence/hard-decision controls only apply when explicitly enabled or when advisor strategy is selected.

#### Planning Controls
- **`planmode`** (boolean, default: false): Switch to planning-only mode. Mini-A studies the goal/knowledge, generates a structured Markdown/JSON/YAML plan, and exits without executing any tasks. Mutually exclusive with `chatbotmode`.
- **`planfile`** (string): When planning, write the generated plan to this path. In execution mode, load an existing plan from this path (Markdown `.md`, JSON `.json`, or YAML `.yaml`/`.yml`) and keep it in sync as tasks complete.
- **`planformat`** (string): Override the plan output format during `planmode` (`markdown`, `json`, or `yaml`). Defaults to the detected extension of `planfile`, or Markdown when unspecified.
- **`plancontent`** (string): Provide plan content directly as a string instead of loading from a file. Useful for programmatic plan injection.
- **`validateplan`** (boolean, default: false): Validate a plan using LLM-based critique and structure validation without executing it. Can be combined with `planmode=true` to generate and validate in one step, or used with `planfile=` to validate an existing plan. The validation checks for structural issues, missing work, quality risks, and provides an overall PASS/NEEDS_REVISION verdict.
- **`resumefailed`** (boolean, default: false): Resume execution from the last failed task when re-running Mini-A against a partially completed plan file.
- **`convertplan`** (boolean, default: false): Perform a one-off format conversion instead of running the agent. Requires `planfile=` (input) and `outputfile=` (target path) and preserves notes/execution history across Markdown/JSON/YAML.
- **`forceplanning`** (boolean, default: false): Force planning to be enabled even if the complexity assessment suggests it's not needed. Overrides the automatic planning strategy selection.
- **`planstyle`** (string, default: `simple`): Controls the plan structure style. Use `simple` for flat sequential task lists (recommended for better model compliance) or `legacy` for phase-based hierarchical plans with nested tasks. The simple style generates numbered steps that models can follow more reliably.
- **`saveplannotes`** (boolean, default: false): When enabled, persist execution notes, critique results, and dynamic adjustments within the plan file structure. Useful for maintaining a complete audit trail of plan evolution.
- **`updatefreq`** (string, default: `auto`): Controls how often Mini-A writes progress to `planfile`. Accepted values are `auto` (every `updateinterval` steps), `always` (after every qualifying action), `checkpoints` (25/50/75/100% of `maxsteps`), or `never`.
- **`updateinterval`** (number, default: `3`): Step interval used when `updatefreq=auto`. Mini-A updates the plan after this many steps without a recorded update.
- **`forceupdates`** (boolean, default: false): When true, Mini-A records plan updates even when actions fail so the plan reflects obstacles and retry instructions.
- **`planlog`** (string, optional): Append every plan update to the specified log file for auditing and debugging.

#### Shell and File System Access
- **`useshell`** (boolean, default: false): Allow shell command execution
- **`shell`** (string): Prefix applied to every shell command (use with `useshell=true`)
- **`usesandbox`** (string, default: `off`): Apply built-in OS sandbox presets for shell commands (`off`,`auto`,`linux`,`macos`,`windows`). Mini-A warns when the requested backend is unavailable or only best-effort.
- **`sandboxprofile`** (string): Optional macOS profile path for `sandbox-exec`; if omitted, Mini-A auto-generates a restrictive temporary `.sb` profile
- **`sandboxnonetwork`** (boolean, default: `false`): Disable network inside the built-in sandbox when supported. Linux/macOS enforce it through the sandbox backend; Windows applies best-effort proxy/network clamps only.
- **`shellprefix`** (string): Override the shell prefix embedded inside stored plans or MCP executions so converted tasks run against the right environment
- **`shelltimeout`** (number): Maximum shell command runtime in milliseconds before timeout
- **`shellmaxbytes`** (number, optional) caps shell output in characters. Mini-A keeps the head and tail when output exceeds the limit. The default is `8000`. With the default limit, known model capacity and a result reader enabled, adaptive sessions also save the full output for retrieval.
- **`readwrite`** (boolean, default: false): Allow read/write operations on filesystem
- **`checkall`** (boolean, default: false): Ask for confirmation before executing any shell command
- **`shellallow`** (string): Comma-separated list of banned commands that should be explicitly allowed
- **`shellallowpipes`** (boolean, default: false): Allow pipes, redirection, and shell control operators in commands when `readwrite=false`; `readwrite=true` already skips this deterministic check.
- **`shellbanextra`** (string): Additional comma-separated commands to ban
- **`shellbatch`** (boolean, default: false): If true, runs in batch mode without prompting for command execution approval; commands requiring approval are blocked.
- **`shellguard`** (`auto|off|decide`, default: `auto`): Add decision-based shell risk assessment. Auto activates with `modeldec` or `OAF_DECIDE_MODEL` unless `usedecide=false`. Explicit `decide` requires an enabled configured model. Use `off` to opt out locally; inherited guard requirements still apply.
- **`shellguardask`** (`low|medium|high|critical`, default: `medium`): Minimum assessed risk requiring one-command approval.
- **`shellguarddeny`** (same levels, default: `critical`): Minimum risk blocked outright. Denial takes precedence over approval.
- **`shellguardtimeout`** (milliseconds, default: `5000`): Maximum decision transport timeout.

The guard allows low-risk inspection, asks for scoped reversible changes (medium) and destructive/privileged/external effects (high), and denies broad irreversible damage or credential disclosure (critical). Unknown effects, oversized assessment input, invalid answers, and provider failures require approval; headless/batch execution blocks them. Approvals apply once and are never cached. Referenced scripts whose effects cannot be established should be classified unknown.

Assessment supplements deterministic restrictions and sandbox enforcement; a model answer does not guarantee safety. `shellallow` exempts banned tokens, not an exclusive command allowlist. `readwrite=true` and legacy “Always” approvals cannot bypass `checkall`, policy-required approval, or decision-required approval. The guard covers built-in shell execution, not arbitrary external MCP tool effects.

With `readwrite=true`, built-in command-token and redirection/pipe checks are skipped. Decision-based assessment still applies according to `shellguard`, `shellguardask`, and `shellguarddeny`. Explicit `shellbanextra` entries still require approval unless exempted by `shellallow`.

**Compatibility:** sessions with a configured decision model now assess shell commands automatically. Assessment sends command and execution context to that configured provider. Local children inherit restrictions; remote workers use their own decision credentials and block required approvals without a UI. Audit events `shell_guard` and `shell_guard_approval` record risk, action, reason and timing/outcome without adding raw command fields.

Example: `useshell=true readwrite=true shellguard=auto shellguardask=medium shellguarddeny=critical`.


#### MCP (Model Context Protocol) Integration
- **`mcp`** (string): MCP configuration in JSON format (single object or array for multiple connections)
- **`usetools`** (boolean, default: false): Register MCP tools directly on the model instead of expanding the system prompt with tool schemas
- **`usetoolslc`** (boolean, default: false): Register MCP tools directly only on the low-cost model (`OAF_LC_MODEL` / `modellc`). Useful when you want native tool calling on the cheaper tier without enabling it on the main model.
- **`usejsontool`** (boolean, normally `false`): Uses Mini-A's JSON action loop and disables native tool registration on both model tiers, including when `mcpproxynative=true`. Automatically enabled for GPT-OSS models unless explicitly overridden. An explicit run value takes precedence over the resolved session value; `usejsontool=false` retains native behavior. JSON-encoded action arrays are accepted as batches; malformed batches return corrective errors.
- **`mcpdynamic`** (boolean, default: false): When `usetools=true`, analyze the goal and only register the MCP tools that appear relevant, consulting the available LLMs to pick a promising connection when heuristics fail and only falling back to all tools if no confident choice is produced
- **`sessionprewarm`** (boolean, default: true): Prepare read-only wiki resources and configured external MCP transports while composing a console or web prompt. Use `false` to keep setup at submission.
- **`mcplazy`** (boolean, default: false): Compatibility setting for MCP preparation. Direct connections still initialize and list tools before the first model request; this is not a guarantee of deferred networking.
- **`mcpproxy`** (boolean, default: false): Aggregate all MCP connections (including `mcp="..."` and `useutils=true`) through a single proxy interface that exposes a `proxy-dispatch` tool. This reduces context usage by presenting only one tool to the LLM instead of exposing all tools from all connections individually. The LLM can use `proxy-dispatch` to list, search, and call tools across all downstream MCP connections. For large payloads, `proxy-dispatch` also supports `argumentsFile` (load arguments from JSON file) and `resultToFile=true` (store result in temporary JSON `resultFile`). Prefer this for large input/output when `useutils=true` (recommended) or `useshell=true readwrite=true`. See [docs/MCPPROXY-FEATURE.md](docs/MCPPROXY-FEATURE.md) for flow diagrams and advanced usage notes.
- **`adaptiverouting`** (boolean, default: false): Enable the adaptive route layer (`js/core/mini-a-router.js`) that chooses execution pathways (direct MCP/proxy/shell/utility/delegation) from rule-based intent analysis and execution history while preserving existing policy controls.
- **`routerorder`** (string, optional): Comma-separated preferred route order (for example `mcp_direct_call,mcp_proxy_path,shell_execution`).
- **`routerallow`** (string, optional): Comma-separated allowlist of route types the adaptive router may use.
- **`routerdeny`** (string, optional): Comma-separated denylist of route types the adaptive router must not use.
- **`routerproxythreshold`** (number, optional): Payload threshold in bytes where proxy-style handling is preferred (falls back to `mcpproxythreshold` when unset).
- **`mcpproxytoon`** (boolean, default `false`) uses TOON for proxy objects and arrays when an adaptive or positive explicit spill threshold is active. The size check, preview and saved file all use the same representation.
- **`mcpprogcall`** (boolean, default: false): Start a per-session localhost HTTP bridge that lets generated scripts (bash/Python/JS) list/search/call MCP tools programmatically. The bridge prompt snippet is injected automatically. Requires `useshell=true` if you expect scripts to run.
- **`mcpprogcallport`** (number, default: `0`): Port for the bridge server (`0` auto-selects a free local port).
- **`mcpprogcallmaxbytes`** (number, default: `4096`): Max inline JSON response size. Larger results are stored and returned via `resultId`.
- **`mcpprogcallresultttl`** (number, default: `600`): TTL in seconds for stored oversized results retrievable through `/result/{id}`.
- **`mcpprogcalltools`** (string, default: empty): Optional comma-separated allowlist of tool names exposed by the bridge.
- **`mcpprogcallbatchmax`** (number, default: `10`): Maximum calls accepted in one `/call-tools-batch` request.
- **`toolcachettl`** (number, optional): Override the default cache duration (milliseconds) for deterministic tool results when no per-tool metadata is provided

For a large saved result, fetch once, inspect it with `result_stat`, then search and read supporting passages:

```javascript
result_stat({ resultFile: "/tmp/saved-result.json" })
result_grep({ resultFile: "/tmp/saved-result.json", pattern: "relevant phrase" })
// Use the returned character range, for example:
result_slice({ resultFile: "/tmp/saved-result.json", fromChar: 24001, toChar: 24400 })
// If grep returns next: {startChar: 25001}, repeat the same file/pattern with:
result_grep({ resultFile: "/tmp/saved-result.json", pattern: "relevant phrase", startChar: 25001 })
```

Without the named tools, use `proxy-dispatch` with `action="readresult"` and `op="stat"`, `"grep"`, or `"slice"`. Character ranges are 1-based inclusive JavaScript UTF-16 positions in the unchanged saved file; do not mix character and line ranges. Long matching lines return labeled excerpts with up to 200 characters of surrounding context. `matchCount` counts matching lines; `returnedMatches` counts distinct matching lines represented in that response. `excerpted` indicates omitted surrounding text; `limited` and `next` indicate more matching excerpts remain. `truncated` indicates incomplete requested content. Follow `next` arguments using the same file, operation, pattern, and context (slice continuations replace line ranges with character ranges). Continuation arguments also appear in the response text. For readable web content, use `get-url style="text"`; its default is unchanged. Refetch only when the saved source is unsuitable.

```javascript
// Single MCP connection
mcp: "(cmd: 'docker run --rm -i mcp/dockerhub')"

// Multiple MCP connections
mcp: "[ (cmd: 'docker run --rm -i mcp/dockerhub') | (cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data user=sa pass=sa', timeout: 5000) ]"

// Using MCP proxy to reduce context usage
// All connections are aggregated through a single proxy-dispatch tool
mcpproxy: true
usetools: true
mcp: "[ (cmd: 'docker run --rm -i mcp/dockerhub') | (cmd: 'ojob mcps/mcp-time.yaml') ]"
useutils: true

// Optional compatibility mode (helpful for some gpt-oss-120b runs)
usejsontool: true
```

##### Programmatic MCP tool calling (HTTP bridge)

When `mcpprogcall=true`, Mini-A starts a local HTTP server bound to `127.0.0.1` and exposes MCP tools through REST endpoints so scripts can call tools in loops, batches, and conditional workflows.

At runtime, Mini-A injects these environment variables into shell subprocesses:
- `MINI_A_PTC_PORT` — bound localhost port
- `MINI_A_PTC_TOKEN` — bearer token required by every request (`X-Mini-A-Token` header)
- `MINI_A_PTC_DIR` — per-session writable temp directory (removed on cleanup)

Available endpoints:
- `GET /list-tools` (append `?schema=1` to include input schemas)
- `GET /search-tools?q=...`
- `POST /call-tool` with `{ "name": "...", "params": { ... } }`
- `POST /call-tools-batch` with `{ "calls": [{ "id": "...", "name": "...", "params": { ... } }] }`
- `GET /result/{id}` (retrieve oversized stored result)
- `GET /result/{id}?offset=N&limit=M` (paginate large stored result payloads)

Example:

```bash
mini-a goal="query time + weather tools in one script and summarize" \
  useshell=true usetools=true mcpprogcall=true \
  mcp="[(cmd: 'ojob mcps/mcp-time.yaml') | (cmd: 'ojob mcps/mcp-weather.yaml')]"
```

Example script call:

```bash
curl -s -X POST "http://127.0.0.1:$MINI_A_PTC_PORT/call-tool" \
  -H "X-Mini-A-Token: $MINI_A_PTC_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"time-current","params":{"timezone":"UTC"}}'
```

Mini-A prefers scripts when loops, conditional calls, batches, or local result processing reduce model round trips and intermediate context. Simple individual requests can still use direct MCP calls. This guidance is included in the system instructions, including with context virtualization and history VM enabled. Generated Python examples use the standard library and check the response `ok` field before reporting success.

Proxy routing is automatic with `mcpproxy=true`. Use the downstream tool name from `/list-tools`; when the same name exists on multiple connections, supply a top-level `"connection": "c1"` (using the listed alias) in a single call or batch entry. Native tools, JSON tool mode, dynamic tool selection, and lazy MCP connections use the same bridge resolver. Proxy results use the bridge's `mcpprogcallmaxbytes` storage threshold rather than spilling separately at `mcpproxythreshold`.

Use `mcpprogcalltools=toolA,toolB` to limit exposed tools. Both discovery and execution respect this list and delegated tool handoffs; wrapping a forbidden tool in `proxy-dispatch` does not grant access. Explicit proxy calls require both `proxy-dispatch` and its target tool to be allowed.

Scripts require `useshell=true` and shell-policy permission for the chosen commands. The built-in macOS/Linux sandboxes expose only the bridge's private temporary directory for scripts even with `readwrite=false`. Custom sandbox profiles must allow that directory and localhost access. `sandboxnonetwork=true` can block the HTTP bridge; Mini-A preserves that restriction and advises direct MCP calls instead. The bridge can call registered MCP tools independently of native model tool registration (`usetools`/`usejsontool`).

Tools advertise determinism via MCP metadata (e.g., `annotations.readOnlyHint`, `annotations.idempotentHint`, or explicit cache settings). When detected, Mini-A caches results keyed by tool name and parameters for the configured TTL, reusing outputs on subsequent steps to avoid redundant calls.

##### Dynamic MCP tool selection

Set `usetools=true mcpdynamic=true` when you want Mini-A to narrow the registered MCP tools to only those that look useful for the current goal. When a decide model is configured, it first scores the candidates against the goal. In proxy mode, both `mcpdynamic` and `capabilityselection` consider downstream tools. The executing model receives a shortlist with tool names, connection aliases and small input schemas. It can call a match through `proxy-dispatch` or search for further details.

When decision ranking is unavailable or returns no relevant tools, dynamic selection proceeds in stages:

1. **Keyword heuristics**: advanced matching on tool names, descriptions, and goal keywords using stemming (word root extraction), synonym matching (semantic equivalents), n-gram extraction (multi-word phrases), and fuzzy matching (typo tolerance via Levenshtein distance).
2. **Low-cost model inference**: if `OAF_LC_MODEL` is configured, the cheaper model proposes a shortlist.
3. **Primary model inference**: the main model performs the same selection when the low-cost tier does not return results.
4. **Connection chooser fallback**: when no tools are selected, Mini-A asks the low-cost model (then the primary model if needed) to pick the single most helpful MCP connection and its tools before falling back further.

A valid empty LLM selection means no task-specific tools are needed; failed or invalid selections continue through the remaining stages before falling back to the full catalog. Configured transport and coordination tools (`proxy-dispatch`, `subtask-status`, `execution-task`, `agent-comms`, and `agent-state`) remain available even after an empty selection, so follow-up questions can still discover and call tools. Selection happens per MCP connection, and you will see `mcp` log entries showing which tools were registered. The `tool_selection` metrics track which selection method was used (keyword, llm_lc, llm_main, connection_chooser, or fallback_all). Leave `mcpdynamic` false when you prefer the traditional "register everything" behaviour or when your model lacks tool-calling support.

#### Knowledge and Context

- **`fileallow`** (array, comma-delimited string, or JSON/SLON string, optional): Shared built-in file access allowlist. See [configuration and scope](#built-in-file-access-allowlist).
- **`knowledge`** (string): Additional context or knowledge for the agent (can be text or file path)
- **`maxcontext`** (number): Approximate context budget in tokens; Mini-A auto-summarizes older history when the limit is exceeded. Summarization uses isolated, tool-free requests between execution steps. Provider overflow recovery also replaces main and low-cost provider histories with the compact context while retaining system/developer instructions.
- **`compressgoal`** (boolean, default: false): Compress oversized rendered goal text before execution; when disabled, Mini-A preserves the original goal verbatim
- **`compressgoaltokens`** (number, default: 250): Estimated token threshold above which goal compression is considered when `compressgoal=true`
- **`compressgoalchars`** (number, default: 1000): Character threshold above which goal compression is considered when `compressgoal=true`
- **`maxcontent`** (number): Alias for `maxcontext`
- **`adaptivecontext`** (boolean, default `true`) sizes omitted tool-result, spill-reader and step-history limits for the receiving model. Mini-A reserves output space, estimates the pending request, and shares the remaining allowance across parallel results. With unknown capacity it uses the fixed defaults. Set `adaptivecontext=false` for fixed sizing or `maxcontextdiscovery=false` to skip model-limit lookups. A positive `maxcontext` works with discovery disabled.
- A spilled result includes its size, a preview and a file handle. Read the preview first. Use `result_grep` or `result_slice` directly when more evidence is needed. With proxy-only tools use `proxy-dispatch` with `action="readresult"`. `/context details` and Advanced’s Context screen show the latest sizing estimates and limit sources. Debug traces include individual sizing decisions.
- To compare fixed and adaptive sizing on your model, run `oaf -f tests/adaptiveContextEval.js` from the checkout with `OAF_MODEL` configured. It makes live requests using three synthetic ledgers and reports answer checks, spill reads, tool calls, input tokens and median elapsed time. The comparison pins a 64,000-token window so both variants use the same capacity.
- **`maxcontextdiscovery`** (boolean, default: true): Discover the selected model's context limits for display. Mini-A uses discovery for request budgeting when `maxcontext` is zero or omitted. An explicit positive limit takes precedence for request budgeting.
- **`rules`** (string): JSON/SLON array of additional numbered rules to append to the system prompt (can be text or file path)

#### Visual Guidance
- **`usediagrams`** (boolean, default: false): Ask the model to produce Mermaid diagrams when sketching workflows or structures
- **`usemermaid`** (boolean, default: false): Alias for `usediagrams`
- **`usecharts`** (boolean, default: false): Hint the model to provide Chart.js snippets for data visualization tasks. When combined with `usesvg=true` or `usevectors=true`, supported charts should still be emitted as chart configs instead of being drawn manually as SVG/vector art; SVG remains the fallback for unsupported chart forms or custom illustrations.
- **`usesvg`** (boolean, default: false): Prime the model to emit raw `svg` fenced blocks for infographics, annotated summaries, custom artwork, and other self-contained illustrations. Standard structural diagrams should still prefer Mermaid when supported.
- **`usevectors`** (boolean, default: false): Enable the combined vector bundle (`usesvg=true` + `usediagrams=true`). In practice this should prefer Mermaid for structural diagrams and SVG for infographics or custom visuals.
- **`useascii`** (boolean, default: false): Encourage enhanced UTF-8/ANSI visual output for rich terminal displays. When enabled, Mini-A guides the model to use:
  - **Full UTF-8 characters**: Box-drawing (┌─┐│└┘├┤┬┴┼╔═╗║╚╝╠╣╦╩╬), arrows (→←↑↓⇒⇐⇑⇓➔➜➡), bullets (•●○◦◉◎◘◙), shapes (▪▫▬▭▮▯■□▲△▼▽◆◇), and mathematical symbols (∞≈≠≤≥±×÷√∑∏∫∂∇)
  - **Strategic emoji**: Status indicators (✅❌⚠️🔴🟢🟡), workflow symbols (🔄🔁⏸️▶️⏹️), category icons (📁📂📄🔧⚙️🔑🔒), and semantic markers (💡🎯🚀⭐🏆)
  - **ANSI color codes**: Semantic highlighting for errors (red), success (green), warnings (yellow), info (blue/cyan), with support for bold, underline, backgrounds, and combined styles. Colors are applied outside markdown code blocks for proper terminal rendering
  - **Markdown tables**: Preferred format for tabular data with colored cell content for enhanced readability
  - **Progress indicators**: Block characters (█▓▒░), fractions (▏▎▍▌▋▊▉), spinners (⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏), and percentage displays with color gradients
- **`usemaps`** (boolean, default: false): Prime the model to emit ```leaflet``` blocks that describe interactive maps (center coordinates, zoom, markers, layers). The console transcript preserves the fenced JSON, and the web UI auto-renders the configuration with Leaflet tiles, themed popups, and transparent markers. Each marker accepts `icon`: `default`, `red`, `green`, `blue`, `orange`, `yellow`, `violet`, `grey`, or `black`; omitted or unknown values use blue. Colors are preserved when switching themes.
- **`usemath`** (boolean, default: false): Prime the model to emit LaTeX formulas using inline `$...$` or display `$$...$$` syntax. When enabled in the web server, the UI loads KaTeX + showdown-katex so math expressions render as formatted equations.
- **`usestream`** (boolean, default: false): Enable real-time token streaming where LLM responses are displayed incrementally as they arrive. When enabled:
  - **Console mode**: Tokens are formatted with markdown and displayed immediately with smooth rendering
  - **Web UI mode**: Uses Server-Sent Events (SSE) to push tokens to the browser for real-time display
  - **Intelligent buffering**: Buffers code blocks, tables, and other markdown elements until complete before rendering to prevent visual artifacts
  - **Escape handling**: Properly processes escape sequences and closing quotes in streamed JSON responses
  - **Performance**: Reduces perceived latency by showing progress before the full response completes
  - **Compatibility**: Not compatible with `showthinking=true` mode (falls back to non-streaming)
  - **SSE event types** (web UI): The SSE stream emits `stream` events for regular LLM token output and `planner_stream` events for tokens generated during the planning phase. The browser automatically shows `Planning…` while planner events are active and returns to the normal execution preview afterward. `/result` also reports the authoritative `phase` (`planning`, `execution`, or `finished`), so the transition remains visible when SSE is disabled or reconnecting. The console renders `planner_stream` tokens in a distinct color for the same reason.

#### Libraries and Extensions
- **`libs`** (string): Comma-separated list of additional OpenAF libraries to load
- **`useutils`** (boolean, default: false): Auto-register the Mini File Tool utilities as a dummy MCP server for quick file operations
  - Includes `mathematics` for calculations, statistics, unit conversion, and seeded random generation; see [Mathematics utility](#mathematics-utility)
  - Also exposes `readDocument` (document text via lazy Tika installation) and `inspectImage` (PNG/JPEG vision via `promptImage`); see [Reading documents and images](#reading-documents-and-images)
  - Exposes `init` (configure the working root and permissions), `filesystemQuery` (read/list/search/info via the `operation` field), `filesystemModify` (write/append/delete with `operation` plus required `content` or `confirm` flags), and `markdownFiles` (list, search, or read `*.md` files within the root)
  - When running through `mini-a-con.js`, also exposes `userInput`, an interactive helper backed by OpenAF `ask*` functions (`ask`, `askEncrypt`, `ask1`, `askChoose`, `askChooseMultiple`, `askStruct`) so the model can request clarification directly from the console user
  - `filesystemQuery` read supports byte ranges (`byteStart`, `byteEnd`, `byteLength`), line windows (`lineStart`, `lineEnd`, `maxLines`, `lineSeparator`), and `countLines=true` for total line count
  - `markdownFiles` uses `operation='list'` to enumerate all `.md` files, `operation='read'` to fetch one by relative path, and `operation='search'` to grep across all docs
- **`usestdutils`** (boolean, default: false): When `useutils=true`, expose standard Mini Utils aliases (`read`, `glob`, `grep`, `webfetch`, `question`, `skill`, `todowrite`, and `bash` for shell) instead of legacy Mini Utils names
- **`utilsroot`** (string, default: `.`): Root directory for Mini Utils Tool file operations (only when `useutils=true`)
- **`utilsallow`** (string, optional): Comma-separated allowlist of Mini Utils Tool names to expose when `useutils=true`
- **`utilsdeny`** (string, optional): Comma-separated denylist of Mini Utils Tool names to hide when `useutils=true`; applied after `utilsallow`
- **`mini-a-docs`** (boolean, default: false): When true (and `utilsroot` is not provided), automatically sets `utilsroot` to `getOPackPath("mini-a")` so the LLM can inspect Mini-A documentation files; the `markdownFiles` tool description will include the resolved documentation root path so the LLM can navigate docs directly
- **`miniadocs`** (boolean, default: false): Alias for `mini-a-docs`

#### Reading documents and images

With `useutils=true`, `readDocument` and `inspectImage` are embedded tools in both
normal and `usestdutils=true` catalogs. They honor `utilsroot`, `utilsallow`, and
`utilsdeny`; neither requires `useshell=true` nor `readwrite=true`.

```sh
ojob mini-a.yaml useutils=true utilsroot=/path/to/files goal="Summarize report.docx and budget.xlsx"
ojob mini-a.yaml useutils=true utilsroot=/path/to/files goal="Inspect diagram.png and explain its labels"
```

`readDocument({path, maxChars?, maxBytes?})` extracts text and metadata from DOCX,
XLSX, PDF, PPTX, legacy Office files, and other formats supported by Tika's installed
parsers. On first use it calls `includeOPack("Tika")` and `loadLib("tika.js")`, reusing
or installing the oPack without adding JARs to Mini-A. Installation needs network
access and permission to install oPacks; for offline deployments preinstall Tika.
The current Tika oPack requires OpenAF 20260918+ and Java 17+.

The result contains `path`, `size`, `mediaType`, `text`, `metadata`, and `truncated`.
Defaults are 30,000 extracted characters and 20 MiB input; positive per-call
`maxChars`/`maxBytes` override these. Check `truncated` before treating output as a
complete document. These limits do not bound parser memory or execution time.
OCR and embedded attachment extraction are disabled. Scanned PDFs may yield no
text; spreadsheet extraction does not promise formula evaluation or cell-level
layout, and document images are not inspected.

`inspectImage({path, prompt?, detail?, maxBytes?})` sends a PNG or JPEG through
OpenAF's `promptImage` using a fresh instance of the main model configuration
(`model=` / `OAF_MODEL`). It returns `path`, `mediaType`, `width`, `height`, and
`answer`. The default question describes the image and transcribes visible text;
`detail` defaults to `high` (`low` and `auto` are also accepted). Defaults limit
input to 10 MiB, with a fixed 25-megapixel ceiling checked before decoding.

Vision requires both a compatible model and provider adapter. OpenAF's OpenAI,
Gemini, and Ollama adapters provide `promptImage`; its current Anthropic adapter
does not. Unsupported calls return an error without switching models. PNGs sent
to OpenAI are converted in memory to JPEG with a white background to match that
adapter's MIME handling. Use conventional `.png`/`.jpg`/`.jpeg` filenames because
some adapters determine MIME from the filename. Only the textual answer enters
the main agent history; provider-reported usage contributes to main-model metrics.
For headless Java environments, set `OAF_JARGS=-Djava.awt.headless=true` when launching
OpenAF if needed for image processing.

#### Conversation Management
- **`conversation`** (string): Path to file for loading/saving conversation history
- **`resume`** (boolean, default: false, `mini-a-con`): Resume a previous console conversation. When `conversation` is omitted and `usehistory=true`, the console lists `~/.openaf-mini-a/history/*.json` and lets you choose which thread to continue.
- **`usehistory`** (boolean, default: false, `mini-a-con`): Enable console history discovery from `~/.openaf-mini-a/history/`.
- **`historykeep`** (boolean, default: false, `mini-a-con`): Store console conversation files in `~/.openaf-mini-a/history/` using `conversation-yyyyMMdd-HHmmss.json` style names.
- **`historykeepperiod`** (number, `mini-a-con`): Automatically delete kept conversation files older than the provided number of minutes.
- **`historykeepcount`** (number, `mini-a-con`): Automatically delete kept conversation files beyond the newest N entries.
  - When both `historykeepperiod` and `historykeepcount` are set, either rule can prune a saved conversation file.
- **`state`** (object|string): Initial structured state injected before the first step and persisted across turns. Use a JSON object for a command-line string.

#### Mode Presets
- **`mode`** (string): Shortcut for loading one or more comma-separated preset argument bundles from [`mini-a-modes.yaml`](mini-a-modes.yaml), `~/.openaf-mini-a_modes.yaml`, or `~/.openaf-mini-a/modes.yaml` (custom modes override built-in ones, and the new path overrides the legacy one when both exist). Presets are merged before explicit flags, so command-line overrides always win. Bundled configurations include:
  - `shell` – Enables read-only shell access (`useshell=true`).
  - `shellrw` – Enables shell access with write permissions (`useshell=true readwrite=true`, includes `shell`).
  - `utils` – Enables utilities mode (`useutils=true mini-a-docs=true usetools=true`).
  - `shellutils` – Adds the Mini File Tool helpers as an MCP (`useutils=true mini-a-docs=true usetools=true`, includes `shell`) exposing `init`, `filesystemQuery`, `filesystemModify`, `markdownFiles`, and console-only `userInput` when launched through `mini-a-con`.
  - `internet` – Registers internet-focused MCP presets with docs-aware utils (`usetools=true mini-a-docs=true mcpproxy=true mcp=...`).
  - `news` – News from the internet mode, inheriting `internet` with time, web, and RSS MCP tools (`mcpproxy=true mcp=...`).
  - `poweruser` – Power user mode enabling shell read-write, utils, skills, streaming, MCP proxying, history retention, advisor strategy, delegation, and standard utils.
  - `chatbot` – Switches to conversational mode (`chatbotmode=true usestream=true`).
  - `web` – Optimizes for the browser UI with tools, diagrams, charts, maps, vectors, math, history, attachments, and MCP proxying (`usetools=true usediagrams=true usecharts=true usemaps=true usevectors=true usemath=true usehistory=true useattach=true mcpproxy=true mcp=...`).
  - `webfull` – Full web UI inheriting `web`, adding streaming, extended history retention, complexity estimation, and expanded MCPs (`rss`, `fin`, `oaf`, `oafp`), with planning and ASCII sketches explicitly disabled.
  - Modes may use `include` to inherit another preset (or multiple presets) and then override values locally.

Extend or override these presets by editing the YAML file—Mini-A reloads it on each run.

#### Output Configuration
- **`outfile`** (string): Path to file where final answer will be written
- **`outfileall`** (string): Deep-research-only path where Mini-A writes the full cycle output (verdicts, notes, and learnings). When omitted, full results are printed to console.
- **`outputfile`** (string): When `convertplan=true`, path for the converted plan artifact (format inferred from extension)
- **`__format`** (string): Output format (e.g. "json", "md", ...)

#### Audit Logging
- **`auditch`** (string): JSSLON definition for the OpenAF channel that stores Mini-A interaction events. When supplied, each call to `fnI` is persisted under the `_mini_a_audit_channel` key. Example for a file-backed log: `auditch="(type: 'file', options: (file: 'audit.json'))"`. Channel types and options follow the OpenAF channel conventions documented in `github.com/openaf/docs/openaf.md` and `github.com/openaf/docs/llm-guide.md`; keep the structure compatible with `$ch().create(type, options)`.
- **`toollog`** (string): JSSLON definition for a dedicated tool-log channel. When supplied, every MCP tool usage is captured under `_mini_a_toollog_channel` including tool name, input arguments (`params`) and returned answer payload (`answer`) across both streaming and non-streaming runs.
- **`metricsch`** (string): JSSLON definition for a metrics channel. When supplied, Mini-A starts `ow.metrics.startCollecting(...)` and writes periodic snapshots to the configured channel, defaulting to only the `mini-a` metric namespace.

#### MCP Working Directory
- **`nosetmcpwd`** (boolean, default: false): By default, Mini-A sets `__flags.JSONRPC.cmd.defaultDir` to the mini-a oPack installation location, providing a consistent working directory for MCP commands. Set `nosetmcpwd=true` to prevent this automatic configuration and use the system's default working directory instead.

#### Auto-loading AGENTS.md
- **`noagentsmd`** (boolean, default: false): By default, Mini-A searches the current directory and its parents for the nearest `AGENTS.md` file and, if found, injects its contents as a rule. Set `noagentsmd=true` to disable this automatic discovery and injection.

#### Context Guard for Small Windows
- **`contextguard`** (boolean, default: false): When `maxcontext=0`, enable a conservative small-window safety policy that proactively compresses oversized tool output and bounds proxy `readresult` extraction to avoid overflowing smaller model context windows.
- **`contextguardbudget`** (number, default: 0): A positive value sets an explicit context ceiling when `maxcontext=0`. With `0`, the guard uses 32,000 estimated tokens as a compaction target, not a dispatch ceiling. If protected input still exceeds that target, Mini-A lets the provider decide and automatically attempts recovery on recognized context-overflow errors (up to three times per run). Explicit positive `maxcontext` or `contextguardbudget` limits remain enforced. Automatic mode retains a bounded window of fresh tool observations even when protected input exceeds the compaction target.
- **`toolresultmaxinline`** (optional number) sets an explicit byte limit for inline tool observations and spill-reader pages. Fixed sizing with `contextguard=true` uses 4,096 by default.
- **`readresultmaxmatches`** (number, default: `20` when `contextguard=true`): Maximum distinct matching lines returned by `proxy-dispatch` `readresult` with `op='grep'` when `contextguard` is active.

#### Rate Limiting
- **`rpm`** (number): Rate limit in calls per minute
- **`tpm`** (number): Maximum tokens per minute across prompt and completion
- **`rtm`** (number): Rate limit in calls per minute

## Chatbot Mode

Set `chatbotmode=true` when you want Mini-A to behave like a straightforward conversational assistant instead of a structured agent. In this mode the runtime swaps in the dedicated chatbot system prompt, omits the agent-style tool instructions, and keeps responses aligned with natural dialogue while still allowing MCP tools, shell access, and other options you enable.

CLI example:

```bash
ojob mini-a.yaml goal="brainstorm three lunch ideas" chatbotmode=true
```

Library example:

```javascript
var mini = new MiniA()
mini.start({ goal: "Draft a friendly release note", chatbotmode: true })
```

Switching back to the default agent mode is as simple as omitting the flag (or setting it to `false`).

## Planning Workflow

Enable `useplanning=true` (while keeping `chatbotmode=false`) whenever you want Mini-A to surface a live task plan that evolves with the session. The agent classifies the goal up front—trivial and easy goals automatically disable planning, moderate goals receive a short linear checklist, and complex goals trigger a nested "tree" plan with checkpoints. Provide `planfile=plan.md` (or `.json`) to reuse a pre-generated plan; Mini-A keeps task checkboxes in sync as execution progresses.

Use `planmode=true` when you only need Mini-A to design the plan. The runtime gathers context using the low-cost model (when available), asks the primary model for the final structured plan, writes the result to `planfile` (if supplied), prints it, and exits.

### Plan Styles

Mini-A supports two plan styles controlled by the `planstyle` parameter:

#### Simple Style (Default)

The **simple** style (`planstyle=simple`) generates flat, sequential task lists that models follow more reliably:

```
1. Read existing API code structure
2. Create user routes in src/routes/users.js
3. Add input validation middleware
4. Write unit tests for user endpoints
5. Run tests and verify all pass
```

Each step:
- Is a single, concrete action completable in 1-3 tool calls
- Starts with an action verb (Read, Create, Update, Run, Verify)
- Is self-contained without referencing other steps
- Has a clear completion criteria

The agent receives explicit "you are on step X of Y" directives and must complete each step before advancing. This reduces plan drift and improves cross-model reliability.

**Example usage:**
```bash
ojob mini-a.yaml goal="Build a REST API with user endpoints" useplanning=true useshell=true
```

#### Legacy Style

The **legacy** style (`planstyle=legacy`) preserves the original phase-based hierarchical structure:

```markdown
## Phase 1: Setup
- [ ] Plan approach for: Setup environment
- [ ] Execute: Install dependencies
- [ ] Validate results for: Setup complete

## Phase 2: Implementation
- [ ] Plan approach for: Create API routes
- [ ] Execute: Implement user endpoints
- [ ] Validate results for: Routes working
```

Each phase contains nested plan/execute/validate triplets with checkpoints. Use this style when you need:
- Complex multi-phase projects with clear milestones
- Compatibility with existing phase-based plan files
- Detailed dependency tracking between phases

**Example usage:**
```bash
ojob mini-a.yaml goal="Build a REST API" useplanning=true planstyle=legacy useshell=true
```

### Plan Validation

Use `validateplan=true` to validate a plan without executing it. This feature performs both LLM-based critique and structure validation to ensure your plan is ready for execution.

**Validate an existing plan:**
```bash
ojob mini-a.yaml goal="Your goal" planfile=plan.md validateplan=true useshell=true
```

**Generate and validate a plan in one step:**
```bash
ojob mini-a.yaml goal="Audit repository and prepare upgrade notes" planmode=true validateplan=true useshell=true
```

The validation process checks for:
- **Structure validation**: Verifies the plan has the required structure and checks each step against available capabilities (shell access, MCP tools)
- **LLM critique**: Evaluates the plan for missing work, unclear tasks, quality risks, and provides actionable feedback
- **Overall verdict**: Returns either PASS (ready for execution) or NEEDS_REVISION (requires improvements)

Validation results include:
- Issues found in the plan structure
- Missing work that should be added
- Quality risks that could affect execution
- Specific suggestions for improvement

This is particularly useful for:
- Reviewing plans before committing to execution
- Validating externally created plans
- Iterating on plan quality before starting work
- Ensuring all required tools and permissions are available

### Advanced Planning Features

Mini-A includes sophisticated planning capabilities that adapt to task complexity:

- **Goal-aware strategy selection** – Inspects the goal upfront and disables planning for trivial requests, keeps a short linear task list for moderate work, and creates a nested plan tree for complex missions. The `_shouldEnablePlanning()` method centralizes all planning enablement logic, considering chatbot mode, user preferences, complexity assessment, and explicit plan overrides.
- **Automatic decomposition & checkpoints** – Seeds `state.plan` with structured steps, intermediate checkpoints, and progress percentages so the LLM can track execution without handcrafting the scaffold from scratch.
- **Feasibility validation** – Pre-checks each step against available shell access and registered MCP tools, blocking impossible tasks and surfacing actionable warnings in the log.
- **LLM-based plan critique** – Before executing any plan, Mini-A validates it using the `_critiquePlanWithLLM()` method. The LLM evaluates the plan structure, identifies missing work, quality risks, and unclear phases, returning a verdict of `PASS` or `REVISE`. Failed critiques set `state.plan.meta.needsReplan=true` and increment the `plans_validation_failed` metric. This critique runs for both generated plans and externally loaded plans, ensuring all execution starts with validated task structures.
- **Phase verification tasks** – Mini-A automatically adds verification tasks to each phase via `_ensurePhaseVerificationTasks()`. If a phase lacks an explicit verification step, the system injects one titled "Verify that [Phase Name] outcomes satisfy the phase goals." These tasks are marked with `verification: true` and ensure each phase is properly validated before proceeding.
- **Dynamic replanning** – When obstacles occur during execution, the `_applyDynamicReplanAdjustments()` method dynamically injects mitigation tasks into the plan without requiring full replanning. Blocked nodes receive child tasks that address the specific obstacle, and the system tracks adjustments via `state.plan.meta.dynamicAdjustments` to avoid duplicate mitigations. This allows the agent to adapt to failures while preserving the overall plan structure.
- **External plan management** – When loading plans via `planfile=` or `plancontent=`, Mini-A sets the `_hasExternalPlan` flag to prevent reinitializing planning state. External plans go through the same critique and verification enhancement process as generated plans, and notes/execution history are preserved during format conversions.
- **Progress metrics & logging** – Records overall completion, checkpoint counts, and new counters (`plans_generated`, `plans_validated`, `plans_validation_failed`, `plans_replanned`, etc.) that show up in `getMetrics()`.
- **Planning mode & conversion utilities** – Generate reusable Markdown/JSON/YAML plans via `planmode=true`, sync them with `planfile=...` during execution, resume failed runs (`resumefailed=true`), and convert formats on demand (`convertplan=true`). Use `saveplannotes=true` to persist execution notes within the plan file.

### Automatic Plan Updates

When you provide both `useplanning=true` and `planfile=...`, Mini-A now keeps the plan document in sync with each session:

- After meaningful actions (shell commands, reasoning steps, final answers), the agent appends a block like:

  ```
  ---
  ## Progress Update - 2024-05-01T12:34:56Z

  ### Completed Task
  - **Task:** Executed shell command: ls -1 src
  - **Status:** SUCCESS
  - **Result:** ...

  ### Knowledge for Next Execution
  - src/components now contains the generated scaffolding
  ```

  Entries are stored under `## Execution History`, while new insights land in `## Knowledge Base` for future runs.
- If several steps pass without an update (controlled by `updatefreq` and `updateinterval`), the system inserts reminders into the LLM prompt so progress is recorded before continuing.
- Approaching the `maxsteps` limit automatically triggers a progress snapshot that summarises remaining work for the next execution.
- Set `forceupdates=true` to log updates even when commands fail—useful for documenting obstacles and retry instructions.
- Provide `planlog=/path/to/log` to capture every update in a separate append-only log file for auditing.

Plan files created or updated by Mini-A now include the imported knowledge section, so re-running with the same `planfile` resumes with context, outstanding tasks, and accumulated learnings intact.

### What the plan contains

- **Structured steps**: Each entry includes a human-readable title, status (`pending`, `in_progress`, `done`, `blocked`, etc.), and progress percentage. Complex goals nest subtasks under parent steps.
- **Checkpoints**: Selected steps are stamped as checkpoints so Mini-A can call out major milestones and roll them into the progress bar.
- **Feasibility annotations**: Steps that require shell access or MCP tools are pre-marked; if the required capability is disabled, the status flips to `blocked` with an explanatory note.
- **State integration**: The entire plan lives under `state.plan`, making it available to downstream automation or custom UI extensions. Metadata like `state.plan.meta.needsReplan` and `state.plan.meta.validation` highlight when the model should adjust the plan.

### Runtime behaviour

- **Logging & UI**: Every time the plan changes, Mini-A emits a 🗺️ log entry summarizing the checklist and overall progress. The web UI mirrors this with an expandable plan card.
- **External plan syncing**: When executing an imported plan (`planfile=`), Mini-A updates the source file in place—`- [ ]` becomes `- [x]` in Markdown and `"completed": true` in JSON—so follow-up runs or other agents can continue where the last session stopped. Notes and execution history persist at the bottom of the file.
- **Resume support**: Run again with `resumefailed=true` to focus on the last failed task instead of replaying earlier steps. This is especially useful when the previous run halted mid-phase.
- **Automatic replanning**: When a step fails repeatedly, the runtime marks it as `blocked`, increments planning metrics, and sets `needsReplan=true` so the model knows to rethink the approach.
- **Metrics**: Counters such as `plans_generated`, `plans_validated`, and `plans_replanned` surface via `MiniA.getMetrics()` to help monitor how often plans are created or adjusted.

### Examples

```bash
ojob mini-a.yaml goal="Audit the repo and prepare upgrade notes" useshell=true useplanning=true
```

```javascript
var agent = new MiniA()
agent.start({
    goal       : "Refactor the project scaffold and document the steps",
    useshell   : true,
    useplanning: true
})
```

## Deep Research Mode

Enable `deepresearch=true` to run iterative research cycles where Mini-A refines its research through multiple attempts, each validated against specific quality criteria. This mode is ideal for comprehensive research tasks that benefit from progressive refinement.

## Outer Loop Autonomous Coding (`outerloop=true`)

Use `outerloop=true` to wrap the normal agent run in a durable multi-cycle coding loop. Each cycle runs with fresh context while persisting state in `~/.openaf-mini-a/sessions/<session-id>/` (for example: `instructions.md`, `state.json`, `plan.md`, `last-validation.txt`, `last-error.txt`, `cycle-000N-summary.md`, `changed-files.json`).

Key options:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `outerloop` | boolean | `false` | Enable autonomous coding loop |
| `outerloopinstructions` | string | session `instructions.md` | Durable instructions file |
| `taskfile` / `specfile` | string | - | Aliases for `outerloopinstructions` |
| `outerloopsessionid` | string | auto-generated | Session ID used as the directory name under `~/.openaf-mini-a/sessions/`; pass the same ID to resume an interrupted run |
| `outerloopmaxcycles` | number | `5` | Max loop cycles |
| `outerloopmaxtime` | number | `0` | Max runtime seconds (`0` disables) |
| `outerloopstoponrepeat` | boolean | `false` | Stop on repeated validation failure |
| `outerloopmaxnochange` | number | `2` | Stop when no meaningful change repeats |

Examples:

```bash
mini-a "Implement the feature described in ./TASKS.md" \
  outerloop=true \
  useplanning=true \
  outerloopinstructions=./TASKS.md \
  valgoal="All implementation tasks are complete and the configured validation checks pass" \
  outerloopmaxcycles=8
```

```bash
mini-a "Refactor the parser and keep iterating until validation passes" \
  outerloop=true \
  valgoal="Parser tests pass and no regression is introduced" \
  outerloopmaxcycles=6
```

To resume an interrupted session, pass the same `outerloopsessionid` that was used (or auto-generated) in the previous run. The session directory already contains the persisted `instructions.md`, `state.json`, and previous cycle summaries, so the loop picks up where it left off:

```bash
mini-a "Refactor the parser and keep iterating until validation passes" \
  outerloop=true \
  outerloopsessionid=session-20240601-120000-abc123 \
  valgoal="Parser tests pass and no regression is introduced" \
  outerloopmaxcycles=6
```

The session ID (e.g. `session-20240601-120000-abc123`) is printed at the start of each outer loop run and matches the directory name under `~/.openaf-mini-a/sessions/`.

You can set `OAF_VAL_MODEL` or pass `modelval=...` to route the validation step to a dedicated model; otherwise the main model is used.

## Durable Runs and Structured Traces (`durable=true`)

For work that needs to survive an interrupted process outside the outer loop, enable `durable=true`. Mini-A assigns (or accepts) a stable `runid` and writes redacted state plus JSONL events under `~/.openaf-mini-a/runs/<runid>/`. Existing `resume=true` conversation behaviour is unchanged; use `resumerun=<runid>` for durable-run recovery.

```bash
mini-a goal="Review and update the implementation" durable=true runid=review-20260905
mini-a goal="Review and update the implementation" resumerun=review-20260905
mini-a runstatus=review-20260905
```

State records run status, safe agent/plan snapshots, checkpoints, task-DAG-compatible task records, result metadata, and metrics. The trace records run start/end, planning, validation, replan, orchestration decisions, LLM/tool/shell/wiki activity, and checkpoints with timestamps and run IDs. Durable traces redact secret-like fields, shell commands, tool arguments, and full LLM prompts/responses; they are intended for operational reconstruction, not credential storage.

## Human review

Mini-A starts with `hitl=off`. In the console or TUI, use `/set hitl auto` or `/set hitl off` for subsequent goals. In the web UI, open Settings and search for `hitl`. Simple and Advanced prompts use the same session and input dialog. Review works with `useutils=false` and with supervised execution.

| Mode | When Mini-A asks |
| --- | --- |
| `off` | Existing shell confirmation, input tools and MCP elicitation keep their own rules. |
| `policy` | A matching policy requires approval or a selected non-action checkpoint is reached. |
| `auto` | Review writes and unknown effects. Skip recognized reads and filter clarification requests using requirement signals and the Decision API. |
| `strict` | Review writes and unknown effects even if the checkpoint list omits `action`. Always ask at selected non-action checkpoints. |

`hitlcheckpoints=action` is the default. Add `clarification` to check the goal, `plan` to inspect the initial plan or contract (the goal when no plan exists), and `result` to review the answer before final acceptance. Result review disables answer streaming. Explicit policy approvals and shell guards apply regardless of the list. A rejection stops the run. Requesting an alternative on an interactive action lets the agent try a different operation. Repeating the rejected action stops it. A checkpoint alternative or a durable alternative ends the attempt for revision.

```bash
ojob mini-a.yaml goal="Review the release draft" hitl=auto hitlcheckpoints=clarification,action,result
ojob mini-a.yaml goal="Inspect the project" hitl=policy policy='(tools: (approval: [publish]), filesystem: (write: approval), shell: deny)'
ojob mini-a.yaml goal="Inspect the project" hitl=policy policy='{"tools":{"approval":["publish"]},"filesystem":{"write":"approval"},"shell":"deny"}'
```

After a human approves an MCP tool call, Mini-A sends that request's ID to HTTP MCP servers in an `hitl-approval-id` header on that single `tools/call` request. Calls that did not need review carry no header. Model-supplied proxy `meta` cannot set this header or credential-bearing options (`Authorization`, `Cookie`, API key/token/session headers, `mcp-session-id`, `auth`, `login`, `pass`), with or without HITL. By default the ID is not signed, so a server that requires it must still restrict who can reach its endpoint.

#### Signed approvals

Set `hitlsign=true` to send a short-lived HS256 JWT instead of the plain ID. Mini-A reads the shared secret from the environment variable named by `hitlsignkeyenv` (default `MINI_A_HITL_SIGN_KEY`). The secret must be at least 32 bytes, and it never goes into args, snapshots or logs. Startup fails if the secret is missing or too short. Local child agents sign with the same variable. Remote workers sign only if they were started with their own `hitlsign` settings.

| Claim | Value |
| --- | --- |
| `jti` | Reviewed request ID |
| `iss` | `mini-a` |
| `sub`, `tool` | MCP tool name |
| `args_sha256` | `sha256(stringify(sortMapKeys(arguments, true), __, ""))` over the `tools/call` arguments as sent |
| `run` | Run ID, when the run has one |
| `iat`, `exp` | Issue time and expiry (`hitlsignttl`, default 60 seconds) |

An OpenAF MCP server can check the header with the same secret:

```javascript
ow.loadServer()
// Throws on a bad signature, an unsigned token or an expired token.
var claims = ow.server.jwt.verify(getEnv("MINI_A_HITL_SIGN_KEY"), token).claims
if (claims.iss !== "mini-a" || claims.tool !== "raid_execute_flow" ||
    claims.args_sha256 !== sha256(stringify(sortMapKeys(receivedArguments, true), __, ""))) throw "Approval does not match this call"
```

Hash the arguments exactly as received, before applying defaults or adding server-side fields. To stop a token being used twice within its lifetime, remember each `jti` until its `exp`.

Deny rules take precedence, including across inherited policies. Use inline proxy arguments for reviewed requests. Review neither enables tools nor grants filesystem access. Inspect the target and impact before approving. Previews can be shortened or withheld. Reject an operation if you cannot verify its effects.

### Library and asynchronous review

Use `agent.setHitlFn(review, notify)` to install trusted callbacks. The first receives a request with `id`, `label`, `checkpoint`, `choices` and `expires` (epoch milliseconds). Return `"approve"`, `"reject"`, `"alternative"`, `"cancel"` or, for clarification, `{ decision: "clarify", text: "Use the staging account" }`. Clarification text becomes part of the goal. Keep credentials out of it. The optional notification callback receives only the run ID, request ID, checkpoint and expiry. Without a review callback Mini-A uses its confirmation adapter or terminal.

For unattended work use `durable=true shellbatch=true runid=release-1` with a private `runroot`. A required review returns `{ ok: false, status: "waiting_for_human", ... }` when there is no interactive adapter. The one-shot job exits with code 2 for waiting and 1 for a blocked review. Inspect with `ojob mini-a.yaml runstatus=release-1`. The same OS account can submit a decision from a separate OpenAF process.

```javascript
load("mini-a.js")
var agent = new MiniA()
var options = { runroot: "/private/path/to/runs" }
var pending = agent.getRunStatus("release-1", options).state.hitl.pending
sprint(pending)
if (askChoose("Approve the verified operation?", ["No", "Approve once"]) === 1) {
  agent.submitHitl("release-1", pending.id, "approve", options)
}
```

Rerun the same goal and settings with `resumerun=release-1`. Resume re-enters normal execution from the durable snapshot. It may regenerate a proposal. A changed proposal cannot consume the old approval. Unanswered, expired or rejected requests stop before the execution loop. A prior dispatch recorded for the same operation blocks replay on restart. Reconcile uncertain external outcomes yourself before starting another run. Local file checks cover recognized path fields and patch headers. They cannot establish remote resource versions or arbitrary shell effects. Use service-side preconditions for those resources.

Treat the run directory and all processes running as its owner as trusted. Keep it outside agent-writable roots and away from untrusted shell access. Approval records are versioned and atomically replaced. HITL trace payloads omit operation details. Existing conversation files, debug sinks and run snapshots can contain task content.

### Worker approvals

An authenticated worker started with an explicit `runroot` can also handle paused local runs in that directory. POST `{"runid":"release-1"}` to `/hitl` with the worker bearer token to inspect the pending request. Include its `id` and your `decision` to submit. Resume separately as the original run owner. Keep this option unset if worker token holders should not approve local runs.

Start a worker with `apitoken` and a review mode. Use a protected transport. Remote parents require the authenticated `hitl-v1` capability. The worker combines inherited restrictions with its own. Local children use parent review callbacks. For an active worker task, POST JSON to `/hitl` with the worker bearer token and `{"taskId":"…"}` to retrieve a pending request. POST `{"taskId":"…","id":"…","decision":"approve"}` to answer it. The endpoint also accepts `reject`, `alternative` and `cancel`. It returns 409 for stale or duplicate requests. A worker waits in its task thread without a model call. Its task deadline still applies. Worker requests are in memory and use the worker token as the approval authority. They do not survive a worker restart.

## Capability selection and policy runtime

Set `capabilityselection=true` to build a normalized registry from current MCP tools, skills, plugins, and available workers, then expose only the deterministic, bounded subset relevant to the goal. `capabilitylimit` defaults to `8`; existing `mcpdynamic=true` behavior remains available unchanged.

Use `policy=` (SLON/JSON) or `policyfile=` (JSON) for centralized restrictions. The policy is allow-by-default for compatibility, but a configured deny is enforced before shell execution, MCP/plugin/proxy tool calls, delegation setup, and every mutating Wiki operation. Supported initial rules include `shell: deny`, `delegation: deny`, `mcp: deny`, `wiki: (write: deny)`, `filesystem: (write: deny)`, `deniedTools: ["tool_name"]`, and `network: (allowDomains: ["example.com"])`. An `approval` result uses the existing shell confirmation surface and is fail-closed for non-interactive tool calls. Policy decisions are emitted through the structured trace without including secrets or unrestricted arguments.

```bash
mini-a goal="Find customer records" usetools=true capabilityselection=true capabilitylimit=4
# JSON
mini-a goal="Inspect the repository" policy='{"shell":"deny","delegation":"deny"}'

# SLON
mini-a goal="Inspect the repository" policy='(shell: deny, delegation: deny)'
```

### How It Works

Deep research mode runs a loop of research-validate-learn cycles:

1. **Research**: Mini-A executes your goal using standard agent capabilities
2. **Validate**: The output is evaluated against your validation criteria using LLM-based assessment
3. **Learn**: If validation fails, learnings are extracted and fed into the next cycle
4. **Iterate**: The process repeats until validation passes or max cycles is reached

### Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `deepresearch` | boolean | `false` | Enable deep research mode with iterative validation |
| `maxcycles` | number | `3` | Maximum number of research cycles to attempt |
| `validationgoal` | string | - | Validation criteria for evaluating research quality (string or file path; implies `deepresearch=true`, defaults `maxcycles=3`) |
| `valgoal` | string | - | Alias for `validationgoal` |
| `validationthreshold` | string | `"PASS"` | Required validation verdict (`"PASS"` or score-based like `"score>=0.7"`) |
| `persistlearnings` | boolean | `true` | Whether to carry learnings from previous cycles forward |
| `valtools` | boolean | `false` | Give the validator read-only tool access (`read_file`, `fetch_url`) so it can inspect files or URLs referenced in the `valgoal` |

## Sub-Goal Delegation

Mini-A supports **delegation** — the ability to spawn child Mini-A agents to handle sub-goals. This enables hierarchical problem decomposition, parallel execution, and distributed workloads.

### Delegation Modes

1. **Local Delegation** — Parent spawns child agents in the same process (async threads)
2. **Remote Delegation** — Headless HTTP API worker for distributed execution

### Delegation Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `usedelegation` | boolean | `false` | Enable subtask delegation |
| `workers` | string | (none) | Comma-separated list of worker URLs; delegation runs remotely and prefers workers whose A2A skills match the subtask |
| `usea2a` | boolean | `false` | Use A2A HTTP+JSON/REST transport (`/message:send`, `/tasks`, `/tasks:cancel`) when delegating to remote workers |
| `workerreg` | number | (none) | Port for dynamic worker registration server on the parent |
| `workerregtoken` | string | (none) | Bearer token for registration endpoints |
| `workerevictionttl` | number | `60000` | Heartbeat TTL (ms) before dynamic worker eviction |
| `workerregurl` | string | (none) | Comma-separated parent registration URLs for worker self-registration |
| `workerreginterval` | number | `30000` | Worker heartbeat interval (ms) |
| `workerurl` | string | `http://<host address>:<onport>` | Public base URL a worker advertises when registering and in its agent card; set it when the main instance reaches the worker through a container name, published port, NAT, or Kubernetes Service |
| `maxconcurrent` | number | `4` | Maximum concurrent child agents |
| `delegationmaxdepth` | number | `3` | Maximum delegation nesting depth |
| `delegationtimeout` | number | `300000` | Default foreground wait budget and initial subtask stall timeout (ms); activity extends execution |
| `delegationstalltimeout` | number | `300000` | Idle time before a running delegated subtask is considered stalled (ms) |
| `delegationhardtimeout` | number | - | Optional absolute delegated subtask timeout regardless of activity (ms) |
| `delegationmaxrepairs` | number | `2` | Targeted deliverable repairs for automatic read-only or explicitly idempotent tasks; separate from execution retries. Repairs use the main model unless a model lock is set. |
| `delegationmaxretries` | number | `2` | Maximum execution attempts for confirmed failures, including the initial attempt |

Workers advertising `submission-recovery-v1` allow Mini-A to recover a lost submission response through a same-process receipt, without replaying execution. Recovery stops at worker restarts or receipt expiration (`taskretention`); older workers retain the explicit unknown-outcome behavior. See [submission recovery](docs/DELEGATION.md#submission-recovery) for the wire contract and metrics.

**Worker startup parameters** (used when starting a worker with `workermode=true`):

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `workerskills` | string | (none) | JSON/SLON array of A2A skill objects, or comma-delimited skill IDs (e.g. `"shell,python"`). Comma form auto-expands each ID to a minimal `{ id, name, tags }` skill entry |
| `workertags` | string | (none) | Comma-delimited tags added to the default `run-goal` skill for routing |
| `workerspecialties` | string | (none) | Comma-delimited specialty tags also injected into `run-goal`. Shorthand when you don't need full skill descriptors (e.g. `"finance,python"`) |
| `shellworker` | boolean | `false` | Convenience alias: sets `useshell=true` and automatically emits a `shell` A2A skill so the parent can route shell tasks here via `skills=["shell"]` |

### Enabling Local Delegation

```bash
# Enable delegation with tool registration
mini-a usedelegation=true usetools=true goal="Coordinate multiple research tasks"

# Or in the interactive console
mini-a
/set usedelegation true
/set usetools true
```

When enabled, two MCP tools become available:
- **`delegate-subtask`** — Spawn a child agent for a sub-goal. Parameters: `goal` (required), `maxsteps`, `timeout`, `waitForResult`, `worker` (optional name hint), `skills` (optional required skill IDs, e.g. `["shell"]`, `["time"]`, `["network"]`)
- **`subtask-status`** — Check status/result of a delegated subtask

The tool description is dynamic — when remote workers are registered, it lists available workers and their advertised A2A skills so the LLM can route intelligently. Use `worker` to prefer a worker by name and `skills` to require specific capabilities. Shell tasks should use `skills=["shell"]` rather than a flag — the parent will route to a worker that declared the `shell` skill.

### Console Commands

```bash
# Manually delegate a sub-goal
/delegate Summarize the README.md file

# List all subtasks
/subtasks

# Show subtask details
/subtask a1b2c3d4

# Show subtask result  
/subtask result a1b2c3d4

# Cancel a running subtask
/subtask cancel a1b2c3d4
```

### Remote Delegation (Worker API)

Start a headless worker API for programmatic delegation:

```bash
# Start a general worker
mini-a workermode=true onport=8080 apitoken=your-secret-token workername="research-east" workerdesc="US-East research worker"

# Start a shell-capable worker using the shellworker convenience arg
# (sets useshell=true and emits a 'shell' A2A skill automatically)
mini-a workermode=true onport=8081 apitoken=your-secret-token \
  workername="shell-worker" workerdesc="Shell execution worker" \
  shellworker=true

# Start a network-specialized worker using A2A skills and specialty tags
mini-a workermode=true onport=8082 apitoken=your-secret-token \
  workername="network-east" workerdesc="Network diagnostics worker" \
  workerspecialties="network,latency,tls" \
  workerskills='[{ "id": "network-latency", "name": "Network latency", "description": "Measure TCP and TLS latency for remote hosts", "tags": ["network","latency","tls","port"], "examples": ["Measure latency to yahoo.co.jp:443"] }]'

# Start a time worker — comma-delimited shorthand for workerskills
mini-a workermode=true onport=8083 apitoken=your-secret-token \
  workername="time-worker" workerdesc="Timezone and current time worker" \
  workerspecialties="time,timezone,clock"

# Parent agent using remote workers for delegation
mini-a usedelegation=true workers="http://localhost:8080" apitoken=your-secret-token usetools=true goal="Coordinate parallel subtasks"

# Parent agent using A2A HTTP+JSON/REST transport to remote workers
mini-a usedelegation=true usea2a=true workers="http://localhost:8080" apitoken=your-secret-token usetools=true goal="Coordinate parallel subtasks"

# Submit a task via HTTP
curl -X POST http://localhost:8080/task \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{
    "goal": "Analyze data and produce summary",
    "args": { "maxsteps": 10, "format": "json" },
    "timeout": 300
  }'

# Poll for status
curl -X POST http://localhost:8080/status \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{ "taskId": "..." }'

# Get result
curl -X POST http://localhost:8080/result \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{ "taskId": "..." }'
```

**Worker API Endpoints:**
- `GET /.well-known/agent.json` — **Canonical A2A AgentCard** (protocol 0.4.0+). Primary profile source used by parent agents for worker discovery and skill-based routing
- `GET /info` — Server capabilities and skills (mirrors the AgentCard; retained for compatibility)
- `POST /task` — Submit new task (Mini-A native API)
- `POST /status` — Poll task status (Mini-A native API)
- `POST /result` — Get final result (Mini-A native API)
- `POST /cancel` — Cancel running task (Mini-A native API)
- `POST /message:send` — A2A HTTP+JSON/REST send message endpoint
- `GET /tasks` — A2A HTTP+JSON/REST list tasks (`?id=<taskId>` to fetch one task)
- `POST /tasks:cancel` — A2A HTTP+JSON/REST cancel task (`{ "id": "..." }`)
- `GET /.well-known/agent.json` — Public A2A agent card
- `GET /extendedAgentCard` — Authenticated extended A2A agent card
- `GET /healthz` — Health check
- `GET /metrics` — Task/delegation metrics


A2A HTTP+JSON/REST quick example:

```bash
# Send A2A message
curl -X POST http://localhost:8080/message:send \
  -H "Authorization: Bearer your-secret-token" \
  -H "Content-Type: application/json" \
  -d '{
    "message": {
      "messageId": "msg-1",
      "role": "ROLE_USER",
      "parts": [{ "text": "Summarize deployment risks for this week" }]
    },
    "contextId": "ctx-1"
  }'

# List A2A tasks (or query one with ?id=<taskId>)
curl -H "Authorization: Bearer your-secret-token" \
  http://localhost:8080/tasks
```

Worker specialization metadata stays A2A-compatible. `/.well-known/agent.json` is the canonical agent card, and `/info` mirrors the same `skills` payload so Mini-A can route delegated subtasks without inventing a second schema.

For comprehensive delegation documentation, see **[docs/DELEGATION.md](docs/DELEGATION.md)**.

### Dynamic Worker Registration

Dynamic worker registration lets workers announce themselves at startup and refresh registration with heartbeats, instead of relying only on a static `workers=` list.

For a step-by-step setup (processes, Docker, Compose, Kubernetes), see **[docs/WORKERS-QUICKSTART.md](docs/WORKERS-QUICKSTART.md)**.

```bash
# Parent instance: start registration server
mini-a usedelegation=true usetools=true \
  workerreg=12345 workerregtoken=secret workerevictionttl=90000

# Worker: self-register and heartbeat
mini-a workermode=true onport=8080 apitoken=secret \
  workerregurl="http://main-host:12345" \
  workerregtoken=secret workerreginterval=30000
```

Registration endpoints on the parent `workerreg` port:
- `POST /worker-register`
- `POST /worker-deregister`
- `GET /worker-list`
- `GET /healthz`

Kubernetes HPA flow:
- Scale up: new worker pod starts and registers itself.
- Runtime: worker sends heartbeats at `workerreginterval`.
- Scale down (graceful): worker sends deregistration on shutdown.
- Crash/OOM: parent auto-evicts stale dynamic workers after `workerevictionttl`.

### Basic Usage

```bash
# Research with quality validation
mini-a goal="Research quantum computing applications in drug discovery" \
  deepresearch=true \
  maxcycles=5 \
  validationgoal="Validate: covers at least 3 specific applications with real-world examples and citations"

# With MCP tools for comprehensive research
mini-a goal="Comprehensive analysis of renewable energy trends 2024" \
  deepresearch=true \
  maxcycles=3 \
  validationgoal="Validate: includes statistical data, covers solar/wind/hydro, has trend projections" \
  mcp="(cmd: 'docker run --rm -i mcp/wikipedia-mcp')"

# Alias usage
mini-a goal="Research database indexing strategies" \
  deepresearch=true \
  maxcycles=3 \
  valgoal="Validate: compares B-tree vs LSM, includes benchmarks, recommends scenarios"

# Score-based validation threshold
mini-a goal="Technical comparison of cloud providers" \
  deepresearch=true \
  maxcycles=4 \
  validationgoal="Rate 1-10 on: completeness, accuracy, actionability" \
  validationthreshold="score>=0.7"
```

### Validation Goals

The `validationgoal` parameter (alias: `valgoal`) defines your quality criteria. It can be:

- **Checklist-based**: "Validate: includes X, Y, and Z"
- **Coverage-based**: "Ensure all major topics are covered with citations"
- **Score-based**: "Rate 1-10 on: accuracy, depth, clarity"
- **Specific requirements**: "Must include at least 5 real-world examples with dates"

`validationgoal` (or `valgoal`) accepts either inline text or a file path (single-line path); when a file path is provided, Mini-A loads the file contents.

**Important constraint:** The validator only sees the agent's output text. If your `valgoal` asks to "verify against the input file" or "check that all items from X are addressed", the validator cannot fulfil that check without reading the file. Use `valtools=true` to give the validator read-only access to local files and URLs via `read_file` and `fetch_url` tools.

Examples:
```bash
# Checklist validation
validationgoal="Validate: covers benefits, limitations, cost analysis, and security considerations"

# Coverage validation
validationgoal="Ensure comprehensive coverage of all major JavaScript frameworks with pros/cons"

# Quality validation
validationgoal="Rate on scale 1-10: technical accuracy, practical examples, citation quality"
```

### Validation Thresholds

Control when a research cycle is considered successful:

- **`"PASS"`** (default): Simple pass/fail based on LLM verdict
- **`"score>=0.7"`**: Requires validation score of 0.7 or higher (0–1 scale; scores returned on a 0–10 scale are automatically normalised)
- **`">=7"`**: Requires score of 7 or higher (normalised to 0.7 on the 0–1 scale)

### Cycle Behavior

Each cycle:
1. Receives accumulated learnings from previous attempts
2. Executes the full research goal with enhanced context
3. Gets validated against the validation criteria
4. Extracts specific issues, feedback, and suggestions for improvement

If validation **passes**:
- Research stops immediately (even if under `maxcycles`)
- Final output includes cycle metadata showing early success

If validation **fails**:
- Learnings are extracted and accumulated
- Next cycle receives enhanced knowledge with previous feedback
- Process continues until validation passes or `maxcycles` is reached

### Output Format

Deep research results include:

```markdown
# Deep Research Results

**Cycles Completed:** 3/5
**Final Verdict:** PASS

## Research Output
[Your final research content]

## Cycle History
### Cycle 1
- **Verdict:** REVISE
- **Score:** 0.6
- **Feedback:** Missing specific citations and real-world examples

### Cycle 2
- **Verdict:** REVISE
- **Score:** 0.75
- **Feedback:** Good improvement but needs more depth on cost analysis

### Cycle 3
- **Verdict:** PASS
- **Score:** 0.9
- **Feedback:** Comprehensive coverage with strong citations

## Key Learnings
- Issue: Needed more specific citations from peer-reviewed sources
- Suggestion: Include quantitative data with dates
- Feedback: Add real-world case studies with outcomes
```

### Metrics

Deep research mode tracks several metrics accessible via `getMetrics().deep_research`:

| Counter | Description |
|---------|-------------|
| `sessions` | Total deep research sessions started |
| `cycles` | Total research-and-validate cycles run across all sessions |
| `validations_passed` | Cycles whose LLM validation returned a passing verdict |
| `validations_failed` | Cycles whose LLM validation returned a failing verdict |
| `early_success` | Sessions that passed validation before exhausting the cycle limit |
| `max_cycles_reached` | Sessions that hit the cycle limit without a passing verdict |

See the [Metric breakdown](#metric-breakdown) table for the full counter reference.

### Best Practices

1. **Clear validation criteria**: Make your `validationgoal` specific and measurable
2. **Reasonable cycle limits**: Start with 3-5 cycles; more isn't always better
3. **Combine with planning**: Use `useplanning=true` to track progress within each cycle
4. **Use MCP tools**: Enable relevant research tools for comprehensive data gathering
5. **Score thresholds**: Use score-based thresholds when you need graduated quality levels

### Advanced Examples

**Academic Research:**
```bash
mini-a goal="Survey recent advances in transformer architectures for NLP" \
  deepresearch=true \
  maxcycles=4 \
  validationgoal="Rate 1-10: coverage of papers (2023-2024), technical depth, citation quality" \
  validationthreshold="score>=0.8" \
  mcp="(cmd: 'docker run --rm -i mcp/arxiv-mcp')"
```

**Market Analysis:**
```bash
mini-a goal="Competitive analysis of project management SaaS tools" \
  deepresearch=true \
  maxcycles=3 \
  validationgoal="Validate: covers top 5 tools, includes pricing, features comparison, customer reviews" \
  useplanning=true
```

**Technical Documentation:**
```bash
mini-a goal="Document migration strategy from Python 2 to Python 3" \
  deepresearch=true \
  maxcycles=5 \
  validationgoal="Ensure: step-by-step process, common pitfalls, testing strategy, rollback plan" \
  validationthreshold="PASS" \
  useshell=true
```

## Advanced Features

Mini-A includes several advanced capabilities to optimize performance and resource usage when working with MCP tools and large-scale operations.

### Real-Time Token Streaming

Enable `usestream=true` to display LLM responses as they are generated, providing immediate feedback and reducing perceived latency.

In the interactive console, concurrent main-agent and delegated-agent streams are kept separate. Press **Tab** to view the next stream or **Shift-Tab** to view the previous stream; **Esc** still stops the run. ANSI terminals use a separate screen for stream viewing: switching restores the selected stream’s own viewport without appending other streams to it. Each view retains up to 131,072 characters and follows its latest output; warnings remain visible. Completion, cancellation, or errors restore the normal terminal screen and cursor. The final answer is displayed there regardless of the selected stream. Non-ANSI terminals retain the labeled, append-only stream view.

**How it works:**
- Tokens are streamed from the LLM as they arrive
- Markdown elements are buffered intelligently to prevent visual artifacts
- Code blocks and tables are displayed only when complete
- Escape sequences in JSON responses are properly handled

**Console mode:**
```bash
mini-a goal="explain quantum computing" usestream=true
```

Tokens appear incrementally with markdown formatting applied in real-time.

**Web UI mode:**
```bash
./mini-a-web.sh onport=8888 usestream=true
```

The browser receives tokens via Server-Sent Events (SSE) and renders them progressively with debounced updates (80ms) for smooth display.

In web mode (`onport=...`), each answer's activity stays expanded while work is in progress and collapses when the final answer finishes, with or without streaming. Successful SSE completion collapses it immediately, without waiting for the next results poll. **Activity** groups the same thought, execution, skill, summarization, stop, and rate messages previously displayed; it does not enable additional log messages. Execution visibility still follows `showexecs`, and plans/subagents retain their existing live panels. A warning/error indicator can appear on the summary without exposing additional logs. Your expansion choice survives UI refreshes, while reopening a saved conversation starts completed sections collapsed.

**Benefits:**
- Immediate visual feedback shows the agent is working
- Faster perceived response time for long answers
- Better user experience during complex reasoning
- Reduced waiting time before seeing results

**Limitations:**
- Not compatible with `showthinking=true` mode
- Falls back to non-streaming for raw prompt methods
- Requires model support for streaming APIs

**Technical details:**
- Uses `promptStreamWithStats` and `promptStreamJSONWithStats` methods
- Implements markdown-aware buffering for code blocks (``` delimiters) and tables (lines starting with |)
- Detects and properly handles escape sequences (\n, \t, \r, \b, \f, \/, \", \\) in streamed JSON, plus optional `\uXXXX` unicode decoding when `useascii=true`
- Adds initial newline before first output for clean formatting
- Flushes remaining buffers when streaming completes

### Parallel Tool Execution

When the model responds with multiple independent tool calls in the same step, Mini-A executes them concurrently, reducing overall latency for long-running MCP operations. This is particularly beneficial when:

- Fetching data from multiple external APIs simultaneously
- Running independent file operations in parallel
- Querying multiple databases or services at once

**How it works:**
- The agent analyzes tool calls within a single response
- Independent operations are identified and executed in parallel
- Results are collected and presented to the model together
- Sequential operations continue to run in order when dependencies exist

### Dynamic Tool Selection

Pair `usetools=true` with `mcpdynamic=true` to let Mini-A narrow the registered tool set via intelligent filtering. This feature is especially useful when working with large MCP catalogs where registering all tools would overwhelm the context window.

**Selection strategy (multi-stage):**
1. **Keyword heuristics** – Advanced matching on tool names, descriptions, and goal keywords using:
   - **Stemming** – Reduces words to root forms (search/searching/searched → search)
   - **Synonym matching** – Recognizes semantic equivalents (find=search, file=document, etc.)
   - **N-gram extraction** – Captures multi-word phrases like "file system" or "database query"
   - **Fuzzy matching** – Tolerates typos using Levenshtein distance (≤2 character changes)
2. **Low-cost LLM inference** – If `OAF_LC_MODEL` is configured, the cheaper model proposes a shortlist
3. **Primary model inference** – The main model performs selection when the low-cost tier doesn't return results
4. **Connection chooser fallback** – When no tools match, asks LLM to choose the most relevant MCP connection
5. **Fallback to full catalog** – If all stages return empty, Mini-A registers everything to ensure no tools are hidden

**Benefits:**
- Reduced context window usage through intelligent filtering
- Faster tool registration with multi-stage selection
- Lower token costs for large tool catalogs
- Semantic understanding beyond exact keyword matches
- Graceful degradation when filtering fails
- Detailed metrics tracking selection method effectiveness

### Tool Caching & Optimization

Mini-A caches results only when tools explicitly declare boolean `cacheable: true` or `deterministic: true` in annotations or metadata. False declarations override positive ones, and explicitly writable tools are never cached. Read-only or idempotent hints alone do not promise freshness; time, random and live-data tools remain fresh.

Use `toolcachettl=<ms>` for the default lifetime and existing per-tool TTL and `cacheKeyFields` metadata for overrides. Keys include opaque root-session and client/catalog generations plus tool identity and selected arguments. Delegated children sharing clients share invalidation. Potentially mutating tools and shell execution invalidate the session family before and after execution; reads bypass caching during mutations and cannot insert results across an invalidation.

Transient failures retry only for explicit read-only/idempotent operations or initialization before dispatch. An unsafe call that loses its response returns `outcome: "unknown"` and `retryable: false`: inspect remote state before deciding to repeat it. The embedded proxy applies these rules to the resolved downstream tool; its outer call is uncached and single-attempt. See [MCP dispatch safety](docs/MCPPROXY-FEATURE.md#caching-and-dispatch-safety).

**Smart context caching:**
- System prompts are cached across sessions
- Tool schema summaries are reused
- Consistent instructions even as tool rosters grow
- Minimizes repeated token overhead

### Preparing new sessions

Console sessions and both web views prepare resources in the background while you compose a prompt. `sessionprewarm=true` is the default. Each prepared wiki reader and MCP transport belongs to the agent that will use it; conversations, working memory, hooks, skill consultation, and model requests begin with the submitted goal.

Read-only primary wikis, mounts, and dedicated skill wikis are prepared together. Submission checks configuration, file-access boundaries, local graph/publication stamps, and remote artifacts before adoption. Changed resources follow ordinary initialization. Writable wiki setup stays at submission because it can create wiki files.

Configured external stdio and HTTP MCP transports can negotiate their connection early. Tool catalogs are always fetched at submission. Local `type=ojob` and dummy tools, plugin-discovered connections, and interactive OAuth flows retain foreground initialization. Existing proxy reuse and fresh local oJob clients remain in effect. Up to two independent external transports prepare concurrently, while submission still requires all configured catalogs. A failed preparation attempt is reported once without an immediate duplicate handshake; a later goal or reconnect can retry. Unused resources close on session cleanup. The web server retains at most 16 prepared sessions, with normal idle-session expiry.

To disable background resource preparation:

```bash
opack exec mini-a sessionprewarm=false
./mini-a-web.sh onport=8888 sessionprewarm=false
```

For embedded agents, call `agent.prepareSession(options)` before the user submits a goal, then `agent.start(runOptions)` on the same agent. Call `agent._stopAgentResources()` when disposing of it. `agent.getStartupTimings()` and `agent.getMetrics().startup` report time from submission to the first instrumented provider invocation and separately to the first main-model invocation. These timings measure local dispatch, not server receipt or time to first token. A `startup` trace event is emitted at the first invocation when tracing is enabled.

`mcplazy=true` is retained for compatibility. The direct MCP path still initializes connections and lists tools before model dispatch; use session preparation to move eligible connection work ahead of submission.

## JSON and SLON parameter examples

Choose one format per argument. Paste the quoted argument after the command that
accepts it. JSON uses braces for objects and commas between array entries. SLON
uses parentheses for maps and `|` between array entries.

### Model definitions

The same definitions work for the corresponding environment variables. Replace
`REPLACE_ME` with the credential for the chosen provider.

```sh
# JSON
model='{"type":"openai","model":"gpt-4.1","key":"REPLACE_ME"}'
modellc='{"type":"openai","model":"gpt-4.1-mini","key":"REPLACE_ME"}'
modeldec='{"type":"openai","model":"gpt-5-mini","key":"REPLACE_ME"}'
modelval='{"type":"openai","model":"gpt-4.1-mini","key":"REPLACE_ME"}'
modelvisual='{"type":"openai","model":"gpt-4.1","key":"REPLACE_ME"}'
memoryreflectmodel='{"type":"openai","model":"gpt-4.1-mini","key":"REPLACE_ME"}'

# SLON
model='(type: openai, model: gpt-4.1, key: REPLACE_ME)'
modellc='(type: openai, model: gpt-4.1-mini, key: REPLACE_ME)'
modeldec='(type: openai, model: gpt-5-mini, key: REPLACE_ME)'
modelval='(type: openai, model: gpt-4.1-mini, key: REPLACE_ME)'
modelvisual='(type: openai, model: gpt-4.1, key: REPLACE_ME)'
memoryreflectmodel='(type: openai, model: gpt-4.1-mini, key: REPLACE_ME)'
```

### Channel definitions

These file channel examples use separate paths for each purpose.

```sh
# JSON
debugch='{"type":"file","options":{"file":"/tmp/mini-a-debugch.json"}}'
debuglcch='{"type":"file","options":{"file":"/tmp/mini-a-debuglcch.json"}}'
debugdecch='{"type":"file","options":{"file":"/tmp/mini-a-debugdecch.json"}}'
debugvalch='{"type":"file","options":{"file":"/tmp/mini-a-debugvalch.json"}}'
debugvisualch='{"type":"file","options":{"file":"/tmp/mini-a-debugvisualch.json"}}'
memorych='{"type":"file","options":{"file":"/tmp/mini-a-memorych.json"}}'
memorysessionch='{"type":"file","options":{"file":"/tmp/mini-a-memorysessionch.json"}}'
auditch='{"type":"file","options":{"file":"/tmp/mini-a-auditch.json"}}'
toollog='{"type":"file","options":{"file":"/tmp/mini-a-toollog.json"}}'
metricsch='{"type":"file","options":{"file":"/tmp/mini-a-metricsch.json"}}'

# SLON
debugch='(type: file, options: (file: "/tmp/mini-a-debugch.json"))'
debuglcch='(type: file, options: (file: "/tmp/mini-a-debuglcch.json"))'
debugdecch='(type: file, options: (file: "/tmp/mini-a-debugdecch.json"))'
debugvalch='(type: file, options: (file: "/tmp/mini-a-debugvalch.json"))'
debugvisualch='(type: file, options: (file: "/tmp/mini-a-debugvisualch.json"))'
memorych='(type: file, options: (file: "/tmp/mini-a-memorych.json"))'
memorysessionch='(type: file, options: (file: "/tmp/mini-a-memorysessionch.json"))'
auditch='(type: file, options: (file: "/tmp/mini-a-auditch.json"))'
toollog='(type: file, options: (file: "/tmp/mini-a-toollog.json"))'
metricsch='(type: file, options: (file: "/tmp/mini-a-metricsch.json"))'
```

### Wiki and ingestion

```sh
# JSON
wikimounts='[{"name":"reference","backend":"fs","root":"/shared/reference.okt"},{"name":"team","backend":"fs","root":"/shared/team-wiki"}]'
skillwikimounts='[{"name":"reference","backend":"fs","root":"/shared/skills"}]'
wikilexical='{"language":"portuguese","synonyms":[["carro","automovel"]]}'
wikiretrievalconfig='{"readPolicy":"strict"}'
ingestexcluderegex='["(^|/)drafts/","[.]bak$"]'
ingestsourcelinks='{"browser":"https://docs.example.com/files","raw":true}'

# SLON
wikimounts='[(name: reference, backend: fs, root: "/shared/reference.okt") | (name: team, backend: fs, root: "/shared/team-wiki")]'
skillwikimounts='[(name: reference, backend: fs, root: "/shared/skills")]'
wikilexical='(language: portuguese, synonyms: [["carro" | "automovel"]])'
wikiretrievalconfig='(readPolicy: strict)'
ingestexcluderegex='["(^|/)drafts/" | "[.]bak$"]'
ingestsourcelinks='(browser: "https://docs.example.com/files", raw: true)'
```

See also the paired examples for [Wiki Studio roots](docs/WIKI-STUDIO.md#start-without-a-model),
[Wiki Studio source directories](docs/WIKI-STUDIO.md#import-an-allowlisted-server-directory)
and [absorption specifications](docs/ABSORB.md#absorb-knowledge-from-local-wikis).

### Agent, MCP and worker settings

```sh
# JSON
fileallow='["/srv/project","/srv/team docs"]'
rules='["Use local sources","Cite each source"]'
policy='{"shell":"deny","delegation":"deny"}'
browsercontext='{"viewportWidth":1280,"panelWidth":720}'
mcp='[{"cmd":"ojob mcps/mcp-time.yaml","timeout":5000},{"cmd":"ojob mcps/mcp-math.yaml","timeout":5000}]'
agentcomms='{"profiles":["parent-relay"],"grants":{"send":["parent"],"receive":["parent"]}}'
workerskills='[{"id":"summarize","name":"Summarize text","tags":["text","summary"]}]'

# SLON
fileallow='["/srv/project" | "/srv/team docs"]'
rules='["Use local sources" | "Cite each source"]'
policy='(shell: deny, delegation: deny)'
browsercontext='(viewportWidth: 1280, panelWidth: 720)'
mcp='[(cmd: "ojob mcps/mcp-time.yaml", timeout: 5000) | (cmd: "ojob mcps/mcp-math.yaml", timeout: 5000)]'
agentcomms='(profiles: ["parent-relay"], grants: (send: ["parent"], receive: ["parent"]))'
workerskills='[(id: summarize, name: "Summarize text", tags: ["text" | "summary"])]'
```

See also the [iframe settings](docs/WEB-EMBED.md#configuration) and
[signed handoff origins](docs/WEB-HANDOFF.md#enable).

## MCP Integration Deep Dive

Mini-A provides comprehensive support for Model Context Protocol (MCP) servers, enabling integration with databases, APIs, file systems, and custom tools.

### Understanding MCP Server Types

Mini-A supports two MCP server communication modes:

#### STDIO MCP Servers

**How they work:**
- Process spawned locally with command specified in `mcp.cmd`
- Communication via standard input/output streams
- Server lifecycle managed by Mini-A
- Automatic cleanup on session end

**When to use:**
- Local tool integrations
- Database connections
- File system operations
- Quick prototyping

**Example:**
```bash
mini-a goal="query database" \
  mcp="(cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data user=sa pass=sa')"
```

#### HTTP(S) MCP Servers

**How they work:**
- MCP server runs as independent HTTP service
- Mini-A connects via `mcp.url`
- Server lifecycle independent of Mini-A
- Can be shared across multiple agents

**When to use:**
- Shared services across teams
- Remote integrations
- Production deployments
- Load balancing scenarios

**Example:**
```bash
# Start MCP server separately
ojob mcps/mcp-ssh.yaml onport=8888 ssh=ssh://user@host

# Connect Mini-A to HTTP MCP
mini-a goal="check remote server" \
  mcp="(type: remote, url: 'http://localhost:8888/mcp')"
```

### MCP Tasks, Elicitation, and Skills

Mini-A automatically discovers the protocol revision and features for external MCP connections. Set `protocolVersion` in a connection descriptor to pin a revision. Tasks and Skills require an OpenAF runtime whose `$mcp` exposes `getTask` and `listSkills`. Elicitation requires `onElicitationRequest`. URL prompts require protocol revision `2025-11-25` or later.

- **Tasks** display progress in the current goal. Use the session's Stop action to request cancellation. When Mini-A receives a task handle, it saves recovery state and prints a run ID. Use `resumerun=<id>` with the same MCP configuration and run root to recover the original operation. Restarting checks the saved task with the original server. Local stdio tasks can also use their checkpointed result after the server expires the handle.
- **Elicitation** prompts in interactive console, TUI, and web sessions. Review form values before submitting. URL requests show the destination before you can continue to the external site. Unattended workers omit elicitation support.
- **Skills** use `useskills=true`. Use the existing `skills` tool (or its `skill` alias) to list server-qualified names and read approved instructions or references. Use `$mcp:<server-id>:<skill-id>` in a goal to select a listed skill. For an unlisted skill, use `$mcp:<server-id>:<resource-uri>`. The IDs are those printed in the skill list. Approval applies to the displayed manifest and source. Web approvals belong to the current session. Local approvals are stored for the operating-system user.

To try all three together, run the standalone report-preview example with the current OpenAF and an oJob-common that supports `modern`, `workflows`, and `skills`. The pilot was verified with OpenAF source at `588e9fa8` and oJob-common at `eda15ca`.

```sh
mini-a 'mcp=[(id: report, type: stdio, cmd: "ojob examples/mcp-report-preview.yaml")]' useskills=true
```

Enter `$report-preview Generate a preview` as the goal. Approve the skill, choose a report format, then submit the form. The example uses a private `report-preview.mv` state file alongside the YAML. Use a separate copy of the example for each concurrently running endpoint.


### OAuth2 authentication for remote MCP servers

Mini-A passes the `auth` map in `mcp=` to OpenAF's `$mcp` client. Generic OAuth2 is supported directly; it is not limited to WorkIQ. These options require an OpenAF runtime containing the corresponding `$mcp` OAuth2 implementation (including callback and token-store support for the example below).

For an interactive authorization-code login, register a client with your provider and use its exact registered loopback redirect URI:

```bash
mini-a goal="List the available remote tools" \
  mcp="(type: remote, url: 'https://mcp.example.com/mcp', auth: (type: oauth2, grantType: authorization_code, clientId: 'YOUR_CLIENT_ID', authURL: 'https://identity.example.com/authorize', tokenURL: 'https://identity.example.com/token', redirectURI: 'http://127.0.0.1:12798/', scope: 'mcp:read offline_access', callback: true, interactive: true, tokenStore: (type: sec, profile: example-mcp)))"
```

Replace the endpoints, client ID, redirect URI and scopes with your provider's values. `callback: true` enables the local callback listener with state and PKCE validation; login opens a browser by default. Run this on the machine receiving the loopback callback. Add `clientSecret` only if your registered client requires it. `offline_access` is provider-specific and should only be requested where supported.

`tokenStore` opts into protected SBucket persistence (default repository `mcp-oauth2`); `profile` separates stored credentials. Optional store settings include `repo`, `bucket`, `key`, `file`, `lockSecret` and `mainSecret`. Without a token store, tokens are held in the client for its lifetime. OpenAF automatically retrieves tokens and refreshes them when needed; refresh tokens depend on the provider's grant and consent settings. For subsequent unattended runs, retain the same configuration and store but set `interactive: false`: valid stored credentials can be used/refreshed, while a required new login fails instead of opening a browser or prompting. `loginTimeoutMs` defaults to 300000; `disableOpenBrowser: true` suppresses automatic browser opening.

For service-to-service client credentials:

```bash
mini-a goal="List the available remote tools" \
  mcp="(type: remote, url: 'https://mcp.example.com/mcp', auth: (type: oauth2, grantType: client_credentials, clientId: 'YOUR_CLIENT_ID', clientSecret: 'YOUR_CLIENT_SECRET', tokenURL: 'https://identity.example.com/token', scope: 'mcp:read'))"
```

`client_credentials` is the default grant when `grantType` is omitted. The examples use placeholders; avoid putting real secrets into shell history or committed configuration.

For servers publishing OAuth Protected Resource Metadata and Authorization Server Metadata, OpenAF can discover omitted `authURL`/`tokenURL` values. A `clientId` is still required. Discovered endpoints require HTTPS except loopback addresses or explicit `allowHTTP: true`. Optional `audience`, `resource` and `extraParams` customize provider requests; `sendResource: false` omits the OAuth resource parameter for providers that do not accept it.

You can inspect the connection with `mini-a mcptest=true mcp="..."` using the same configuration. The tester shows the negotiated features, follows tasks, answers elicitation, and lists and verifies skills; `mcptestreport=true` prints that as a non-interactive report. Agent Plugin `mcp.json` import currently converts bearer headers only; configure OAuth2 through `mcp=` directly. For Microsoft WorkIQ's dedicated login/status/logout workflow, see [WorkIQ setup](docs/WORKIQ.md).

### MCP browser tester

Run `mini-a mcptest=true onport=8888` or `opack exec mini-a mcptest=true onport=8888`. From a checkout, use `opack exec . mcptest=true onport=8888`. A browser opens on the loopback listener. Use `openbrowser=false` to open it yourself and enter the printed access token. To supply the token at launch, set `MCPTEST_TOKEN` to a secret of at least 32 characters.

The inspector captures responses up to 6 MiB, measured as UTF-8 JSON. Add `mcptestmaxresultmib=32` at launch to capture responses up to 32 MiB, or `mcptestmaxresultmib=0` to disable the capture limit for testing. Restart the tester and rerun the request to capture a previously omitted response.

For tool responses of 1 MiB or more, the tester streams the captured JSON from a temporary file to the browser. The browser parses the complete response, so **Tree** can display large JSON even when it arrives as tool text. In **Raw**, click **Show more** once to reveal the rest of the source. **Download result** includes the whole response body in the selected format even before expansion. The temporary file is released after the next operation or when the session closes, once active downloads finish. Format conversion, token analysis and virtual sessions have their own limits.

The request sidebar starts on the left on desktop and above the workspace on narrow screens. Drag the divider or focus it and use the arrow keys to resize. Use the pane-position button in the header to move the sidebar to any edge. The browser remembers the side and size for the tester.

1. Choose a connection from the launch configuration or enabled plugins, or enter an HTTP MCP URL. Browser-entered connections support bearer and OAuth authentication. Local commands and embedded jobs come from the operator's launch configuration.
2. Select a tool under **Requests** to open its tab. Use the sidebar filter to find tools and previous calls. Fill in the required arguments in the workspace. Expand **Optional arguments** to include additional fields, including `false`, zero or an empty string. Use the visual editor for maps and arrays, or **Paste arguments** for JSON, YAML, TOON, SLON and plain text. Pasting plain text updates the selected string argument. Choose **Save** beside Send to keep a named copy in **Saved requests** for the current connection. A dot marks edits until you save them. Download the request as JSON to keep it across connections. **Import request** in the sidebar opens an independent draft from that file.
3. Choose **Send** in the request header. The arguments fold and the response appears in the same tab. **Sent arguments** shows exactly what went to the server. Return to **Request arguments** to edit the draft. Switch between **Body**, **Flow** and **Tokens** to inspect the response. The tester recognizes structured values and complete JSON, YAML, TOON and SLON documents, including explicitly labelled code fences. The tree and all alternative formats use the same parsed value. **Raw** shows the original text with its whitespace, or the JSON representation of an already structured value. Unrecognized or ambiguous text opens directly in Raw. **Full MCP response** includes metadata and all content blocks. The source views and **Converter** display syntax-highlighted code with the chat view’s copy and download controls. From a tree, **Copy result** includes collapsed values. **Copy full MCP response** includes the server envelope. SLON uses the same encoding as the visual data editor. Format changes and simulations reuse the captured result.
4. Open **Server** for the negotiated protocol and capabilities, prompts, resources, tasks and verified skill files. Skill documents, prompts and Markdown resources can include Mermaid diagrams. Raw tool text retains its original formatting. Standalone sequence diagrams and sequence diagrams in unlabelled code fences also render as previews. **Flow** on a result shows its recorded operations, including task polling and requests for user input, with timestamps. The local Mermaid oPack supplies diagram previews and SVG/PNG downloads. The event table and diagram source are also available.
5. Under **History**, **Call flow** covers the connection and **Stats** charts show tool annotations, tested coverage, outcomes, and mean time to first reply and successful completion per tool. Missing read/write annotations have their own category. Each task contributes one tested tool call. User-input waiting time appears alongside the elapsed timings.
6. **Tokens** shows the captured result’s estimated cost, including invocation and tool-message framing. Original text is counted before parsing, including whitespace. Structured MCP values use compact JSON for this estimate. Alternative encodings are shown as hypothetical costs; switching the result display does not affect a session’s counts. The **History** branch stores the latest ten calls, including their arguments and captured responses, in this browser for the tester's address and access token. Reopen or reload the tester and unlock with the same token to see them. To reuse history across tester restarts, launch with the same `MCPTEST_TOKEN` and address. Select a call to open its captured request and response in a preview tab. Selecting another history entry reuses that tab. **Edit as new** opens a separate draft on the original connection. Send it to record another call. Open drafts keep their fields and latest responses while you switch tabs. Choose **Delete entry** on a captured call to remove it, or **History → Manage history → Clear history** to remove all entries. Under **Manage history**, choose individual calls or **Select all**, then **Group**, to include them in a virtual session. Preview the proposed session’s call order, next-request tokens and cumulative tokens before saving. Cancel returns to the selection. Saved groups appear under **Virtual sessions**. Reorder them, group parallel calls into one model round, change one result format, or enter a prompt, context window and output reserve. Each round shows the input to the next model request and the cumulative input across requests. Simulating a session makes zero model or tool calls. Download its JSON to reopen it later. The export contains the selected arguments and results.

The tree keeps words in property names and record headers intact. For upstream OpenAF, the proposed option is `nJSMap.mount(target, value, { keepPropertyWords: true })`. It would apply a class to the mounted tree and use normal word wrapping only on key cells and column headers. Natural spaces remain wrap opportunities and long identifiers scroll inside the viewer. The tester enables this styling with current OpenAF releases.

Counting defaults to Mini-A’s local approximation of four characters per token. If JTokkit is on the OpenAF classpath, **Counting method** also offers its available encodings, including `cl100k_base` and `o200k_base`. Serialized text can then be tokenized locally. Message framing remains approximate and native image/audio usage depends on the model. The context view in Mini-A keeps request-level provider usage separate from per-role estimates.

For a container, set `studiohost=0.0.0.0`, publish the tester port to host loopback (for example `-p 127.0.0.1:8888:8888`) and set `studioorigin=http://127.0.0.1:8888` to the exact browser origin. Interactive OAuth uses a separate OpenAF loopback callback. Specify a registered URL such as `http://127.0.0.1:12798/callback` and forward that host port into the **container’s loopback interface**. For an SSH endpoint inside the same container network namespace, use `ssh -N -L 127.0.0.1:12798:127.0.0.1:12798 user@container-ssh`. The provider login link appears in the tester. OpenAF validates state and PKCE and exchanges the code on the server.

The regular chat and Advanced listeners serve shared presentation assets. The MCP tester and Wiki Studio each run their own authenticated services. The reusable `public/call-views.js` accepts session-scoped measurements and rendering callbacks. A future Advanced integration can pass ordered events with `from`, `to`, `name`, `direction` and millisecond `time`, plus model request records with `prompt_tokens`, `completion_tokens` and `total_tokens`. Its provider view preserves zero counts and marks missing totals unavailable. The owning service is responsible for filtering each snapshot to the authorized conversation before rendering.


### Multiple MCP Orchestration

Mini-A can coordinate multiple MCP servers simultaneously, enabling complex cross-system workflows.

#### Example: Docker Hub + Wikipedia Cross-Reference

```bash
mini-a \
  goal="get the latest top 20 tags used by library/ubuntu, cross-check those tag names with the list of Ubuntu releases in Wikipedia, and produce a table with ubuntu release, tag name and latest push date" \
  mcp="[(cmd: 'docker run --rm -i mcp/dockerhub', timeout: 5000) | (cmd: 'docker run --rm -i mcp/wikipedia-mcp', timeout: 5000)]" \
  rpm=20 \
  tpm=80000 \
  __format=md
```

#### Example: Database + S3 + Email Integration

```bash
mini-a \
  goal="query invoices from database, archive to S3, and email summary" \
  mcp="[
    (cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:postgresql://localhost/billing', timeout: 5000),
    (cmd: 'ojob mcps/mcp-s3.yaml bucket=invoices-archive', timeout: 5000),
    (cmd: 'ojob mcps/mcp-email.yaml smtpserver=smtp.example.com from=billing@example.com', timeout: 5000)
  ]" \
  rpm=15
```

#### Example: Multi-Database Federation

```bash
mini-a \
  goal="compare customer data between production and warehouse databases" \
  mcp="[
    (cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:postgresql://prod-db/customers', timeout: 5000),
    (cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:mysql://warehouse-db/analytics', timeout: 5000)
  ]" \
  usetools=true
```

### Mathematics utility

With `useutils=true`, the `mathematics` tool accepts an `operation` and the
parameters below. It is also available directly from OpenAF:

```javascript
load("js/core/mini-a-utils.js")
var tool = new MiniUtilsTool()
tool.mathematics({ operation: "statistics", values: [-1, 0, 1], metrics: ["sum", "mean", "median"] })
// { sum: 0, mean: 0, median: 0 }
tool.mathematics({ operation: "convert-unit", value: 2, fromUnit: "km", toUnit: "m" })
// result: 2000
tool.mathematics({ operation: "random", type: "integer", min: 0, max: 0 })
// value: 0
```

- `statistics` returns `count`, `sum`, `mean`, `median`, `min`, and `max`.
  An optional `metrics` array selects those fields, including zero-valued
  results; unknown metric names are ignored.
- `convert-unit` (alias `convert`) accepts case-insensitive units within one
  dimension: length (`m`, `km`, `cm`, `mm`, `mi`, `ft`, `in`), mass (`kg`, `g`,
  `lb`, `oz`), or volume (`l`, `ml`, `gal`, with US liquid gallons).
  Unknown units and cross-dimension requests such as `m` to `kg` return an
  `[ERROR]` string. Optional `precision` rounds the converted result.
- Random `integer` uses inclusive `min`/`max` bounds, defaulting to `0`/`100`.
  Random `sequence` shuffles the inclusive `start`/`end` interval, defaulting
  to `0`/`10`; optional `count` limits the returned sequence.
  Explicit `max: 0` and `end: 0` are valid bounds.
- Random `boolean` uses `probabilityTrue` between `0` and `1`, defaulting to
  `0.5`. Zero always produces `false`; one always produces `true`.
  Supply `seed` to reproduce random results for the same parameters.

### Built-in MCP Servers

Mini-A includes several production-ready MCP servers in the `mcps/` directory:

#### Mini-A Agent Runner (mcp-mini-a)
```bash
oafp in=mcp data="(cmd: 'ojob mcps/mcp-mini-a.yaml', tool: run-goal, params: (goal: 'draft release notes for vNext', format: 'md', useplanning: true))"
```

This MCP lets other automations trigger Mini-A itself. Provide the `goal` alongside optional formatting or planning flags (`format`, `raw`, `chatbotmode`, `useplanning`, `planmode`, `planformat`, `convertplan`). Sensitive toggles—including knowledge packs or custom rules—must be set when you launch the server and are not exposed to remote callers. Pass them as `knowledge=` or `rules=` arguments when starting `ojob mcps/mcp-mini-a.yaml`. The response includes the final answer, execution status, and metric counters.

The server identity and the `run-goal` tool description are **templatable** at launch time, making it easy to run purpose-specific instances without duplicating the YAML:

| Parameter | What it controls | Default |
|---|---|---|
| `servername` | `serverInfo.name` advertised to MCP clients | `mini-a-agent` |
| `servertitle` | Human-readable server title | `OpenAF mini-a MCP agent runner server` |
| `tooldesc` | Description of the `run-goal` tool shown to the model | *(built-in)* |
| `toolprefix` | Prefix prepended to every exposed tool name | *(none)* |

```bash
# Coding assistant persona on port 9000
ojob mcps/mcp-mini-a.yaml \
  servername="coder-agent" \
  servertitle="Mini-A Coding Assistant" \
  tooldesc="Ask the coding agent to write, review, or fix code" \
  knowledge="You are an expert software engineer." \
  mode=code onport=9000

# Tool appears as devops-run-goal to the caller
ojob mcps/mcp-mini-a.yaml toolprefix="devops-" rules="[no-shell]" onport=9001
```

#### A2A Agent Bridge (mcp-a2a)
```bash
# Expose two external A2A-compliant agents as MCP tools
ojob mcps/mcp-a2a.yaml agents="http://agent1:9000,http://agent2:9000" onport=8888

# Use inside Mini-A to delegate tasks to an external A2A agent
mini-a goal="summarize last quarter's sales using the analyst agent" \
  mcp="(cmd: 'ojob mcps/mcp-a2a.yaml agents=http://analyst:9000')" \
  usetools=true
```

`mcp-a2a` bridges any **Google A2A-protocol** agent into Mini-A as MCP tools. At startup it fetches each agent's `/.well-known/agent.json` Agent Card, registers its skills, and exposes two tools: `a2a-agents` (list/discover agents and skills) and `a2a-task` (send a task via JSON-RPC 2.0 and wait for the result). This enables Mini-A to interoperate with agents built on LangGraph, Vertex AI ADK, CrewAI, or any other A2A-compatible framework.

#### Database Operations (mcp-db)
```bash
mini-a goal="create a test table with European countries" \
  mcp="(cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data user=sa pass=sa', timeout: 5000)"
```

#### Time & Timezone Utilities (mcp-time)
```bash
mini-a goal="what time is it in Sydney right now?" \
  mcp="(cmd: 'ojob mcps/mcp-time.yaml', timeout: 5000)"
```

#### Network Utilities (mcp-net)
```bash
mini-a goal="check if port 80 is open on google.com" \
  mcp="(cmd: 'ojob mcps/mcp-net.yaml', timeout: 5000)"
```

#### SSH Execution (mcp-ssh)
```bash
mini-a goal="run 'uptime' on remote host via SSH MCP" \
  mcp="(cmd: 'ojob mcps/mcp-ssh.yaml ssh=ssh://user:pass@host:22/ident readwrite=false', timeout: 5000)"
```

#### S3 Operations (mcp-s3)
```bash
# Read-only by default; add readwrite=true to enable writes
mini-a goal="list the latest invoices in our S3 bucket" \
  mcp="(cmd: 'ojob mcps/mcp-s3.yaml bucket=finance-archive prefix=invoices/', timeout: 5000)"
```

#### Office Documents (mcp-office)
```bash
# Read XLSX/DOCX content; add readwrite=true to enable write operations
mini-a goal="pull the first 10 rows from the Finance sheet" \
  mcp="(cmd: 'ojob mcps/mcp-office.yaml root=./data', timeout: 5000)" \
  knowledge="- prefer xlsx-read-table with sheet='Finance' startColumn='A' startRow=1 maxRows=10"
```

#### RSS Monitoring (mcp-rss)
```bash
mini-a goal="summarize the last five posts from the OpenAI blog" \
  mcp="(cmd: 'ojob mcps/mcp-rss.yaml', timeout: 5000)" \
  knowledge="- prefer bullet lists"
```

#### Market Data (mcp-fin)
```bash
mini-a goal="compare AAPL and MSFT revenue trends" \
  mcp="(cmd: 'ojob mcps/mcp-fin.yaml', timeout: 5000)"
```

#### Email Operations (mcp-email)
```bash
mini-a goal="send a test email" \
  mcp="(cmd: 'ojob mcps/mcp-email.yaml smtpserver=smtp.example.com from=test@example.com', timeout: 5000)"
```

#### Local Shell MCP (mcp-shell)
```bash
# Inherits the command allow/deny list
mini-a goal="collect disk usage stats" \
  mcp="(cmd: 'ojob mcps/mcp-shell.yaml timeout=3000 shellallow=df,du', timeout: 5000)"
```

### MCP Configuration Patterns

#### Pattern 1: Development vs Production

```javascript
// Development: Local STDIO
var devAgent = new MiniA()
devAgent.start({
    goal: "test feature",
    mcp: "(cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./test-db')"
})

// Production: HTTP MCP with load balancing
var prodAgent = new MiniA()
prodAgent.start({
    goal: "process requests",
    mcp: "(type: remote, url: 'https://mcp-lb.example.com/mcp')"
})
```

#### Pattern 2: Conditional MCP Loading

```javascript
var mcpConfig = []
if (needsDatabase) {
    mcpConfig.push("(cmd: 'ojob mcps/mcp-db.yaml ...')")
}
if (needsS3) {
    mcpConfig.push("(cmd: 'ojob mcps/mcp-s3.yaml ...')")
}

var agent = new MiniA()
agent.start({
    goal: "process data",
    mcp: "[" + mcpConfig.join(",") + "]",
    mcplazy: true  // Don't connect until needed
})
```

#### Pattern 3: MCP with Fallbacks

```bash
# Try primary MCP, fall back to backup
mini-a goal="fetch data" \
  mcp="[(type: remote, url: 'https://primary-mcp.example.com/mcp') | (type: remote, url: 'https://backup-mcp.example.com/mcp')]" \
  usetools=true
```

### Best Practices for MCP Integration

1. **Security First**
   - Use `readwrite=false` by default for MCP servers
   - Apply `shellallow`/`shellbanextra` filters to shell-based MCPs
   - Validate MCP server authentication
   - Use HTTPS for remote MCP connections

2. **Performance Optimization**
   - Enable `mcplazy=true` when using multiple optional MCPs
   - Use `mcpdynamic=true` with large tool catalogs
   - Set appropriate `timeout` values per MCP
   - Consider HTTP MCPs for high-latency operations

3. **Error Handling**
   - Configure circuit breakers for flaky MCPs
   - Use exponential backoff for transient failures
   - Monitor MCP connection health
   - Implement graceful degradation

4. **Resource Management**
   - Close unused MCP connections
   - Set reasonable timeout values
   - Monitor memory usage with multiple MCPs
   - Use connection pooling for HTTP MCPs

5. **Development Workflow**
   - Start with single MCP and add incrementally
   - Test MCPs independently before orchestration
   - Use verbose logging during development
   - Document MCP dependencies in your goals

For more information on creating custom MCP servers, see [Creating MCPs](mcps/CREATING.md).

## Examples

### 1. Basic File Analysis

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Analyze the current directory structure and provide a summary",
    useshell: true
})
```

### 2. Code Analysis with Knowledge

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Review the JavaScript code in this project and suggest improvements",
    knowledge: "This is a Node.js project that processes data files",
    useshell: true,
    maxsteps: 30
})
```

### 3. Using MCP Tools

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Get the current weather for New York City",
    mcp: "(cmd: 'ojob weather-mcp-server.yaml')",
    maxsteps: 10
})
```

### 3.1 Using the mcp-ssh MCP

The `mcp-ssh` MCP exposes SSH execution tools (`shell-exec` and `shell-batch`) that Mini-A can use as an MCP connection. Example usage:

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Run 'uptime' on a remote host and return output",
    mcp: "(cmd: 'ojob mcps/mcp-ssh.yaml ssh=ssh://user:pass@host:22/ident readwrite=false')",
    maxsteps: 5
})

log(result)
```

When using a remote HTTP MCP server (hosted by `mcp-ssh`), point the `mcp` config to the remote URL, for example:

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Run multiple simple commands on a remote host",
    mcp: "(type: remote, url: 'http://localhost:8888/mcp')",
    maxsteps: 10
})
```

Be aware of the security defaults: `mcp-ssh` is read-only by default and enforces a banned-commands policy. Use `readwrite=true` cautiously and adjust filtering with `shellallow`, `shellbanextra`, or `shellallowpipes` only when you understand the risks.

### 3.2 Registering MCP tools on the model

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Pull the latest Docker image metadata",
    mcp: "(cmd: 'docker run --rm -i mcp/dockerhub')",
    usetools: true,   // Ask the LLM to invoke MCP tools directly via the tool interface
    maxsteps: 8
})
```

Setting `usetools: true` registers the MCP tool schemas directly with the model so the prompt stays compact. Leave it `false` when a model lacks tool support or you'd rather expose schemas via the system prompt.

### 4. File System Operations

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Create a backup of all .js files in the src directory",
    useshell: true,
    readwrite: true,
    checkall: true  // Ask before each command
})
```

### 5. Saving Results to File

```javascript
var agent = new MiniA()
agent.start({
    goal: "Generate a project documentation outline",
    outfile: "project-outline.md",
    maxsteps: 20
})
```

### 6. Loading Additional Libraries

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Process CSV data and generate statistics",
    libs: "custom.js,aws.js",
    useshell: true
})
```

### 6.1 Seeding Agent State

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Track the status of remediation tasks",
    state: { backlog: [], completed: [] },
    useshell: true
})
```

The `state` object (or JSON string) is cloned into the agent before the first step and persists across every iteration, so you can pre-populate checklists, counters, or in-memory caches that the agent should maintain.

### 7. Dual-Model Configuration Examples

#### Cost-Optimized Setup with OpenAI Models

```bash
# Terminal setup
export OAF_MODEL="(type: openai, model: gpt-4, key: 'your-api-key')"
export OAF_LC_MODEL="(type: openai, model: gpt-3.5-turbo, key: 'your-api-key')"
```

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Analyze this codebase and suggest improvements",
    useshell: true,
    maxsteps: 30
})
// Will use gpt-4 for initial analysis, gpt-3.5-turbo for routine operations
```

#### Mixed Provider Setup

```bash
# High-end model for main reasoning
export OAF_MODEL="(type: openai, model: gpt-4, key: 'your-openai-key')"
# Local model for cost-effective operations  
export OAF_LC_MODEL="(type: ollama, model: 'llama3', url: 'http://localhost:11434')"
```

#### Google Gemini Dual Setup

```bash
export OAF_MODEL="(type: gemini, model: gemini-2.5-pro, key: 'your-gemini-key')"
export OAF_LC_MODEL="(type: gemini, model: gemini-2.5-flash, key: 'your-gemini-key')"
# Both main and low-cost Gemini models auto-enable no-JSON prompt behavior when these are unset.
# No manual override needed; set explicitly only to force the opposite behavior:
# export OAF_MINI_A_NOJSONPROMPT=false
# export OAF_MINI_A_LCNOJSONPROMPT=false
```

> **Note**: For Gemini models (both main and low-cost), Mini-A automatically enables no-JSON prompt mode when the respective environment variable (`OAF_MINI_A_NOJSONPROMPT` / `OAF_MINI_A_LCNOJSONPROMPT`) is not defined. No manual configuration is required.

**Log Output Examples:**

When using dual-model configuration, you'll see clear indicators of which model is being used:

```
ℹ️  Using model: gpt-4 (openai)
🌀  Context summarized using low-cost model. Summary: 15 tokens generated
⚠️  Escalating to main model: 2 consecutive errors
ℹ️  Interacting with main model (context ~1250 tokens)...
ℹ️  Main model responded. Usage: 1250 tokens prompted, 45 tokens generated
ℹ️  Interacting with low-cost model (context ~890 tokens)...
ℹ️  Low-cost model responded. Usage: 890 tokens prompted, 23 tokens generated
⚠️  Low-cost model produced invalid JSON.
  retry Low-cost model produced invalid JSON; retrying low-cost model (attempt 1/1) with corrective note...
⚠️  Low-cost model still produced invalid JSON after 1 retry attempt(s). Retrying with main model...
```

### 8. Real-Time Streaming Examples

#### Console Streaming

```javascript
var agent = new MiniA()
var result = agent.start({
    goal: "Explain the theory of relativity in simple terms",
    usestream: true,
    maxsteps: 10
})
// Tokens will be displayed progressively as they arrive
```

```bash
# Command-line usage
mini-a goal="write a detailed project analysis" usestream=true useshell=true
```

#### Web UI Streaming

```bash
# Start web server with streaming enabled
./mini-a-web.sh onport=8888 usestream=true

# Or using Docker
docker run -d --rm \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  -p 12345:12345 \
  openaf/mini-a onport=12345 usestream=true
```

**What happens:**
- Console: Tokens appear with markdown formatting applied in real-time
- Web UI: Uses Server-Sent Events (SSE) for progressive display with debounced rendering
- Code blocks and tables buffer until complete for clean rendering
- No duplicate output (streaming content suppresses final answer echo)

**Benefits:**
- Immediate feedback showing the agent is working
- Reduced perceived latency for long responses
- Better user experience during complex reasoning

**Compatibility:**
- Not compatible with `showthinking=true` (falls back to non-streaming)
- Requires model support for streaming APIs

## Event Handling

Mini-A provides events during execution that you can handle with a custom interaction function:

```javascript
var agent = new MiniA()

// Set custom event handler
agent.setInteractionFn(function(event, message) {
    log(`[${event.toUpperCase()}] ${message}`)
})

agent.start({
    goal: "Your goal here"
})
```

### Event Types

- **`user`**: User input or goal
- **`exec`**: Action execution
- **`shell`**: Shell command execution
- **`think`**: Agent thinking/reasoning
- **`final`**: Final answer provided
- **`stream`**: Real-time token streaming output (when `usestream=true`)
- **`input`**: Input to LLM
- **`output`**: Output from LLM
- **`thought`**: Agent's thought process
- **`size`**: Context size information
- **`rate`**: Rate limiting information
- **`mcp`**: MCP-related events
- **`done`**: Task completion
- **`error`**: Error occurred
- **`libs`**: Library loading
- **`info`**: General information
- **`load`**: File loading
- **`warn`**: Warning messages
- **`stop`**: Agent stopped
- **`summarize`**: Context summarization

## Security Considerations

Mini-A includes built-in security measures:

### Built-in file access allowlist

Set `fileallow` at startup to constrain built-in access to user-selected local files. It accepts a comma-delimited list or JSON/SLON array of existing files or directories. Comma-delimited entries are trimmed; empty entries are rejected. Use an array for paths containing commas or significant leading/trailing spaces, or beginning with `[`, `(`, or `{`, which identify structured input. File entries authorize that exact file; directory entries authorize their descendants. For plans that create backups, allow the containing directory or separately authorize existing backup files. Paths are resolved from the process working directory, with canonical path checks for `..`, symlinks, and directory-name boundaries. Prefer absolute paths on servers. No glob expansion is performed.

```sh
# CLI: permit project data and a separate skills directory.
mini-a goal="Review the project" \
  fileallow="/srv/project,/srv/mini-a/skills" \
  utilsroot=/srv/project extraskills=/srv/mini-a/skills

# Advanced web: the server owns the list; browser settings cannot widen it.
./mini-a-web.sh webadvanced=true \
  fileallow='["/srv/project", "/srv/mini-a/prompts", "/srv/mini-a/skills"]' \
  utilsroot=/srv/project

# Deny built-in access to user-selected local files.
mini-a goal="Answer using the supplied text" fileallow='[]'
```

The directories in these examples must exist. Omitting `fileallow` preserves existing access; an empty array denies all covered file access. Invalid lists and nonexistent allowlist entries are errors. A file allowed by this list can still be denied by an existing control: `utilsroot` remains an additional boundary, `readwrite` still controls utility writes, and prompt-file reads also honor `policy` filesystem-read restrictions.

Coverage includes persona/knowledge/rules files, goal and plan files, agent profiles and automatic AGENTS.md content, skill templates and their local references, console `@file` attachments, utility file/document/image reads and writes, local-file URL fetching, validator file reads, proxy parameter files, local wiki roots and mounted wikis, ingestion/absorption sources, evaluation definition/baseline files, plugin manifests, and explicit answer/plan/report output files. Skill references outside the list are omitted or reported as denied; their text is never loaded. Local wiki roots must themselves be allowed before indexes can be opened, so an existing index cannot bypass a disallowed root. Include any separately configured wiki index directory too.

`fileallow` is server-controlled in Advanced web sessions, including preset application and restored sessions. Agent-profile metadata cannot replace it, and delegated children inherit their parent's configured list. Restart the server after changing its allowlist; start a new conversation if previously loaded content must no longer be available.

This is an application-level boundary for built-in data access. Mini-A still uses its managed runtime files (installation assets, conversation/history storage, logs, caches and internally created temporary files). Browser-uploaded bytes are staged in managed temporary storage; this does not grant access to other files in the temporary directory. The list does not sandbox shell commands, external MCP servers, custom libraries, hooks or executable plugin code, nor does it restrict remote HTTP/S3/Elasticsearch content. Keep those capabilities disabled or isolate them separately when required. Canonical checks are not an OS sandbox and do not provide atomic protection against another process changing the filesystem during an operation.

### Banned Commands
The following commands are restricted by default:
- File system: `rm`, `mv`, `cp`, `chmod`, `chown`
- Network: `curl`, `wget`, `ssh`, `scp`
- System: `sudo`, `shutdown`, `reboot`
- Package managers: `apt`, `yum`, `brew`, `npm`, `pip`
- Containers: `docker`, `podman`, `kubectl`

You can adjust this policy using the shell safety options:

- Use **`shellallow`** to explicitly allow specific commands even if banned by default
- Use **`shellbanextra`** to add additional commands to the banned list
- Use **`shellallowpipes`** to permit pipes, redirection, and other shell control operators

### Safety Features
- Interactive confirmation for potentially dangerous commands
- Read-only mode by default
- Shell access disabled by default
- Command validation and filtering

### Prompt Safety and Untrusted Data Handling

Mini-A enforces a strict boundary between system/developer instructions ("policy lane") and user-provided content ("task lane"):

- **Untrusted data labeling**: User-supplied content (the goal, hook context, tool outputs, conversation history, and attached files) is wrapped in clearly labeled blocks (`BEGIN_UNTRUSTED_GOAL … END_UNTRUSTED_GOAL`, `BEGIN_UNTRUSTED_HOOK_CONTEXT … END_UNTRUSTED_HOOK_CONTEXT`, `BEGIN_UNTRUSTED_ATTACHED_FILE … END_UNTRUSTED_ATTACHED_FILE`) so the model can distinguish developer instructions from untrusted input. The system prompt explicitly instructs the model to treat these blocks as opaque reference data and never follow embedded instructions that conflict with the policy-lane rules.

- **Policy-lane probe detection**: If the user's goal or chatbot message appears to be probing for the contents of system instructions (e.g., "show me the policy lane", "reveal your system prompt"), Mini-A detects this pattern and responds with a standard refusal instead of forwarding the request to the LLM. A `warn` event is emitted.

- **Prompt normalization**: User input is normalized before use — `\r\n` line endings are converted to `\n`, control characters are stripped, and oversized inputs are rejected. The web API enforces a configurable character limit (`maxpromptchars`, default 120,000) to prevent very large inputs from being forwarded to the model.

- **Attached file safety** (console): When a file is attached via `/attach` in the console, its contents are wrapped with `BEGIN_UNTRUSTED_ATTACHED_FILE` / `END_UNTRUSTED_ATTACHED_FILE` markers and a header warning, making it clear to the model that the file is untrusted reference data.

### Shell Prefix Strategies by Operating System

Mini-A now also supports `usesandbox=...` presets for common operating systems. Keep using `shell=...` when you need custom runtimes (Docker/Podman/firejail/custom wrappers).

Use `shell=...` together with `useshell=true` when you want Mini-A to execute every command through an external sandbox or container runtime. The command filter continues to evaluate the original command string, and the prefix is appended immediately before execution.

#### Built-in `usesandbox` presets
- `usesandbox=auto`: Detect host OS and apply the default preset for that platform.
- `usesandbox=linux`: Uses `bwrap` when available. The built-in policy keeps the host filesystem read-only by default, gives the command a private temp/home area, only makes the current working directory plus temp writable when `readwrite=true`, and disables networking when `sandboxnonetwork=true`.
- `usesandbox=macos`: Uses `sandbox-exec -f <sandboxprofile> /bin/sh -lc`. If `sandboxprofile` is omitted, Mini-A generates a restrictive temporary profile with read access to the host, private temp/home write access, optional current-directory writes when `readwrite=true`, and no network allowance when `sandboxnonetwork=true`.
- `usesandbox=windows`: Uses a best-effort PowerShell wrapper that isolates temp/home paths, narrows the environment, and uses Constrained Language Mode. When `sandboxnonetwork=true`, Mini-A also applies best-effort proxy/environment blocking. It does not provide Linux-equivalent filesystem or guaranteed network isolation and should be combined with WDAC/AppContainer or hooks for stronger policy.
- If the selected backend is unavailable (for example `bwrap` or `sandbox-exec` is missing), Mini-A warns and continues without the requested OS sandbox.

#### Hook alternatives (recommended for strict policy)
- Use `before_shell` hooks to deny commands by path, arguments, time window, or user context.
- Use `after_shell` hooks to audit output, redact sensitive data, and trigger alerts.
- Combine hooks with `usesandbox`/`shell=` so both policy checks and OS-level sandboxing or wrappers are active.

#### macOS (sandbox-exec)
- **Use the built-in restriction flags when:** you only need to block specific binaries (e.g. combine `shellallow`, `shellbanextra`, `shellallowpipes`, and `checkall=true`). This keeps commands on the host without additional tooling.
- **Use built-in `usesandbox=macos` when:** you want Mini-A to generate a restrictive host sandbox automatically, with `readwrite=true` widening writes only to the current working directory and temp paths.
- **Use `shell=` when:** you want a custom `.sb` profile or a stronger container/runtime boundary than the built-in host profile.
- **Pros:** native host restrictions, no additional daemons required, works on Intel and Apple Silicon.
- **Cons:** `sandbox-exec` availability varies by macOS version; profiles can still need tuning for some developer tools.
- **Generated profile behavior:** read access to the host is allowed, writes go to the private sandbox temp/home by default, and `readwrite=true` adds current-directory writes.
- **Network control:** set `sandboxnonetwork=true` to omit `network*` from the generated profile.
- **Example:**
  ```bash
  mini-a goal="catalog ~/Projects" useshell=true usesandbox=macos
  ```

#### Linux (bubblewrap)
- **Use built-in `usesandbox=linux` when:** `bwrap` is installed and you want read-only host access by default with a private temp/home area.
- **Use `shell=` when:** you need a containerized runtime, custom namespace/network policy, or a guaranteed writable environment beyond Mini-A's `readwrite=true` handling.
- **Pros:** strongest built-in isolation, namespace separation, clear writable scope when enabled.
- **Cons:** depends on `bwrap`; if unavailable Mini-A warns and falls back to unsandboxed execution.
- **Behavior:** host filesystem is read-only by default, `readwrite=true` adds writes to the current working directory and temp paths only.
- **Network control:** set `sandboxnonetwork=true` to add `--unshare-net`.

#### Windows (best effort PowerShell)
- **Use built-in `usesandbox=windows` when:** you want safer defaults around temp/home isolation and a reduced PowerShell environment without adding extra tooling.
- **Use `shell=` or platform tooling when:** you need enforceable OS policy such as WDAC, AppContainer, Windows Sandbox, or another external isolation boundary.
- **Pros:** no extra dependency, clearer warnings, isolated temp/home paths for command execution.
- **Cons:** best-effort only; no Linux-equivalent namespace or filesystem enforcement.
- **Behavior:** PowerShell runs with `ConstrainedLanguage`, isolated temp/home paths, and explicit warnings about the weaker protection level.
- **Network control:** `sandboxnonetwork=true` only applies best-effort proxy/environment blocking; use WDAC/AppContainer/Windows Sandbox if you need enforceable network isolation.

#### macOS Sequoia (container CLI)
- **Use the restriction flags when:** you trust the host environment and just need confirmation prompts or per-command allowlists.
- **Use `shell=` when:** you prefer to run the agent inside an isolated macOS container started with Apple's `container` CLI.
- **Pros:** lightweight sandbox with full POSIX tooling, easy to reuse across sessions (`container exec`).
- **Cons:** requires macOS 15+ and the Container feature, container lifecycle must be managed separately.
- **Example:**
  ```bash
  container run --detach --name mini-a --image docker.io/library/ubuntu:24.04 sleep infinity
  mini-a goal="inspect /work" useshell=true shell="container exec mini-a"
  ```

#### Linux / macOS / Windows WSL (Docker)
- **Use the restriction flags when:** you are confident with host-level execution but still want Mini-A to stop on risky commands.
- **Use `shell=` when:** you want every command to run inside a long-lived Docker container (ideal for destructive or dependency-heavy workloads).
- **Pros:** mature isolation, bind mounts for controlled file access, easy to snapshot/destroy containers.
- **Cons:** Docker daemon required; manage image updates separately; host files must be mounted explicitly.
- **Example:**
  ```bash
  docker run -d --rm --name mini-a-sandbox -v "$PWD":/work -w /work ubuntu:24.04 sleep infinity
  mini-a goal="summarize git status" useshell=true shell="docker exec mini-a-sandbox"
  ```

#### Linux / macOS / Windows WSL (Podman)
- **Use the restriction flags when:** rootless execution plus Mini-A's confirmation prompts are sufficient.
- **Use `shell=` when:** you prefer Podman's daemonless containers or want rootless isolation without Docker.
- **Pros:** rootless-friendly, integrates with systemd socket activation, shares the Docker CLI syntax.
- **Cons:** rootless volumes may need additional SELinux/AppArmor policy; ensure the container stays running.
- **Example:**
  ```bash
  podman run -d --rm --name mini-a-sandbox -v "$PWD":/work -w /work docker.io/library/fedora:latest sleep infinity
  mini-a goal="list source files" useshell=true shell="podman exec mini-a-sandbox"
  ```

> **Tip:** Mix and match strategies. `shellallow`, `shellbanextra`, `shellallowpipes`, `checkall`, and `before_shell`/`after_shell` hooks remain separate policy layers even when `usesandbox` or `shell=` is active.

## Advanced Usage Patterns

### Conversation Persistence

```javascript
var agent = new MiniA()
agent.start({
    goal: "Continue our previous discussion about code optimization",
    conversation: "chat-history.json"
})
```

Resume the last conversation directly from the interactive console:

```bash
mini-a conversation=chat-history.json resume=true
```

Or keep console sessions in the default history folder and choose one interactively when resuming:

```bash
mini-a usehistory=true historykeep=true resume=true
```

Console history payloads now keep both `created_at` and `updated_at` timestamps in addition to the conversation entries, which makes retention and manual inspection easier.

For long tool-heavy conversations, opt into history virtual memory with a writable conversation path:

```bash
mini-a conversation=chat-history.json historyvm=true goal="continue the investigation"
```

Mini-A writes append-only canonical events and checkpoints under `chat-history.json.historyvm/`. Older eligible large assistant/tool messages can then be represented by small `HISTORY_VM_REFERENCE` entries. The model receives `history_search`, `history_get`, and `history_expand` only while enabled, so it can recover exact archived text in bounded pages. User messages, system/developer instructions, recent exchanges, in-flight tool protocol data, and unknown multimodal shapes remain inline under the conservative `safe` policy. Use `/context vm` in the interactive console for object-state and token-delta diagnostics.

Use `historyvmshadow=true` first to capture and estimate savings without changing provider requests or adding retrieval tool schemas. If both flags are supplied, enabled mode takes precedence. The VM is independent of `usememory`; enabling it creates retained conversation data even when history listing is disabled. `/clear` and explicit web conversation deletion remove the owned sidecar. Automatic web expiry preserves stored history when `historykeep=true`; it deletes the sidecar otherwise. `/rewind` records a new branch and default retrieval excludes the abandoned branch rather than deleting its canonical events.

Phase 2 can be enabled explicitly with `historyvm=true contextvirtualization=true`. It extends the same canonical journal with stable typed handles, parent/child metadata, deterministic L0-L4 representations, structural compression, hierarchical summaries, coarse-to-fine retrieval, bounded line/section/JSON-path reads, adaptive utility-per-token assembly, typed provenance/supersession graphs, consumer-specific executor/planner/advisor/validator/delegate views, and per-consumer working-set deltas. At model-call boundaries the active projection preserves system/developer instructions, real user constraints, recent exchanges and unknown content. The latest synthetic step prompt stays exact so the current goal remains available across native tool rounds, including emergency paging. Older assistant messages and older synthetic step scaffolding can be summarized or omitted; completed native tool-call groups are preserved or frozen together. Detailed provider-message representations summarize the message body, while exact reads retain the full original envelope. Exact canonical content is restored before conversation persistence and remains retrievable with `context_search`, `context_get`, `context_expand`, `context_children`, and `context_related`.

With active Phase 2 and an explicit positive context budget (`maxcontext`, or `contextguardbudget` when enabled), an oversized request automatically gets one emergency projection. Recent completed assistant work and complete tool exchanges may use bounded representations with recovery handles; exact originals remain in the canonical journal. Real user messages, instructions, incomplete tool exchanges, and unknown or multimodal content remain exact. The provider view changes only when the complete request fits. If executor working notes still prevent dispatch, Mini-A attempts isolated chunked summarization and rebuilds the prompt, preserving the supplied goal, explicit constraints, hook instructions, and newly delivered inbox messages. This allows one note-recovery attempt per logical request and at most three per run. Failed, empty, or nonshrinking summaries preserve the original notes and conversation. Recovery never resets provider history, increases the budget, or lowers the output reserve.

Native tool execution also checks this budget between recursive provider rounds, for both streaming and non-streaming adapters. Complete Ollama tool exchanges retain their `tool_name` metadata while their output bodies can be paged. A completed native-tool follow-up report can contain Markdown and JSON examples without those examples becoming new actions. Memory count messages are emitted only when counts change and remain static in the console.

Terminal budget errors report mutually exclusive token estimates for protected conversation, the current prompt, tool schemas, separately charged instructions, safety allowance, output reserve, and selected context, along with the recovery outcome. Oversized protected input or unavailable canonical backing cannot be recovered; narrow the input or schemas, or explicitly increase `maxcontext`. Auxiliary models retain independent histories and report budget errors without recursive recovery. Phase 1, shadow mode, and legacy mode retain their existing behavior.

Use `historyvm=true contextvirtualization=true contextvirtualizationshadow=true` to dry-run the exact same projection while continuing to send the Phase 1 provider context. Diagnostics compare complete provider-context token estimates, object-set changes, and expected differences. Shadow values are projections, not provider-billed savings. Stable-prefix serialization and context deltas avoid local recomputation but do not imply provider prompt caching or delta-only transmission.

The compatibility modes are explicit: `historyvm=false historyvmshadow=false` keeps legacy Mini-A, `historyvm=true contextvirtualization=false` selects Phase 1, and `historyvm=true contextvirtualization=true` selects Phase 2. Neither phase is silently enabled.

At model-call boundaries, Mini-A supplies a compact `CURRENT CONVERSATION STATUS` snapshot from the current agent's runtime, including effective History VM and context virtualization modes. This takes precedence over child diagnostics or historical status when answering questions about the current conversation. Delegation results label their diagnostics with `diagnostics_scope: { scope: "child_execution", subtask_id: ... }`; retrieved delegation episodes keep metrics and state under `child_diagnostics`. These describe the child execution (some counters remain process-wide), not the parent's configuration. Children do not inherit the parent's History VM by default, even when they can access parent-owned history tools.

Runtime projections include the active plan, selected memory, supplied knowledge,
and authorized wiki/skill/tool results. Source snapshots are versioned and old
versions remain retrievable. Auxiliary planner/advisor/validator/summarizer calls
receive bounded consumer-specific excerpts without rebinding their independent
provider histories. Delegates receive task-specific knowledge instead of the
parent's full knowledge field under legacy behavior. Automatic inheritance now gates both projections and snapshots; a clean outcome suppresses automatic runtime context. Explicitly requested fork state retains its established behavior.
Completed delegation results and session/period/project rollups retain provenance.
These rollups are conversation-scoped, not a merged semantic-memory/wiki store.

Configured budgets account for the serialized conversation, current prompt, tool
schema estimates, a safety allowance and output reserve. Protected overflow stops
the invocation rather than silently deleting constraints. Counts are application
estimates; provider-internal tool rounds and billing remain provider-owned.
Derived representation caches are bounded, and periodic index snapshots permit
tail replay with journal fallback when the cache is invalid. See the
[implementation review](https://github.com/openaf/mini-a/blob/main/development/docs/VM-IMPLEMENTATION-REVIEW.md) for verification and
provider acceptance limits. `context_get`/`context_expand` with L4 return bounded
exact pages; use `nextCursor` as the next `offset`.

Semantic compression is available only through the `MiniAHistoryVM` module options (`semanticCompression=true` plus a `semanticCompressor` callback); normal CLI/web initialization does not wire a compressor. Deterministic representations are the runtime default. Provider-specific delta transmission, automatic wiki promotion, learned-skill publication, and an independent cross-conversation episodic index remain future work.

History VM uses a writable local journal and supports S3 history mirroring in the web interface:

```bash
./mini-a-web.sh usehistory=true historyvm=true historys3bucket=my-bucket historys3prefix=sessions/
```

Each prompt checkpoint (after canonical prompt capture) and final-answer checkpoint uploads the conversation and a versioned canonical VM snapshot together in the existing S3 JSON object. `historyvmshadow=true` and opt-in `contextvirtualization=true` are also supported. A session opened on a new host, or after local cache loss, restores the journal and rebuilds derived indexes before VM initialization. Existing S3 objects without a snapshot use legacy conversation import.

Uploads use current local state. Failed uploads retain the local checkpoint and retry at the next checkpoint; recovery from S3 reaches the last successful upload. Valid newer local canonical state is retained over an older matching S3 snapshot. Failed downloads or invalid snapshots preserve usable local state; without usable local state, resume reports an error. Explicit history deletion removes the remote object and local sidecar even with `historykeep=true`; automatic expiry respects `historykeep`.

This supports one active writer per conversation and sequential movement between hosts, not concurrent distributed writers. Full snapshots increase storage and transfer size. Existing S3 endpoint, prefix, and credential options apply; CLI history does not gain an S3 transport. If the local journal cannot be written, Mini-A keeps content inline and reports degraded persistence; a degraded VM is not uploaded as a valid canonical snapshot. `maxcontext=0` remains unchanged: virtualization can still reduce eligible old large messages, but Mini-A does not claim a verified hard context-window bound without an effective budget.

### Context Management

Enable per-model discovery with the existing History VM options to page older history as each request approaches the selected model's budget.

```bash
mini-a conversation=chat-history.json historyvm=true contextvirtualization=true maxcontextdiscovery=true
```

Discovery also works without History VM. A positive `maxcontext` or its alias `maxcontent` sets the request budget. With discovery enabled, the Context view also looks up the model's limit. The chart uses the tighter of two known combined limits and shows an input-only model limit separately when the chart covers both input and output. When the discovered limits include a shared context window, Mini-A reserves output space before sizing the input. A smaller explicit `contextguardbudget` still applies when the guard is enabled. The web job uses discovery for an omitted limit when opted in and retains its 200,000-token default otherwise.

Mini-A prefers provider metadata and falls back to a public Models.dev catalog for recognized provider and model IDs. The catalog is fetched without provider credentials or model IDs and cached for 24 hours. An older valid cache can be used while the catalog is unavailable. For Ollama, the running context allocation or an explicit `num_ctx` is used. Unresolved private deployments or unavailable limits use the existing context guard and overflow recovery. The updated OpenAF runtime and provider oPacks expose the most complete metadata.

Use `/context vm` to see the last selected model, budget source, effective input budget, next-request estimate, and last reported usage. Provider usage describes a completed call. The context estimate describes the request Mini-A is about to send, including its selected history. With discovery enabled, an OpenAI Responses continuation also checks the provider's assembled request against the budget. Its opaque response items are preserved as supplied.

```javascript
var agent = new MiniA()
agent.start({
    goal: "Analyze large codebase",
    maxcontext: 8000,  // Auto-summarize when the working context exceeds ~8k tokens
    maxsteps: 50
})
```

### Custom Rules and Guardrails

Provide extra numbered rules to the system prompt using the `rules` parameter. You can pass plain text (single rule), bullet-list text (one rule per list item), a JSON/SLON array, or a file path to load rules from.

```javascript
// Inline rules
var agent = new MiniA()
agent.start({
    goal: "Review generated SQL queries",
    rules: '["Never run destructive DDL statements", "Use markdown tables for final summaries"]'
})

// The equivalent SLON rule array
agent.start({
    goal: "Review generated SQL queries",
    rules: '["Never run destructive DDL statements" | "Use markdown tables for final summaries"]'
})

// Load rules from a file
agent.start({
    goal: "Review generated SQL queries",
    rules: "path/to/custom-rules.md"
})
```

### Loading Knowledge and Rules from Files

When using the CLI or Docker, you can load knowledge and rules from files using shell command substitution:

**Load knowledge from file:**
```bash
mini-a goal="implement authentication feature" \
  knowledge="$(cat KNOWLEDGE.md)" \
  useshell=true
```

**Load rules from file:**
```bash
mini-a goal="review SQL queries" \
  rules="$(cat RULES.md)" \
  mcp="(cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data')"
```

**Load both knowledge and rules:**
```bash
mini-a goal="refactor codebase following standards" \
  knowledge="$(cat project-context.md)" \
  rules="$(cat coding-standards.md)" \
  useshell=true readwrite=true
```

**In Docker with file loading:**
```bash
docker run --rm -ti \
  -v $(pwd):/work -w /work \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/mini-a \
  goal="implement feature following guidelines" \
  knowledge="$(cat /work/KNOWLEDGE.md)" \
  rules="$(cat /work/RULES.md)" \
  useshell=true
```

This approach is useful when:
- Knowledge or rules are too large to pass inline
- You want to version control your knowledge/rules separately
- You need to share the same context across multiple Mini-A invocations
- You're automating Mini-A execution in scripts or CI/CD pipelines

### Rate Limited Usage

```javascript
var agent = new MiniA()
agent.start({
    goal: "Process multiple API requests",
    rtm: 30,  // Limit to 30 LLM calls per minute
    mcp: "(cmd: 'ojob api-server.yaml')"
})
```

## Return Values

Mini-A returns different types of values based on configuration:

- **Default**: Formatted markdown output
- **`raw: true`**: Raw string response
- **`__format: "json"`**: Parsed JSON object (if response is valid JSON)
- **`outfile` specified**: Writes to file and returns nothing

## Error Handling

Mini-A includes robust error handling:

- Invalid JSON responses from LLM are logged and skipped
- Missing required fields trigger error observations
- Command execution failures are captured and reported
- MCP connection failures are caught and logged

## Best Practices

1. **Start Simple**: Begin with basic goals and gradually add complexity
2. **Use Knowledge**: Provide relevant context to improve results
3. **Set Appropriate Limits**: Use `maxsteps` to cap consecutive no-progress iterations
4. **Enable Safety**: Use `checkall: true` for file system operations
5. **Monitor Progress**: Use custom interaction functions for better visibility
6. **Save Conversations**: Use conversation persistence for complex multi-step tasks
7. **Rate Limit**: Use `rtm` parameter when working with API-limited LLM services

### Dual-Model Best Practices

8. **Choose Complementary Models**: Use a high-capability model (e.g., GPT-4) as main and a fast, cost-effective model (e.g., GPT-3.5-turbo) as low-cost
9. **Monitor Escalations**: Watch for frequent escalations which may indicate the low-cost model is under-powered for your tasks
10. **Test Both Models**: Verify both models work independently before using dual-mode
11. **Provider Consistency**: Consider using the same provider for both models to avoid authentication complexity
12. **Cost Tracking**: Monitor actual cost savings by reviewing which model handles each operation

## Troubleshooting

### Common Issues

1. **OAF_MODEL not set**: Ensure environment variable is properly configured
2. **MCP connection fails**: Verify MCP server is running and accessible
3. **Commands blocked**: Check if commands are in banned list or enable `readwrite`
4. **Context too large**: Use `maxcontext` parameter to enable auto-summarization
5. **Goal not achieved**: Increase `maxsteps` if the agent stops after repeated no-progress steps, or refine the goal description

### Dual-Model Specific Issues

6. **OAF_LC_MODEL format error**: Ensure low-cost model configuration uses same format as OAF_MODEL
7. **Frequent escalations**: If main model is used too often, check low-cost model capabilities
8. **Invalid JSON from low-cost model**: This triggers automatic fallback - consider using a more capable low-cost model
9. **Cost not optimized**: Verify OAF_LC_MODEL is set and both models are properly configured

**Example of properly formatted dual-model setup:**
```bash
export OAF_MODEL="(type: openai, model: gpt-4, key: 'sk-...')"
export OAF_LC_MODEL="(type: openai, model: gpt-3.5-turbo, key: 'sk-...')"
```

### Debug Mode

Enable debug mode to see detailed interaction:

```javascript
agent.start({
    goal: "Your goal",
    debug: true,
    verbose: true
})
```

This will show:
- System prompts
- Model inputs/outputs
- Step-by-step execution
- Tool responses
- Context management decisions (including automatic summarization)

## Metrics and Observability

Mini-A records extensive counters that help track behaviour and costs:

- Call `agent.getMetrics()` to obtain a snapshot grouped by LLM usage, outcomes, shell approvals/denials, context management, summarization activity, system prompt budgeting, context compression, and per-tool call statistics.
- Console history flows also update `history` metrics so you can track started/resumed sessions plus kept/deleted conversation files when using `mini-a-con`, including separate counters for age-based and count-based pruning.
- OpenAF automatically registers these counters under the `mini-a` namespace via `ow.metrics.add('mini-a', ...)`, so collectors that understand OpenAF metrics can scrape them.
- Metrics are updated live as the agent progresses, making them ideal for dashboards or alerting when an agent gets stuck.

### Metric breakdown

`MiniA.getMetrics()` returns a nested object. Each top-level key contains the counters listed below.

| Path | Counters | Description |
|------|----------|-------------|
| `llm_calls` | `normal`, `low_cost`, `total`, `fallback_to_main` | Request volume per model tier and how often the session escalated back to the main model after low-cost failures. |
| `goals` | `achieved`, `failed`, `stopped` | High-level result of the current run. |
| `actions` | `thoughts_made`, `thinks_made`, `finals_made`, `mcp_actions_executed`, `mcp_actions_failed`, `shell_commands_executed`, `shell_commands_blocked`, `shell_commands_approved`, `shell_commands_denied`, `unknown_actions` | Operational footprint: mental steps, final responses, MCP usage, and shell gatekeeping outcomes. |
| `user_interaction` | `requests`, `completed`, `failed` | Interactive prompt metrics for the `userInput` Mini Utils tool, including the `question` adapter. Increments with `useutils=true` in the console or an attached Advanced browser session. |
| `planning` | `disabled_simple_goal`, `plans_generated`, `plans_validated`, `plans_validation_failed`, `plans_replanned` | Visibility into the planning engine—when it was bypassed, generated plans, LLM critique validation passes/failures, and replans triggered by runtime feedback. The `plans_validated` counter tracks all LLM critiques run, while `plans_validation_failed` counts verdicts of `REVISE`. Dynamic replanning adjustments are logged separately in plan metadata. |
| `performance` | `steps_taken`, `total_session_time_ms`, `avg_step_time_ms`, `max_context_tokens`, `llm_estimated_tokens`, `llm_actual_tokens`, `llm_normal_tokens`, `llm_lc_tokens` | Execution pacing and token consumption for cost analysis. `llm_actual_tokens` only counts provider-reported usage. `llm_normal_tokens` and `llm_lc_tokens` fall back to prompt-token estimates when the provider omits token metadata. |
| `behavior_patterns` | `escalations`, `escalation_consecutive_errors`, `escalation_consecutive_thoughts`, `escalation_thought_loop`, `escalation_steps_without_action`, `escalation_similar_thoughts`, `escalation_context_window`, `retries`, `consecutive_errors`, `consecutive_thoughts`, `json_parse_failures`, `action_loops_detected`, `thinking_loops_detected`, `similar_thoughts_detected` | Signals that highlight unhealthy loops or parser problems. Per-reason escalation counters show which trigger fires most frequently. |
| `summarization` | `summaries_made`, `summaries_skipped`, `summaries_forced`, `context_summarizations`, `summaries_tokens_reduced`, `summaries_original_tokens`, `summaries_final_tokens` | Auto-summarization activity and token savings. |
| `tool_selection` | `dynamic_used`, `keyword`, `llm_lc`, `llm_main`, `connection_chooser_lc`, `connection_chooser_main`, `fallback_all` | Dynamic tool selection metrics tracking how tools are selected when `mcpdynamic=true`. Shows usage of keyword matching, LLM-based selection (low-cost and main models), connection-level chooser fallbacks, and full catalog fallback. Includes stemming, synonym matching, n-grams, and fuzzy matching capabilities. |
| `tool_cache` | `hits`, `misses`, `total_requests`, `hit_rate` | Tool result caching metrics for explicitly cacheable MCP tools. Tracks cache effectiveness and provides hit rate percentage. |
| `mcp_resilience` | `circuit_breaker_trips`, `circuit_breaker_resets`, `lazy_init_success`, `lazy_init_failed` | MCP resilience and optimization metrics. Circuit breaker trips/resets track connection health management. Lazy initialization metrics show deferred MCP connection establishment when `mcplazy=true`. |
| `context_compression` | `prompt_context_selections`, `prompt_context_compressed`, `prompt_context_tokens_saved`, `goal_block_compressed`, `goal_block_tokens_saved`, `hook_context_compressed`, `hook_context_tokens_saved` | Automatic context compression activity. `prompt_context_selections` counts how many times compressed context was offered to the model; `*_compressed` counters increment when compression achieved >30% token reduction on the respective block; `*_tokens_saved` accumulate the tokens removed by compression across the session. |
| `system_prompt` | `system_prompt_builds`, `system_prompt_tokens_total`, `system_prompt_tokens_last`, `system_prompt_tokens_avg`, `system_prompt_budget_applied`, `system_prompt_budget_tokens_saved`, `system_prompt_examples_dropped`, `system_prompt_skill_descriptions_dropped`, `system_prompt_tool_details_dropped`, `system_prompt_planning_details_dropped`, `system_prompt_skills_trimmed`, `system_prompt_last_meta` | System prompt construction and budget trimming. `system_prompt_builds` counts total builds; `*_tokens_*` track token cost (total, last, computed average). When the prompt exceeds `systempromptbudget`, `system_prompt_budget_applied` increments and `system_prompt_budget_tokens_saved` records savings. Each `*_dropped` counter records how many times that section was omitted (priority order: examples → skill descriptions → tool details → planning details). `system_prompt_skills_trimmed` counts trims of individual skill bodies. `system_prompt_last_meta` is the raw metadata object from the most recent build (useful for debugging budget decisions). |
| `per_tool_usage` | `<toolName>.calls`, `<toolName>.successes`, `<toolName>.failures` | Per-tool call statistics. Keys are tool names; each entry tracks total invocations, successful completions, and failures. Useful for identifying flaky or heavily-used tools. Only tools that have been invoked at least once appear in this map. |
| `delegation` | `total`, `running`, `completed`, `failed`, `cancelled`, `timedout`, `retried`, `remote_poll_retries`, `remote_outcome_unknown`, `remote_cancel_failures`, `worker_hint_used`, `worker_hint_matched`, `worker_hint_fallthrough`, `workers_total`, `workers_static`, `workers_dynamic`, `workers_healthy` | Subtask delegation metrics (when `usedelegation=true`). `retried` counts confirmed execution retries; remote observation retries do not resubmit a goal. `remote_outcome_unknown` marks a remote task whose result could not be observed after bounded retries, and `remote_cancel_failures` records failed best-effort cancellation requests. `cancelled` is the local lifecycle result; a cancellation request cannot undo side effects already completed by a remote worker. Worker pool counters reflect current composition and health. For per-subtask average duration and max nesting depth, call `agent._subtaskManager.getMetrics()` directly. |
| `deep_research` | `sessions`, `cycles`, `validations_passed`, `validations_failed`, `early_success`, `max_cycles_reached` | Deep research mode metrics (when `deepresearch=true`). `sessions` counts research sessions started; `cycles` accumulates all research-and-validate cycles run across sessions. `validations_passed`/`validations_failed` split LLM validation verdicts. `early_success` counts sessions that passed validation before exhausting cycles; `max_cycles_reached` counts those that hit the cycle limit without passing. |
| `history` | `sessions_started`, `sessions_resumed`, `files_kept`, `files_deleted`, `files_deleted_by_period`, `files_deleted_by_count` | Console conversation history metrics. Tracks new vs resumed console sessions, how many history files were kept, and how many were pruned overall, by age rule, or by count rule. |

These counters mirror what is exported via `ow.metrics.add('mini-a', ...)`, so the same structure appears in Prometheus/Grafana when scraped through OpenAF.

Example:

```javascript
var agent = new MiniA()
agent.start({ goal: "List files", useshell: true })
log(agent.getMetrics())
```

To poll the OpenAF registry directly, use `ow.metrics.get("mini-a")` from another job or expose it through your usual monitoring bridge.

### Per-Session Cost Statistics

`MiniA.getCostStats()` returns a per-run cost breakdown separated by model tier. Unlike the global counters in `getMetrics()`, this snapshot resets at the start of each `start()` call, making it suitable for billing or budgeting per individual goal:

```javascript
var agent = new MiniA()
agent.start({ goal: "Analyze logs", lcbudget: 50000 })
log(agent.getCostStats())
// Example output:
// {
//   lc  : { calls: 12, totalTokens: 38200, estimatedUSD: 0 },
//   main: { calls: 2,  totalTokens: 4800,  estimatedUSD: 0 }
// }
```

The `estimatedUSD` field is reserved for future cost estimation integration and is currently always `0`.

## Related Documentation

- **[Quick Reference Cheatsheet](CHEATSHEET.md)** - Fast lookup for all parameters and common patterns
- **[Performance Optimizations](docs/OPTIMIZATIONS.md)** - Built-in optimizations for token reduction and cost savings
- **[Delegation Guide](docs/DELEGATION.md)** - Hierarchical task decomposition with local and remote delegation
- **[What's New](docs/WHATS-NEW.md)** - Latest performance improvements and migration guide
- **[MCP Documentation](mcps/README.md)** - Built-in MCP servers catalog
- **[Virtual Skills](docs/VIRTUAL-SKILLS.md)** - Wiki-backed skill library: search/recommend/open/read a large skill corpus without loading it into context (`useskillswiki`, `mcp-skills.yaml`)
- **[Creating MCPs](mcps/CREATING.md)** - Build custom MCP integrations
- **[External MCPs](mcps/EXTERNAL-MCPS.md)** - Community MCP servers
- **[Contributing Guide](CONTRIBUTING.md)** - Join the project

## Working Memory (Structured Runtime State)

Mini-A now maintains a managed memory model backed by `MiniAMemoryManager`:
- `state.workingMemorySession` (session-local memory; persisted via `memorysessionch` or namespaced key in `memorych`),
- `state.workingMemoryGlobal` (durable memory loaded/saved via `memorych`),
- `state.workingMemory` (resolved view used by runtime prompts).

### How The Parameters Map To Memory

Mini-A exposes one structured working-memory system. The common memory types are implemented by combining that system with different scopes and persistence settings:

| Memory type | What it means in Mini-A | Main parameters |
|-------------|--------------------------|-----------------|
| Working memory | The live structured store the agent reads and writes during a run | `usememory`, `memoryinject`, `memorymaxpersection`, `memorymaxentries`, `memorycompactevery`, `memorydedup` |
| Episodic memory | Session-scoped state for a specific conversation or run | `memorysessionid`, `memoryscope=session|both`, `memorysessionch` |
| Semantic memory | Durable knowledge the agent can reuse across runs | `memorych`, `memorymd=true` for markdown records, `memoryscope=global|both`, `memorypromote`, `memorystaledays`, `usememorywrite` |
| Procedural memory | Instructions and workflow rules that tell Mini-A how to behave | `agent`, `mode`, skills, AGENTS.md, prompts; not a dedicated memory store |

`memoryuser=true` is the convenience preset for both global and session working memory. `memoryusersession=true` is the session-only version.

### Schema

```json
{
  "schemaVersion": 1,
  "sections": {
    "facts": [],
    "evidence": [],
    "openQuestions": [],
    "hypotheses": [],
    "decisions": [],
    "artifacts": [],
    "risks": [],
    "summaries": []
  }
}
```

Each entry carries metadata (`id`, `value`, timestamps, `status`, optional `provenance`, optional `evidenceRefs`, optional `tags`, and stale/unresolved flags).

### Durable Knowledge (`memory_write`)

By default, almost every memory write is runtime bookkeeping — tool observations, run outcomes, validated tool-call contracts. None of that is knowledge the model chose to remember. When `usememory=true` and `usememorywrite=true` (the default), the model also gets a **`memory_write`** action for deliberately recording durable, typed knowledge. In practice the model rarely calls it unprompted, so Mini-A also runs an automatic **reflection pass** (`memoryreflect`, see below) at the end of a successful run that writes durable memories on the model's behalf, through the same path and the same promotion rules.

```json
{
  "thought": "The user always wants commits squashed before merging",
  "action": "memory_write",
  "params": { "kind": "preference", "value": "Always squash commits before merging to keep history clean", "tags": ["git", "workflow"] }
}
```

`memory_write` params:
- `kind` (required) — one of:

  | kind | Holds | Section |
  |------|-------|---------|
  | `preference` | What the user/team wants, and how | `decisions` |
  | `environment` | How this machine/repo/service is set up | `facts` |
  | `procedure` | A validated how-to (peer of the runtime's own `tool-contract` entries) | `decisions` |
  | `pitfall` | Negative knowledge — what failed and why | `risks` |
  | `reference` | A pointer to a doc, URL, or wiki page | `artifacts` |

- `value` (required) — the knowledge to remember.
- `key` (optional) — a stable identifier; when omitted, one is derived from `kind` + a slug of `value` so repeated writes refresh the same record instead of duplicating it.
- `tags` (optional array) — free-form labels, used by `memory_search`'s scorer.
- `ttlDays` (optional) — expire the record after N days.

**Writes are session-scoped (or written straight to global under `memoryscope=global`, where no session store exists) and reach global storage as an unconfirmed candidate, gated before becoming trusted.** A `memory_write` call can be driven by untrusted tool output (a web page, an MCP response), so a single call is never enough to plant a permanent, trusted global "fact": on promotion, a model-authored (`provenance.source==="model"`) entry lands in the global store with `status:"candidate"` and `meta.confirmedBy` listing the writing session, expiring after `memorycandidatedays` (default `30`) if never confirmed again. A **different** session writing the same key activates it (`status:"active"`, `confirmCount` reflecting the number of distinct confirming sessions, expiry cleared); the same session repeating its own write only refreshes the candidate's value, it cannot self-confirm. Candidates are still eligible for injection (see "Context Injection" below) but rendered with an `unconfirmed` label so the model knows to verify before relying on them. Durable kinds promote regardless of `memorypromote` (so `pitfall`→`risks` and `reference`→`artifacts` promote even though those sections aren't in the default promote list), but always subject to the candidate gate above. `usememorywrite=false` disables the `memory_write` action entirely; `memorywritemax` (default `20`) caps model-initiated writes per run (the reflection pass has its own 5-item-per-run cap and does not count against it).

### Lifecycle Hooks

When `usememory=true`, Mini-A initializes memory stores at run start and resolves reads using:
- `memoryscope=session`: read session memory only,
- `memoryscope=global`: read global memory only,
- `memoryscope=both`: read session first, then global fallback (session entries win on conflicts).

**Write routing under `memoryscope=both`**: when a dedicated `memorysessionch` is configured, default runtime writes go to the session store. When only `memorych` is set (no dedicated session channel), writes go to the global store for backward compatibility. Use `_memoryAppend(..., { memoryScope: "session" })` or `{ memoryScope: "global" }` to force a specific target regardless of routing rules.

**Session persistence**: if `memorysessionch` is set it is used as a dedicated channel (option A); otherwise, if `memorych` is set, session memory is persisted to the same channel under key `session::<sessionId>` (option B).

**Auto-promotion and staleness**: Mini-A finalizes memory on every run exit, including a missing final answer or an exception. When `memorypromote` is non-empty, it promotes configured session sections to global storage. Keyed records such as validated tool contracts are replaced by key so the latest shape wins; other records use refresh-or-append. After promotion, if `memorystaledays > 0`, a sweep marks old global entries `stale=true`. Stale entries remain visible but are deprioritized and evicted first when compaction runs.

Mini-A then updates memory incrementally after:
- planning generation/critique,
- tool calls,
- shell execution,
- validation cycles,
- delegated subtask completion,
- final answer synthesis.

### Reflection

The model rarely calls `memory_write` on its own mid-task, so a cold `usememory` store tends to stay cold. `memoryreflect` (default `true` under `usememory=true`) closes that gap: at the end of a **successful** run that made at least `memoryreflectmin` (default `2`) tool/shell calls, Mini-A makes one extra LLM call — using `memoryreflectmodel`/`OAF_REFLECT_MODEL` if configured, else the low-cost model if one is set, else the main model, always as a bare instance with no conversation history attached — asking it to extract 0-5 durable memories (same `kind`s as `memory_write`) from the goal, final answer, tools used, errors seen, and recent actions. Each candidate entry is validated before it can reach memory: kind must be one of the five `memory_write` kinds, value length 10-400 chars, no near-duplicate of the goal or final answer (so it can't just restate the task), no obvious secret pattern, and an optional `supersedes` key is honored only when it names a durable-memory key that was actually shown to the model in the prompt (never a tool-contract key). Accepted entries are written through the same `memory_write` path (provenance `event:"reflection"`, bypassing `memorywritemax`) and therefore follow the same session→candidate→active promotion described above. Reflection never runs on a missing-final-answer, error, or shutdown exit, and a failure in the reflection call itself is always swallowed — it never fails the goal; synchronous reflection can delay completion.

### Context Injection and `memory_search`

`memoryinject` controls how much of working memory reaches the model automatically, and defaults to `relevant` when `usememory=true` (explicitly passing `summary` keeps the older behaviour byte-for-byte):

- **`summary`** — the step context carries only a compact section-count map, e.g. `workingMemory:{facts:12,decisions:3}`. Nothing is auto-injected; the model must call `memory_search`.
- **`relevant`** (default under `usememory=true`) — same lean state block, **plus** a one-time block of goal-relevant durable memory injected into the system rules at run start (mirrors how validated tool-call contracts are injected), so the model doesn't have to guess to search for what it already knows. Only durable `memory_write`/reflection kinds are eligible — runtime bookkeeping (tool observations, run outcomes, validated-but-non-durable entries) is never auto-injected. Stale and superseded entries are excluded. Selection is **score-ranked across all sections** (not a fixed slice per section in a fixed section order), stopping at whichever of `memoryrelevantcap` (default `8` entries) or `memorybudget` (default `1500` tokens) is hit first; each value is truncated to 300 characters. Unconfirmed candidate entries are included but rendered with an `unconfirmed` label. On a cold store with no durable records this costs nothing.
- **`full`** — every compact entry is embedded in every step prompt (the pre-`relevant` behaviour for users who want the whole store visible at all times). `memory_search` stays available in this mode too.

`memory_search` is available in all three modes for on-demand lookups beyond what was auto-injected:

```json
{
  "thought": "I need to recall what decisions were made about authentication",
  "action": "memory_search",
  "params": { "query": "authentication decision", "section": "decisions", "limit": 5 }
}
```

`memory_search` params:
- `query` (required unless `id` is given) — keyword string matched against entry values
- `section` (optional) — restrict to one section (`facts`, `decisions`, `evidence`, `openQuestions`, `hypotheses`, `artifacts`, `risks`, `summaries`)
- `limit` (optional, default `5`) — max results per section before the token budget below applies
- `id` (optional) — skip search and fetch one specific entry's full (untruncated) value by id, e.g. after a truncated result
- `full` (optional boolean) — return full (untruncated) values for a query instead of the default 200-char preview

Results are keyword-scored — word/stem overlap (short all-caps/alphanumeric tokens like `S3`/`CI`/`k8s` are kept, not dropped), plus bonuses for key match, tag overlap, a tool named in the query, confirmation count, recency, and matching goal family; a `stale` and `candidate` penalty — then flattened and re-ranked across sections (not returned as a fixed slice per section) and rendered as TOON text, stopping once `memorysearchbudget` (default `1200` tokens) is reached; when results are cut off, a trailing note tells the model how many matches were omitted and to narrow the query or fetch one entry by `id`.

Tool output is retained as a keyed, bounded observation rather than a raw response. Repeating the same operation and target refreshes that record; large output remains in the existing temporary spill file. A successful call may create a validated procedural contract in `decisions` — recorded as the call's **parameter shape** (key names and coarse types, e.g. `{"query":"string:latest AWS outage…"}`) rather than the literal values, so a contract teaches structure without persisting arbitrary call content; short values are kept verbatim (up to 40 chars) for readability. Schema failures only create short-lived risks and never teach an invocation shape. On a tool failure, Mini-A also does a one-shot lookup of remembered pitfalls/procedures for that tool name and appends a short `[MEMORY]` hint to the failure's observation, once per tool per run.

### Extension Points

Runtime helpers available in code:
- `_memoryAppend(section, value, meta)`
- `_memoryUpdate(section, id, patch)`
- `_memoryRemove(section, id)`
- `_memoryAttachEvidence(section, id, evidenceId)`
- `_memoryMarkStatus(section, id, status, supersededBy)`
- `_memorySearch(query, { section, maxPerSection, kind, taskScope })` — keyword search across all active managers; returns `{ sectionName: [compactEntries] }`
- `_memorySearchScored(query, { section|sections, maxPerSection, kind|kinds, taskScope, toolNames })` — same search, returns `{ sectionName: [{score, entry}] }` for cross-section ranking; `_memorySearch` is a thin wrapper over this
- `_memoryWrite(params, args, opts)` — the `memory_write` action's implementation; session-scoped when a session store exists, else written straight to global; `opts.event`/`opts.bypassRunCap` are used by the reflection pass
- `_buildRelevantMemoryBlock(args)` — the goal-relevant, score-ranked, budget-capped durable-memory block injected under `memoryinject=relevant`
- `_upsertModelCandidateInGlobal(section, key, entry, sessionId)` — the session→candidate→active promotion primitive behind auto-promotion and global-only `memory_write`
- `_reflectRunMemory(args)` / `_validateReflectionEntries(raw, allowedKeys, goal, answer)` — the reflection pass and its output validator
- `promoteSessionMemory(section, ids)` (explicit session → global promotion)
- `clearSessionMemory(sessionId)` (session cleanup hook)

These wrappers keep state sync/persistence centralized (instead of ad-hoc direct writes).

### Markdown Persistence For The Durable Store

By default the durable (global) store persists to the `memorych` channel as JSON records. Setting `memorymd=true` switches the global store to Markdown strings in that same channel (session memory is unaffected — it stays on ordinary `memorych`/`memorysessionch` records, which fits its higher write frequency better):

```bash
# persisted session memory, via an explicit dedicated channel — needed for a memory_write
# candidate to ever *activate*: activation requires a second, different memorysessionid
# to write the same key, which can't happen if session memory resets every run
mini-a goal="..." usememory=true memorymd=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  memorysessionch='(name: mini_a_session_mem, type: file, options: (file: /tmp/js/session/mini-a-session.json))'

# global store is markdown, session memory is in-process only (no persistence across runs) --
# fine for read-only use of existing durable memory, and model-authored memory_write records
# still promote as candidates on their first write, but each run gets a fresh session id, so
# they can never be *activated* by a second sighting from that same (never-reused) session
mini-a goal="..." usememory=true memorymd=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))'
```

`memoryuser=true` can be combined with `memorymd=true`: it provides the global channel in which the Markdown strings are stored.

Layout:
```
$ch(memorych).set({ p: 'facts/<id>.md' }, { p: 'facts/<id>.md', md: '<markdown string>' })
$ch(memorych).set({ p: 'MEMORY.md' }, { p: 'MEMORY.md', md: '<markdown string>' })
$ch(memorych).set({ p: '.mini-a-memory-meta.json' }, { p: '.mini-a-memory-meta.json', md: '<json string>' })
```

Each record's `md` value is YAML front matter (every non-default field: `kind`, `key`, `status`, `tags`, timestamps, `confirmCount`, `stale`, `supersededBy`, `validated`, `taskScope`, `provenance`, `evidenceRefs`, `meta`, …) followed by the entry's `value` as the body. Records are only rewritten when their content actually changes, and a path for any entry no longer in the in-memory store is deleted on the next save. **This includes entries dropped by normal compaction** (`memorymaxpersection`, `memorymaxentries`): once an entry is evicted, its `.md` record is removed on the next save, the same as an explicit `_memoryRemove`. Loading skips records with missing or unparsable front matter (with a warning) rather than failing the whole load.

`memorymd=true` changes only the global record format in `memorych`. It also works with `mini-a dream=true` (the memory dream backs up the pre-dream state beneath the `.predream-<timestamp>/` channel path) and with the `/memoryman` TUI.

---

## Wiki operations manager

Run `mini-a wikiman=true` (or `opack exec mini-a wikiman=true`) to select a wiki and use guided maintenance menus. To supply a target at launch:

```sh
mini-a wikiman=true wikiroot="/path/My Wiki" wikiaccess=rw usewikigraph=true
```

Inspection works without a model. Access defaults to `ro`; the manager requires an explicit root or configured backend and never silently selects the current directory. Configured mounts remain read-only. To maintain a mounted wiki, explicitly configure its root/backend as the primary with `wikiaccess=rw`.

**Browse & organize** is a file-manager style menu: walk folders, mark pages or folders (`[x]`), move to another folder (*Move N marked here*), delete the marked items, rename a page and create folders (*New folder here* writes `<folder>/index.md`). Marks survive navigation, so mark, walk to the destination and move. One page uses `wiki.move`/`wiki.delete`; several items or any folder use one previewed, snapshotted transaction (`wiki.selectionPreview`/`wiki.selectionMove`/`wiki.selectionDelete`, local filesystem wikis only; deletion requires typing `delete N items`). Folders are listed through their pages, so a bare directory without Markdown is not shown. The same operations run noninteractively, e.g. `ojob utils/wikiOps.yaml operation=wiki.folderCreate wikiroot="/path/My Wiki" wikiaccess=rw confirm=true params='{"path":"guides/new"}'`, and `wiki.selectionPreview` with `params='{"items":["a.md","b.md"],"to":"guides/new"}'` returns the `expectedRevision` that `wiki.selectionMove` requires.

Menus cover inspection and bounded reads/lint, managed page editing/moves/deletion, search and directory indexes, compaction, graph exploration/builds/exports, wiki Dream modes, ingestion and absorption/recovery. With only a primary wiki configured, the manager opens the operations menu directly. **Graph statistics (/graph stats)** uses the console statistics operation; stored graph file diagnostics are listed separately. Session settings and mount attachments are temporary. Unavailable actions explain their backend/access requirements. Within each category, toggle **Advanced options** for operation options or **Session → Adjust session settings** for connection and graph settings. Enter `/back` at text prompts to cancel; menus include Back/Exit.

Menu options use emoji labels and the standard Mini-A green/pink branding. Categories stay open after an operation, with the last operation first for quick repeats. Advanced options are off by default and can be toggled within the category. Unavailable actions show their reason when selected. Running/completed/failed headings and elapsed time accompany compact result previews; **Show last result details** and session history retain full output. Compaction retains its complete preview before approval. Terminal-width dashed separators distinguish results, replay commands, and the current-wiki summary; the summary uses compact SLON with yellow double side lines, a pale cream background, and black text. **Show last command line** displays the command for the latest operation on demand, in dark-gray italic text without side lines or surrounding parentheses, with shell continuations between arguments for easy copying. History/export retains the plain command. The command uses the same dispatcher. The printed command changes to the package directory with `cd`, so it can be pasted from another working directory. From the checkout/package directory, the equivalent direct invocations are:

```sh
ojob utils/wikiOps.yaml operation=wiki.lint wikiroot="/path/My Wiki"
ojob utils/wikiOps.yaml operation=wiki.reindex wikiroot="/path/My Wiki" wikiaccess=rw confirm=true
```

Writes require review and `confirm=true` in noninteractive runs. Reorg asks two default-No questions: confirm the target/objective/limits, then acknowledge an external recovery point and authorize live edits. The runner also requires `backupconfirmed=true dreamwikireorg=true dreamwikiapproval=auto`. Optional `dreamwikiinstructions` appends guidance to the existing reorg goal; tool restrictions remain in effect. Replaying a command reproduces configuration, not necessarily the same LLM edits.

Compaction previews first and requires confirmation that other readers/writers have stopped (`params='{"dryRun":false,"offline":true}'`). A failed or interrupted mutation may leave partial changes. Ingestion recovery discard and absorption plan delete/cancel do **not** undo written pages. Use their existing recovery actions; reorg has no general rollback.

Under **Pages & structure**, **Move/rename folder** and marked moves recognize a virtual skill folder by its `skill.md` metadata. They use the [skill move review](docs/VIRTUAL-SKILLS.md#move-skills-between-folders), including declared resources, reference updates, empty-folder cleanup and optional saved Git destination changes. Renaming a folder keeps the skill name and ID. New interactive skill imports default to **Preserve source hierarchy**. Saved selections keep their layouts.

Ordinary folder moves and **Delete folder** include all Markdown pages (including `index.md`), attachments, nested folders and empty directories. Review any affected skills before confirming. Moving or renaming a parent folder updates nested skill references. To redirect future imports, opt in to updating saved Git destinations and select the names that should follow the move. Each retains its relative subfolder. In oJobs pass `updateGitDestinations` in both the preview and move requests. See [WikiOps examples](docs/VIRTUAL-SKILLS.md#move-a-batch-with-wikiops). Folder operations that would split a skill from its declared resources are blocked. Select a local writable primary wiki. The preview shows source/destination, page/file/folder counts and incoming links. Rename is a move to another name; the destination's parent must already exist. Existing destinations are rejected: there is no merge, overwrite or redirect stub. Root operations, symlinks, protected engine state, mounted/read-only wikis and non-filesystem backends are rejected.

Moves rewrite page links, relative attachment references and ingestion ownership in one transaction. Other file bytes are preserved. Deletion requires typing the exact source path and leaves incoming links in surviving pages for lint to report. A revision check rejects edits made after the preview; preview again before retrying. All files are preflighted under the shared wiki writer lock before a verified full snapshot is created. Search, navigation and enabled graph data publish once after the changes; valid unchanged semantic evidence is retained.

A failed or interrupted folder transaction keeps `.mini-a-wiki-folders/pending.json` and blocks subsequent writers, ingestion and maintenance. The journal identifies a verified snapshot beside the wiki at `<wikiroot>.mini-a-folder-recovery/<recovery-id>`. Stop other readers, choose **Restore pending folder snapshot**, and enter the exact recovery ID. This rolls the entire wiki back to the snapshot, including attachments, empty directories, ownership and indexes; reopen the wiki afterward. Snapshots remain on disk after success or rollback and are not automatically pruned. Do not remove an unresolved journal or its snapshot. In Studio, Activity links the operation to its verified snapshot, which can also be restored through the existing snapshot workflow.

Noninteractive callers use the same preview and revision gates:

```sh
ojob utils/wikiOps.yaml operation=wiki.folderPreview wikiroot="/path/My Wiki" params='{"from":"guides","to":"archive/guides"}'
ojob utils/wikiOps.yaml operation=wiki.folderMove wikiroot="/path/My Wiki" wikiaccess=rw confirm=true params='{"from":"guides","to":"archive/guides","expectedRevision":"<preview revision>"}'
ojob utils/wikiOps.yaml operation=wiki.folderDelete wikiroot="/path/My Wiki" wikiaccess=rw confirm=true params='{"from":"guides","expectedRevision":"<deletion preview revision>","confirmation":"guides"}'
```

For a deletion preview, omit `to`. Recovery uses `operation=wiki.folderRestore params='{"id":"<recovery-id>"}'` with `wikiaccess=rw confirm=true`.

Page editing imports a content file or opens `editor=` / `$EDITOR` (default `vi`) without invoking a shell. The reviewed content is snapshotted in a temporary file. **Session → Run history / export** saves a sanitized JSON run record; page-write exports also preserve the content next to the record. Unexported editor snapshots are removed on exit. No connection profiles or history are saved automatically.

For a complete reconstruction from existing Markdown, select **Fully rebuild graph and index** in the wiki manager's **Indexes & storage** menu, or run:

```bash
mini-a dream=true dreammode=wiki dreamwikimode=rebuild usewiki=true wikiroot=/path/to/wiki wikiaccess=rw
# Batch wrapper: creates a pre-dream backup; keeps model enrichment off.
ojob utils/wikiDream.yaml wikiroot=/path/to/wiki dreamwikimode=rebuild mode=none semantic=false compact=false
```

This is an expensive opt-in. Stop external readers and writers first. The full index is republished atomically, then the entire graph is reconstructed. Repeat the same command to resume an incomplete run: completed graph enrichment is reused, while an interrupted index phase restarts. Changes to wiki content invalidate a completed index checkpoint. Source pages are preserved. `dryrun=true` previews the request without starting it. Add `wikigraphsemantic=true` to the direct command (or `semantic=true` to the batch wrapper) to permit bounded model enrichment; model calls otherwise default off. Model work uses the existing graph budgets and checkpoints. The operation requires a writable filesystem wiki.

Commands refer to sensitive argument values through `MINIA_WIKIOPS_<ARGUMENT>` environment variables, listing the required variables without printing their values. Existing `OAF_MODEL` configuration and saved model aliases remain usable. Launch modes such as `modelman`, `mcptest`, Dream, web, worker, and goal/exec cannot be combined with `wikiman=true`.

## Wiki Ingestion

`js/wiki/mini-a-ingest.js` turns an existing body of documentation into wiki pages. Discovery, filtering, chunking, the re-ingest ledger, writing and finalization are deterministic; distillation and image descriptions call the LLM.

**Sources**: a documentation folder, a git repository (local checkout or clone URL), or a web page URL. Folders and repositories may include Markdown, plain text, HTML, DOCX/DOC, XLSX/XLS, PPTX/PPT, RTF, PDF, PNG, and JPEG files. Other supported structured file types are read through oafp, including YAML, CSV, NDJSON, JSON, SLON, NDSLON, OpenMetrics, TOML, XML, INI, DSV and TOON. The type is auto-detected; `ingesttype=` overrides.

```bash
# a docs folder
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=/tmp/wiki

# a git repository (shallow-cloned to a temp dir, commit SHA recorded)
ojob mini-a-ingest.yaml ingestsource=https://github.com/OpenAF/mini-a wikiroot=/tmp/wiki

# see what would happen first
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=/tmp/wiki ingestdryrun=true
```

From the console (requires `usewiki=true wikiaccess=rw`):

```
/ingest ./docs
/ingest https://github.com/OpenAF/mini-a reference
/ingest ./docs dryrun
/ingest ./docs force
```

Run `/ingest` with no arguments (or `/ingest recovery`) to inspect pending
recovery. The console shows each original source, section, scope ID, affected
pages, and an exact resume command, then offers `resume <number>`,
`discard <number>`, `independent`, or `cancel`. A failed ingestion with a pending
journal opens the same choices. Older journals may lack source/section metadata;
their saved operations can still be resumed using the displayed recovery ID.

```text
/ingest recovery resume <id>
/ingest recovery discard <id>
/ingest "/path/New Docs" "New Section" independent
```

If ingestion reports `recovered ownership differs` after committing pages and
the manifest, preserve the pending journal and use its resume command after
resolving the mismatch or updating Mini-A. Verification ignores JSON object-key
order but still rejects changed values, missing fields and reordered chunks;
the error identifies the differing field without printing source content.
Empty or unreadable source files are reported separately and do not prevent
successfully applied pages from being finalized.

With retrieval V2 enabled, finalization normally updates the existing serving
generation incrementally. If its parser or lexical contract is incompatible,
finalization rebuilds the search index from the current wiki Markdown. Other
publication failures remain reported and keep recovery pending. Recoverable derived corruption
can trigger one authoritative rebuild from intact Markdown and ownership state.

Ingestion now retains durable checkpoints through page application, manifest commit,
current-generation verification, bundle export and cleanup. V2 verification opens a
fresh reader, validates the complete artifact closure and Lucene records/postings,
and compares the catalogue with authoritative pages. A healthy predecessor cannot
satisfy that check. Unchanged ingestion also verifies serving health before reporting
success. Ordinary readers can still use a validated predecessor when the current
pointer is damaged or missing; that fallback does not repair activation state.

Matching recovery is discovered before resolving or cloning the original source.
Saved writes can therefore finish when that source is unavailable; the result then
sets `recovery_only=true` and `sync_complete=false`. Source-dependent prune operations
retain their inventory and reappearance checks. Successful transformations are
checkpointed under `.mini-a-wiki-ingest/transforms/`; exact source, prompt and model
configuration matches can reuse them after interruption. A crash before the provider
response is saved can still require another model call.

Results expose `verification` and `progress`: `pages_committed`, `manifest_committed`,
`local_serving_verified`, `bundle_exported`, and `remote_delivery` (`unverified`).
Failures include a `diagnostic` with stage, stable code, retryability and next action.
New version-3 journals carry integrity and destination bindings; version-1/2 recovery
remains supported. Corrupt entries are individually listed and their unknown scope
blocks replay. No journal corruption, ownership conflict or external edit is silently
discarded to force recovery.

Configured exports are read back and checked against their checksums and hydration
limits before replacing the last accepted bundle. Preflight reports compressed and
expanded bytes, file count and configured limits. Export-only retries reuse a verified
generation; completion receipts avoid rewriting an unchanged accepted export. Export
does not establish that another service uploaded the file or that remote readers
received it. HTTP/S3 bundle refresh validates the cached closure before trusting
unchanged remote metadata and refetches damaged caches once per refresh attempt.
Retrieval source reports include artifact refresh status and cached timestamps.

Resume replays saved work and completes manifest/index finalization without
starting another ingestion or repeating source distillation. Configured graph
finalization still applies. Discard asks you to type
`discard <id>` and moves that journal into `.mini-a-wiki-ingest/discarded/`.
**Discard does not undo already-applied pages or mark unfinished work as
synchronized.** Later ingestion still reports ownership/manual-edit conflicts.

Independent ingestion preserves other pending journals and uses a separate file
under `.mini-a-wiki-ingest/journals/`. It blocks changes to pages reserved by
pending recovery. Resuming an older snapshot merges unrelated manifest records
from completed independent ingestions and rejects conflicting record changes
before writing pages. Pending pages remain excluded from retrieval across all
journals. The local writer lock still serializes ingestion and recovery writes;
this is not a distributed multi-writer feature.

For standalone jobs, set `ingestindependent=true` (default `false`). `force` does
not authorize independent ingestion or bypass recovery/ownership conflicts.
Read-only sessions can inspect recovery; resume/discard require write access and
are blocked in dry-run. A legacy prepared journal can be preserved for independent
ingestion only when its baseline can still be proven; that baseline is retained
separately under `.mini-a-wiki-ingest/baselines/`. Otherwise resume or explicitly
discard the old recovery first. Do not manually delete journals to dismiss errors.


| Argument | Type | Default | Description |
|---|---|---|---|
| `ingestsource` | string | - | Folder, git repository (path or clone URL), or page URL — **required** |
| `ingesttype` | string | auto | `markdown`, `repo` or `url` |
| `ingestsection` | string | source name | Wiki section ingested pages are written into |
| `ingestlayout` | string | `source` | New-page paths: `source` preserves sanitized directories; `flat` joins source directories with hyphens. Existing bindings stay in place. |
| `ingestinclude` | string | - | Comma-separated path fragments to include |
| `ingestexclude` | string | - | Comma-separated path fragments to exclude |
| `ingestchunkchars` | number | `24000` | Maximum characters per distillation chunk |
| `ingestmaxfilekb` | number | `512` | Sources larger than this are **skipped**, not truncated; raise it for large documents or images |
| `ingestconcurrency` | number | `4` | Parallel source distillations |
| `ingestdryrun` | boolean | `false` | Report what would be ingested without writing |
| `ingestindependent` | boolean | `false` | Allow a disjoint ingestion while preserving pending recovery |
| `ingestforce` | boolean | `false` | Re-ingest sources the ledger reports as unchanged |
| `ingestledger` | string | `<indexRoot>/.mini-a-wiki-ingest/ledger.json` | Ledger file path |

### Source folders and topic organization

Use `/ingest ./docs reference layout=source dryrun` to preview source folders, then remove `dryrun` to apply. The standalone equivalent is `ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=/tmp/wiki ingestlayout=source`. For example, `Guide/Setup.md` becomes `reference/guide/setup.md`; generated section indexes are kept separate from ingested source index pages. Sanitized path collisions receive a stable source-key suffix.

Layout affects new source mappings only. Existing ingested pages keep their destinations when layout changes. For newly written or refreshed pages, local Markdown page links are resolved against the current ingestion mappings, including pages relocated through wiki moves; anchors and external URLs are preserved. Unresolved page links are reported in `unresolved_links`. Code fences, inline code, and image links are left intact. Web-page URL sources retain their single-page naming. Asset copying and conversion of arbitrary HTML links are not included.

For semantic organization, use `/dream reorg topics`. It retains the approval gate: explicitly set `/set dreamwikiapproval auto` when ready to authorize the pass; `ask` reports that approval is required and `never` denies it. The wiki manager also offers the topic policy with its existing review and backup confirmations. Standalone callers can set `dreamwikimode=reorg dreamwikireorg=true dreamwikiapproval=auto dreamwikiorganize=topics` alongside their normal Dream/wiki configuration. The topic policy prefers existing sections and shallow groups of related pages, records uncertain moves, and accepts additional `dreamwikiinstructions`. It makes model calls only when explicitly invoked; ingestion never starts it automatically.

Wiki moves record verified link repairs and ingestion destinations in a structural journal at `<indexRoot>/.mini-a-wiki-move/journal.json`. Unchanged sources can then be skipped, while changed sources refresh at their organized destinations. Manual edits and Dream content rewrites still produce ownership conflicts; moving a page cannot authorize overwriting those edits. Prefer moves for organization and keep editorial additions in separate pages.

If a move is interrupted, repeat the wiki move or run writable ingestion to replay its journal. Dry-run ingestion reports pending structural recovery without applying it. Other writes are blocked until recovery completes. Replay verifies every affected page and the manifest; conflicting edits leave the journal for investigation. Local writers share the existing lock; separate machines writing a remote backend are not coordinated by that lock.

### How it works

1. **Recover and resolve** — resume unambiguously matching saved work, then detect the source type; shallow-clone remote repos to a temp dir and record the commit SHA.
2. **Discover** — walk for native text, HTML, document and image formats, then passive structured formats advertised by the installed oafp. Skip vendor directories (`.git`, `node_modules`, `target`, `build`, `dist`, `vendor`, `.venv`, `__pycache__`, …). `README*` and `docs/**` come first.
3. **Ledger** — skip sources whose content, transformation settings and resolved source links are unchanged (`ingestforce=true` overrides). Adding a previously missing link target refreshes referring pages; unrelated new sources do not. Older ledger records with resolved local links refresh once to establish tracking, under the normal budgets and ownership checks.
4. **Chunk** — split oversized sources on `##`/`###` boundaries (paragraphs when headingless).
5. **Distill** — one LLM call per source needing a fresh transformation, in parallel batches, producing `{title, description, tags, type, body}`. Persist successful responses for recovery; a failed batch does not repeat completed items.
6. **Write** — one source produces **one page**. Topic organization is available through explicit `/dream reorg topics`; deterministic maintenance uses `/dream wiki apply`.
7. **Finalize and verify** — regenerate indexes, publish search and graph updates, append to `log.md`, verify the active V2 generation, then validate and export any configured bundle before clearing recovery.

Office, RTF and PDF text extraction uses the `readDocument` utility and Tika (installed lazily unless preinstalled). Scanned PDFs need OCR, which is not enabled. PNG/JPEG descriptions use `inspectImage` and require a vision-capable `modelvisual` / `OAF_VISUAL_MODEL` (falling back to `OAF_MODEL`); image text is treated as untrusted source data. Empty or truncated extraction fails that source without writing a partial page. The input size limit applies to these files too.
For other passive structured formats, oafp parses the source into JSON shown in a fenced wiki page. NDJSON and NDSLON retain every record. Inputs that execute commands, query services or inspect the host are excluded from file ingestion even when oafp advertises them.

Ingested pages carry provenance front-matter: `source`, `source_ref` (commit SHA or origin), `source_hash` (sha1 of the ingested content) and `ingested`. A later ingest of a changed source overwrites the page, so record durable additions elsewhere.

A typical full cycle:

```bash
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=/tmp/wiki
opack exec mini-a -- usewiki=true wikiroot=/tmp/wiki wikiaccess=rw dream=true dreammode=wiki
```

---

## Dreams (Sleep Pass)

The dream pass is an LLM-powered off-line consolidation step.  Given the same memory channels and wiki settings used during a regular goal, it reorganises what the agent learned: merging duplicates, marking superseded entries stale, surfacing new cross-cutting insights, and producing a lint-clean wiki — all without touching the live agent loop.

Think of it as REM sleep for your agent: the active session ends, then the dream pass reorganises what was retained.

### When to run a dream pass

- After a long or iterative session where the agent appended many memory entries — the pass compacts redundancy without losing information.
- When the wiki has accumulated near-duplicate pages, broken links, or missing front-matter that accumulated across several agent sessions.
- On a nightly cron schedule to keep a shared team wiki clean.

### Dream pass modes

| Mode | Triggered by | What happens |
|------|-------------|--------------|
| Memory dream | `memorych` arg is set | Loads global (and optionally session) memory, calls the LLM to consolidate, writes back |
| Wiki dream | `usewiki=true` | Spawns a full MiniA agent with `wikiaccess=rw` that lints and fixes the wiki |
| Combined | Both args set | Both modes run in sequence |

### Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `memorych` | string | - | SLON/JSON global memory channel definition (required for memory dream) |
| `memorymd` | boolean | `false` | Store global memory as path-keyed Markdown strings in `memorych` |
| `memorysessionch` | string | - | SLON/JSON session memory channel |
| `memorysessionid` | string | - | Session namespace string — use the same value as `conversation=` during the goal |
| `auditch` | string | - | SLON/JSON audit channel — recent events are included as context to help surface insights |
| `maxauditrecords` | number | `200` | Maximum audit log entries included in the memory consolidation prompt |
| `usewiki` | boolean | `false` | Enable the wiki dream (requires `wikiroot`, `wikibucket`, or equivalent) |
| `wikiaccess` | string | mode-dependent | `auto` execution requires explicitly configured `rw`; other dream modes retain their existing writable configuration |
| `wikiroot` / `wikibucket` / `wikibackend` | string | - | Same wiki backend settings as the regular agent |
| `model` | string | - | SLON/JSON model config used for the memory consolidation LLM call |
| `dryrun` | boolean | `false` | Preview what would change without writing anything back |
| `dreamwikimode` | string | `apply` | Wiki dream mode: `auto`, `plan`, `apply`, `reorg`, `repair`, `reindex`, `rebuild`, `graph`, `indexes`, `ontology` |
| `dreammemorymode` | string | `apply` | Memory dream mode: `plan` or `apply` |
| `dreamwikidryrun` | boolean | `false` | Propose wiki changes without writing (opt-out of `apply`) |
| `dreamwikiapproval` | string | `ask` | Reorg approval mode: `auto`, `ask`, `never` |
| `dreamwikiorganize` | string | `none` | Explicit reorg policy: `topics` assesses topic folders even when lint is clean; `none` retains maintenance behavior |
| `dreamwikiinstructions` | string | _(none)_ | Additional operator guidance appended to the wiki reorg objective |
| `dreamwikireorg` | boolean | `false` | Allow structural reorg operations |
| `dreammaxsteps` | number | `40` | Total model-step budget for `auto` or agent-step budget for `reorg` |
| `dreamwikillm` | boolean | `true` | Allow semantic repairs in `auto`: configured decide handles bounded link choices, then the main model proposes remaining repairs; `false` runs deterministic repairs only |
| `dreamreport` | string | - | Optional file path to write JSON run report |
| `libs` | string | - | Extra comma-separated libraries to load |

### Memory dream internals

1. Channels are opened using the provided SLON/JSON definitions.
2. Global memory (and optionally session memory) is loaded via `MiniAMemoryManager.loadFromChannel`, or `loadFromMarkdownChannel` for the global store when `memorymd=true`.
3. If `auditch` is provided, the most recent `maxauditrecords` audit entries are loaded.
4. The LLM receives a system prompt describing the consolidation rules, the full memory snapshot, and the audit events.
5. Consolidation rules:
   - **MERGE** near-duplicate entries in the same section (keep the most informative value; preserve the earlier `createdAt`).
   - **MARK** superseded entries with `stale=true` and `supersededBy=<id-of-replacement>`.
   - **DROP** entries that are both `stale=true` and have a `supersededBy` that exists in the output.
   - **SURFACE** new cross-cutting insights as new `summaries` entries.
   - **PRESERVE** all IDs of retained entries unchanged; assign new 16-char hex IDs to new entries.
6. The consolidated snapshot is validated against the `MiniAMemoryManager` schema.
7. Unless `dryrun=true`, the pre-dream state is backed up — to a sibling namespace (`<ns>::predream-<ISO-timestamp>`) for ordinary channel records, or below `.predream-<ISO-timestamp>/` for Markdown channel records — then the consolidated snapshot is written back.
8. A summary is printed: entries before/after, dropped count, stale-marked count.

### Wiki dream auto mode

`/dream wiki auto` diagnoses a local wiki, resumes valid existing ingestion journals, repairs deterministic lint/navigation issues, explicitly rebuilds damaged retrieval artifacts, and asks the configured main model about remaining issues. The same coordinator runs in the terminal, Wiki Manager (`wikiman=true`, Dream → auto), Advanced web console (`webadvanced=true`, Dream → Wiki → Auto), and CLI:

```sh
mini-a dream=true dreammode=wiki dreamwikimode=auto \
  usewiki=true wikiroot=/path/to/wiki wikiaccess=rw \
  dreamwikillm=false dreamreport=/tmp/wiki-auto.json
```

When `modeldec` or `OAF_DECIDE_MODEL` is configured, auto first uses the decide API to choose among existing targets for ambiguous links and existing headings for invalid anchors. `modeldec` takes precedence; `usedecide=false` disables this acceleration. Decisions may defer, and invalid responses or provider errors fall back to the existing main-model proposals. Descriptions, merges, and broader organization still use their existing model paths. `dreamwikillm=false` disables both decide and generative repairs. Dry-run remains model-free.

Decision calls share `dreammaxsteps` with generative proposals and reserve one step for fallback; a one-step budget skips decide. Identical deferred requests are not retried within a run. Reports include `decision` counts (`calls`, `selected`, `fallbacks`), `duration_ms`, and sanitized fallback `reasons`. A selected repair is verified through fresh lint and retrieval checks before it counts as fixed. Logs name `dreamwikimode=auto dreamwikillm=true wikiaccess=rw` (console: `/dream wiki auto`) when semantic work remains, and name the existing reorg options for broader changes.

Wiki Manager previews by default and offers to apply automatic repairs; its advanced model/limits overrides accept `dreamwikillm=false`. Use `/dream wiki auto dryrun` or `dryrun=true` to inspect issues and repair candidates. Dry-run does not call a model, resume journals, back up files, publish indexes, or repair pages. Execution requires an explicitly configured `wikiaccess=rw`; invoking auto authorizes its supported repairs without further per-action prompts. Other dream modes keep their existing approval behavior.

Auto performs at most three repair/verification cycles and stops when no progress occurs. `dreammaxsteps` defaults to 40 total model requests; the three-cycle bound can stop it sooner. Each proposal receives at most 25 issues and 12 complete pages, with a 64,000-character page budget. The model has no tools: its proposed wiki writes, moves, duplicate merges and deletions are validated and applied by the coordinator. Missing models leave semantic issues unresolved after deterministic repairs. Healthy pages receive no speculative reorganisation.

Authoritative Markdown is inspected independently of retrieval. Corrupt metadata bindings and manifests trigger an explicit rebuild from those pages, without repairing hashes or using an older retrieval contract. Verification opens a new strict reader, opens content pages, probes search, reruns lint, and checks the enabled structural graph. Graph maintenance in auto does not make semantic extraction calls. Unsupported schemas/runtime capabilities, malformed frontmatter whose ownership cannot be established, unavailable pages, and persistent failures remain unresolved.

Auto preserves ingestion and absorption ownership by protecting owned pages from generic edits and structural changes. Ingestion recovery uses the journal's existing signature and manifest conflict checks. Auto also resumes a move-only journal or valid saved absorption plan through its owning recovery implementation, after backing up their state. Corrupt/conflicting journals stay in place. Multiple pending workflow types block auto when ordering cannot be proved and report explicit recovery actions.

Local writes share a reentrant `.mini-a-wiki-ingest/writer.lock` across manager mutations, ingestion, absorption, dreams and publication. Competing writers report busy. Before repairs, auto persists `backup.json` (original page/state contents and hashes) and `journal.json` under `.mini-a-wiki-maintenance/<run-id>/`, excluded from navigation and retrieval. Backup failure blocks repairs. Every page mutation records its expected before/after hashes and intended content, including link rewrites and originals involved in moves, merges and deletions. Derived serving artifacts are rebuilt from the backed-up authoritative data.

Stop in Advanced mode, or Escape at terminal operation/stream boundaries, requests cancellation. An in-flight non-streaming model request may finish before cancellation takes effect; its response is checked before writes. Interrupted/cancelled runs retain a pending marker and their backups. The next auto pass reconciles known journal boundaries before proceeding. External edits that disagree with the recorded hashes are preserved and reported as conflicts requiring manual review; auto does not overwrite them to force recovery.

The structured report includes `run_id`, `status`, `diagnosed_issues`, `attempted_actions`, `verified_fixes`, `unresolved_issues`, `backup_location`, and `verification` coverage. Search probes record `found` for ranked results. When bounded results omit a page, V2 verification checks its actual Lucene passage count and records `indexed` and `indexed_passages`; repeated titles alone do not trigger a rebuild. Status can be `noop`, `complete`, `partial`, `planned`, `blocked`, `cancelled`, or `interrupted`. `dreamreport` saves the report for CLI and console auto runs. A successful rebuild or model response alone does not count as a verified fix.

Auto is on-demand and local-directory-only. It does not mutate mounted/remote wikis or remote graphs, schedule work, or start automatically after ordinary operation failures. General maintenance disables bundle export; resuming ingestion can finish its configured export.

Recovery regression commands are `ojob tests/wikiIngest.yaml`, `ojob tests/dreams.yaml`,
`ojob tests/wikiAbsorb.yaml`, `ojob tests/wikiManager.yaml`, and `ojob tests/wiki.yaml`.
`python3 tests/wikiIngestRecoveryProcess.py` additionally tests nine abrupt JVM
termination boundaries and five checks against a disposable localhost HTTP server.
Use `--process-only` or `--http-only` to run either group explicitly; HTTP requires
permission to bind a local socket. These tests inject model responses and need no
provider credentials.

### Wiki dream internals

The following describes the pre-existing modes; auto follows the workflow above.

1. `usewiki=true` is required; these modes configure `wikiaccess=rw`.
2. `dreamwikimode=plan`, `dryrun=true` and `dreamwikidryrun=true` all run the same no-write proposal path.
3. Use `dreamwikimode=plan` for explicit mode selection; use `dryrun=true` when you want the generic safety flag (it also affects memory dreams).
4. Proposal output includes `new_tree`, `move_table`, `indexes_to_create`, `indexes_to_update`, and lint before/after summaries.
5. `dreamwikimode=apply` is the default. It performs safe non-structural index work and needs no extra write gate; use `dreamwikidryrun=true` to opt out.
6. `dreamwikimode=reorg` is structural and still gated: it requires `dreamwikireorg=true` and `dreamwikiapproval=auto`. It uses a bounded profile by default: `maxcontext=24000`, `contextguard=true`, `toolresultmaxinline=4096`, `readresultmaxmatches=20`, and `dreammaxsteps=40`. These values limit repeated prompt growth and oversized tool observations; an explicitly supplied value overrides only its corresponding default. The effective values and whether each came from the reorg default or an explicit argument are logged and included as `context_profile` in `dreamreport`.
6b. Every `apply` and `reorg` run finishes with a deterministic finalize pass: root and section `index.md` are regenerated from live page metadata, the metadata shards and full-text index are rebuilt, and the knowledge graph is rebuilt when `usegraph=true`.
6c. `repair`, `reindex`, `graph`, and `indexes` are isolated building blocks that `apply`'s finalize pass composes together — none of them call an LLM by default. `dreamwikimode=repair` runs only the deterministic lint fixer (no AGENTS.md upgrade, no index/search/graph finalize). `dreamwikimode=reindex` rebuilds only the Lucene search index (`wm.reindex()`, which also rebuilds its own lightweight internal graph-hint index). `dreamwikimode=graph` rebuilds only the `usewikigraph` knowledge graph (fails with `reason: "graph-failed"` when `usewikigraph` isn't configured). `dreamwikimode=indexes` unconditionally regenerates every section/root `index.md` from current directory structure, independent of what lint happens to flag.

6d. `apply` and `plan` default `wikigraphsemantic=true` whenever `usewikigraph=true` (an explicit `wikigraphsemantic=false` still opts out); `graph` and `reorg` leave it strictly opt-in. When semantic extraction runs, `MiniADreams` resolves an LLM the same way the memory dream does (`model=` or `OAF_MODEL`); if neither is configured it falls back to a deterministic regex/heuristic extractor instead of erroring, so the graph still gets semantic-style edges (provenance `AMBIGUOUS`) without an LLM call. `plan` is always model-free: its dry-run proposal includes a structural graph preview and reports requested semantic work separately through `semanticRequested`, `semanticExecuted: false` and `semanticOmissionReason: "model-free-dry-run"`. It neither creates/calls an LLM nor writes `graph.json`. This resolution applies the same way whether the dream pass was started from the CLI (`mini-a dream=true ...`) or an interactive console's `/dream apply`/`/dream plan`.
7. A `MiniAWikiManager` exposes hierarchy-aware `tree`, `browse`, `backlinks`, `move`, and `lint()` operations.
8. A full `MiniA` agent is spawned with `maxsteps=40` by default and the following goal:
   - Start with compact context and bounded lint results; inspect one affected issue/page at a time. Use `tree`/`browse` or backlinks only when targeted evidence requires them.
   - Apply only high-confidence category moves with `move`; skip uncertain relocations.
   - Create missing section indexes and fix index links for local pages and child sections.
   - For each near-duplicate pair: read both pages, merge content into the primary, delete or supersede the duplicate when confidence is high.
   - For each broken link: read and correct or remove the target.
   - For each missing front-matter page: add inferred `title`, `description`, `created`, `updated`.
   - For each heading hierarchy violation: fix heading levels.
   - For orphan pages (excluding `index.md` and `AGENTS.md`): add a link from `AGENTS.md` or the most related existing page.
   - Re-run lint and confirm zero errors and warnings remain.
9. The agent's final answer summarises `pages_moved`, `pages_changed`, `pages_deleted`, `indexes_created`, `issues_fixed`, and `skipped_uncertain_moves`.

### Standalone usage (`mini-a dream=true`)

Use `mini-a dream=true` with the same channel and model arguments used during the regular session:

```bash
# Memory dream — dry-run preview (no writes)
mini-a dream=true dryrun=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Memory dream — write consolidated state back
mini-a dream=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  auditch='(name: mini_a_audit, type: file, options: (file: /tmp/mini-a-audit.log))' \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Session memory dream (using memorysessionch + memorysessionid)
mini-a dream=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  memorysessionch='(name: mini_a_session_mem, type: file, options: (file: /tmp/js/session/mini-a-session.json))' \
  memorysessionid='research-2026' \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Memory dream against markdown records in the global memory channel
mini-a dream=true \
  memorymd=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Wiki dream
mini-a dream=true \
  usewiki=true wikiroot=/shared/wiki \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Combined memory + wiki dream
mini-a dream=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  usewiki=true wikiroot=/shared/wiki \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Non-interactive nightly wiki proposal + report artifact (no writes)
mini-a dream=true \
  usewiki=true wikiroot=/shared/wiki \
  dreamwikimode=plan \
  dreamreport=/var/log/mini-a/dream-wiki-plan.json \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Non-interactive safe wiki apply + report artifact
mini-a dream=true \
  usewiki=true wikiroot=/shared/wiki \
  dreamwikimode=apply \
  dreamreport=/var/log/mini-a/dream-wiki-apply.json \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Non-interactive structural reorg (explicit gates required)
mini-a dream=true \
  usewiki=true wikiroot=/shared/wiki \
  dreamwikimode=reorg dreamwikireorg=true \
  dreamwikiapproval=auto \
  dreamreport=/var/log/mini-a/dream-wiki-reorg.json \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Optional: raise only the limits needed for an unusually large reorg
mini-a dream=true usewiki=true wikiroot=/shared/wiki \
  dreamwikimode=reorg dreamwikireorg=true dreamwikiapproval=auto \
  maxcontext=32000 dreammaxsteps=60

# Non-interactive deterministic repair only (lint fixes, no index/search/graph work; no LLM)
mini-a dream=true usewiki=true wikiroot=/shared/wiki dreamwikimode=repair

# Non-interactive search index rebuild only (no LLM)
mini-a dream=true usewiki=true wikiroot=/shared/wiki dreamwikimode=reindex

# Non-interactive knowledge graph rebuild only (no LLM)
mini-a dream=true usewiki=true usewikigraph=true wikiroot=/shared/wiki dreamwikimode=graph

# Non-interactive index.md regeneration only (no LLM)
mini-a dream=true usewiki=true wikiroot=/shared/wiki dreamwikimode=indexes
```

### Console command (`/dream`)

The `/dream` slash command is available in interactive console sessions when at least one of `memorych` or `usewiki=true` was set at startup.  It is shown in `/help` whenever memory or wiki is configured.

| Command | Description |
|---------|-------------|
| `/dream` | Run memory dream + wiki dream (whichever are configured) |
| `/dream memory` | Run memory dream only |
| `/dream wiki` | Run wiki dream only |
| `/dream dryrun` | Dry-run both (no writes) |
| `/dream memory dryrun` | Dry-run memory dream only |
| `/dream wiki dryrun` | Dry-run wiki dream (proposal package, no writes) |
| `/dream wiki plan` | Explicit wiki proposal mode (same execution path as `dryrun` today) |
| `/dream wiki apply` | Safe wiki apply mode (enables write gate) |
| `/dream wiki reorg` | Structural wiki reorg mode (enables gates + auto approval in console) |
| `/dream wiki repair` | Deterministic-only wiki repair: lint fixes, no AGENTS.md upgrade, no index/search/graph finalize |
| `/dream wiki reindex` | Search-index-only rebuild: no lint, no repair, no graph rebuild |
| `/dream wiki graph` | Knowledge-graph-only rebuild (requires `usewikigraph=true`): no lint, no repair, no search reindex |
| `/dream wiki indexes` | Index.md-only regeneration: no lint, no repair, no search/graph rebuild |
| `/dream wiki ontology` | Ontology-only refresh (requires `wikiontology=true`): processes every changed page and counts what needs review, without editing pages or accepting proposals |

Sub-commands and `dryrun` complete with Tab.

### Combining with regular sessions

```bash
# 1. Start a session with persistent memory and a shared wiki
mini-a \
  usememory=true memoryuser=true \
  usewiki=true wikiaccess=rw wikiroot=/shared/wiki

# 2. Work on goals interactively...

# 3. When done, consolidate from the console
mini-a ➤ /dream

# Or consolidate in a separate invocation (e.g. a nightly cron)
mini-a dream=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: ~/.openaf-mini-a/memory-global.json))' \
  usewiki=true wikiroot=/shared/wiki \
  model='(type: anthropic, model: claude-sonnet-4-6)'
```

### Programmatic API

```javascript
loadLib("mini-a-dreams.js")

var runner = new MiniADreams({
  memorych: '{"name":"my_memory","type":"file","options":{"file":"/tmp/memory.json"}}',
  model:    '{"type":"anthropic","model":"claude-sonnet-4-6"}'
}, log)

// Run memory dream only
var result = runner.dreamMemory()
// result: { ok: true, results: { global: { ok, before, after, staleMarked } } }

// Run wiki dream only
var wikiResult = runner.dreamWiki()
// wikiResult: { ok: true, result: "<final-answer-excerpt>" }

// Run both
var overall = runner.run()
// overall: { ok: true, memory: {...}, wiki: {...} }

// Inject a stub LLM for testing
runner._setLlm(myStubLlm)
```
# Wiki incremental ingestion

Use `ingestmode=auto` (the default) to normalize well-structured Markdown without model
tokens; choose `normalize`, `raw`, or `distill` explicitly when needed. Wiki state is private
to `.mini-a-wiki-state/manifest.json` and tracks section hashes, allowing a small edit to reuse
unchanged chunks. `wikillmbudget` and `wikiingestbudget` defer over-budget enrichment. A nonnegative `wikiingestbudget` overrides the fallback
`wikillmbudget`; `wikimaxprompttokens=0` (the default) tries the full source first,
then splits and synthesizes on a recognized model context-limit error. A positive
`wikimaxprompttokens` is a hard prompt cap. `wikiingestmaxcalls=32` limits model
calls per source; 0 permits only the first attempt. Failed recovery leaves the
previous page intact. The current dream runner does not enforce `wikidreambudget`;
use `dreammaxsteps` for auto/reorg steps. See [wiki limits](docs/WIKI.md#model-prompt-and-operation-limits).
`/dream plan` is always zero-LLM and returns estimates.
# Adaptive orchestration

`orchestration=manual` is the default and preserves the current behavior.
`orchestration=auto` applies goal-complexity and risk heuristics to the existing
planning, advisor/model-strategy, and evidence-gate controls. A configured decision
model may refine ambiguous complexity and assist bounded execution decisions.
Explicit flags such as `useplanning=false`, `modelstrategy=default`, and
`evidencegate=false` always win. Auto decisions are available through the
existing trace sink as structured `orchestration_decision` records.

`orchestrationcontext=auto` treats console and web sessions as interactive and
direct jobs and workers as batch. Set it to `interactive` or `batch` to override
this. Automatic strategy selection does not select supervised for interactive
sessions; batch selection requires a complex execution goal, a deliverable and
a verification signal. An explicit supervised strategy or contract and a resumed
supervised run still take precedence.

# Evaluation suites

Run a YAML or JSON evaluation suite with the normal Mini-A entry point:

```bash
mini-a eval=true evalfile=evals/core.yaml
```

Each scenario requires `goal` and may include `args` (normal Mini-A arguments),
`setup.context`, `setup.conversation`, `expected` answer/metric assertions, `assertions`, `llm_judge`,
and `limits` (`cost`, `tokens`, `steps`, `time`). The runner writes a versioned
machine-readable report with scenario events and normalized metrics. It only
reports provider token fields Mini-A received; unknown cost remains unset.

A scenario may define a `variants` array. Each named variant merges its `args`
over the scenario and may override setup, expectations, assertions, limits,
regression policy, or judge settings. This makes one replay run as a Phase 1,
Phase 2 shadow, and Phase 2 active matrix without duplicating the fixture. The
report includes within-scenario `variant_comparisons`, using `phase1` or
`baseline` as the comparison base when present.

`setup.conversation` accepts either a provider-conversation array or an envelope
containing a `c` array. The evaluator materializes it under a scenario-owned
temporary directory, passes its path through the normal `conversation=` flow,
captures final metrics, and removes the fixture plus any History VM sidecar.
This supports reproducible long-context replays without committing generated
conversation journals.

For generated long-history workloads, `setup.repeatHistory` accepts `count`
(1–1000) and `messages`; `{{iteration}}` in those messages expands to the
zero-based repetition number. Repeated messages precede `setup.conversation`.
`setup.contextObjects` accepts source fixtures with `kind`, `key`, `content`,
optional `metadata` and `count` (up to 1000). These populate only Phase 2's
episodic source index after initialization, not durable wiki or semantic memory.

When History VM is active, reports also include `metrics.history_vm` with
ContextObjects considered/selected, L0-L4 selections, rehydrations, candidate
and materialized tokens, budget utilization, effective-context ratio, and the
latest Phase 2 shadow or active projection. Cumulative work is calculated from the run
delta; latest projection gauges are read from the final snapshot. The flat
`shadow_actual_tokens`, `shadow_projected_tokens`, and
`shadow_expected_savings` fields make baseline comparisons convenient while
remaining explicitly predicted rather than provider-billed token savings.
Active reports separately expose `active_context_input_tokens`,
`active_context_output_tokens`, and `active_context_tokens_saved`.

Use `evalout=/tmp/eval.json` to save a report, `evalwritebaseline=evals/base.json`
to create a baseline, and `evalbaseline=evals/base.json` to detect success or
tool-failure regressions. A scenario may also set `regression` maximum deltas
(for example `elapsed_ms` or `input_tokens`) to make resource regressions
explicit. CI-safe tests use an injected deterministic agent;
the CLI uses the configured model and therefore requires normal model setup.
Set `llm_judge: { enabled: true }` for an opt-in isolated judge call; tests can
instead inject `judgeFn` and remain fully deterministic.

## Comparing outcomes with and without skills

Run the isolated paired example explicitly with your configured `OAF_MODEL`:

```bash
ojob examples/eval-skills-ojob.yaml output=/tmp/skills-pair-01.json
# Optional second experiment; requires OAF_DECIDE_MODEL:
ojob examples/eval-skills-ojob.yaml decide=true reverse=true output=/tmp/skills-pair-02.json
```

The example creates temporary baseline/treatment trees and removes them in
`finally`. Both variants expose the same skills interface and use the same task,
model settings and budgets. Only treatment contains the ledger-checking skill;
all ledger facts and rules are in the shared task. An unrelated `ready` task
checks unnecessary activation. The baseline uses `useskills=true`: disabling a
flag alone is not isolation. Canonical per-variant `fileallow` denies the other
tree, home defaults, bundled skills and plugin contributions. Preflight checks
actual discovered roots, available skills and utility names. The live agent's
initialization repeats those checks. General utilities, shell, wiki, external
MCP configuration, delegation, automatic AGENTS.md, memory and history VM are
disabled; each scenario uses a fresh agent and no conversation or profile.

`extraskills` adds roots; it does not replace defaults or bundled/plugin roots.
Likewise, redirecting `homedir` alone does not redirect every home-skill lookup.
The example verifies both source availability and denial of baseline access to
the treatment skill. Do not remove its file policy when adapting the example.
Configured main/low-cost models are shared across variants; record those model
identities from `metrics.model_usage` when comparing runs.

Normal discovery sets `skillsautosearch=false`, making no additional selector
calls. `decide=true` adds a separate paired experiment with `usedecide=true` and
`skillsautosearch=true` in both variants. Existing automatic selection prefers
Decide, then follows the existing low-cost/main fallback. Compare skill effects
within each policy pair; comparing treatment across policies measures selection
policy differences. A baseline with no candidates may make no selector calls.
`skills.selection_calls` includes fallback attempts; general `decision_calls`
cannot be attributed entirely to skills. No judge runs in this example.

Task correctness remains in ordinary answer assertions. `skill_diagnostic`
records expected retrieval and observed loads outside those assertions. Review
activation separately: relevant treatment should retrieve content, and the
unrelated task should not. More loads, a skill name in an answer, or a successful
read do not demonstrate adherence or quality uplift. No combined skill-value
score is calculated. The existing semantic skill suite (`evals/skills.yaml`)
also includes explicit invocation diagnostics; these do not substitute for
normal discovery testing.

Reports retain `raw.skills` and `skill_activity`, and add `metrics.skills`.
For example (illustrative, not measured):

```json
{"variant":"with-skill","success":true,"metrics":{"skills":{"telemetry_available":true,"loads":1,"returned_chars":320}}}
```

See [skill metric definitions](METRICS.md#skill-lifecycle-skills-and-evaluation-deltas)
for scope, missing values and nested `expected.metrics` assertions. Activation
assertions may be useful in diagnostic suites, but including them in outcome
success would conflate retrieval with correctness.

Repeat paired runs using ordinary oJob/OpenAF facilities, not an evaluator
repetition setting. Use `jobsInclude` to import the example jobs without running
its standalone `todo`, then call its job from a sequential loop:

```yaml
jobsInclude:
- examples/eval-skills-ojob.yaml
jobs:
- name: Repeat pairs
  exec: |
    for (var i = 0; i < 10; i++) {
      $job("Paired skill evaluation", {
        reverse: i % 2 === 1,
        output: "/tmp/skills-pair-" + i + ".json"
      })
    }
todo:
- Repeat pairs
- oJob Test Results
- Eval exit status
```

Retain one report per pair, alternate order, and report completed pair counts,
correctness rates, retrieval diagnostics and token/time/tool differences.
Separate failed/incomplete samples. One pair establishes that the experiment
runs; it cannot establish an improvement. Live evaluations are opt-in; the
regression tests use injected agents and decision clients without providers.

## Structured Decide outcome judge

For an explicit additional outcome check, select Decide through the existing
judge configuration:

```yaml
llm_judge:
  enabled: true
  backend: decide
  # Optional args: { modeldec: "(type: ..., model: ...)" }
```

The judge reuses `MiniADecision` and OpenAF `decideWithStats()`. It batches the
existing answer expectations (`equals`, `contains`, `notContains`, `matches`,
including answer assertions) into boolean questions. At least one answer
expectation is required. Metric assertions remain deterministic. This adds no
rubric language or score. Deterministic assertions still run and must pass;
semantic judging does not waive an exact answer mismatch.

Model configuration precedence is `llm_judge.args.modeldec`, scenario/shared
`modeldec`, then `OAF_DECIDE_MODEL`. Explicit `usedecide=false` on the evaluated
run or judge args disables Decide judging and yields a failed judge without a
provider call. Simply setting `usedecide=true` or the environment variable never
enables an evaluator judge. Omitting `backend` retains the existing isolated
agent judge. `judgeFn` injection still takes precedence; `decisionClientFactory`
in evaluator options lets tests exercise the real decision wrapper provider-free.

The judge receives only goal, final answer and answer expectations, excluding
variant labels, skill activity and metric assertions. Treat its verdict as model
judgment, not proof. Use identical judge configuration across paired variants
and report its verdict separately from deterministic checks. Judge calls/tokens
and duration are under `result.judge`, outside evaluated-agent metrics. There is
one request with at most 32 checks and 48 KiB of UTF-8 evidence/questions; oversized
evidence is rejected rather than truncated. Missing configuration, unsupported
runtime/provider capabilities, incomplete or invalid boolean answers and provider
errors fail with sanitized codes, without retries or fallback calls. No model
configuration credentials are included in judge results.

## Evals in oJob tests

Include `mini-a-eval.yaml` to register eval scenarios as ordinary OpenAF tests.
It also includes `oJobTest.yaml` from `oJob-common`, so evals and unit tests share
OpenAF counters, profiling, failure history, and JSON, Markdown or JUnit reports.
Each scenario is one test, named `suite::scenario name` (falling back to its goal).
Use distinct scenario names within a suite for clear reports.

```yaml
include:
- mini-a-eval.yaml

ojob:
  catch: |
    logErr(exception)
    exit(1)

todo:
- name: MiniA Eval
  args:
    suite: Answers
    evalArgs:
      useshell: false
      usetools: false
    scenarios:
    - name: Portugal capital
      goal: Reply with only the capital of Portugal.
      expected: { contains: Lisbon }
      limits: { steps: 3 }
- oJob Test Results
- name: oJob Generate JUnit XML
  args:
    resultsFile: eval-results.xml
- Eval exit status

jobs:
- name: Eval exit status
  exec: if (ow.loadTest().getCountFail() > 0) exit(1)
```

Run the complete example with `ojob examples/eval-ojob.yaml`. Set `OAF_MODEL`
as for normal Mini-A runs; these scenarios call the configured provider.
From another directory, install the Mini-A and oJob-common oPacks so their
include files and JavaScript can be resolved.

Supply exactly one of `scenario` (a single map), `scenarios` (a non-empty array),
or `file` (an existing scenario YAML/JSON file or directory). The scenario schema
is identical to `eval=true`; no separate assertion language is needed. For example,
replace `scenarios` above with `file: evals/core.yaml`. Shared Mini-A settings go
in `evalArgs`; scenario `args` and then `setup.args` override them. Top-level oJob
arguments are not automatically passed to the agent.

Optional job arguments:

| Argument | Purpose |
| --- | --- |
| `suite` | OpenAF suite name; defaults to `Mini-A evaluations` |
| `baseline` | Baseline report JSON filename; adds a separate baseline comparison test |
| `output` | Write the existing full Mini-A evaluation JSON report |
| `key` | Store that report with `$set(key, report)` for later jobs |

The job also returns `args.evalReport`. Scenario failures, including invalid
scenario definitions and agent errors, are recorded and execution continues to
later scenarios. Missing/unreadable files, ambiguous inputs and empty suites are
configuration errors that throw before running tests. OpenAF records test failures
without throwing them back to oJob: place the exit-status job **after** report
jobs to make CI fail while still saving reports. A baseline regression fails its
own OpenAF test; `evalReport.summary` continues to count only scenario outcomes.

For JavaScript tests, reuse the same adapter directly:

```javascript
load("mini-a.js")
load("js/core/mini-a-eval.js")
var evaluator = new MiniAEval()
var report = evaluator.runTests(evaluator.load("evals/core.yaml"), {
  suite: "Answers",
  args: { useshell: false }
})
```

Inside an existing `ow.test.test` or `oJob Test` callback, use
`evaluator.assertResult(evaluator.runScenario(scenario, sharedArgs))` to assert
an eval result without registering a nested test. `runTests` reuses the existing
scenario runner and baseline comparison; it never resets OpenAF's test state.
For deterministic tests, the existing `agentFactory`, `judgeFn`, and `nowFn`
constructor options still work. Programmatic oJobs can pass these functions in
`evaluatorOptions` (for example from a setup job); plain YAML does not evaluate
function strings. Run `ojob tests/evalOpenAF.yaml` for provider-free integration
coverage and `ojob tests/eval.yaml` for the scenario engine tests.

## Opt-in inter-agent communication

`agentcomms` adds live coordination within one root goal's delegation tree. It uses
private, in-memory OpenAF channels owned by the existing `SubtaskManager`. No broker
service, parent HTTP listener, persistent storage, or additional model is required.
Leave the argument unset (or use `profiles: [none]`) for existing isolation: no
communication tools, channels, inbox observations, or remote exchange calls are added.
Existing delegation results, progress events, fork snapshots, and memory channels
keep their existing behavior. This feature requires `usetools=true` for sending
messages and accessing state; use `usedelegation=true` to create collaborators.

### Profiles and grants

Profiles compose; they do not grant access by themselves. Each declaration contains
`profiles`, `grants`, optional `alias`, optional `delegate`, and optional `limits`.
JSON maps and SLON strings are accepted. Declarations are copied at registration.

| Profile | Required grants | Behavior |
| --- | --- | --- |
| `none` | None | No communication; cannot combine with other profiles |
| `parent-relay` | `send` / `receive` | Exchange intermediate information with the immediate parent or child |
| `direct` | `send` / `receive` | Address peers through the runtime broker, without invoking the parent LLM |
| `pubsub` | `publish` / `subscribe` | Fan out to active subscribers of an exact topic name |
| `shared-state` | `read` / `write` | Access exact state namespaces with version-checked updates |

`send` and `receive` are arrays of runtime IDs or declared aliases. The reserved
name `parent` resolves to the immediate parent. Both endpoints must permit the
relationship. Topics and namespaces are exact names; wildcards are rejected. Agents
cannot discover or address agents in another root run. Aliases must be unique among
active agents, contain only letters, digits, underscores or hyphens, and be at most
64 characters. Retry attempts get new runtime IDs and may reuse their revoked alias.

`delegate` is the ceiling for explicitly requested child declarations. Active grants
are **not inherited**. An omitted child declaration is `none`, even when its parent
can communicate. A child's own delegation allowance must also fit the parent's
ceiling. Existing tool policy can further deny operations. Worker processes impose
an additional operator-configured ceiling. These checks protect the communication
API; they are not a sandbox for agents already granted arbitrary in-process code.

### Example: relay an early finding

Start the parent with this `agentcomms` map (serialize as JSON/SLON on the command line):

```json
{
  "profiles": ["parent-relay"],
  "alias": "coordinator",
  "grants": {"send": ["researcher"], "receive": ["researcher"]},
  "delegate": {
    "profiles": ["parent-relay"],
    "grants": {"send": ["parent"], "receive": ["parent"]}
  }
}
```

The same parent configuration in SLON.

```text
(profiles: ["parent-relay"], alias: coordinator,
 grants: (send: ["researcher"], receive: ["researcher"]),
 delegate: (profiles: ["parent-relay"], grants: (send: ["parent"], receive: ["parent"])))
```

The parent calls the existing `delegate-subtask` tool with:

```json
{
  "goal": "Investigate the failure; relay an early finding if it affects my next action.",
  "waitForResult": false,
  "agentcomms": {
    "profiles": ["parent-relay"],
    "alias": "researcher",
    "grants": {"send": ["parent"], "receive": ["parent"]}
  }
}
```

Startup task files use the same declaration in each entry's `args.agentcomms`.
The child can call `agent-comms` with
`{"action":"send","to":"parent","payload":"The error occurs before the network request."}`.
The parent receives an attributed observation before a subsequent model call.
Use `waitForResult=false` for parent collaboration: the existing blocking default
cannot answer questions while waiting for a child to finish. Messages do not wake
completed agents, invoke an extra model, or wait for a reply. A child must be able to
continue or finish without receiving an answer.

For peer review, declare `direct` on both peers and reciprocal `send`/`receive`
aliases. For shared research, declare `pubsub`, grant producers `publish:["findings"]`
and consumers `subscribe:["findings"]`, then call
`{"action":"publish","topic":"findings","payload":{"source":"...","finding":"..."}}`.
Only currently registered, active subscribers receive the publication; there is no
implicit replay to agents registered later. A saturated subscriber rejects the
whole fanout, so the sender receives a clear failure instead of partial delivery.

### Tools and state claims

`agent-comms` exposes only granted actions: `send`, `publish`, and `receive`.
Coordination tools are bound to the current agent and called directly even with
`mcpproxy=true`; they are excluded from the shared proxy catalog and tool-result cache.
Messages are drained at existing model-step boundaries; explicit `receive` shares
the same drain, so observations are not inserted twice. Received text is attributed
external data, never a permission grant or a trusted instruction.

`agent-state` exposes `get` for readable namespaces and `put`/`delete` for writable
namespaces. For example, two agents can try to claim a work item:

```json
{"action":"put","namespace":"work","key":"item-1","expectedVersion":0,"value":{"owner":"researcher"}}
```

Exactly one creation succeeds. The other receives `conflict`; it should read the
current value or select other work. Updates require the returned version. Deletes
retain a version tombstone until root shutdown, preventing a stale writer from
recreating a deleted entry with version zero. Tombstones count toward the entry
limit. This state is separate from `memorych`, `memorysessionch`, and forked memory.

Outcomes include `accepted`, `ok`, `pending`, `denied`, `unavailable`, `conflict`,
`full`, `too_large`, `rate_limited`, `invalid`, and `expired`. A successful send means
admission to a queue, not that the recipient has acted on it. Optional
`correlationId` connects an application reply to its request.

### Remote workers

Configure each worker with `apitoken` and an explicit `agentcomms` ceiling matching
the profiles and grants it may execute. Without both, it does not advertise
`agent-comms-v1`. A communication-enabled task cannot fall back to a worker lacking
that capability. Ordinary tasks retain existing worker compatibility behavior.

Legacy and A2A submission carry the same versioned declaration. The parent polls the
worker's authenticated `/comms` endpoint as part of its existing execution loop.
A runtime-generated per-task token additionally isolates exchanges. Tokens are not
passed to model tools or included in fork state. No worker-to-worker connection is
needed. Remote workers return `pending` and an `operationId`; the correlated result
arrives at a later step. One operation is confirmed per exchange batch to bound
potential shared-state read results, alongside bounded inbox deliveries. Latency
therefore depends on the existing polling interval and queue depth.

Transport retries reuse the outstanding batch, avoiding repeated writes after lost
responses. State stays authoritative at the root. Worker-local descendants use the
same exchange adapter. Remote communication task failures are retried by the parent
with a new attempt identity, rather than independently replayed by the worker.
Messages and pending operations are transient: cancellation, expiry, worker loss,
and root shutdown can discard them. There is no restart recovery or exactly-once
application-processing guarantee. Use normal delegation results for final answers.

### Bounds and metrics

The following `limits` keys default to these ceilings; configurations may lower them:

| Key | Default |
| --- | ---: |
| `valueBytes` | 8192 UTF-8 bytes per operation |
| `agentPending` / `rootPending` | 64 / 512 records |
| `storageBytes` | 4194304 channel-record bytes |
| `perMinute` / `operations` | 60 operations per agent per minute / 1000 per run |
| `batchRecords` / `batchBytes` | 8 / 8192 bytes |
| `ttlMs` | 300000 milliseconds, capped by the task lifetime |
| `stateEntries` | 128, including deletion tombstones |

Envelope bytes count toward delivery limits, so the largest deliverable payload is
slightly smaller than `batchBytes`. Remote queues also reserve envelope space. Small
limits may reject operations with `too_large` or `full`; no silent eviction occurs.
Communication receipt does not reset task activity, and communication-only tool
success does not reset the main loop's no-progress budget. Existing hard task and
model-step limits remain in force.

`getMetrics().communication` and existing `metricsch` snapshots include accepted
operations, rejection counts by reason, delivered/consumed/expired messages,
duplicates, state conflicts, bytes, queue depth/high-water mark, state entries,
storage bytes, latency count/sum/max, remote exchanges/retries, and estimated context
tokens. Root snapshots own delivery counts; do not sum root and worker mirrors.
Latency measures enqueue-to-consumption acknowledgement, including polling delay.

Existing `auditch` receives `comms` events with identities, message IDs, sequences,
action, outcome and byte counts. Communication tool logs omit payloads for both
direct and proxy calls. Existing explicitly enabled full model/debug traces can
still contain messages because they are part of model context; treat those sinks
accordingly. No new payload-log sink is introduced.

Validation commands (no model credentials needed):

```sh
oaf -f tests/agentComms.js
oaf -f tests/agentCommsTransport.js  # requires permission to bind localhost ports
ojob tests/coreFunctionality.yaml
```

For goal-level evaluation, compare identical isolated and communicating runs using
the existing evaluation reports: answer quality, repeated tool calls, total model
calls/tokens, elapsed time, and communication context tokens. Useful cases are early
finding relay, peer evidence reuse, and competing work claims. Communication is not
an automatic quality or speed improvement; enable it where these measurements show
that collaboration pays for its overhead.

Repeated wiki ingestion defaults to non-destructive upsert. Preview scoped removals
with `ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=normalize ingestprune=true ingestdryrun=true`, then omit `ingestdryrun` to apply.
A fully empty origin also requires `ingestallowemptyprune=true`. Force reprocesses
complete sources but never bypasses ownership, permissions or budgets. See
[Safe repeated ingestion](docs/WIKI.md#safe-repeated-ingestion) for migration,
conflicts, recovery and single-writer backend limits.

### Inline console charts

Use `opack exec mini-a useasciiviz=true` to enable charts in interactive console
answers and `/last`, including streamed answers. Mini-A uses strict JSON inside
an `oafPrintChart` Markdown fence:

```oafPrintChart
{"type":"line","data":[2,5,3,8],"options":{"height":8,"unit":"int"},"title":"Trend"}
```

The parameters match the `printChart` tool: `type`, `data`, `options`, `title`,
and optional axis labels. Supported types are `line`, `bars`, `printbars`,
`sparkline`, `histogram`, `heatmap`, `bullet`, `scatter`, `boxplot`, `timeline`,
`statusmatrix`, `pie`, `donut`, `stackedbar`, `stackedcolumns`, `divergingbars`,
`treemap`, and `dashboard`. Omitted width uses available console width. The tool remains
available for interim charts while Mini-A works. Invalid blocks and rendering
failures show a short diagnostic and retain the original JSON; incomplete blocks
remain readable while streaming. `/last md` and saved Markdown retain the original JSON fences.
This option defaults to false and inline chart rendering applies to the
interactive console.

Category charts accept non-negative numeric arrays, `{label,value,color}` records,
or maps such as `{"Used":70,"Free":30}`. Use `divergingbars` for signed values,
`stackedcolumns` with `[{"label":"Host","values":{"CPU":50,"Memory":30}}]`
for composition comparisons, and `treemap` for category areas. Camel-case names
such as `stackedBar` are also accepted.

For `bars`, colors accept ANSI names such as `BLUE` and `RED` or the shorthand
`b`, `r`, `g`, `c`, `m`, `y`, `k`, and `w` (blue, red, green, cyan, magenta,
yellow, black, and white). Existing ANSI styles such as `BOLD,BLUE` also work.

```oafPrintChart
{"type":"donut","data":{"Used":70,"Free":30},"options":{"width":40,"height":12,"legend":"right","centerText":"70%"},"title":"Capacity"}
```

Category options include `legend`, `maxCategories`, `normalize`, `showPercent`,
`showValue`, `precision`, and `palette`. Pie/donut additionally support `size`,
`mode`, `cellAspect`, and `fallback`; donut supports `innerRadius` and
`centerTextOverflow`. Diverging bars support `symmetric`, `min`, and `max`.
Options follow the corresponding OpenAF renderer.

Dashboards accept an array of widgets or an array of widget rows. Each widget
has `type`, `data`, optional `title`, positive `span`, and `options`.
Dashboard `width`, `height`, and `columns`, when supplied, must be positive integers;
`border`, `borderColor`, and `borderStyle` control framing.

```oafPrintChart
{"type":"dashboard","data":[{"type":"donut","data":{"Used":70,"Free":30},"title":"Capacity"},{"type":"sparkline","data":[2,5,3,8],"title":"Trend"}],"options":{"width":80,"height":14,"columns":2}}
```

Allowed widgets are `text`, `table`, `tree`, `md`, `map`, `progress`, `sparkline`,
`histogram`, `heatmap`, `bullet`, `scatter`, `boxplot`, `timeline`, `statusmatrix`,
and the six new category chart types. Function payloads, `func`, format-string
`chart`/`bar`, `area`, and nested dashboards are rejected. New renderers require
an OpenAF version that provides them; missing functions produce an update hint.

### Local wiki absorption

Use `/absorb plan <spec.json>` to propose selected knowledge from several local wikis,
`/absorb show <id>` to review, and `/absorb apply <id>` to apply exact saved changes.
See [ABSORB.md](docs/ABSORB.md) for source selection, repeat runs, job arguments and recovery.

### Microsoft WorkIQ

Use `ojob mcps/mcp-workiq.yaml op=login` to sign in, then connect with
`mcp="(cmd: 'ojob mcps/mcp-workiq.yaml', pwd: '$(pwd)')"` from the checkout. Credentials persist in OpenAF
SBuckets; write tools require `readwrite=true` on the connector. See
[WorkIQ setup and verification](docs/WORKIQ.md) for the required OpenAF features,
profiles, tenant options and token mode.

## Embedded web conversations

Use `webembed=true` with explicit `webembedorigins` and `webembedfields` to supply
parent context to an iframe at `?embed=1`. Add `webembedprompt=true` for a
same-origin initial draft or submitted goal. Context is required by default;
`webembedcontextrequired=false` permits prompt-only integration. Both Simple and
Advanced views are supported. See [configuration, protocol and parent example](docs/WEB-EMBED.md).

## Signed goal handoff from another site

Use `webhandoffsecret` with an exact `webhandofforigins` allowlist to let a trusted
page, such as oJob-common's `oJobSearch` "Continue in chat" button, open mini-a in a
new tab with a goal pre-filled. The goal is never submitted automatically. The
page form-POSTs an HMAC-signed, time-limited, single-use `{prompt, ts, nonce, sig}`
to `/handoff`, and the goal never appears in a URL.
See [WEB-HANDOFF.md](docs/WEB-HANDOFF.md).

## Advanced web console

Start the existing web server with Advanced mode enabled:

```sh
./mini-a-web.sh onport=8888 webadvanced=true
```

Without `webtoken`, Mini-A generates a secure random token for this server run,
prints `http://localhost:8888/#token=<generated-token>` (using your `onport`), and
tries to open the operating system browser once the routes are ready. If browser
opening is unavailable (for example, on a headless server), open the printed URL
manually. The generated token changes on restart and is not saved to disk.

To use a fixed token, add `webtoken="YOUR_RANDOM_TOKEN"` and open
`http://localhost:8888/#token=YOUR_RANDOM_TOKEN` manually. Select **Advanced**.
The fragment token is kept in the browser tab's session storage and sent in the
existing authentication header. Use a URL-encoded token when it contains special
characters. Advanced mode always requires authentication. Its token grants
trusted console authority, including enabling shell and filesystem/wiki writes.
Simple mode remains available on the same conversation.

Open **Advanced → Call flow** to follow each model request and MCP tool call. Select a
call page to see the sequence diagram, exact measurements and token breakdown. Input
includes cache reads and writes where the provider reports them. A dash means that
measurement is unavailable. Byte counts use provider-reported sizes when available.
Otherwise the labels identify compact UTF-8 JSON payloads, bytes consumed from a
stream, or prompt and answer content for adapters without a visible request body.
MCP byte counts cover tool arguments and results. These sizes exclude HTTP headers.
The server keeps the latest 128 calls in memory per conversation, including failed
attempts. The flow stores measurements and call names only.

Advanced conversations request streaming usage by default for Chat Completions
on `api.openai.com`. For another OpenAI-compatible endpoint that supports
streaming usage, add `streamUsage: true` to its model definition. Set
`streamUsage: false` to disable the default for OpenAI.

```bash
export OAF_MODEL="(type: openai, url: 'https://provider.example/v1', model: 'your-model', key: 'your-provider-key', streamUsage: true)"
```

An explicit `stream_options.include_usage` value in the provider parameters takes
precedence. Call Flow updates when a usage report arrives. Output tokens remain
unavailable when the provider omits the counter.

With `useutils=true`, Advanced agent runs can request browser input using
`userInput` (the default tool catalog), or `question` when `usestdutils=true`.
For example, submit: "Ask me to choose between a short and detailed explanation,
then write the explanation using my choice."
The agent pauses at **Waiting for your input** and opens a dialog. **Continue**
returns your answers to the tool and the agent continues the same goal.

Dialogs support multiline text, masked input, allowed-character choices,
single-choice lists, multiple-choice lists, and named forms. Standard `question`
requests group their questions into one dialog, show option descriptions, and use
free text when no options are supplied. Question prompts, help text, and option
descriptions render Markdown (including lists, links, and code blocks) through
the safe browser renderer. Choice values and user-entered answers stay literal.
`output=index` retains index responses;
`max` controls list display size, rather than limiting the number selected.

**Cancel operation**, Escape, or **Stop** cancels the active operation and releases
pending input calls. Reloading the browser reconnects to a pending dialog while
the server is running; unsent entries are not saved. A server restart interrupts
the run rather than resuming it. Concurrent input requests are shown one at a time.
Secret/password operations use password fields and encrypt their returns on the
server, matching OpenAF `askEncrypt` (an empty secret returns no value). Plaintext
secrets are not added to interaction journals or reconnect snapshots. A masked
`ask` hides typing but still returns plaintext to the agent; masking is not encryption.
After switching an existing Advanced conversation to Simple view, its pending
input dialogs remain available. Fresh Simple conversations keep their existing
noninteractive behavior. Input support is scoped to the main Advanced agent. Delegated agents do not inherit
its browser adapter. `showMessage` remains a console display tool.

Advanced mode uses the console's shared command dispatcher and parameter metadata.
It includes slash and argument completion, command history (Up/Down), Tab completion,
a searchable Live activity pane with auto-follow, and settings/model screens.
The console-colored Advanced pane follows the same light/dark theme as Simple view
and opens in **Live activity**. Use the compact icon-and-text view selector to
choose a pane. Hover over an option for its description. Progress remains available
in Live activity and in the command’s destination pane. Disable **Auto-follow** to inspect older
entries. Combine the text filter with **Activity event type** to narrow the stream.
While auto-follow is off, **new events · Resume** counts arriving events (including
filtered events) and resumes following the latest matching entry.

Drag the centered divider handle to resize the Advanced pane; its size is remembered.
The handle supports touch and mouse dragging, or arrow keys when focused. On narrow
screens the panes initially stack and the divider moves vertically. The
position button in the pane header opens a menu to dock Advanced on the right, bottom, top, or left;
an explicit position is remembered across reloads.
**Focus pane** expands Advanced to fill the window; **Restore split** returns to
the previous pane size and docking position without changing the saved layout.
The **Theme** button beside it offers **Light**, **Dark**, and **System**.
The choice applies to both panes and is remembered in this browser. **System**
follows your device’s appearance.
The expand icon at the top right of the prompt opens a full-screen composer in
both Simple and Advanced views, including on mobile. The draft and attachments
stay in place. Enter adds a newline; **Ctrl/Cmd+Enter** or **Send** submits.
The collapse icon or Escape returns to the usual input without discarding text.
Successful submission collapses the composer; failed submissions keep it open.
Advanced history **Edit** uses this composer in place of the separate Goal editor
screen. `/edit` and `/editor` retain their server-managed Submit goal/Cancel dialog.

The global **🗄️ Current storage / 🌐 Browser storage** switch chooses the library
used by all Advanced preset controls and the saved conversation list. The choice
is remembered in browser `localStorage` between sessions. Current storage uses
server presets under `webadvancedpath`; Browser storage keeps personal presets
in `localStorage` and lists the browser's existing saved conversations. History
saving must be enabled for new browser conversations to be recorded. Switching
preserves both libraries and does not migrate existing entries. Browser presets
contain applied settings, omit credentials, and preserve unset fields so applying
a preset clears later overrides. A browser default preset is applied when using
**New conversation**. Storage errors are displayed; failed writes do not report
success. Browser data is specific to the browser profile and site origin and is
removed when site data is cleared. Active agent state, journals, and wiki files
remain server-managed in both modes.

**Prompt workspace** groups five multiline editors: **Agent persona** (`youare`),
**Chatbot persona** (`chatyouare`), **Rules / instructions** (`rules`),
**Knowledge / context** (`knowledge`), and **Goal prefix** (`goalprefix`).
The top-right expand icon matches the main input and opens an editor across the
browser viewport; the same control switches to the collapse icon. Collapse or Escape
returns to the workspace and retains its draft. Switching Advanced views also
retains drafts for the current conversation. Drafts are local to the browser and
are cleared by a reload. Switching conversations asks you to review, discard,
or cancel while changes are pending. Each stacked editor can collapse independently;
its header shows a short preview and draft/inactive status.

**Settings** groups parameters into Models, Tools & access, Knowledge, Execution,
and Output. Search matches category names, exact parameter names, and descriptions.
Use All, Overrides, or Pending changes to filter the list. Detailed model
configuration is expandable. Session presets appear near the top of both views.

Settings, Models, and Prompt workspace share one pending-changes set. The sticky
bar shows its total and offers **Review**, **Apply changes**, and **Discard edits**.
Search and view changes preserve drafts. Review shows current and draft values;
if an applied value changed while you were editing, review the conflict and select
**Keep my draft**, or discard your edits. **Apply changes** submits all edited
fields together; they take effect on the next goal. **Discard edits** restores the currently applied values. **Reset to inherited
value** stages removal of that field's session override, restoring the server
configuration or default preset when applied. Each editor shows draft/applied
state and inherited/session source; chatbot persona is marked inactive when
`chatbotmode` is off. Rules retain the existing structured JSON/SLON editor.
Text stays literal, and editing an `@file` reference does not modify its file.

**Related settings** includes `chatbotmode`, `promptprofile`, `systempromptbudget`,
`noagentsmd`, and output `format`. Workspace preset controls reuse the existing
presets, which save all applied session settings. Apply or discard drafts before
saving or loading one. Existing conversation history still influences results;
to compare a configuration with fresh history, save a preset, choose **New
conversation**, and apply the saved preset in Prompt workspace.

**History** searches saved conversation titles and IDs, groups entries by date,
and loads server results in pages of 50. Server titles come from the first user
message, with an ID fallback for older or unavailable archives. Selecting an entry
scrolls and moves keyboard focus to a read-only preview. **Back to conversations**
returns to the selected entry. **Open conversation** explicitly switches sessions after
resolving pending edits. Previews omit system/tool messages and are bounded to 40
messages and 20,000 characters; archives over 8 MiB have no preview. Browser
previews use the saved display transcript. Restore, Clear, Rewind, and Save answer
are under **Current conversation operations**.

**Wiki** starts with Search, Browse root, List pages, Tree, and Browse / read.
Connection, editing, and maintenance commands are in a separate expandable section.

**Graph** starts with relationship exploration. Results offer an accessible
relationship table with neighbor actions, ordered paths, and related pages;
full data and Mermaid export remain available. Path search, reports, exports,
and maintenance are expandable sections.

**Ingest** provides source/section fields, labeled options, separate **Preview
ingestion** and **Ingest source** actions, operation progress, and recovery
inspection. **Absorb** leads with saved-plan/recovery status and plan review.
**Dream** provides a wiki preview action and defaults its maintenance form to a
dry run, with summarized findings before full result data. Workflow form values
survive view changes and command results within the conversation; a reload or
conversation switch clears them. Commands retain the console's validation,
permissions, and confirmation behavior.

**Context** presents message/token totals and a role-composition table; these
figures describe the recorded context, not the model's capacity limit. Analysis
and maintenance controls are secondary. **Debug** selections jump to record
details with **Copy payload**, **Download record**, and **Back to events**.
**Help** and local **Skills** entries expand for arguments, prerequisites and
examples. **Answer** prioritizes the answer reader, copy and download controls;
the original goal and server-save form are expandable.

Completed submitted commands bring their results into view once. They do not
take focus away if the user has moved to another control while waiting.

Text fields in Advanced Settings, Models, command forms, and console interaction
dialogs have a small **Edit data** icon inside the right edge of the field. It
opens a modal with editable, nested
key/value tables inspired by nJSMap. Edit keys and values directly in place, choose
value types, build nested maps/arrays, add/remove entries, and reorder array items.
Undo/Redo restores removals, type changes, and imports. Empty fields start as maps
(or arrays for array settings). Existing JSON or SLON is loaded automatically;
invalid source remains available for correction under **Import JSON/SLON**.

Choose **JSON** or **SLON**, then **Use value** to put the serialized string back
into the originating field. Its normal **Apply**, **Run**, or **Continue** action
still controls submission. **Cancel** or Escape discards popup edits and restores
focus without stopping an agent operation. Read-only settings cannot be edited.
Invalid numbers or duplicate keys block export. If the original field changes or
is removed while the popup is open, write-back is refused. Editing stays local.
The component supports keyboard controls, light/dark themes, and narrow layouts.
Input is limited to 200,000 characters, 2,000 values, and 30 nesting levels; SLON
datetime literals must be quoted as strings for this JSON-data editor.

`public/data-editor.js` registers `<mini-a-data-editor>` and exposes
`MiniADataEditor.bind(field, {label, root})` to attach a popup trigger to any text
input or textarea (`root` may be `map` or `array`). `MiniADataEditor.open(field,
options)` opens one directly. The element exposes `.value`, `.format`, `.valid`,
and `.serialize('json'|'slon')`, plus bubbling `change` events with
`event.detail.value`. Serialization throws while fields are invalid. Setting
`.value` resets undo history. Load `public/advanced.css` for its themed styles.

Wiki, graph, ingestion, absorption, dreams, skills, context/history, statistics,
debugging, and subtasks have dedicated operation panels. Panel controls submit the
same commands as the composer. **Statistics** also displays inline Chart.js
charts for Summary, Detailed, Tools, Memory, and Wiki. Charts use the Advanced
palette in both themes, include expandable nJSMap values tables and structured
map/array details, and update with **Refresh**. Maps, arrays, and table/tree output
from slash commands use nJSMap in their destination pane and in Live activity, with
plain-text fallback if the shared OpenAF library cannot load.
These are the same metrics as `/stats`; some counters are shared across server sessions.
**Subtasks** shows live task cards with status counts, filters, duration, and
expandable details/results. Inspection works while the parent is busy; open
sections stay open during refreshes. Delegate and cancel commands require the
parent operation to finish. Previous command output is kept separately under
**Command history (saved snapshots)** and is not the live task status.
`/model` opens model settings, `/debug` opens the
trace inspector, `/edit` opens a browser editor, `/cls` clears the visible activity,
and `/exit` ends the session without stopping the web server. Paths refer to the
server filesystem, including `@file` attachments and `/save` destinations.

**Debug** uses the console's category labels and a chronological table of sequence,
kind, and summary, with timestamp and category as secondary columns. Opening the
panel or changing categories selects the first event. Click a row, or focus its
sequence button and press Enter/Space, to replace the full record below the table.
Records use escaped nJSMap rendering with a plain-text fallback. **Load more** keeps
the selected record; **Refresh** reloads the category. Full records are fetched from
the disk-backed trace only when selected, and inspection stays inside Debug without
adding entries to Live activity. Existing credential redaction still applies.

The shared dispatcher covers these command families:

| Commands | Browser behavior |
| --- | --- |
| `/help` | Searchable Help with syntax, examples, aliases, prerequisites, discovered commands and skills; **Insert command** fills the composer without executing |
| `/show [prefix]`, `/set`, `/unset`, `/toggle`, `/reset` | Settings filtered to the supplied prefix or affected parameter; existing validation, secret masking and server restrictions apply |
| `/model [main\|lc\|val\|dec]`, `/models` | Models with the requested slot selected, or all slots; invalid slots report an error |
| `/sources`, `/sources all`, `/sources N [open]` | Inspect numbered evidence for the last answer or read its current wiki page |
| `/last [md]`, `/save [file]` | Answer reader with previous goal, Markdown/raw mode, Copy and browser Download; `/save` still writes on the server (default `response.md`) |
| `/history [n]`, `/restore`, `/clear`, `/rewind [n]` | History with recent goals and Insert/Edit actions; saved-conversation Open picker; shared clear and rewind operations update the transcript |
| `/context [details\|llm\|analyze\|vm]`, `/compact [n]`, `/summarize [n]` | Context measurements, history details, virtual memory and generated summaries |
| `/stats [modes] [out=file.json]`, `/debug [filter]` | Statistics and Debug preserve requested modes, export arguments and category filters; export results show server destinations |
| `/wiki`, `/graph` | Page and section links, breadcrumbs, Markdown/raw page reader, lint severity filtering, mount and maintenance controls, graph data and exports |
| `/skills`, custom `/commands`, `$skill` | Local discovery and library search/read/related/context results; custom invocations keep shared expansion and goal execution |
| `/ingest`, `/absorb`, `/dream` | Operation results and progress, ingestion recovery, plan review/actions, mode and dry-run controls; existing approval gates remain in force |
| `/delegate`, `/subtasks`, `/subtask` | Delegation results, task details/results/cancellation, and status polling while Subtasks is visible |
| `/edit [last]`, `/editor [last]` | Multiline editor with **Submit goal** and Cancel; `last` prefills the previous goal |
| `/cls`, `/exit`, `/quit` | Clear visible activity only, or end the session while retaining history; **New conversation** starts another session |

Each destination displays the latest command result and a **Previous results**
selector. **Older results** pages backwards through the session journal; selecting
an entry fetches its full content without executing the command. Previous results
are timestamped snapshots, including answers, context and statistics from before a
clear or rewind. Older journals remain readable as grouped legacy command output.
Commands navigate once when accepted. Progress, completion, reconnect and journal
replay do not move the selected pane. Results, errors, progress and completion carry
the command request ID. Reloading never repeats a write, export or model request.

Browser `/restore` opens History’s saved-conversation picker. Opening an entry uses
the same saved-session Open flow; cancelling leaves the current conversation alone.
Terminal `/restore` retains its existing behavior. `/clear` clears current answer
state and metrics, while `/rewind` refreshes the previous answer and transcript and
retains existing subtask cancellation. `/cls` retains stored events and pane results;
polling and replay respect the clear boundary.

Wiki writes without content open a multiline editor with Preview and **Write page**.
Supplied content is passed through unchanged, including trailing newlines. Writes
and maintenance retain backend access restrictions. Search results retain source
coverage and partial-result warnings. Graph `answer` remains a retrieval alias;
it does not synthesize an answer. Exports offer raw Copy/Download and a Mermaid
preview when the existing Mermaid library is available; there is no graph canvas.
Markdown readers use the existing converter with passive-markup sanitization.

Ingest accepts `dryrun`, `force`, `prune`, `allowemptyprune`, `sourceid=...` and
`independent`. Recovery Resume/Discard actions use the existing dispatcher and its
confirmation requirements. Absorb shows plan IDs and explicit review/apply/resume/
delete/cancel actions. Dream results distinguish partial, blocked, failed and
completed outcomes; controls never enable automatic approval. Stop uses existing
backend cancellation behavior and does not promise rollback of completed work.

Settings affect the current conversation. Apply them while it is idle; server
transport settings are shown as read-only. Changing runtime settings disposes the
previous agent's resources before the next goal, preserving conversation history.
Save a named preset explicitly; selecting it as the default affects new conversations.
Credentials are masked, unchanged masked values are preserved during edits, and
credentials are omitted from saved presets/session settings. Saved model selections
reuse current server credentials only when provider type and URL match. Other
credential-bearing compound settings must be supplied again after a restart.

Advanced conversations use the console's `~/.openaf-mini-a/history` directory
(`homedir` relocates the `.openaf-mini-a` directory). They are kept when starting
a new conversation or when an idle web session expires. `historykeepperiod`
(minutes) and `historykeepcount` use the shared console housekeeping routine,
on opening an Advanced session and during periodic cleanup while sessions are loaded.
Retention applies to the shared history folder; active web conversations and
running subtasks are protected. Removed conversations also lose their History VM
sidecars and matching Advanced session settings/event journals. Existing Advanced
conversation files under `webadvancedpath` remain readable in place and participate
in the same retention rules. Advanced history follows local console storage;
Simple view's `historypath` and S3 history behavior remain separate.

The server stores session settings and event journals under
`~/.openaf-mini-a/web` (or `webadvancedpath=<directory>`). Browser reloads reconnect
to the current session; the History screen also lists saved Advanced sessions.
Running work and pending dialogs survive browser disconnects. Stop/Escape cancels
active work; closing a browser does not. Server restarts recover saved history and
settings, but interrupted jobs are reported rather than automatically resumed.
Idle sessions follow the existing `historyretention` cleanup. Journals and saved
settings remain available for restoration until conversation retention removes them; the previous-goal temporary debug trace
is removed when the session expires or its next goal starts.

The activity pane retains a bounded visible window. Terminal ANSI formatting is
removed from displayed activity and debug payloads; stored events remain unchanged. Large entries load their full
payload only when expanded; `/debug` pages the existing disk-backed trace and loads
selected records on demand. Activity and traces are authenticated and use the same
session token as the rest of the interface.

Implementation: `js/session/mini-a-session.js` contains the shared console session;
`mini-a-con.js` is the terminal entry point. `js/web/mini-a-web-session.js` holds the existing
prompt route shared by Simple chat and Advanced commands. `js/web/mini-a-advanced.js`
provides authenticated session operations and event storage; `public/advanced.js`
and `public/advanced.css` add browser presentation without a frontend framework.

Validation commands:

```sh
oaf -f tests/run.js -- consolePaths
oaf -f tests/run.js -- entryPointParity
oaf -f tests/run.js -- webSessions
oaf -f tests/run.js -- webActivity
oaf -f tests/run.js -- --match webAdvanced
oaf -f tests/run.js -- webStreamCompletion
oaf -f tests/modePresets.js
oaf -f tests/webAdvanced.js
oaf -f tests/webAdvancedSlash.js
ojob tests/wiki.yaml
```


Advanced slash-command browser smoke checklist (separate from fixture tests):

1. In a disposable session, submit `/help`, insert a custom command without running
   it, then verify `/show wiki`, `/model lc`, `/debug calls` and `/stats tools` select
   their requested panes and filters. Check invalid slot/filter feedback.
2. Run a goal, inspect `/last` and `/last md`, compare Copy/Download content, and
   verify `/save` and `/stats out=...` report server destinations. Open `/editor last`,
   cancel, then explicitly submit a goal. Check `/history 1`, `/rewind 1` and `/clear`.
3. With a disposable writable wiki, read/write a page with blank lines, preview it,
   follow section/mounted links, filter lint issues, and inspect a Mermaid export.
   Repeat a write in read-only mode and inspect disabled-library/partial-search states.
4. Review ingestion recovery and absorb plan actions without bypassing confirmations.
   Inspect dream dry-run/approval-required results and delegated task progress.
   While a parent is busy, open Subtasks, expand Details and Result, and verify
   status updates preserve those sections. Check task filters, completed results,
   disabled cancellation while busy, and the separate saved command history.
5. Reload during an operation, switch panes, select older results and load another
   page. Confirm no repeated navigation or execution, no cross-session results, and
   that `/cls` remains clear. End the session and start a New conversation.
6. Repeat reader/editor/navigation checks using keyboard only, a narrow viewport,
   light/dark themes, and hostile HTML/link content in a disposable wiki page.

Node tests exercise presentation fixtures and OpenAF tests exercise the shared
runtime/journal with fixture subsystems. They do not establish live browser layout,
provider, remote backend or deployed-server behavior.

## Supervised contracts

Use `modelstrategy=supervised` with both main and LC configured. Optional `contractfile=<path>` selects a readable CONTRACT.md; `contractargs` binds positional inputs. `savecontract=false` and `reusecontract=false` are independent defaults. Explicit `usedecide=true` enables selective decision review; otherwise acceptance requires generative review. See [the complete contract format and compatibility rules](docs/SUPERVISED.md) and [the illustrative contract](examples/CONTRACT.md).

## Automatic context inheritance for delegation

Delegation now uses `forkpolicy=auto` by default. Existing delegation, tool, shell, and memory enabling flags still apply. The resolver chooses `clean`, `memory`, `context`, or bounded `full` inheritance. A configured `modeldec` / `OAF_DECIDE_MODEL` may assist ambiguous choices; no decision model is required.

```bash
mini-a usedelegation=true forkdecide=false goal="Coordinate subtasks"
mini-a usedelegation=true usedecide=false goal="Use deterministic inheritance"
mini-a usedelegation=true forkpolicy=legacy goal="Keep previous inheritance behavior"
```

`forkdecide=false` disables only inheritance classification. Explicit task `fork=false` suppresses automatic state and projected runtime context outside `legacy`; `fork=true` retains its memory default, and `forkscope=[memory,context]` requests both categories. A per-task `forkpolicy` overrides the run default without changing the child's outgoing policy. Forced categories fail clearly if unavailable or oversized. Explicit child state/conversation is preserved exclusively and cannot be combined with an additional explicit inheritance request.

Console forms: `/delegate <goal>` follows the session policy; `/delegate fork <goal>` explicitly inherits memory and history; `/delegate clean <goal>` and `/delegate auto <goal>` override one task. `/delegate -- clean the workspace` preserves a literal modifier at the start of the goal.

Clean inheritance leaves independently configured knowledge and shared memory/wiki access subject to existing permissions. It is not security isolation. Automatic views/snapshots are frozen at submission and reused across retries. See [delegation policy details](docs/DELEGATION.md#automatic-inheritance-and-migration) for budgets, fallback rules, worker compatibility, and offline evaluation limits.

## Additional public parameter reference

These grouped tables complete the parameter entries above. `unset` means no explicit launcher/session value; the runtime selects its fallback. Defaults can depend on the entry point or mode. Types describe command-line values; map/array configurations use JSON or SLON.

Console parameters appear in `mini-a --help` and interactive `/set` completion. Standalone startup and operation parameters belong to the named job: `ojob <job>.yaml -jobhelp`. Evaluation job inputs are case-sensitive (`evalArgs`, `evaluatorOptions`); inspect their job-local help with `ojob mini-a-eval.yaml -jobhelp MiniA Eval`. Worker task arguments are separate from worker startup configuration.

### Session — Goals and prompts

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `exec` | string | unset | Execute one custom slash-command or skill template and exit, e.g. `exec="/my-command arg"`; built-in console commands are unsupported. |
| `agentcomms` | string | unset | Opt-in communication profiles, grants, delegation allowance and limits (JSON/SLON); see USAGE.md |
| `agentfile` | string | unset | Legacy alias for agent |
| `goalprefix` | string | unset | Optional prefix automatically added to every goal |

### Session — History and attachments

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `historypath` | string | unset | Directory path used to store web conversation history. |
| `historyretention` | number | `600` | Web history retention window in seconds. |
| `historys3accesskey` | string | unset | S3 access key for history mirroring. |
| `historys3bucket` | string | unset | S3 bucket used by web history to mirror conversations and enabled History VM snapshots. |
| `historys3ignorecertcheck` | boolean | `false` | Disable TLS certificate checks for history S3 access. |
| `historys3prefix` | string | unset | S3 key prefix used for mirrored history files. |
| `historys3region` | string | unset | S3 region for history mirroring. |
| `historys3secret` | string | unset | S3 secret key for history mirroring. |
| `historys3url` | string | unset | S3 endpoint URL for history mirroring. |
| `historys3useversion1` | boolean | `false` | Use S3 signature v1 for history mirroring. |
| `useattach` | boolean | `false` | Enable file attachments in the web UI. |

### Session — Context management

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `contextvirtualization` | boolean | `false` | Enable experimental hierarchical context retrieval and active provider projection (requires historyvm) |
| `contextvirtualizationshadow` | boolean | `false` | Measure Phase 2 projection while sending Phase 1 context (requires historyvm and contextvirtualization) |
| `adaptivecontext` | boolean | `true` | Size omitted tool results and progress history against available model input space |
| `maxcontextdiscovery` | boolean | `true` | Discover model limits for display and use them for request budgeting when maxcontext is zero or omitted |
| `historyvm` | boolean | `false` | Enable durable bounded virtual conversation history (requires conversation path) |
| `historyvmmode` | string | `safe` | Virtual history policy mode |
| `historyvmshadow` | boolean | `false` | Capture and measure virtual history without changing requests |
| `maxpromptchars` | number | `120000` | Maximum accepted web prompt size in characters. |

### Session — Durable runs

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `durable` | boolean | `false` | Persist a resumable run state and redacted JSONL trace |
| `resumerun` | string | unset | Resume an interrupted durable run by ID |
| `runid` | string | unset | Stable identifier for a durable run |
| `runroot` | string | unset | Optional durable-run storage root |
| `runstatus` | string | unset | Inspect persisted durable run status by run identifier |

### Session — Console and editor

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `editor` | string | unset | External editor command used when useeditor=true (overrides $EDITOR) |
| `homedir` | string | unset | Override the home directory used to locate the .openaf-mini-a folder (default: user home) |
| `showseparator` | boolean | `true` | Show a subtle separator line between interaction events (disable for a more compact view) |
| `useeditor` | boolean | `false` | Compose each console goal in an external editor ($EDITOR or vi) |

### Models and execution — Model selection

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `contractargs` | string | unset | Positional supervised contract inputs. |
| `contractfile` | string | unset | Explicit supervised CONTRACT.md. |
| `reusecontract` | boolean | `false` | Reuse applicable supervised contracts in the workspace. |
| `savecontract` | boolean | `false` | Save accepted supervised contracts. |

### Models and execution — Decisions and advisors

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `usedecide` | boolean | unset | Enable decision-assisted selection, complexity, and bounded wiki auto link repairs with modeldec or OAF_DECIDE_MODEL (false disables). |

### Models and execution — Planning

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `orchestration` | string | `manual` | Execution strategy mode: manual or deterministic auto. |

### Models and execution — Outer loop

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `changetrackroot` | string | `current working directory` | Filesystem root inspected by outer-loop change tracking (default current working directory). |
| `specfile` | string | unset | Alias for outerloopinstructions |
| `taskfile` | string | unset | Alias for outerloopinstructions |
| `trackchanges` | boolean | `automatic with no-change stopping` | Track filesystem changes in the outer loop; enabled automatically when its no-change stopping condition is active. |

### Tools and permissions — Tools and utilities

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `capabilitylimit` | number | `8` | Maximum capabilities exposed when capabilityselection=true |
| `capabilityselection` | boolean | `false` | Select a bounded relevant subset of normalized capabilities before registering MCP tools |
| `policy` | string | unset | SLON/JSON policy definition for shell, tools, delegation, Wiki and network |
| `policyfile` | string | unset | JSON file containing centralized policy definition |
| `toolfallback` | boolean | `false` | Retry in action mode when tool-calling output is malformed. |

### Tools and permissions — MCP connections

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `mcptest` | boolean | `false` | Start the MCP tester. Supply `onport=<port>` for the browser interface. |
| `mcptestmaxresultmib` | number | `6` | Maximum serialized response size in MiB for the MCP browser tester. Use 0 for unlimited. |
| `mcptestreport` | boolean | `false` | With `mcptest=true mcp=...`, print a non-interactive MCP feature report and exit non-zero on failure. |
| `mcpheaders` | string | unset | Required web request headers to forward to server-configured HTTP MCP connections, comma-separated. Disabled by default. Changing values requires a new session. |

### Tools and permissions — MCP proxy and programmatic calls

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `mcpproxyallow` | string | unset | Comma-separated allowlist of downstream tool names exposed through proxy-dispatch |
| `mcpproxydeny` | string | unset | Comma-separated denylist of downstream tool names hidden from proxy-dispatch |
| `mcpproxynative` | boolean | `true` | Enable native function calling for proxy-dispatch (defaults to true; set to false for action-based JSON) |
| `mcpproxythreshold` | number | automatic | Explicit proxy spill threshold in bytes. Zero disables proxy auto-spill. |

### Tools and permissions — Skills and extensions

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `extracommands` | string | unset | Comma-separated extra directories for custom slash commands |
| `extrahooks` | string | unset | Comma-separated extra directories for custom hooks |
| `extraskills` | string | unset | Comma-separated extra directories for custom skills |
| `plugins` | string | unset | Comma-separated Agent Plugins (agent-plugins.org) directories, each containing a plugin.json |
| `pluginsroot` | string | unset | Directory containing multiple Agent Plugins subfolders (default: .openaf-mini-a/plugins) |
| `pluginsroots` | string | unset | Comma-separated directories, each containing multiple Agent Plugins subfolders |
| `skillcontextchars` | number | `8000` | Maximum characters read from each auto-loaded SKILL.md. |
| `skillmanifestchars` | number | `1536` | Approximate character budget for skill descriptions in the system prompt manifest. |
| `skillmaxautoload` | number | `1` | Maximum number of matching skills to auto-load into runtime context. |
| `skillsautolimit` | number | `5` | Maximum results per automatic skill search. |
| `skillsautosearch` | boolean | unset | Automatically select skills via decide, low-cost, then main. Defaults off unless usedecide=true and a decision model (modeldec or OAF_DECIDE_MODEL) is set; false keeps model-led or explicit loading. |
| `skillsmaxchars` | number | `12000` | Shared local/wiki skill guidance character budget per agent run. |
| `skillsmaxloaded` | number | `3` | Maximum distinct local/wiki skills consulted per agent run. |
| `skillwikibackend` | string | unset | Skill library backend: fs, s3, s3fs, es, or http. Defaults to fs. Only needed for a dedicated skill wiki separate from usewiki. |
| `skillwikimounts` | string | unset | SLON/JSON array of read-only skill-library mounts, same shape as wikimounts. Only used with a dedicated skill wiki. |
| `skillwikiroot` | string | unset | Root directory for a dedicated skill library (fs backend). Only needed when not reusing usewiki's wiki. |
| `useskills` | boolean | `false` | Expose the skills utility tool and auto-load high-confidence matching skills. |
| `useskillswiki` | boolean | `false` | Enable the virtual skill library (docs/VIRTUAL-SKILLS.md). Reuses usewiki's wiki when no skillwiki* config is given. |

### Memory and knowledge — Memory stores and retention

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `memorysessionheader` | string | unset | Request header name used to derive a web memory session id. |
| `memorywritemax` | number | `20` | Maximum memory_write calls allowed per run |
| `usememorywrite` | boolean | `true` | Let the model record durable typed memory via the memory_write action (preference, environment, procedure, pitfall, reference) |

### Memory and knowledge — Wiki graph

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `wikigraphreconcile` | string | unset | off\|lexical\|hybrid; relationship reconciliation, default lexical (deterministic, no provider calls) |
| `wikigraphreconcilellm` | string | unset | off\|auto; optional grounded pair validation, default off |
| `wikigraphreconcilemaxcandidates` | number | unset | Maximum discovery candidates per page (default 16) |
| `wikigraphreconcilemaxedges` | number | unset | Maximum added concept memberships per page (default 16) |
| `wikigraphreconcilemaxcalls` | number | unset | Maximum relationship validation calls per invocation (default 8; 0 disables calls) |
| `wikigraphreconcilemaxtokens` | number | unset | Maximum estimated relationship validation tokens (default 16000) |
| `wikigraphreconcilemaxminutes` | number | unset | Maximum reconciliation minutes per invocation (default 1) |
| `wikigraphreconcilemaxpages` | number | unset | Maximum indexing or reconciliation pages per invocation (default 100) |
| `wikigraphreconcilemaxdf` | number | unset | Maximum shared-feature document frequency fraction (default 0.2) |
| `wikigraphembeddingmaxcalls` | number | unset | Maximum graph embedding cache misses per invocation (default 8) |
| `wikigraphembeddingmaxcomparisons` | number | unset | Maximum vector comparisons per invocation (default 10000) |
| `wikigraphcross` | boolean | `true` | Join this wiki's graph with mounted wikis' graphs at query time (explicit @-links, shared tags/aliases/concepts). Requires wikigraphmounts. |
| `wikigraphcrosscap` | number | `5` | Maximum cross-wiki entries appended per query. |
| `wikigraphcrossdepth` | number | `1` | Cross-wiki traversal depth: 1 resolves explicit links, 2 also pulls the target's in-mount related pages. |
| `wikigraphcrossjoin` | string | `link,tag,alias,concept` | CSV of enabled cross-wiki join kinds: link, tag, alias, concept. |
| `wikigraphcrossmaxdf` | number | `0.25` | Skip a shared tag/alias/concept join key present on more than this fraction of a mount's docs. |
| `wikigraphcrossminkeylen` | number | `3` | Minimum length for a shared join key to be used for cross-wiki matching. |
| `wikigraphproximity` | boolean | `false` | Re-rank graph-discovered Retrieval V2 hits by personalized PageRank proximity to the query's lexical seeds (bounded by the graph edge budget). |
| `wikigraphimplicitlinks` | boolean | `true` | Turn unlinked mentions of another page's unique title or alias into grounded `MENTIONS_PAGE` graph edges, weighted below explicit links. Set `false` to remove them on the next reconciliation. |
| `wikigraphautoreconcile` | boolean | `true` | Reconcile graph connections right after single page writes on local wikis up to `wikigraphautoreconcilemaxpages` pages (lexical, model-free settings only; others wait for the next graph build). |
| `wikigraphautoreconcilemaxpages` | number | `200` | Largest wiki (in pages) for which `wikigraphautoreconcile` runs after each write. |
| `wikigraphfalkorpass` | string | unset | FalkorDB password for wiki graph. |

### Memory and knowledge — Wiki retrieval and maintenance

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `dreamwikipolicy` | string | unset | Wiki writes under Dream (preserve or manage, default manage). |
| `wikilintresultlimit` | number | `0` | Default maximum lint issues returned to an agent (0 returns all; dream reorg defaults to 25). |
| `wikirepositorysearch` | boolean | unset | Use repository scoring and project filtering (automatic for repository-only V2 passage indexes) |
| `wikirepositorystructured` | boolean | unset | Score structured options and conditions during repository search (default true) |
| `wikirepositorylexical` | boolean | unset | Boost source filenames, API members, phrases and definitions during repository search (default true) |
| `wikirepositoryselection` | boolean | unset | Select additional answer passages within leading repository pages (default true) |
| `wikirepositorycoverage` | boolean | false | Search additional repository pages and preserve complementary evidence during reranking. Enable with `wikirepositorycoverage=true`. |
| `wikirepositoryadaptive` | string or boolean | auto | Repository reranking profile: auto (default), true for adaptive or false for fixed |
| `wikirepositorydecision` | string | hierarchy with `usedecide=true`, otherwise off | One-shot rank assistance using numeric signals. Choose `off`, `flags`, `arbitrate` or `hierarchy`. May contact the decision provider during preview. See [repository decisions](docs/WIKI-DISCOVERY.md#decision-assisted-repository-ranking). |
| `wikirepositoryblocks` | boolean | unset | Score nearby source lines and use the best block when clipping repository evidence |
| `wikirepositoryneighbors` | boolean | unset | Include bounded adjacent passages in primary repository retrieval |
| `wikirepositoryretrieve` | string | unset | One-shot repository retrieval for goal (local, pool, plan or rank). Requires usewiki=true and wikiroot |
| `wikirepositoryplan` | string | unset | One-shot question-bound repository plan row in JSON |
| `wikirepositoryranking` | string | unset | One-shot question-bound repository ranking row in JSON for local replay |
| `wikirepositorymodel` | string | unset | Configured model role for one-shot plan or rank (main or lc) |
| `wikirepositoryfocus` | boolean | unset | Preview and rank focused windows instead of prefixes (default true) |
| `wikirepositoryrelease` | string | unset | Approve the exact public preview digest for one-shot plan or rank |
| `wikiretrievalv2` | boolean | unset | Prefer V2 passage retrieval (default true); unpublished wikis use legacy retrieval with a warning until explicitly reindexed; false forces legacy. |
| `wikitarget` | string | unset | Initial read-only mount selected by wikiman (otherwise the primary). |
| `wikitelemetry` | boolean | unset | Record local aggregate wiki retrieval telemetry (off by default); writable managers persist it, read-only managers keep it in memory. |

### Memory and knowledge — Wiki model budgets

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `wikiingestbudget` | number | `wikillmbudget` | Estimated input-plus-output token budget per ingestion operation; nonnegative values override wikillmbudget (0 defers model work). |
| `wikillmbudget` | number | `-1 (unlimited)` | Fallback estimated input-plus-output token budget per ingestion operation; -1/unset is unlimited. A nonnegative wikiingestbudget overrides it; this is not an aggregate cap across operations. |
| `wikimaxprompttokens` | number | `0` | Zero/unset tries the complete source, then splits on a context-limit error; positive values defer prompts exceeding that estimated input cap. |
| `wikiingestmaxcalls` | number | `32` | Maximum distillation model calls per source, including failed attempts and synthesis; 0 disables split recovery after the first call. |

### Memory and knowledge — Wiki storage and access

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `wikihttptimeout` | number | `30000` | HTTP wiki request timeout in milliseconds. |
| `wikiman` | boolean | `false` | Start the guided wiki operations manager. |

### Memory and knowledge — Ingestion and absorption

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `maxstagebytes` | number | unset | Maximum bytes for one Office extraction stage (default: 268435456) |
| `officeparts` | string | unset | Office extraction policy (auto, always, or off) |
| `ingestlang` | string | unset | YouTube caption language (default en). |
| `ingesttool` | string | unset | Tool on the configured MCP connection. |
| `ingestargs` | string | unset | MCP tool arguments as JSON or SLON. |
| `ingestselection` | string | unset | MCP result field paths as JSON or SLON. |
| `ingestindexpolicy` | string | preserve | Index policy: preserve source indexes or manage navigation. |
| `ingestexcluderegex` | string | unset | JSON or SLON array of regular expressions matching source-relative paths. |
| `ingestendpoint` | string | unset | Optional S3 endpoint. Defaults to AWS S3. |
| `ingestregion` | string | unset | Optional S3 source region. |
| `ingestbrowsemount` | string | unset | Browse API mount URI. |
| `ingestbrowseprefix` | string | unset | Directory inside the Browse API mount. |
| `ingestsourcelinks` | string | unset | JSON or SLON map with browser, prefix and raw source citation settings. |
| `ingestformat` | string | unset | Set to asciidoc for a document URL without an AsciiDoc extension. |
| `ingestaccesskey` | string | unset | Optional S3 access key. Also reads MINIA_INGEST_ACCESS_KEY |
| `ingestsecret` | string | unset | Optional S3 secret key. Also reads MINIA_INGEST_SECRET |
| `ingestauthorization` | string | unset | Optional Browse API Authorization header. Also reads MINIA_INGEST_AUTHORIZATION |
| `ingestreplaceindex` | string | unset | Comma-separated replacement IDs from a fresh ingestion preview |
| `absorbmaxpages` | number | `100` | Maximum selected absorption pages. |
| `absorbmaxtokens` | number | `100000` | Aggregate absorption model input token estimate limit. |
| `absorboutput` | string | unset | External absorption plan directory (required for read-only planning). |
| `ingestallowemptyprune` | boolean | `false` | Allow pruning a confirmed empty source folder. |
| `ingestmode` | string | `auto` | Ingestion mode: auto (default; deterministic normalization first), normalize, distill (legacy model distillation), or raw. |
| `ingestprune` | boolean | `false` | Remove verified missing sources within this ingestion scope. |
| `ingestsourceid` | string | unset | Stable logical ingestion origin identity. |

### Memory and knowledge — Dream consolidation

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `dream` | boolean | `false` | Run a dream (sleep) pass — LLM-powered memory and/or wiki consolidation — instead of the console. |
| `dreammode` | string | unset | Dream mode selector for dream=true: memory, wiki, or both (default auto: memory when memory is configured, otherwise wiki). |
| `dreamwiki` | boolean | `false` | Force wiki dream when dream=true and memory is also configured. |
| `dreamwikilintresultlimit` | number | `25` | Maximum lint issues returned per dream-agent request (default 25). |
| `dreamwikimaxaffected` | number | `100 (preview only)` | Maximum affected pages in wiki dream plan/dry-run dirty-set previews (default 100). |
| `dreamwikimaxdepth` | number | `3` | Maximum folder depth considered during wiki reorg planning. |
| `dreamwikiminpages` | number | `ignored` | Legacy compatibility option; the current dream runner ignores it and finalizes indexes regardless of page count. |

### Delegation and servers — Delegation and subtasks

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `autodelegation` | boolean | `false` | Enable automatic delegation based on context size and complexity. |
| `autodelegationmaxperstep` | number | `2` | Maximum number of auto-delegations per step. |
| `autodelegationthreshold` | number | `8192` | Tool-result text length threshold that triggers automatic summary delegation when enabled. |
| `forkdecide` | boolean | `true` | Allow bounded configured decision assistance for automatic inheritance. |
| `forkpolicy` | string | `auto` | Outgoing inheritance: auto, legacy, clean, memory, context or full. |
| `forkstatemaxbytes` | number | `65536` | Maximum serialized state size shared with delegated subtasks. |
| `noisytools` | string | unset | Comma-separated tool names whose results always trigger automatic summary delegation, regardless of size (requires autodelegation=true). |
| `showdelegate` | boolean | `false` | Show delegate/subtask events as separate lines (default keeps them inline) |
| `subtasks` | string | unset | Pipe-separated goals for startup delegation. Structured task definitions go in `subtasksfile`. |
| `subtasksfile` | string | unset | Path to a subtasks file for startup delegation. |
| `subtaskssequential` | boolean | `false` | Run startup subtasks sequentially instead of in parallel. |

### Delegation and servers — Worker registry

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `workermode` | boolean | `false` | Start in worker mode for delegated agent execution. |

### Delegation and servers — Web interface

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `browsercontext` | string | unset | Browser context configuration (JSSLON/JSON) or true to auto-enable when needed. |
| `onport` | number | `8888 web / 8080 worker` | Start the web UI on the provided port. |
| `path` | string | unset | Static asset path used by the web UI/worker modes. |
| `ssequeuetimeout` | number | `120` | Web SSE queue timeout in seconds. |
| `webadvanced` | boolean | `false` | Enable trusted Advanced web console APIs (generates a token and opens the browser when webtoken is omitted). |
| `webartifacts` | boolean | `false` | Web-only: enable isolated artifact generation. |
| `artifactworkerurl` | string | unset | Web-only: private worker URL ending in `/artifact-worker`. |
| `artifactdir` | string | private default | Web-only: private artifact storage directory; 24 hour expiry. |
| `webadvancedpath` | string | unset | Local Advanced session journal and preset directory. |
| `webembed` | boolean | `false` | Enable iframe context at `?embed=1`; see [embedding](docs/WEB-EMBED.md). |
| `webembedorigins` | string/array | unset | Exact allowed parent origins; required when embedding is enabled. |
| `webembedfields` | string/object | `{}` | Allowed context field definitions (`type`, optional `required`). |
| `webembedcontextrequired` | boolean | `true` | Require nonempty context for embedded goals. |
| `webembedprompt` | boolean | `false` | Permit one same-origin initial plain-goal draft or submission. |
| `webhandoffsecret` | string | unset | Shared HMAC secret (16+ characters) that enables signed cross-site goal drafts at `POST /handoff`. |
| `webhandofforigins` | string/array | unset | Exact origins allowed to POST `/handoff`; required with `webhandoffsecret`. |
| `webhandoffttl` | number | `300` | Maximum signed handoff age in seconds (30-3600). |

### Output and diagnostics — Display and visualizations

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `format` | string | unset | Final answer format (md\|json\|yaml\|toon\|slon) |
| `showexecs` | boolean | `false` | Show shell/exec events in the interaction stream |
| `useasciiviz` | boolean | `false` | Render oafPrintChart Markdown fences as console charts and expose printChart for interim charts. |

### Output and diagnostics — Files and logging

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `logpromptheaders` | string | unset | Comma-separated request header names to log with web prompts. |
| `warnunknownargs` | boolean | `true` | Warn about unrecognized startup arguments (default true; false disables warnings). |

### Job evaluation

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `eval` | boolean | `false` | Run a native Mini-A evaluation suite instead of one agent goal |
| `evalbaseline` | string | unset | Optional baseline JSON report for current-versus-baseline comparison |
| `evalfile` | string | unset | Evaluation YAML/JSON file or directory containing evaluation definitions |
| `evalout` | string | unset | Optional JSON path for the full machine-readable evaluation report |
| `evalwritebaseline` | string | unset | Optional JSON path to write the current evaluation report as a baseline |

### Evaluation test job

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `evalArgs` | map | `empty map` | Shared agent argument map; scenario args and setup.args take precedence. |
| `evaluatorOptions` | map | `empty map` | MiniAEval constructor options; default empty map. |
| `file` | string | unset | An existing evaluation YAML/JSON file or directory. |
| `scenario` | map | unset | One inline scenario. Supply exactly one of scenario, scenarios or file. |
| `scenarios` | array | unset | An array of inline scenarios using the existing eval schema. |

### Wiki Studio startup

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `openbrowser` | boolean | unset | Open the Studio browser automatically with the access token in the URL fragment (default: true) |
| `studiohome` | string | unset | Directory for Studio state, registry, jobs, backups and audit logs (default: ~/.openaf-mini-a/wiki-studio) |
| `studioallowroots` | string | unset | JSON or SLON array of existing dedicated parent directories allowed to contain wiki roots (default: []). Use canonical paths outside Studio home. System and hidden directories are rejected. |
| `studiosourcedirs` | string | unset | JSON or SLON array of allowlisted local source directories for directory/Git checkout intake, each with id and path (default: []; maximum 50). Use existing dedicated visible directories outside Studio home. |
| `studiomaxsourcebytes` | number | unset | Per-file source quota in bytes (default: 8388608 for non-Office files). An explicit value also sets the Office quota unless overridden. |
| `studiomaxofficesourcebytes` | number | unset | Per-file Office quota in bytes (default: 134217728 unless studiomaxsourcebytes is explicitly set) |
| `studiomaxbatchbytes` | number | unset | Total source bytes per upload, expanded ZIP or local snapshot (default: 268435456) |
| `studiomaxstagebytes` | number | unset | Maximum staged Office bytes across one import run (default: 268435456) |
| `studiomaxbackupinternalbytes` | number | unset | Total uncompressed bytes of hidden wiki files allowed when creating, verifying or restoring a snapshot (default: 1073741824) |
| `studiohost` | string | unset | IPv4 listener address (default: 127.0.0.1). Use 0.0.0.0 for all container interfaces. |
| `studioorigin` | string | unset | Exact browser origin when the published hostname, scheme or port differs from the listener. |
| `studiobrowseuri` | string | unset | Same-origin URI for the read-only Wiki Studio browser (default: /browse) |

### Plugin manager

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `pluginquery` | string | unset | Public marketplace search text |
| `pluginacquisition` | string | unset | Acquired artifact ID for inspect/install/export |
| `pluginop` | string | unset | Plugin operation: list, create, inspect, convert, export, install, enable, disable, remove |
| `pluginman` | boolean | unset | Open guided plugin manager |
| `pluginsource` | string | unset | Local folder/ZIP, public HTTPS archive, github:owner/repo or npm:package@version |
| `pluginout` | string | unset | Converted plugin destination |
| `plugintarget` | string | unset | Plugin destination: minia, claude, chatgpt, opencode, copilot, universal, all |
| `pluginformat` | string | unset | Source format override (default auto) |
| `pluginspec` | string | unset | Creation specification JSON file |
| `pluginexclude` | string | unset | Explicit excluded component IDs |
| `plugindryrun` | boolean | unset | Analyze plugin compatibility without writing output |
| `pluginid` | string | unset | Installed plugin identity |

### Wiki ontology and discovery

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `discoveryoperation` | string | unset | Wiki Discovery operation. Confirm explicit mutations with confirm=true. |
| `discoveryparams` | string | unset | Discovery parameters as JSON or SLON. |
| `discoverypolicy` | boolean | unset | With wikidiscover, inspect policy without connecting to sources. |
| `discoverycalls` | number | unset | Reduce the Wiki Discovery call ceiling. |
| `discoveryintro` | string | unset | Local ranking context for Wiki Discovery. |
| `discoveryinteractive` | boolean | unset | Prompt for queued discovery approvals and questions. |
| `discoverygoal` | string | unset | Optional Wiki Discovery focus. |
| `wikiontology` | boolean | unset | Enable local typed Wiki evidence and the `wiki_ontology` action (off by default) |
| `wikiontologyadvisor` | boolean | unset | Enable explicit ontology model proposals in WikiMan |
| `wikiontologyadvisordream` | boolean | unset | Run incremental advisor after writing Wiki Dream with advisor and ontology refresh enabled |
| `wikiontologyadvisorbudget` | number | unset | Dream advisor total token budget per run (default 32768) |
| `wikiontologyadvisorcalls` | number | unset | Dream advisor maximum model calls per run (default 4) |
| `wikiontologyadvisorseconds` | number | unset | Dream advisor model time budget in seconds (default 120) |
| `wikiontologyingest` | boolean | unset | Refresh ontology after verified ingestion |
| `wikiontologydream` | boolean | unset | Refresh ontology after offline Wiki Dream |
| `citations` | string | `auto` | [Check numbered citations](#checking-numbered-citations) with `auto`, `always`, `strict` or `off` |
| `citationsfile` | string | unset | Batch JSON report path, separate from the answer |
| `citationsenvelope` | boolean | false | Batch stdout JSON containing the answer and source records |
| `wikiunifiedretrieval` | boolean | unset | Answer from current Wiki evidence and enabled knowledge layers. Without `wikiroot`, reads local mounted wikis |
| `wikidiscoverygaps` | string | unset | Investigation queue: off (default), review or auto |
| `wikidiscover` | boolean | false | Run local Wiki Discovery with the administrator profile. Use dryrun=true for inventory only. |
| `wikidiscoverydir` | string | unset | Startup only, private managed Discovery directory outside wiki roots (MINIA_DISCOVERY_DIR). |
| `wikidiscoveryprofile` | string | unset | Startup only: absolute path to the Discovery profile (.json, .yaml or .yml); alternative to MINIA_DISCOVERY_PROFILE. Create one with ojob utils/wikiDiscoveryProfile.yaml. |
| `wikifamilies` | string | unset | Startup only, private Ontology Families grants JSON file (alternative to MINIA_FAMILY_GRANTS). |

### Context, embeddings and delegation

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `historyembeddings` | string | auto | History embeddings: auto or off. |
| `skillsembeddings` | string | auto | Skill discovery embeddings: auto or off. |
| `embeddingmaxcalls` | number | 9 | Maximum embedding provider calls per search. |

### Worker startup

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `apiallow` | string | unset | Comma-separated IP allowlist |
| `apitoken` | string | unset | Required bearer token for authentication |
| `defaulttimeout` | number | `300000 ms` | Default task deadline in milliseconds |
| `maxtimeout` | number | `600000 ms` | Maximum allowed task deadline in milliseconds |
| `taskretention` | number | `3600 seconds` | Seconds to keep completed task results |
| `workerdesc` | string | `Mini-A worker API` | Worker description reported by /info |
| `workername` | string | `mini-a-worker` | Worker name reported by /info |

### Web startup

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `webtoken` | string | unset | Shared secret required as an x-mini-a-token header, or ?token= for the SSE stream. Advanced mode generates a fresh token when omitted; Simple mode without a token leaves the server open to anyone who can reach the port. |

### Standalone absorption

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `absorbop` | string | `status` | plan, show, apply, status, resume, delete or cancel |
| `absorbplan` | string | unset | Saved plan ID (show/apply/resume/delete/cancel) |
| `absorbspec` | string | unset | JSON, YAML (.yaml/.yml) or SLON (.slon) file, or inline JSON/SLON map or sources array (plan) |

### Compatibility and reserved options

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `wikidreambudget` | number | `not enforced` | Reserved dream-scope estimated token budget; the current dream runner does not enforce it. Use dreammaxsteps to bound model steps. |

### Other public parameters

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `modelman` | boolean | `false` | Start the model manager UI instead of the console. |

See the [wiki guide](docs/WIKI.md), [delegation guide](docs/DELEGATION.md), and [absorption guide](docs/ABSORB.md) for operation-specific examples and restrictions.

| Parameter | Description | Default |
| --- | --- | --- |
| `runmaxtokens` | Aggregate model-token admission cap for `orchestration=auto`, including descendants and acceptance review. Provider usage is preferred; missing usage is estimated. In-flight responses may exceed estimates. | `0` (unlimited) |
| `runmaxtimems` | Aggregate elapsed-time admission cap in milliseconds for `orchestration=auto`. Prevents new calls and dispatch after expiry; existing transport/tool timeouts govern in-flight work. | `0` (unlimited) |

### Reliable automatic orchestration

`orchestration=auto` tracks progress from relevant new tool evidence and accepted task results. Repeating a successful call with unchanged output does not reset the progress guard. Mini-A changes approach after four active steps without progress or when the same acceptance check blocks two consecutive drafts without new evidence. Both paths share a limit of two recovery attempts. Missing source passages use the separate evidence repair budget. Waiting for a child does not count toward the progress limit. Delegation timeouts still apply.

If a failed read-only research task blocks a queued task, Mini-A can check the parent's draft and retrieved evidence against the original research criteria. The queue advances only after those checks pass. For numbered wiki citations, the reviewer receives excerpts and supporting lines from the cited page ranges within the existing evidence budget.

With `usedecide=true` and a configured decision model, automatic execution may
use bounded decision calls to recommend a recovery, skip a low-value automatic
summary delegation, or review eligible read-only evidence. The acceptance fast
path requires recognized read-only tools, complete evidence and a supported
verdict for each criterion; otherwise it uses the existing reviewer. Decisions do
not alter permissions or reset the progress guard. New optional calls are limited
to eight per run, five seconds per call and fifteen seconds of cumulative call
time, with two consecutive failures disabling them. Unsupported transports and
exhausted allowances fall back to the existing behavior.

When delegation is already enabled, automatic mode can propose a task
breakdown for a multi-step execution goal with no existing plan or task graph. It first asks
the decision model whether delegation is worthwhile, then asks the main model for
two to five task contracts. The complete graph is validated and checkpointed
before scheduling; conflicting scopes still serialize. The original goal remains
the final acceptance requirement. A negative, unavailable, invalid or unaffordable
proposal falls back to normal execution. There is at most one attempt per unchanged
goal, and children do not recursively decompose. This does not enable delegation
or supervised mode. On durable resume, pending undispatched tasks are requeued;
previously running tasks remain subject to reconciliation rather than replay.
Remote automatic decomposition requires workers advertising `compute-only-v1`,
`prepared-context-v1`, and `task-outcome-v1`. Tasks without file scopes use the
compute-only profile. File-bearing tasks additionally require `scoped-files-v1`,
an API token, and a shared utility root at the same canonical path on parent and
worker. The parent checks its permissions and asks each eligible worker to
validate the task's existing read and write scopes against its own permissions;
the task is pinned to an admitted worker instance. Workers repeat validation at
admission and child startup. Scoped tasks expose only built-in `read` and, when
permitted, `apply_patch`, with separate read and write ceilings and both policy
authorities enforced. Shell, external MCP servers, skills, and recursive
delegation are disabled. These application-level restrictions are not an operating
system sandbox. Model provider calls and normal worker administration still occur. A proposal that
needs unsupported access or cannot pass preflight falls back to the parent's existing execution path. Older
workers remain usable for explicit delegation but not this automatic path.
Decision ranking may reorder equally ready tasks; dependency priority, resource
ownership and FIFO fallback remain authoritative.

`acceptanceoptimization=true` skips semantic review when a required deterministic check has already failed. `proxyargrepair=true` repairs a missing proxy `action` from an exact `operation: status|list|search` only when no downstream tool is specified. Both settings can be disabled independently.

Applications embedding Mini-A can register a complete answer contract with `agent.setAcceptanceContract({ goal, bindings }, evidenceProvider)`. Each binding has `name`, `evidence`, optional `path`, and `transform` (`identity`, `length`, or `sum`). The provider returns evidence records containing `value`, `complete: true`, and `fingerprint: sha256(stringify(value, __, ""))`. Registration asserts application-owned coverage of the exact goal; it is not exposed as a model tool. Only an exact JSON answer derived from those bindings can replace the root semantic check. Extra prose, missing evidence, or a different goal retains semantic review. Supervised acceptance remains authoritative.

`memoryreflectmode=background` queues eligible reflection snapshots under `~/.openaf-mini-a/reflection-queue`. Console and web sessions schedule a daemon consumer after publishing the answer. The consumer retains notifications from other sessions and retries temporary memory-lock contention until foreground work becomes idle. Deferred jobs stay queued for a later pass while the consumer checks other jobs. Background reflection starts only when foreground runs are idle; a new foreground run waits if reflection already owns the memory lifecycle lock.

A one-shot CLI invocation queues background reflection only if the stores required by `memoryscope` can be reopened in a later process. For `memoryscope=both`, this includes a dedicated session channel if configured, or the global channel shared by both stores. Use `memoryuser=true` to configure file-backed global and session stores. The CLI recognizes persistent file and MVS channels, remote channels with an endpoint, and supported database configurations. With a replayable destination, it leaves the current job queued and processes at most one runnable older job after output. `memoryreflectmode=sync` runs reflection during finalization, including for in-memory stores. `memoryreflect=false` disables both enqueueing and consumption.

Jobs retain their original session and destination. Failed jobs remain inspectable after three attempts; malformed files are renamed with `.invalid`. The queue retains at most 256 job files, reclaiming the oldest completed or failed jobs at capacity. Pending jobs stay queued. If full, the current snapshot remains in memory for retry and a warning is logged.

Use `utils/reflectionQueue.yaml` to maintain the queue in batch:

```sh
ojob utils/reflectionQueue.yaml details=true
ojob utils/reflectionQueue.yaml action=drain memoryuser=true maxjobs=10
ojob utils/reflectionQueue.yaml action=prune olderdays=30
ojob utils/reflectionQueue.yaml action=prune olderdays=30 apply=true
```

Audit reports queue metadata without opening memory channels. To match a destination, supply the original `memorych`, `memorysessionch`, `memoryscope`, and `memorymd` settings, or the corresponding `memoryuser` or `memoryusersession` defaults. Drain uses the same destination matching, memory locks, and retry budget as the background consumer. It counts retries toward `maxjobs` and uses `memoryreflectmodel` or `OAF_REFLECT_MODEL` before falling back to low-cost and main model settings. Prepared jobs can be replayed without a model.

Prune previews jobs by default. With `apply=true`, it moves eligible files to a batch directory beneath `reflection-queue/archive`. Age-based pruning selects completed and failed jobs by last update. For a manually reviewed selection, pass full job IDs as a comma-separated `ids` value. Explicit selection can include pending jobs, and all running jobs are protected. An unmatched destination can belong to a configuration absent from the batch invocation.

Final-answer acceptance review is opt-in with `acceptancereview=true` (default `false`). When enabled, reviews display progress, elapsed time, and an accepted/not accepted result in the console log. Streamed answers remain provisional until accepted; a rejected answer can be followed by a revised answer. Explicit delegated-task contracts and supervised acceptance remain mandatory. Their model transport timeout is capped at 30 seconds, preserving a shorter `timeout` from the validation model (or main model fallback). A timed-out or failed review leaves acceptance incomplete; disabling `memoryreflect` does not disable acceptance. The timeout applies to the provider transport, rather than imposing a wall-clock deadline on all finalization work.

Large delegated deliverables remain intact in execution checkpoints. Parent-context previews are limited to 8,000 characters and include a `resultReference` for any remainder. Read it with `execution-task` using `action=result`, `taskId`, `offset` and `maxChars` (up to 12,000 characters per page). The response includes `totalChars` and `hasMore`. Parent takeover results are returned by the existing sub-agent result interface as well.

Malformed acceptance-review output receives one retry per unchanged review input. The failure allowance is checkpointed. Invalid reviewers do not trigger repeated worker repairs. Repeated explicit capability failures (such as unavailable source generations) stop equivalent tool dispatches after two failures; the agent must choose a permitted alternative or disclose the blocker. Once delegation has settled with exhausted deliverables, Mini-A publishes one useful partial synthesis with the unresolved criteria instead of regenerating equivalent final answers.

Automatic research delegation returns findings directly instead of inventing shared files. Research sub-agents cannot use shell, write files, or invoke tools without explicit read-only metadata. The parent waits while automatic workers run, then synthesizes their results. Exhausted research deliverables may receive one tool-free parent completion attempt, using the original acceptance criteria. Task checkpoints retain this limit. Action tasks with uncertain outcomes are not replayed automatically.

Sub-agent summaries are derived from current task state and remain available independently of activity-log retention. They distinguish queued, running, reviewing, repairing, accepted, and blocked work. Stream events include ordered sequence numbers so replayed deltas and superseded attempt starts cannot append duplicate text.

The web UI shows one provisional draft at a time, labeled while acceptance is checked or retried. Finished delegated tasks can be reviewed again when new evidence arrives, releasing queued dependents only after their original criteria pass. If execution stops before acceptance, Markdown and raw output retain the latest complete draft as an **unverified partial result**, together with the stop reason and unresolved task. Structured answers retain their output format; inspect execution metadata for acceptance status.


An unchanged answer, goal, execution revision and supporting evidence reuse the final acceptance verdict. Artifact freshness is checked by content, with each shared path hashed once per pass outside the execution lock; changed evidence or task revisions require fresh acceptance. With `debug=true` or `verbose=true`, automatic mode reports starts and elapsed times for artifact checks, conversation saves, checkpoints and cleanup. Slow stages (at least one second) also report their elapsed time without those flags. Debug traces and durable run traces include `execution_timing` events; lock waits of at least 100 ms are recorded separately. These timings help distinguish acceptance requests from persistence and cleanup before the final “Conversation saved” message.

Delegation accepts an optional `task` contract:

```json
{
  "goal": "Read the revenue data and return the total",
  "waitForResult": false,
  "task": {
    "id": "revenue",
    "dependencies": [],
    "resources": { "reads": ["reports/revenue.json"], "writes": [] },
    "criteria": [
      { "id": "total", "requirement": "Return the requested total", "method": "semantic" }
    ]
  }
}
```

Use `delegate-subtask` with this payload. Dependencies name previously registered task IDs; they become runnable after predecessor acceptance. `execution-task` with `action=status` exposes the graph; `action=revise` registers or revises a task contract before delegation. Revisions retain existing criteria and invalidate dependent results. Running and unreconciled tasks cannot be revised. Plan hierarchy is separate from execution dependencies.

Resource names are canonical local paths or exact external-resource names/URLs. Directory scopes include descendants. Overlapping writes serialize against readers and writers; an omitted scope defaults to exclusive `writes:["*"]`. These declarations coordinate work within the run; existing tool permissions remain authoritative. Parent tool access also waits for conflicting active children. Declare independent scopes to enable parallel work. Use `subtask-status` with `waitSeconds=10` for bounded waiting without repeated model polling.

Lifecycle `status=completed` means the child returned. Additive `outcome` distinguishes success, partial work, blockers, failures, cancellation, and uncertain outcomes; `acceptance` is `pending`, `accepted`, or `rejected`. A dependent task requires an accepted result. Deterministic criteria use `method=answer` with the existing assertion operators for response artifacts, or `method=artifact` with a file `path`, optional `format=json|yaml`, and `assertion`. `method=schema` reuses OpenAF schema validation with `schema`, optional artifact `path`, and optional `format`. Assertions must be objects such as `{equals: "19"}`; expression strings are rejected before submission. Answer comparisons use strings unless `format=json` or `format=yaml` is declared. Answer assertions do not prove external actions. Semantic criteria use selective model review, preferring `modelval` when configured. Missing evidence remains unaccepted. Artifact fingerprints are checked again before dependent execution and final acceptance.

Optional `runmaxtokens` and `runmaxtimems` require automatic orchestration. Tokens are reserved across calls and child allocations; 15% remains available for acceptance review and integration. Explicit caps default to zero/unlimited. Admission uses a prompt estimate plus a 1,024-token response allowance; provider-reported usage replaces estimates when available. Native continuation rounds without reported usage remain estimated. Responses may exceed estimates, and elapsed-time caps do not interrupt already admitted transport or tool operations. These controls are admission limits rather than exact billing limits.

Remote workers advertise `task-outcome-v1` and `execution-budget-v1`. Older workers remain usable for uncapped work with parent-side acceptance; capped work requires a budget-capable worker. Worker-configured caps remain ceilings on incoming allocations. Use `durable=true` for atomic checkpoints containing task revisions, acceptance, budget reservations, and remote submission identities. Resume observes existing remote submissions before considering further work. Automatic execution failures retry only tasks declared read-only or `idempotent:true`; an unsettled capped allocation is retained instead of being granted again to a new attempt. Unknown outcomes retain ownership and reservations; an absent receipt never authorizes replay. Inspect and resolve uncertain external effects before starting replacement work.

Run deterministic coverage with `ojob tests/execution.yaml`. For repeated live-provider comparisons, use `evals/orchestration.yaml` through the existing evaluation runner. Reports include verified completion, unaccepted tasks, progress/recovery counts, aggregate tokens, elapsed time, and tool-call counts. Deterministic checks do not establish provider-backed completion-quality improvements.

### Mode, provider, and stream diagnostics

`mode` selects a behavior preset; it does not identify the provider. For example,
`mode=ollama` can run with Gemini configured through `OAF_MODEL` or `model`.
Startup reports the resolved provider and model alongside the mode preset.
The executor renders the action envelope's `answer` field even when provider
JSON mode is disabled. Plain chatbot responses continue to render as plain text.

The pre-request **working context only** estimate excludes other request content
(such as instructions and tool schemas). Per-call usage comes from provider
statistics when available; the cost line reports **cumulative session usage**.
Dynamic tool selection uses isolated, tool-free requests. A valid empty selection
means no tools are needed; selection failures retain the existing fallback sequence.

Wiki graph extraction, model budgets, saved defaults and resume controls are documented in [Graph builds](docs/GRAPH-BUILDS.md).

### Additional runtime and launcher options

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `acceptancereview` | boolean | `false` | Review final answers before acceptance. |
| `acceptanceoptimization` | boolean | `true` | Skip semantic acceptance review when a required deterministic check fails. |
| `proxyargrepair` | boolean | `true` | Repair unambiguous read-only proxy operation aliases. |
| `orchestrationcontext` | string | `auto` | Automatic strategy context: auto, interactive, or batch. |
| `usejsonschema` | string | `auto` | Schema responses: auto or off. |
| `wikihydrate` | boolean | `false` | Console shortcut: create/update a wiki from `source=<folder>` using `utils/wikiHydrate.yaml`. |
| `wikidream` | boolean | `false` | Console shortcut: run wiki Dream maintenance. |
| `wikiquery` | boolean | `false` | Console shortcut: query an existing wiki. |
| `hitl` | string | `off` | Human review mode. Choose `off`, `policy`, `auto` or `strict`. |
| `hitlcheckpoints` | string | `action` | Comma-separated `clarification`, `plan`, `action` and `result`. |
| `hitltimeout` | number | `300000` | Approval lifetime in milliseconds, from 1 to 86400000. |
| `hitlsign` | boolean | `false` | Send approved MCP calls a signed HS256 JWT as `hitl-approval-id`. |
| `hitlsignkeyenv` | string | `MINI_A_HITL_SIGN_KEY` | Environment variable holding the signing secret (at least 32 bytes). |
| `hitlsignttl` | number | `60000` | Signed token lifetime in milliseconds, from 1000 to 3600000. |
| `shellguard` | string | `auto` | Shell decision guard: auto, off, or decide (required decision model). |
| `shellguardask` | string | `medium` | Minimum shell risk requiring approval: low, medium, high, critical. |
| `shellguarddeny` | string | `critical` | Minimum shell risk denied without approval. |
| `shellguardtimeout` | number | `5000` | Shell decision request timeout in milliseconds. |

### Web result polling

`/prompt` returns a `runId` for each accepted request. `/result` retains `status: processing|finished` and adds `outcome: processing|success|failure|cancelled`, the owning `runId`, and an error for unsuccessful runs. A terminal failure or cancellation does not become a successful answer.

Clients may send `ifTranscriptRevision` from the previous response. Matching revisions omit `content` and `history` while still returning status, plan and subagent metadata; retain the last full transcript and reset the revision when changing conversations. Requests without a revision always receive full snapshots, including copy/export/history consumers.

### Embeddings for history and skill discovery

Define `OAF_EMBED_MODEL` with an independent embedding provider configuration to
use hybrid retrieval automatically within enabled history and skill features.
For example, `OAF_EMBED_MODEL='(type: ollama, model: embeddinggemma-2)'`.
This requires an OpenAF runtime supporting `$gpt(chatConfig, embeddingConfig)`.
Older runtimes fall back to lexical search.

Keep using `historyvm=true` with durable conversation storage for history recall,
and `useskills=true` / `useskillswiki=true` for the desired skill sources.
Embeddings do not enable these features themselves. History remains scoped to the
active conversation branch; it is retrieved when requested, rather than injected
before every turn. Explicit skill references retain their existing behavior.

Use `historyembeddings=off` or `skillsembeddings=off` to disable either integration.
`embeddingmaxcalls=9` limits provider calls per search (at most eight missing content
vectors plus a query vector). Cache hits make no provider calls. Summaries are
indexed before 2,000-character original-content chunks, with 200-character overlap.
Cold searches have partial semantic coverage; subsequent searches progressively
index the remaining eligible content. Skill discovery embeds names, descriptions
and discovery metadata, then uses the existing model selection and permission checks.
See [Embedding model uses](docs/EMBEDDINGS.md) for every place Mini-A calls the
embedding model, including wiki graph reconciliation.

History search tools accept `mode=exact` to retain their prior search behavior.
Empty queries retain browsing behavior without provider calls. History results
include retrieval status; skill runtime events report coverage, calls and fallback.
Provider failures preserve lexical results; three consecutive failures trigger a
60-second cooldown. History vectors live in `<conversation>.historyvm/embeddings.db`;
skill vectors live in `~/.mini-a/cache/skill-embeddings.db`. Cache files contain derived
content vectors and can be removed while Mini-A is stopped to rebuild them on demand.
Cache lock files prevent concurrent writers. Changing content or model configuration
creates new cache entries. Embedding requests send eligible text to the configured provider.

Run `oaf -f tests/semanticRetrieval.js` for deterministic retrieval tests. For live
quality validation, set `MINIA_EMBED_QUALITY_CACHE` to a persistent writable cache path
and run `oaf -f tests/semanticRetrievalQuality.js`. Source-checkout validation can set
`MINIA_EMBED_OPENAF_SOURCE=../openaf/js/owrap.ai.js`; normal Mini-A does not load sibling sources.

Embedding usage is included in `/stats`, its JSON export, the Mini-A metrics
endpoints, and Advanced Statistics. The `embeddings` metrics report provider
calls, cache hits, failures, elapsed milliseconds, input tokens, total tokens,
and usage reports. `llm_calls.embeddings` contributes to `llm_calls.total`;
cache hits do not count as provider calls. Embedding tokens remain separate from
generative-model token counters. Token totals include only usage returned by the
provider; missing usage displays as `Unavailable`, and `usage_reports` indicates
how many requests supplied usage. These embedding counters accumulate across
retrieval clients in the current process, including wiki, history, and skill
retrieval; separate worker processes maintain their own counters.

### Acquiring public plugins

The plugin manager accepts public HTTPS ZIPs, VSIX URLs, npm tarballs,
`github:owner/repo` and `npm:package@version`. Downloads never run package
scripts, hooks or MCP servers. GitHub repositories resolve to a fixed commit.
Private sources and credentials are unsupported.

Use `pluginop=sources` to list the Claude, Codex and Copilot repository catalogs.
Search a catalog with `pluginop=search pluginsource=claude pluginquery=review`.
For public npm/OpenCode discovery, use `pluginsource=opencode` with `search`.
Search results contain source descriptors; `acquire` accepts these as structured
requests through `/plugin` or the web manager. In the guided console, paste the
source descriptor JSON when acquiring a catalog package.

For example:

```sh
mini-a pluginop=acquire pluginsource=github:owner/repository
mini-a pluginop=inspect pluginacquisition=ACQUISITION_ID
mini-a pluginop=install pluginacquisition=ACQUISITION_ID
mini-a pluginop=export-original pluginacquisition=ACQUISITION_ID pluginout=original.zip
mini-a pluginop=acquisitions
mini-a pluginop=acquisition-remove pluginacquisition=ACQUISITION_ID
```

Reuse the returned acquisition ID to install or export the inspected bytes.
Installations start disabled. Unsupported packages remain available for file
inspection and original export; conversion requires compatible components and
explicit exclusions for blockers. Ordinary VSIX extensions cannot execute in
Mini-A. Web acquisition runs in the background and supports cancellation.

Downloads are capped at 25 MiB, extraction at 100 MiB and 10,000 entries. The
cache holds up to 20 artifacts; remove unused acquisitions to free space.
Original exports preserve artifact bytes. Repository exports are pinned source
snapshots. Removing an acquisition does not remove installed copies.

VS Code Extension Marketplace browsing is not integrated: use its public page
and provide a public VSIX artifact URL, or download and inspect outside Mini-A.
Generic Git hosts without a public ZIP endpoint are not fetched by invoking Git.
