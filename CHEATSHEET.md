# Mini-A Quick Reference Cheatsheet

A comprehensive quick reference for all Mini-A parameters, modes, and common usage patterns.

**Website**: https://mini-a.ai | **Toolkit**: https://tk.mini-a.ai

## Table of Contents

- [Quick Start](#quick-start)
- [Agent Files & Plugins](#agent-files--plugins)
- [Additional Parameter Quick Reference](#additional-parameter-quick-reference)
- [Core Parameters](#core-parameters)
- [Model Configuration](#model-configuration)
  - [Model Strategy Modes](#model-strategy-modes)
- [Shell & Execution](#shell--execution)
- [MCP Integration](#mcp-integration)
- [Planning Features](#planning-features)
- [Deep Research Mode](#deep-research-mode)
- [Outer Loop Autonomous Coding](#outer-loop-autonomous-coding)
- [Visual & Output](#visual--output)
- [Knowledge & Context](#knowledge--context)
- [Working Memory](#working-memory)
- [Wiki Knowledge Base](#wiki-knowledge-base)
- [Virtual Skill Library](#virtual-skill-library)
- [Choosing Knowledge Features](#choosing-knowledge-features)
- [Dreams (Sleep Pass)](#dreams-sleep-pass)
- [Mode Presets](#mode-presets)
- [Delegation](#delegation)
  - [Sub-agents, Forked Sub-agents & Auto-delegation](#sub-agents-forked-sub-agents--auto-delegation)
- [Advanced Features](#advanced-features)
  - [Web UI Parameters](#web-ui-parameters)
- [Rate Limiting & Performance](#rate-limiting--performance)
- [Security & Safety](#security--safety)
- [Docker Usage](#docker-usage)
- [Common Examples](#common-examples)
- [Console Commands](#console-commands)
- [Quick Tips](#quick-tips)

---

## Quick Start

### Minimal Setup

```bash
# 1. Set your model
export OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'your-key', timeout: 900000, temperature: 1)"

# 2. Run Mini-A
mini-a goal="list files in current directory" useshell=true
```

### With Low-Cost Model (Dual-Model)

```bash
export OAF_MODEL="(type: openai, model: gpt-4, key: 'your-key')"
export OAF_LC_MODEL="(type: openai, model: gpt-3.5-turbo, key: 'your-key')"
mini-a goal="summarize this repository"
```

## Agent Files & Plugins

- Use `agent=<path-or-inline-markdown>` to preload Mini-A parameters from YAML frontmatter metadata.
- Use `--agent` to print a starter agent markdown template.
- Use `--skill` to print a starter skill markdown template.
- Use `--command` to print a starter slash-command markdown template.
- Use `--hook` to print a starter hook YAML template.
- See [AGENT-CHEATSHEET.md](AGENT-CHEATSHEET.md) for the full key mapping and examples.

### Agent Plugins

Mini-A supports the [Agent Plugins](https://agent-plugins.org) 1.0.0 directory format. A plugin contains a required `plugin.json` manifest and may contribute `skills/` and/or MCP servers in `mcp.json`. Loaded plugin skills behave like ordinary skills, and plugin MCP servers behave like ordinary MCP connections.

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `plugins` | string | - | Comma-separated explicit plugin directories; each directory must contain `plugin.json` |
| `pluginsroot` | string | `~/.openaf-mini-a/plugins` | Directory containing one level of plugin subdirectories |
| `pluginsroots` | string | - | Comma-separated additional plugin-root directories |
| `homedir` | string | user home | Changes the default plugin root and per-plugin data location |

```bash
# Load one or more explicit plugin directories
mini-a goal="use the available plugin skills" \
  plugins="~/plugins/reports,~/plugins/issue-tracker"

# Discover every plugin immediately under a shared root
mini-a goal="summarize this repository" pluginsroot=~/team-plugins
```

- Plugin skill directories are appended after built-in and `extraskills` directories, so they cannot shadow an existing skill with the same name.
- `plugins`, `pluginsroot(s)`, `extraskills`, and `mcp=` compose; none replaces the others.
- For plugin stdio MCP servers, Mini-A provides `PLUGIN_ROOT` and a managed `PLUGIN_DATA` directory at `~/.openaf-mini-a/plugin-data/<plugin-name>/`. The placeholders `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` may be used in plugin `mcp.json` arguments, environment values, and working directory.
- A malformed plugin or MCP entry is skipped with a warning without preventing other plugins, skills, or MCP servers from loading.

See [Agent Plugins support](docs/AGENT-PLUGINS.md) for the manifest layout, supported transports, security constraints, and OpenAF-version limitations.

---

## Core Parameters

See [JSON and SLON parameter examples](USAGE.md#json-and-slon-parameter-examples) for paired values across the CLI and jobs.

### Required

| Parameter | Description | Example |
|-----------|-------------|---------|
| `goal` | Objective for the agent to achieve | `goal="analyze code and suggest improvements"` |
| `exec` | Execute one custom slash command/skill template non-interactively (different from `goal`) | `exec="/my-command arg1 arg2"` |

### Essential Options

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `maxsteps` | number | `15` | Maximum consecutive steps without progress before forcing final answer |
| `earlystopthreshold` | number | `3` (5 with LC) | Identical consecutive errors before early stop (auto-adjusts for low-cost models) |
| `noagentsmd` | boolean | `false` | Disable automatic discovery and injection of the nearest `AGENTS.md` file |
| `verbose` | boolean | `false` | Enable verbose logging |
| `debug` | boolean | `false` | Enable debug mode with detailed logs |
| `debugfile` | string | - | Redirect debug output to a file as NDJSON instead of screen (implies `debug=true`) |
| `debugch` | string | - | SLON/JSON debug channel for main LLM (requires `$llm.setDebugCh`) |
| `debuglcch` | string | - | SLON/JSON debug channel for low-cost LLM |
| `debugdecch` | string | - | SLON/JSON debug channel or native file path for decision LLM |
| `debugvalch` | string | - | SLON/JSON debug channel for validation LLM; when no dedicated `modelval` is configured, validation calls to the main LLM are logged directly to this channel |
| `raw` | boolean | `false` | Return raw string instead of formatted output |
| `nologtrunc` | boolean | `false` | Disable truncation of long log output lines (show full content) |
| `outfile` | string | - | Path to save final answer (if not provided, prints to console) |

**Examples:**

```bash
# Basic goal with verbose logging
mini-a goal="summarize README.md" verbose=true

# Debug mode for troubleshooting
mini-a goal="find errors in logs" debug=true useshell=true

# Save output to file
mini-a goal="generate project report" outfile=report.md useshell=true
```

---

## Model Configuration

### Model Parameter

| Parameter | Description | Example |
|-----------|-------------|---------|
| `model` | Override OAF_MODEL for this session | `model="(type: openai, model: gpt-4, key: '...')"` |
| `modeldec` | Override OAF_DECIDE_MODEL for this session | `/model dec` or `modeldec="(type: openai, model: gpt-5-mini, key: '...')"` |
| `modellc` | Override OAF_LC_MODEL for this session | `modellc="(type: openai, model: gpt-3.5-turbo, key: '...')"` |
| `modelval` | Override OAF_VAL_MODEL for this session | `modelval="(type: openai, model: gpt-4o-mini, key: '...')"` |
| `modelman` | Launch interactive model manager | `modelman=true` |
| `memoryman` | Launch interactive memory manager (global/session memory ops) | `memoryman=true usememory=true memoryuser=true` |
| `modellock` | Lock model tier: `"main"`, `"lc"`, or `"auto"` (default) | `modellock=lc` |
| `lcescalatedefer` | Defer escalation 1 step when LC confidence ≥ 0.7 (default: `true`) | `lcescalatedefer=false` |
| `lcbudget` | Max LC tokens before switching permanently to main model (0=unlimited) | `lcbudget=50000` |
| `lcjsonretries` | Extra same-step LC retries on invalid JSON before falling back to main (default: `1`) | `lcjsonretries=2` |
| `llmcomplexity` | Use LC model to validate "medium" complexity heuristic (default: `false`) | `llmcomplexity=true` |
| `promptprofile` | System prompt verbosity profile: `minimal`, `balanced`, or `verbose` (default when unset: `minimal` in chatbot mode, `verbose` with `debug=true` outside chatbot mode, otherwise `balanced`) | `promptprofile=minimal` |
| `systempromptbudget` | Maximum estimated token size for the system prompt. When exceeded, Mini-A drops lower-priority sections such as examples and detailed tool guidance | `systempromptbudget=4000` |

### Model Strategy Modes

`modelstrategy` controls how Mini-A allocates work between the main model and the LC (low-cost) model when both `OAF_MODEL` and `OAF_LC_MODEL` are configured. All three modes require a dual-model setup; with only one model configured they behave identically.

#### Choosing a mode

| Mode | When to use |
|------|-------------|
| `default` | General-purpose work. Mini-A starts on the main model for the first step of complex goals, then switches to LC. Automatically escalates back to main when errors or stalled reasoning are detected. Best baseline — start here unless you have a specific reason to deviate. |
| `advisor` | Long or risky tasks where LC cost savings matter but you still want main-model judgment on hard calls. LC executes every step; the main model is consulted (not executed) only on risk signals, ambiguity, or hard-decision checkpoints. Use when you want to cap spend but cannot afford a wrong decision mid-task. |
| `auto` | Let Mini-A choose per run (opt-in; `default` stays the default). Rules are deterministic and evaluated in order: resumed runs keep their strategy; contract options (`contractfile`, `contractargs`, `savecontract`, `reusecontract`) pick `supervised`; without an LC model or with `modellock=main\|lc` it picks `default`; complex goals with a verification requirement (test/validate/verify/ensure, or `outfile`) pick `supervised` when no supervised-conflicting option is set; other complex goals pick `advisor`; medium low-risk goals with `lcbudget>0` pick `delegate`; everything else picks `default`. Medium goals are re-classified by the decision model when `OAF_DECIDE_MODEL`/`modeldec` is configured. The choice is logged as `Model strategy auto -> X` and traced as `model_strategy_decision`. |
| `delegate` | Batch / throughput scenarios where speed and cost matter more than best-first-step quality. LC executes all steps including step 0 (skips the `default` behavior of using main for the first step on complex goals). Escalation to main is still active when error/stall thresholds are hit. Use for repetitive, well-understood tasks. |

**Quick decision guide:**
- Single goal, unknown complexity → `default`
- High-stakes or irreversible actions, dual-model setup → `advisor` (add `harddecision=require` for critical deployments)
- Bulk/batch processing, cost is the primary concern → `delegate`
- Only one model configured → mode has no effect; `modellock` is the relevant knob instead

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `modelstrategy` | string | `default` | Model orchestration profile: `"default"` (adaptive LC-first with escalation), `"advisor"` (LC executor + main model as selective advisor), `"delegate"` (LC executes all steps including step 0, escalation still active), `"supervised"` (main prepares a contract, LC executes it), or `"auto"` (deterministic per-run choice among the others) |
| `advisormaxuses` | number | `2` | Maximum advisor consultations per run when `modelstrategy=advisor` |
| `advisorenable` | boolean | `true` | Master toggle for advisor consultations when `modelstrategy=advisor` |
| `advisoronrisk` | boolean | `true` | Allow advisor consults on risk signals |
| `advisoronambiguity` | boolean | `true` | Allow advisor consults on ambiguity signals |
| `advisoronharddecision` | boolean | `true` | Allow advisor consults for hard-decision checkpoints |
| `advisorcooldownsteps` | number | `2` | Minimum step distance between consecutive advisor consultations |
| `advisorbudgetratio` | number | `0.20` | Fraction of session token budget advisor calls may consume before low-value consults are declined |
| `emergencyreserve` | number | `0.10` | Portion of advisor budget reserved for high-risk / high-value consults |
| `harddecision` | string | `warn` | Hard-decision checkpoint mode: `"require"` (blocks action until advisor succeeds), `"warn"`, or `"off"` |
| `evidencegate` | boolean | `false` | Enable lightweight evidence gating for non-trivial actions and final claims |
| `evidencegatestrictness` | string | `medium` | Tuning level for evidence gate heuristics: `"low"`, `"medium"`, or `"high"` |

**Examples:**

```bash
# default — adaptive escalation, good general-purpose starting point
mini-a goal="summarize this repository" useshell=true

# advisor — LC executes every step, main model consulted on hard decisions
# Requires OAF_MODEL (main) and OAF_LC_MODEL (executor)
mini-a goal="refactor authentication system" \
  modelstrategy=advisor useshell=true

# advisor — block execution until main model approves risky actions
mini-a goal="deploy to production" \
  modelstrategy=advisor harddecision=require useshell=true

# advisor — cap consultations to control cost on long tasks
mini-a goal="complex analysis task" \
  modelstrategy=advisor advisormaxuses=3

# advisor — add evidence gating for higher-confidence final answers
mini-a goal="research topic and summarize" \
  modelstrategy=advisor evidencegate=true evidencegatestrictness=high

# delegate — LC handles all steps (including step 0), use for batch / throughput
mini-a goal="process log files and extract errors" \
  modelstrategy=delegate useshell=true

# delegate — combine with lcbudget to cap total LC spend
mini-a goal="generate summaries for 50 documents" \
  modelstrategy=delegate lcbudget=100000
```

### Provider Examples

| Provider   | Model                   | Example |
|------------|-------------------------|---------|
| Anthropic  | claude-haiku-5.5        | ```export OAF_MODEL="(type: anthropic, key: '...', model: claude-haiku-5-5, timeout: 900000, params: (max_tokens: 64000))" ``` |
| Anthropic  | claude-opus-4.5         | ```export OAF_MODEL="(type: anthropic, key: '...', model: claude-opus-4-5-20251101, timeout: 900000, temperature: 0, params: (max_tokens: 64000))" ``` |
| Anthropic  | claude-sonnet-4.5       | ```export OAF_MODEL="(type: anthropic, key: '...', model: claude-sonnet-4-5-20250929, timeout: 900000, temperature: 0, params: (max_tokens: 64000))" ``` |
| Bedrock    | claude-haiku-4.5        | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: 'global.anthropic.claude-haiku-4-5-20251001-v1:0', temperature: 0, params: (max_tokens: 65535)), timeout: 900000)"``` |
| Bedrock    | claude-sonnet-4.6       | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: 'global.anthropic.claude-sonnet-4-6', temperature: 0, params: (max_tokens: 65535)), timeout: 900000)"``` |
| Bedrock    | claude-opus-4.7         | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: 'global.anthropic.claude-opus-4-7', temperature: 1, params: (max_tokens: 65535)), timeout: 900000)"``` |
| Bedrock    | minimax-m2.5            | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: minimax.minimax-m2.5, strictToolMsg: true, temperature: 0), timeout: 900000)"``` |
| Bedrock    | ministral-3-8b          | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: mistral.ministral-3-8b-instruct, temperature: 0), timeout: 900000)"``` |
| Bedrock    | nova-2-lite             | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: 'global.amazon.nova-2-lite-v1:0', temperature: 0), timeout: 900000)"``` |
| Bedrock    | nova-pro-v1             | ```export OAF_MODEL="(type: bedrock, timeout: 900000, options: (model: 'amazon.nova-pro-v1:0', temperature: 0))" ``` |
| Bedrock    | gpt-oss-120b | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: 'openai.gpt-oss-120b-1:0', temperature: 0, params: (max_tokens: 65535)), timeout: 900000)"``` |
| Bedrock    | opus-4.5                | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: 'global.anthropic.claude-opus-4-5-20251101-v1:0', temperature: 0, params: (max_tokens: 65535)), timeout: 900000)"``` |
| Bedrock    | gpt-5.6-luna            | ```export OAF_MODEL="(type: bedrock, options: (region: eu-west-1, model: global.openai.gpt-5.6-luna), timeout: 900000)"``` |
| Cerebras   | gpt-oss-120b            | ```export OAF_MODEL="(type: openai, key: '...', url: 'https://api.cerebras.ai', model: gpt-oss-120b, timeout: 900000, temperature: 0, noSystem: false)``` |
| Cerebras   | zai-glm-4.7             | ```export OAF_MODEL="(type: openai, key: '...', url: 'https://api.cerebras.ai', model: zai-glm-4.7, timeout: 900000, temperature: 0, noSystem: false)``` |
| EuQuai     | euquai-fusion-v1 | ```export OAF_MODEL="(type: openai, key: '...', url: 'https://api.euqai.eu', model: euqai-fusion-v1, timeout: 900000, temperature: 0)"``` |
| Gemini     | gemini-3.5-flash   | ```export OAF_MODEL="(type: gemini, model: gemini-3.5-flash, key: 'your-key', timeout: 900000, temperature: 0)"``` |
| Gemini     | gemini-3-pro            | ```export OAF_MODEL="(type: gemini, key: your-google-ai-key, model: gemini-3-pro-preview, timeout: 900000, temperature: 0)"``` |
| GitHub     | gpt-5-nano              | ```export OAF_MODEL="(type: openai, url: 'https://models.github.ai/inference', model: openai/gpt-5-nano, key: $(gh auth token), timeout: 900000, temperature: 1, apiVersion: '')"``` |
| Grok       | grok-4-1-fast-reasoning | ```export OAF_MODEL="( type: openai, key: 'xai-...', url: 'https://api.x.ai', model: grok-4-1-fast-reasoning, timeout: 900000, temperature: 0, noSystem: false)"``` |
| Grok       | grok-4-1-fast-non-reasoning | ```export OAF_MODEL="( type: openai, key: 'xai-...', url: 'https://api.x.ai', model: grok-4-1-fast-non-reasoning, timeout: 900000, temperature: 0, noSystem: false)"``` | 
| Groq       | gpt-oss-120b     | ```export OAF_MODEL="(type: openai, key: 'your-grok-key', url: 'https://api.groq.com/openai', model: openai/gpt-oss-120b, timeout: 900000, temperature: 0)"``` |
| Groq       | gpt-oss-20b      | ```export OAF_MODEL="(type: openai, key: 'your-grok-key', url: 'https://api.groq.com/openai', model: openai/gpt-oss-20b, timeout: 900000, temperature: 0)"``` |
| Mistral    | magistral-medium-latest | ```export OAF_MODEL="(type: openai, model: 'magistral-medium-latest', url: 'https://api.mistral.ai', key: '...', timeout: 900000, temperature: 0, noSystem: false)"``` |
| Mistral    | magistral-small-latest | ```export OAF_MODEL="(type: openai, model: 'magistral-small-latest', url: 'https://api.mistral.ai', key: '...', timeout: 900000, temperature: 0, noSystem: false)"``` |
| Ollama     | gemma3                  | ```export OAF_MODEL="(type: ollama, model: 'gemma3', url: 'http://localhost:11434', timeout: 900000)"``` |
| Ollama     | devstral-2:123b-cloud   | ```export OAF_MODEL="(type: ollama, model: 'devstral-2:123b-cloud', url: 'http://localhost:11434', timeout: 900000)"``` |
| Ollama     | deepseek-r1:8b          | ```export OAF_MODEL="(type: ollama, model: 'deepseek-r1:8b', url: 'http://localhost:11434', timeout: 900000)"``` |
| Ollama     | qwen3-coder:480b-cloud  | ```export OAF_MODEL="(type: ollama, model: 'qwen3-coder:480b-cloud', url: 'http://localhost:11434', timeout: 900000)"``` |
| Ollama     | ministral-3:14b-cloud   | ```export OAF_MODEL="(type: ollama, model: 'ministral-3:14b-cloud', url: 'http://localhost:11434', timeout: 900000)"``` |
| OpenAI     | gpt-5-mini              | ```export OAF_MODEL="(type: openai, model: gpt-5-mini, key: 'sk-...', timeout: 900000, temperature: 1)"``` |
| OpenAI     | gpt-6-luna              | ```export OAF_MODEL="(type: openai, key: 'sk-...', model: gpt-6-luna, timeout: 900000, temperature: 1, param: (reasoning_effort: none))"``` |
| Scaleway   | gpt-oss-120b            | ```export OAF_MODEL="(type: openai, url: 'https://api.scaleway.ai', key: '123-abc-xyz', model: gpt-oss-120b)"``` |

**Dual-Model (Cost Optimization):**
```bash
export OAF_MODEL="(type: openai, model: gpt-4, key: '...')"
export OAF_LC_MODEL="(type: openai, model: gpt-3.5-turbo, key: '...')"
```

---

## Shell & Execution

### Shell Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `useshell` | boolean | `false` | Allow shell command execution |
| `shell` | string | - | Prefix applied to every shell command (e.g., `docker exec container`) |
| `usesandbox` | string | `off` | Built-in shell sandbox preset (`off`, `auto`, `linux`, `macos`, `windows`) |
| `sandboxprofile` | string | - | Optional macOS `sandbox-exec` profile path used with `usesandbox=macos` |
| `sandboxnonetwork` | boolean | `false` | Disable network inside built-in sandbox when supported (Windows is best-effort) |
| `shellprefix` | string | - | Override shell prefix for stored plans |
| `shelltimeout` | number | - | Maximum shell command runtime in milliseconds before timeout |
| `readwrite` | boolean | `false` | Allow read-write operations without confirmation |
| `checkall` | boolean | `false` | Ask for confirmation before executing any shell command |
| `shellbatch` | boolean | `false` | Run in batch mode without prompting for command approval |
| `shellmaxbytes` | number | - | Cap shell output size in chars; oversized output is shown as head/tail with a truncation banner |
| `shellallow` | string | - | Comma-separated list of banned commands to explicitly allow |
| `shellbanextra` | string | - | Additional comma-separated commands to ban |
| `shellallowpipes` | boolean | `false` | Allow pipes, redirection, and shell control operators |

**Examples:**

```bash
# Basic shell access (read-only)
mini-a goal="list log files" useshell=true

# Shell with write permissions
mini-a goal="create backup of configs" useshell=true readwrite=true

# Allow specific banned commands
mini-a goal="download file" useshell=true shellallow=curl,wget

# Run in Docker container
docker run -d --rm --name sandbox -v "$PWD":/work -w /work ubuntu:24.04 sleep infinity
mini-a goal="analyze files" useshell=true shell="docker exec sandbox"

# Allow pipes and redirection
mini-a goal="find large files" useshell=true shellallowpipes=true

# Cap shell output to avoid context blowups
mini-a goal="inspect large logs safely" useshell=true shellmaxbytes=12000
```

---

## MCP Integration

### MCP Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `mcp` | string | - | MCP connection object (single or array) in SLON/JSON format |
| `usetools` | boolean | `false` | Register MCP tools directly on the model instead of in prompt |
| `usetoolslc` | boolean | `false` | Register MCP tools directly only on the low-cost model; the main model stays in prompt/action mode unless `usetools=true` |
| `usejsontool` | boolean | `false` | Register compatibility `json` tool when `usetools=true` |
| `toolfallback` | boolean | `false` | When `usetools=true`, automatically fall back to action-based mode for the current run if the model emits malformed pseudo tool-call JSON instead of real tool calls |
| `mcpdynamic` | boolean | `false` | Analyze goal and only register relevant MCP tools |
| `mcplazy` | boolean | `false` | Defer MCP connection initialization until first use |
| `mcpproxy` | boolean | `false` | Aggregate all MCP connections (including Mini Utils Tool) behind a single `proxy-dispatch` tool to reduce context usage |
| `mcpproxythreshold` | number | `0` | Global byte threshold for proxy auto-spill to temporary files (`0` disables). When the serialized result exceeds this size the result is written to a temp file and a reference is returned instead |
| `mcpproxytoon` | boolean | `false` | Serialize proxy-spilled object/array results as TOON text when `mcpproxythreshold>0` |
| `mcpprogcall` | boolean | `false` | Start a per-session localhost HTTP bridge so scripts can list/search/call MCP tools programmatically (requires `useshell=true` for script execution) |
| `mcpprogcallport` | number | `0` | Port for programmatic tool-calling bridge (`0` auto-selects a free port) |
| `mcpprogcallmaxbytes` | number | `4096` | Max inline JSON size before spilling oversized results to `/result/{id}` |
| `mcpprogcallresultttl` | number | `600` | TTL in seconds for spilled results available via `/result/{id}` |
| `mcpprogcalltools` | string | `""` | Optional comma-separated allowlist of tool names exposed by the bridge |
| `mcpprogcallbatchmax` | number | `10` | Maximum calls accepted by `/call-tools-batch` |
| `toolcachettl` | number | `600000` | Default cache TTL in milliseconds for MCP tool results |
| `useutils` | boolean | `false` | Auto-register Mini Utils Tool utilities as MCP connection. Tool names for `utilsallow`/`utilsdeny`: `init`, `filesystemQuery`, `filesystemModify`, `mathematics`, `timeUtilities`, `textUtilities`, `pathUtilities`, `filesystemBatch`, `validationUtilities`, `systemInfo`, `memoryStore`, `todoList`, `markdownFiles`, plus conditional `skills` (`useskills=true`) and console-only `userInput`, `showMessage` (`mini-a-con`) |
| `usestdutils` | boolean | `false` | When `useutils=true`, expose standard Mini Utils aliases (`read`, `glob`, `grep`, `webfetch`, `question`, `skill`, `todowrite`, and `bash` for shell) instead of legacy Mini Utils names |
| `utilsallow` | string | - | Comma-separated allowlist of Mini Utils Tool names to expose when `useutils=true` |
| `utilsdeny` | string | - | Comma-separated denylist of Mini Utils Tool names to hide when `useutils=true`; applied after `utilsallow` |
| `utilsroot` | string | - | Root path exposed to Mini Utils Tool file/document helpers (e.g. `markdownFiles`, `filesystemQuery`) |
| `useskills` | boolean | `false` | Expose the `skills` utility tool within Mini Utils MCP (only effective when `useutils=true`) |
| `mini-a-docs` | boolean | `false` | If `true` and `utilsroot` is not set, uses the Mini-A opack path as `utilsroot`; the `markdownFiles` tool description includes the resolved docs root so the LLM can navigate documentation directly |
| `miniadocs` | boolean | `false` | Alias for `mini-a-docs` |
| `nosetmcpwd` | boolean | `false` | Prevent setting `__flags.JSONRPC.cmd.defaultDir` to mini-a oPack location |
| `noagentsmd` | boolean | `false` | Disable automatic discovery and injection of the nearest `AGENTS.md` file as a rule |

**Single MCP**

```bash
# JSON
mini-a goal="check weather in Sydney" \
  mcp='{"cmd":"ojob mcps/mcp-weather.yaml","timeout":5000}'

# SLON
mini-a goal="check weather in Sydney" \
  mcp='(cmd: "ojob mcps/mcp-weather.yaml", timeout: 5000)'
```

**Multiple MCPs**

```bash
# JSON
mini-a goal="compare Docker tags with Wikipedia releases" \
  mcp='[{"cmd":"docker run --rm -i mcp/dockerhub","timeout":5000},{"cmd":"docker run --rm -i mcp/wikipedia-mcp","timeout":5000}]' \
  rpm=20

# SLON
mini-a goal="compare Docker tags with Wikipedia releases" \
  mcp='[(cmd: "docker run --rm -i mcp/dockerhub", timeout: 5000) | (cmd: "docker run --rm -i mcp/wikipedia-mcp", timeout: 5000)]' \
  rpm=20
```

**HTTP Remote MCP:**
```bash
# Start MCP server
ojob mcps/mcp-ssh.yaml onport=8888 ssh=ssh://user@host

# Connect to it
mini-a goal="check server uptime" \
  mcp="(type: remote, url: 'http://localhost:8888/mcp')"
```

**With Dynamic Tool Selection:**
```bash
mini-a goal="query database" \
  mcp="[(cmd: 'ojob mcps/mcp-db.yaml ...') | (cmd: 'ojob mcps/mcp-net.yaml ...')]" \
  usetools=true mcpdynamic=true
```

**Tool Calling Only On The Low-Cost Model:**
```bash
mini-a goal="scan docs, then escalate only if needed" \
  modellc="(type: openai, model: gpt-5-mini, key: '...')" \
  mcp="(cmd: 'ojob mcps/mcp-files.yaml', timeout: 5000)" \
  usetoolslc=true
```
Use this when you want the low-cost model to call MCP tools directly, while escalations to the main model continue using prompt/action-based tool guidance.

**Opt-in Tool Fallback:**
```bash
mini-a goal="what is the current time" \
  usetools=true toolfallback=true
```
Use this when a model/provider sometimes describes tool usage as JSON text instead of emitting real tool calls. Mini-A will retry the current run in action-based mode only when that malformed tool-call pattern is detected.

**Lazy Initialization:**
```bash
mini-a goal="analyze local files" \
  mcp="[(cmd: 'ojob mcps/mcp-db.yaml...') | (cmd: 'ojob mcps/mcp-net.yaml...')]" \
  mcplazy=true usetools=true
```

**Read Mini-A documentation with utils tools:**
```bash
mini-a goal="list markdown docs in the Mini-A package and summarize CHEATSHEET.md" \
  useutils=true mini-a-docs=true
```

**Limit bundled utils exposure:**
```bash
mini-a goal="inspect docs only" \
  useutils=true utilsallow=filesystemQuery,markdownFiles utilsdeny=filesystemModify
```

**Enable real-time progress messages in console sessions:**
```bash
# Agent can call showMessage to display progress updates as it works
mini-a goal="analyze and report on the project" useutils=true
# Restrict to only progress messages and file reads:
mini-a goal="analyze project" useutils=true utilsallow=filesystemQuery,showMessage
```

**Proxy Aggregation (single tool exposed):**
```bash
mini-a goal="compare S3 usage with database stats" \
  mcp="[(cmd: 'ojob mcps/mcp-s3.yaml bucket=my-bucket') | (cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data')]" \
  usetools=true mcpproxy=true useutils=true
```
See [docs/MCPPROXY-FEATURE.md](docs/MCPPROXY-FEATURE.md) for full workflows and the `proxy-dispatch` action set.

**Programmatic Tool Calling Bridge (script-driven MCP calls):**
```bash
mini-a goal="run MCP tool calls from a script and summarize output" \
  useshell=true usetools=true mcpprogcall=true \
  mcp="[(cmd: 'ojob mcps/mcp-time.yaml') | (cmd: 'ojob mcps/mcp-weather.yaml')]"

# Inside generated shell scripts use:
# MINI_A_PTC_PORT, MINI_A_PTC_TOKEN, MINI_A_PTC_DIR
```

### Built-in MCPs

| MCP | Purpose | Example |
|-----|---------|---------|
| `mcp-db` | Database access | `mcp="(cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data user=sa pass=sa')"` |
| `mcp-time` | Time/timezone utilities | `mcp="(cmd: 'ojob mcps/mcp-time.yaml')"` |
| `mcp-net` | Network utilities | `mcp="(cmd: 'ojob mcps/mcp-net.yaml')"` |
| `mcp-telco` | Telecommunications utilities | `mcp="(cmd: 'ojob mcps/mcp-telco.yaml')"` |
| `mcp-ssh` | SSH execution | `mcp="(cmd: 'ojob mcps/mcp-ssh.yaml ssh=ssh://user:pass@host:22')"` |
| `mcp-s3` | S3 operations | `mcp="(cmd: 'ojob mcps/mcp-s3.yaml bucket=my-bucket prefix=files/')"` |
| `mcp-rss` | RSS feeds | `mcp="(cmd: 'ojob mcps/mcp-rss.yaml')"` |
| `mcp-fin` | Market data | `mcp="(cmd: 'ojob mcps/mcp-fin.yaml')"` |
| `mcp-email` | Email sending (text, HTML, or Markdown via `markdown=true markdowntheme=default`) | `mcp="(cmd: 'ojob mcps/mcp-email.yaml smtpserver=smtp.example.com from=bot@example.com')"` |
| `mcp-shell` | Local shell | `mcp="(cmd: 'ojob mcps/mcp-shell.yaml shellallow=df,du')"` |
| `mcp-file` | File operations | `mcp="(cmd: 'ojob mcps/mcp-file.yaml root=./data readwrite=true')"` |
| `mcp-web` | Web search/fetch | `mcp="(cmd: 'ojob mcps/mcp-web.yaml')"` |
| `mcp-weather` | Weather info | `mcp="(cmd: 'ojob mcps/mcp-weather.yaml')"` |
| `mcp-kube` | Kubernetes (pods, deployments, HPAs, generic objects, and more) | `mcp="(cmd: 'ojob mcps/mcp-kube.yaml')"` |
| `mcp-random` | Random data | `mcp="(cmd: 'ojob mcps/mcp-random.yaml')"` |
| `mcp-math` | Math operations | `mcp="(cmd: 'ojob mcps/mcp-math.yaml')"` |
| `mcp-mini-a` | Run Mini-A | `mcp="(cmd: 'ojob mcps/mcp-mini-a.yaml')"` |

---

## Planning Features

### Planning Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `useplanning` | boolean | `false` | Enable task planning workflow (agent mode only) |
| `planmode` | boolean | `false` | Run in plan-only mode (generate plan without executing) |
| `validateplan` | boolean | `false` | Validate plan using LLM critique without executing |
| `resumefailed` | boolean | `false` | Resume from last failed task on startup |
| `convertplan` | boolean | `false` | Convert plan format and exit |
| `forceplanning` | boolean | `false` | Force planning even when heuristics would skip it |
| `planstyle` | string | `simple` | Plan style: `simple` (flat sequential) or `legacy` (phase-based) |
| `planfile` | string | - | Path to load or save plan file (`.md`, `.json`, `.yaml`) |
| `planformat` | string | - | Plan format override (`markdown`, `json`, `yaml`) |
| `plancontent` | string | - | Inline plan definition (Markdown or JSON content) |
| `updatefreq` | string | `auto` | Plan update frequency (`auto`, `always`, `checkpoints`, `never`) |
| `updateinterval` | number | `3` | Steps between automatic plan updates when `updatefreq=auto` |
| `forceupdates` | boolean | `false` | Force plan updates even when actions fail |
| `planlog` | string | - | Optional file path to append plan update logs |
| `saveplannotes` | boolean | `false` | Persist execution notes within plan file structure |

**Examples:**

```bash
# Generate plan only (no execution)
mini-a goal="audit repository and prepare upgrade notes" \
  planmode=true useshell=true planfile=plan.md

# Execute with planning
mini-a goal="refactor project scaffold" \
  useplanning=true useshell=true planfile=plan.md

# Validate existing plan
mini-a goal="deploy application" \
  planfile=plan.md validateplan=true useshell=true

# Generate and validate plan
mini-a goal="complex migration task" \
  planmode=true validateplan=true useshell=true planfile=plan.md

# Resume failed execution
mini-a goal="complete deployment" \
  planfile=plan.md resumefailed=true useshell=true

# Convert plan format
mini-a planfile=plan.md outputfile=plan.json convertplan=true planformat=json

# Force planning for simple goal
mini-a goal="simple task" forceplanning=true planfile=plan.md

# Use legacy phase-based planning style
mini-a goal="complex multi-phase project" \
  useplanning=true planstyle=legacy useshell=true planfile=plan.md
```

---

## Deep Research Mode

Set `OAF_VAL_MODEL` or `modelval=...` to use a dedicated validation model; otherwise the main model is used.

### Deep Research Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `deepresearch` | boolean | `false` | Enable iterative research with validation cycles |
| `maxcycles` | number | `3` | Maximum number of research cycles to attempt |
| `validationgoal` | string | - | Quality criteria for validating research outcomes (string or file path; implies `deepresearch=true`, defaults `maxcycles=3`) |
| `valgoal` | string | - | Alias for `validationgoal` |
| `validationthreshold` | string | `PASS` | Validation threshold (`PASS` or score-based like `score>=0.7`) |
| `persistlearnings` | boolean | `true` | Carry forward learnings between cycles |
| `valtools` | boolean | `false` | Give the validator read-only tool access (`read_file`, `fetch_url`) so it can inspect files or URLs referenced in the `valgoal` |

`validationgoal` (or `valgoal`) accepts inline text or a single-line file path; when a file path is provided, Mini-A loads the file contents.

Use `valtools=true` when the validation criteria references input files or URLs that the validator must read to properly assess the output (e.g. "verify that the output addresses all items from the input file").

**Examples:**

```bash
# Basic deep research with quality validation
mini-a goal="Research quantum computing applications in drug discovery" \
  deepresearch=true \
  maxcycles=5 \
  validationgoal="Validate: covers at least 3 specific applications with real-world examples and citations"

# Academic research with score threshold
mini-a goal="Survey recent advances in transformer architectures for NLP" \
  deepresearch=true \
  maxcycles=4 \
  validationgoal="Rate 1-10: coverage of papers (2023-2024), technical depth, citation quality" \
  validationthreshold="score>=0.8"

# Market analysis with comprehensive criteria
mini-a goal="Competitive analysis of project management SaaS tools" \
  deepresearch=true \
  maxcycles=3 \
  validationgoal="Validate: covers top 5 tools, includes pricing, features comparison, customer reviews" \
  useplanning=true

# Alias usage
mini-a goal="Research database indexing strategies" \
  deepresearch=true \
  maxcycles=3 \
  valgoal="Validate: compares B-tree vs LSM, includes benchmarks, recommends scenarios"

# Technical documentation with specific requirements
mini-a goal="Document migration strategy from Python 2 to Python 3" \
  deepresearch=true \
  maxcycles=5 \
  validationgoal="Ensure: step-by-step process, common pitfalls, testing strategy, rollback plan" \
  useshell=true

# With MCP tools for comprehensive data gathering
mini-a goal="Comprehensive analysis of renewable energy trends 2024" \
  deepresearch=true \
  maxcycles=3 \
  validationgoal="Validate: includes statistical data, covers solar/wind/hydro, has trend projections" \
  mcp="(cmd: 'docker run --rm -i mcp/wikipedia-mcp')"
```

---

## Outer Loop Autonomous Coding

Use `outerloop=true` to run a durable multi-cycle coding loop that persists session state under `~/.openaf-mini-a/sessions/<session-id>/`.

### Outer Loop Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `outerloop` | boolean | `false` | Enable autonomous coding loop |
| `outerloopinstructions` | string | session `instructions.md` | Durable instructions file used across cycles |
| `taskfile` / `specfile` | string | - | Aliases for `outerloopinstructions` |
| `outerloopsessionid` | string | auto-generated | Session ID used as directory name under `~/.openaf-mini-a/sessions/`; pass the same value to resume |
| `outerloopmaxcycles` | number | `5` | Maximum number of outer loop cycles |
| `outerloopmaxtime` | number | `0` | Maximum runtime in seconds (`0` disables) |
| `outerloopstoponrepeat` | boolean | `false` | Stop on repeated validation failure |
| `outerloopmaxnochange` | number | `2` | Stop when no meaningful change repeats |

**Examples:**

```bash
# Basic outer loop run
mini-a "Implement the feature described in ./TASKS.md" \
  outerloop=true \
  useplanning=true \
  outerloopinstructions=./TASKS.md \
  valgoal="All implementation tasks are complete and the configured validation checks pass" \
  outerloopmaxcycles=8

# Resume an interrupted outer loop session
mini-a "Refactor the parser and keep iterating until validation passes" \
  outerloop=true \
  outerloopsessionid=session-20240601-120000-abc123 \
  valgoal="Parser tests pass and no regression is introduced" \
  outerloopmaxcycles=6
```

---

## Visual & Output

### Visual Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `usediagrams` | boolean | `false` | Encourage Mermaid diagrams in output |
| `usemermaid` | boolean | `false` | Alias for `usediagrams` |
| `usecharts` | boolean | `false` | Encourage Chart.js charts in output; when combined with `usesvg`/`usevectors`, prefer chart configs for supported charts and reserve SVG for unsupported chart forms or custom illustrations |
| `useascii` | boolean | `false` | Encourage enhanced UTF-8/ANSI visual output with colors and emojis |
| `usemaps` | boolean | `false` | Encourage Leaflet JSON blocks for interactive maps (renders in console transcript and web UI) |
| `usesvg` | boolean | `false` | Encourage raw SVG blocks rendered securely as image data URIs in the web UI |
| `usevectors` | boolean | `false` | Enable vector guidance bundle (`usesvg=true` + `usediagrams=true`), preferring Mermaid for structural diagrams and SVG for infographics/custom visuals |
| `format` | string | `md` | Output format (`md`, `json`, `yaml`, `toon` or `slon`) |
| `usemath` | boolean | `false` | Encourage LaTeX math output (`$...$` / `$$...$$`) for KaTeX rendering |
| `usestream` | boolean | `false` | Stream LLM tokens to the console in real-time as they arrive |
| `showexecs` | boolean | `false` | Show shell/exec events as separate lines in the interaction stream |
| `showseparator` | boolean | `true` | Show a subtle separator line between interaction events (disable for a more compact view) |
| `outputfile` | string | - | Alternative key for `outfile`, used mainly during plan conversions |

**Examples:**

```bash
# Generate with Mermaid diagrams
mini-a goal="document workflow" usediagrams=true

# Generate with Chart.js visualizations
mini-a goal="analyze sales data" usecharts=true useshell=true

# Enhanced terminal output with colors and emojis
mini-a goal="system status report" useascii=true useshell=true

# JSON output
mini-a goal="extract data" format=json useshell=true

# Combine visual features
mini-a goal="create comprehensive report" \
  usediagrams=true usecharts=true useascii=true

# Interactive map guidance
mini-a goal="show meetup locations on a map" \
  usemaps=true usecharts=true
```

---

## Knowledge & Context

### Knowledge Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `knowledge` | string | - | Additional context or knowledge (text or file path) |
| `youare` | string | - | Override opening "You are..." persona sentence (text or `@file` path) |
| `chatyouare` | string | - | Override chatbot persona sentence when `chatbotmode=true` (text or `@file` path) |
| `rules` | string | - | Custom rules array in JSON/SLON format (text or file path) |
| `state` | string/object | - | Initial state as an object or JSON string |
| `conversation` | string | - | Conversation history file to load/save |
| `maxcontext` | number | `0` | Maximum context size in tokens (auto-summarize when exceeded) |
| `contextguard` | boolean | `false` | Enable a generic small-window safety budget and bounded tool-output handling when `maxcontext=0` |
| `contextguardbudget` | number | `0` | Explicit context ceiling when `maxcontext=0`; `0` uses automatic compaction and provider-overflow recovery |
| `toolresultmaxinline` | number | `4096` | Max inline bytes kept from large tool or `readresult` outputs before spill/truncation under `contextguard` |
| `readresultmaxmatches` | number | `20` | Max matching regions returned by `proxy-dispatch` `readresult` `op='grep'` under `contextguard` |
| `compressgoal` | boolean | `false` | Automatically compress oversized goal text before execution |
| `compressgoaltokens` | number | `250` | Estimated token threshold before goal compression is considered |
| `compressgoalchars` | number | `1000` | Character threshold before goal compression is considered |
| `maxcontent` | number | `0` | Alias for `maxcontext` |
| `libs` | string | - | Comma-separated list of additional OJob libraries to load |
| `goalprefix` | string | - | Optional prefix automatically prepended to every goal before the agent sees it |
| `secpass` | string | - | Password for opening OpenAF sBucket model secrets |

**Examples:**

```bash
# Add knowledge context
mini-a goal="review SQL queries" \
  knowledge="Database is PostgreSQL 15, use modern syntax"

# Load knowledge from file
mini-a goal="implement feature" \
  knowledge=@requirements.txt

# Load knowledge using command substitution
mini-a goal="implement feature following project guidelines" \
  knowledge="$(cat KNOWLEDGE.md)"

# Load rules from file using command substitution
mini-a goal="review code" \
  rules="$(cat RULES.md)"

# Load both knowledge and rules from files
mini-a goal="refactor project following standards" \
  knowledge="$(cat project-context.md)" \
  rules="$(cat coding-standards.md)" \
  useshell=true

# Custom persona
mini-a goal="analyze firmware" \
  youare="You are a senior firmware analyst focused on reverse engineering embedded devices."

# Custom chatbot persona
mini-a goal="help plan vacation" \
  chatbotmode=true \
  chatyouare="You are an enthusiastic travel concierge specialized in eco-friendly trips."

# Custom rules (inline)
mini-a goal="query database" \
  rules='["Never run destructive DDL statements", "Use markdown tables for summaries"]'

# With initial state
mini-a goal="track remediation tasks" \
  state='{"backlog": [], "completed": []}' \
  useshell=true

# Load conversation history
mini-a goal="continue previous discussion" \
  conversation=chat-history.json

# Resume directly from latest saved conversation turn (mini-a-con)
mini-a conversation=chat-history.json resume=true

# Context management
mini-a goal="analyze large codebase" \
  maxcontext=8000 maxsteps=50 useshell=true

# Load additional libraries
mini-a goal="process AWS data" \
  libs="@AWS/aws.js,custom.js"
```

---

## Working Memory

Mini-A maintains a structured **working memory** during each run — a scoped, deduplicated store that the agent appends facts, evidence, decisions, risks, open questions, hypotheses, artifacts, and summaries to automatically as it executes.  Memory is organized into two independent managers: a **session** store (scoped to the current conversation/session ID) and a **global** store (shared across sessions). Both can optionally persist to an OpenAF channel between runs.

### Working Memory Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `usememory` | boolean | `false` | Enable the working memory subsystem. Set `false` to disable all memory tracking. |
| `memoryscope` | string | `both` | Which store the agent reads from and defaults writes to: `session`, `global`, or `both` (reads both; writes default to session when no channel, or global when `memorych` is set). |
| `memorych` | string | - | SLON/JSON definition of an OpenAF channel used to **persist the global memory** store. Reloaded at startup and flushed on every significant event. |
| `memorysessionch` | string | - | SLON/JSON definition of a dedicated OpenAF channel for the **session memory** store. Falls back to `memorych` when omitted. |
| `memoryuser` | boolean | `false` | Convenience shorthand: enables `usememory`, ensures `~/.openaf-mini-a/` exists, sets `memorych` + `memorysessionch` to file channels, and defaults `memorypromote=facts,decisions,summaries` + `memorystaledays=30`. |
| `memoryusersession` | boolean | `false` | Convenience shorthand: enables `usememory`, ensures `~/.openaf-mini-a/` exists, defaults `memoryscope=session`, and sets `memorysessionch` to a file channel. |
| `memorysessionid` | string | `<agent-id>` | Session key used to namespace session memory in the channel (defaults to `conversation` arg if set, otherwise the internal agent ID). |
| `memorymaxpersection` | number | `80` | Maximum entries kept per section before compaction drops stale/old ones. |
| `memorymaxentries` | number | `500` | Hard cap on total entries across all sections (priority-ordered: decisions > evidence > risks > facts > summaries > hypotheses > openQuestions > artifacts). |
| `memorycompactevery` | number | `8` | How many `append` calls trigger an automatic compaction pass. |
| `memorydedup` | boolean | `true` | Suppress near-duplicate entries (85% word-overlap fingerprint). |
| `memorypromote` | string | `""` | Comma-separated list of sections to auto-promote from session → global at session end. `memoryuser=true` sets this to `facts,decisions,summaries`. Empty string disables auto-promotion. |
| `memorystaledays` | number | `0` | Days without re-confirmation before a global entry is marked `stale`. `0` disables the sweep. `memoryuser=true` sets this to `30`. Stale entries are removed by compaction when a section overflows `memorymaxpersection`. |
| `memoryinject` | string | `summary` | Controls how much memory is embedded in each step's context: `summary` (default) injects only section entry counts and enables the `memory_search` action; `full` injects the entire compact memory snapshot (old behaviour). |
| `memorysessionheader` | string | - | HTTP request header name used to derive the memory session ID in web mode (e.g. `X-User-Id`) |

### Memory Sections

| Section | What the agent stores |
|---------|-----------------------|
| `facts` | Stable, confirmed pieces of information |
| `evidence` | Tool outputs and observations |
| `decisions` | Choices made (plan verdict, final answer, etc.) |
| `risks` | Tool failures, subtask errors, validation issues |
| `openQuestions` | Unresolved questions or pending follow-ups |
| `hypotheses` | Candidate explanations or approaches under consideration |
| `artifacts` | Short excerpts of generated content (first 500 chars) |
| `summaries` | Narrative overviews of completed phases |

### Context Injection Modes (`memoryinject`)

By default (`memoryinject=summary`), the step context contains only a compact section-count map — e.g. `workingMemory:{facts:12,decisions:3}` — instead of all entry content. This reduces per-step memory overhead by ~95%. The agent can retrieve entries on demand using the `memory_search` action:

```json
{
  "thought": "I need to recall what decisions were made",
  "action": "memory_search",
  "params": { "query": "authentication decision", "section": "decisions", "limit": 5 }
}
```

`memory_search` params:
- `query` (required) — keyword string to match against entry values
- `section` (optional) — restrict to one section (`facts`, `decisions`, `evidence`, `openQuestions`, `hypotheses`, `artifacts`, `risks`, `summaries`)
- `limit` (optional, default `10`) — max results per section

Use `memoryinject=full` to restore the previous behaviour (all entries in every step context).

### Examples

```bash
# Default: working memory off
mini-a goal="analyze repo and suggest improvements" useshell=true

# Disable working memory entirely
mini-a goal="quick lookup" usememory=false

# Enable memory with default summary injection (memory_search action available)
mini-a goal="iterative research task" usememory=true

# Restore legacy full-inject mode (all memory entries in every step)
mini-a goal="iterative research task" usememory=true memoryinject=full

# Persist global memory to a file channel across runs
mini-a goal="iterative research task" \
  memorych="(name: mini_a_global_mem, type: file, options: (file: '/tmp/js/memory/mini-a-memory.json'))"

# Separate channels for session vs global memory
mini-a goal="long research" \
  memorych="(name: global_mem, type: file, options: (file: '/tmp/mini-a-global.json'))" \
  memorysessionch="(name: session_mem, type: file, options: (file: '/tmp/js/session/mini-a-session.json'))" \
  memorysessionid="research-2024"

# Session-only scope (no global writes)
mini-a goal="short task" memoryscope=session

# Tune compaction limits for large tasks
mini-a goal="analyze all source files" useshell=true \
  memorymaxpersection=200 memorymaxentries=1000 memorycompactevery=20

# Reuse persisted global memory from a previous run (automatic on restart)
mini-a goal="continue from where we left off" \
  memorych="(name: mini_a_global_mem, type: file, options: (file: '/tmp/js/memory/mini-a-memory.json'))"

# User-local persistent memory shorthand (home-dir file channels, auto-creates directory)
# Also enables auto-promotion (facts,decisions,summaries) and 30-day staleness sweep
mini-a goal="iterative research task" memoryuser=true

# Custom promotion sections and staleness window
mini-a goal="long research" memoryuser=true memorypromote=facts,decisions memorystaledays=14

# Disable auto-promotion but keep staleness sweep
mini-a goal="..." memoryuser=true memorypromote=""

# Disable staleness sweep entirely
mini-a goal="..." memoryuser=true memorystaledays=0
```

### Memory Manager TUI Cheatsheet (`memoryman=true`)

```bash
# Open memory manager with default user-local channels
mini-a memoryman=true usememory=true memoryuser=true

# Open memory manager against explicit channels + session namespace
mini-a memoryman=true usememory=true \
  memorych="(name: global_mem, type: file, options: (file: '/tmp/mini-a-global.json'))" \
  memorysessionch="(name: session_mem, type: file, options: (file: '/tmp/js/session/mini-a-session.json'))" \
  memorysessionid="demo-session"
```

Common actions inside the TUI:
- `📊 Summary` — totals, stale/unresolved counts, per-section table.
- `📃 List entries` — filter by section and stale/unresolved flags.
- `🔎 Inspect entry` — print full payload for a selected `section/id`.
- `🧽 Delete by id` — selective removal of one entry.
- `⏳ Delete older than...` — prune by relative age (`30d`, `12h`, `90m`) or absolute timestamp (ISO/epoch).
- `🔍 Search entries` — keyword search across ids/values/tags.
- `🧰 Maintenance` — run compaction, stale sweep, or full store clear.
- `💾 Export snapshot` — print JSON snapshot for backup/audit.

### Programmatic API (embedding use)

```javascript
var agent = new MiniA()
agent.start({ goal: "...", usememory: true })

// Promote specific session entries to the global store (manual, selective)
agent.promoteSessionMemory("decisions", ["entry-id-1"])

// Auto-promote configured sections (refresh-or-append) + run staleness sweep
// Called automatically at session end when memorypromote is set
agent._autoPromoteSessionToGlobal()

// Find a near-duplicate entry in a section (returns entry or undefined)
var match = agent._globalMemoryManager.findNearDuplicate("facts", "some fact text")

// Refresh an entry's confirmedAt + confirmCount (clears stale flag)
agent._globalMemoryManager.refresh("facts", match.id)

// Mark global entries older than N days as stale (returns count marked)
var marked = agent._globalMemoryManager.sweepStale(30)

// Clear the session memory for a given session
agent.clearSessionMemory("my-session-id")
```

---

## Wiki Knowledge Base
- **OKF compatibility shims**: `type` front matter defaults to `concept` when omitted, `timestamp` is accepted as an alias for `updated`, and bundle-root-relative absolute links are resolved OKF-style — small conventions borrowed from Open Knowledge Format, not a general import/export or interop feature


Mini-A implements an LLM wiki pattern (inspired by Karpathy's "LLM knowledge base"): the agent distils knowledge from each session into structured Markdown pages, then retrieves and extends that knowledge in future sessions. The wiki lives in a filesystem folder or S3 prefix — any agent with the same `wikiroot` (or `wikibucket`) shares the same pages.

When a brand-new wiki is opened with `wikiaccess=rw`, Mini-A bootstraps three starter pages:
- `AGENTS.md` — contribution rules, page schema, ingestion workflow, writing style guide, and taxonomy conventions
- `index.md` — catalog of all pages with summaries, section links, and recent changes
- `log.md` — append-only journal of every write, delete, and move operation

Folders become browsable sub-wikis when they contain a local `index.md`. Start with `wiki op="context"` for a compact wiki overview, then `search` before reading any page. For a bounded evidence packet instead, use `wiki op="retrieve" query="..."`; it returns ranked excerpts with citations and explicit candidate/inspection/byte budgets. Add `expandGraph=true maxGraphExpansion=N` only when relationship traversal is justified.

### Folder taxonomy (recommended, never enforced)

Common folder names: `topics/`, `concepts/`, `entities/`, `comparisons/`. Use them when they fit; create others freely; do not move existing pages just to match the taxonomy.

### Wiki Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `usewiki` | boolean | `false` | Enable the wiki knowledge base |
| `wikiaccess` | string | `ro` | Access mode: `ro` (read-only) or `rw` (read-write) |
| `wikibackend` | string | `fs` | Backend: `fs` (filesystem), `s3`, `s3fs`, `es`, or read-only `http` (`https` alias) |
| `wikiroot` | string | `.` | Root directory for the `fs` backend |
| `wikibucket` | string | - | S3 bucket name (`s3`/`s3fs` backend) |
| `wikiprefix` | string | - | S3 key prefix (`s3`/`s3fs`) or Elasticsearch index name (`es`, defaults to `mini_a_wiki`) |
| `wikiurl` | string | - | S3-compatible endpoint URL (`s3`/`s3fs`) or Elasticsearch/OpenSearch base URL (`es`) |
| `wikiaccesskey` | string | - | S3 access key (`s3`/`s3fs`) or Elasticsearch username (`es`) |
| `wikisecret` | string | - | S3 secret key (`s3`/`s3fs`) or Elasticsearch password (`es`) |
| `wikiregion` | string | - | S3 region (`s3`/`s3fs` backend) |
| `wikiuseversion1` | boolean | `false` | Use S3 path-style (v1) signing (`s3`/`s3fs` backend) |
| `wikiignorecertcheck` | boolean | `false` | Skip TLS certificate validation (`s3`/`s3fs` backend) |
| `wikiindexdir` | string | - | Override the local index/cache root used for non-filesystem wiki indexes |
| `wikis3artifactprefix` | string | - | S3 artifact prefix; set `s3artifactbundle=true` to consume its `mini-a-wiki-index.zip` |
| `s3artifactbundle` | boolean | `false` | Hydrate S3 Lucene/graph state from one zip bundle |
| `wikihttpindexurl` | string | - | HTTP bundle URL; defaults to `<wikiurl>/mini-a-wiki-index.zip` |
| `wikihttptimeout` | number | `30000` | HTTP wiki request timeout in milliseconds |
| `wikiartifactrefreshsecs` | number | `0` | Recheck HTTP or bundled-S3 artifact metadata between wiki requests; `0` disables periodic refresh |
| `wikilexical` | SLON/JSON | `{ language: "english" }` | Lucene lexical configuration: language, synonym rules, and opt-in enhanced retrieval features |
| `wikisourceurl` | Handlebars string | - | Renders a page's canonical citation URL onto retrieval results (see the wiki guide); never applied under `mcp-wiki-safe.yaml` restriction |
| `wikisourcefield` | string | `sourceUrl` | Result field name the rendered citation URL is written to |
| `wikisourceinline` | boolean | `false` | Also append the rendered URL into search results' description text |
| `wikimetacache` | boolean | `true` | Enable the sharded wiki page metadata cache |
| `wikisearchscanbudget` | number | `1000` | Max pages the wiki search scan-fallback path reads (shared across mounts) |
| `wikisearchscanmaxms` | number | `15000` | Wall-clock budget in milliseconds for the scan-fallback path (shared across mounts) |
| `wikisearchcache` | boolean | `true` for `s3`/`http`/`es`, `false` for `fs`/archive | Cache `backend.read()` results used by wiki search's scan-fallback path |
| `wikisearchcachettlms` | number | `15000` | TTL in milliseconds for the wiki search read cache |
| `wikisearchcachemaxsize` | number | `500` | Max entries retained in the wiki search read cache |
| `wikisearchparallel` | boolean | `false` | Parallelize scan-fallback backend reads via `pForEach` (opt-in; see the wiki guide for the risk caveat) |
| `wikilintstaleddays` | number | `90` | Days before a page without a recent update is flagged stale in lint |
| `wikilintstreamthreshold` | number | inactive | Not consumed by current lint; no streaming-mode effect |
| `wikilintmaxpairs` | number | inactive | Not consumed by current lint; does not cap comparisons |
| `wikimounts` | SLON/JSON | - | Read-only wiki mounts appear as `@name/path.md`. See [JSON and SLON examples](USAGE.md#wiki-and-ingestion). |

For `mcp-wiki.yaml`, call `context()` to discover names, then use `wiki`: omitted/`"*"` searches all, `"primary"` selects the main wiki, a name selects one mount, and `["a","b"]` selects a subset. `mcp-wiki-safe.yaml` deliberately does not reveal mount names.
| `usewikigraph` | boolean | `false` | Enable the wiki knowledge graph layer (auto-enabled when `wikigraphfalkorhost` is set) |
| `wikigraphsemantic` | boolean | `false` | Enable semantic graph extraction when running graph build |
| `wikigraphcommunity` | string | `louvain` | Community detection algorithm |
| `wikigraphsearchhints` | boolean | `true` | Enrich `wiki search` with related pages from graph |
| `wikigraphmounts` | boolean | `true` | Include graph hints from attached wikis when cached graphs are available |
| `wikigraphhintcap` | number | `5` | Maximum related graph hints returned per search |
| `wikimountgraphttlms` | number | `60000` | TTL for cached mount graph loads |
| `wikigraphautosave` | string | `always` | Graph autosave policy: `always`, `debounced`, or `off` |
| `wikigraphsavedebouncems` | number | `5000` | Debounce interval when graph autosave uses `debounced` |
| `wikigraphfalkorhost` | string | - | FalkorDB host for graph-backed wiki state/query; uses FalkorDB instead of the local graph cache |
| `wikigraphfalkorport` | number | `6379` | FalkorDB port |
| `wikigraphfalkorgraph` | string | `mini_a_wiki` | FalkorDB graph name |
| `wikigraphfalkoruser` | string | - | FalkorDB username |
| `wikigraphfalkorpass` | string | - | FalkorDB password |

| `capabilityselection` | boolean | `false` | Select a bounded, deterministic subset of registered capabilities for the goal |
| `capabilitylimit` | number | `8` | Maximum capabilities exposed when selection is enabled |
| `policy` | SLON/JSON | - | Centralized allow/deny rules for shell, MCP, delegation, Wiki, filesystem and network access |
| `policyfile` | string | - | JSON file containing the centralized policy |

Elasticsearch/OpenSearch backend mapping:

| Mini-A parameter | Internal wiki config | Meaning |
|------------------|----------------------|---------|
| `wikiurl` | `esurl` | Elasticsearch/OpenSearch base URL |
| `wikiprefix` | `esindex` | Index name; defaults to `mini_a_wiki` |
| `wikiaccesskey` | `esuser` | Optional basic-auth username |
| `wikisecret` | `espass` | Optional basic-auth password |

If you are looking for `esurl=`, use `wikiurl=` with `wikibackend=es`.

### Lexical Search Configuration

`wikilexical` configures model-free Lucene retrieval. Its default is `{ language: "english" }`; choose any supported Lucene language and add domain aliases when useful. The expensive features `shingles`, `ngrams`, `queryExpansion`, and `pseudoRelevanceFeedback` are disabled unless explicitly enabled.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `language` | string | `english` | Lucene analyzer language, for example `portuguese`, `french`, `german`, or `spanish` |
| `synonyms` | array | `[]` | Inline rules; each is a comma-separated string or an array with at least two terms |
| `synonymsFile` | string | - | Additional synonym rules from a SLON/JSON array or comma-separated text file |
| `shingles` | boolean | `false` | Enable phrase shingles |
| `ngrams` | boolean | `false` | Enable n-gram indexing/query support |
| `queryExpansion` | boolean | `false` | Enable synonym-based query expansion |
| `pseudoRelevanceFeedback` | boolean | `false` | Enable pseudo-relevance-feedback expansion |

`OAF_MINI_A_WIKI_LEXICAL` is the environment-variable equivalent. An explicit `wikilexical=` value takes precedence. A relative `synonymsFile` is resolved from a filesystem wiki root; non-filesystem backends require an absolute path.

### Citation URLs

`wikisourceurl` renders a page's canonical origin URL onto retrieval results via
Handlebars, e.g. `wikisourceurl="https://docs.example.com/{{$encodePath pathNoExt}}"`.
Available variables: `path`, `pathNoExt`, `encodedPath`, `backend`, `root`, `bucket`,
`prefix`, `url`, `mount`, `section`, `anchor`, `title`. `wikisourcefield` (default
`sourceUrl`) renames the result field; `wikisourceinline` also appends it into search
results' description text for models that attend to prose over sibling JSON keys. A
`wikimounts` entry may set its own `wikisourceurl`. See the wiki guide's "Citation URLs"
section for the full helper list and the escaping/encoding caveat. `OAF_MINI_A_WIKI_SOURCE_URL`
is the environment-variable equivalent; never applied under `mcp-wiki-safe.yaml` restriction.

After changing this configuration, run writable `/wiki reindex`: Mini-A records the index contract in `.mini-a-wiki-lucene/mini-a-lexical.json`. Read-only or hydrated indexes with a legacy/mismatched contract fall back to ordinary Lucene search and log a publisher-reindex warning.

### Wiki Actions (agent)

The agent uses the `wiki` action:
```json
{ "action": "wiki", "params": { "op": "context|list|tree|browse|read|search|backlinks|lint|write|move|delete|init|mounts|attach|detach", "path": "page.md", "query": "...", "content": "..." } }
```

| Op | Description |
|----|-------------|
| `context` | **Start here.** Returns compact overview: page count, sections, mounts, and 5 recent log entries |
| `list` | List pages; add `withMeta=true` for path+title+description+type+updated per page |
| `tree` | Return folder/page hierarchy with section indexes and page counts; includes mounts as virtual top-level sections |
| `browse` | Navigate section structure (shows mounts); use `path=@name/` to browse a mount |
| `read` | Return page content; use `section=` for one heading only; use `countLines=true` to check length first |
| `search` | Full-text search; returns `[{path, title, description}]` by default (compact); add `contextLines>0` for snippets |
| `backlinks` | Show pages linking to a target page |
| `lint` | Validate wiki health: broken links, orphans, stale pages, near-duplicates, index freshness |
| `write` | Write or update `path` (requires `wikiaccess=rw`; cannot write to `@mount/` paths) |
| `move` | Move/rename a page with automatic internal link repair (requires `wikiaccess=rw`) |
| `init` | Create `index.md` for a section (requires `wikiaccess=rw`) |
| `delete` | Remove a page (requires `wikiaccess=rw`; `AGENTS.md` and `log.md` are protected) |
| `reindex` | Rebuild the search index (requires `wikiaccess=rw`) |
| `mounts` | List active read-only mounts |
| `attach` | Mount a read-only wiki: `name=team backend=fs root=/path` — pages become available as `@team/...` |
| `detach` | Unmount a previously attached wiki |
| `graph` | Graph operations: `build`, `retrieve`, `answer`, `query`, `neighbors`, `path`, `communities`, `surprise`, `stats`, `export`, `falkor` |

### Console Commands

| Command | Description |
|---------|-------------|
| `/wiki context` | Compact overview: pages, sections, mounts, recent log |
| `/wiki list [prefix]` | List pages; `/wiki list --meta` shows title+description |
| `/wiki read <page.md>` | Print a page's front-matter and body |
| `/wiki search <query>` | Full-text search across all pages and mounts |
| `/wiki backlinks <path>` | List all pages that link to the specified path |
| `/wiki browse [path]` | Navigate section structure |
| `/wiki tree [path]` | Show full folder hierarchy |
| `/wiki lint` | Run lint check and print report |
| `/wiki write <page.md>` | Write or update a page (requires `wikiaccess=rw`) |
| `/wiki move <from.md> <to.md>` | Move and rewrite links (requires `wikiaccess=rw`) |
| `/wiki delete <page.md>` | Delete a page (requires `wikiaccess=rw`) |
| `/wiki init [section/]` | Create section index (requires `wikiaccess=rw`) |
| `/wiki reindex` | Rebuild search index (requires `wikiaccess=rw`) |
| `/wiki mounts` | List active read-only mounts |
| `/wiki attach <name> [backend=fs] [root=path]` | Mount a read-only wiki |
| `/wiki detach <name>` | Unmount a wiki |
| `/graph [build\|query\|neighbors\|path\|communities\|surprise\|export\|stats]` | Query wiki graph from console |
| `/stats wiki` | Show wiki operation statistics for the current session |
| `/stats` | Includes wiki graph operation counters when graph is enabled |

### Examples

```bash
# Read-only wiki from a shared folder
mini-a goal="summarize our architecture decisions" \
  usewiki=true wikiroot=/shared/wiki

# Read-write wiki — agent can contribute new pages
mini-a goal="research topic X and document findings in the wiki" \
  usewiki=true wikiaccess=rw wikiroot=/shared/wiki

# Portuguese retrieval with domain aliases; reindex after changing lexical settings
mini-a goal="search the product knowledge base" \
  usewiki=true wikiaccess=rw wikiroot=/shared/wiki \
  wikilexical="{ language: 'portuguese', synonyms: [['carro', 'automovel']] }"
# In the console: /wiki reindex

# Wiki with a mounted read-only reference wiki
mini-a goal="write docs based on our standards" \
  usewiki=true wikiaccess=rw wikiroot=/shared/wiki \
  wikimounts="[(name: standards, backend: fs, root: /shared/standards-wiki)|(name: reference, backend: fs, root: /shared/reference-wiki)]"

# S3-backed wiki (shared across machines or containers)
mini-a goal="analyze and wiki" \
  usewiki=true wikiaccess=rw wikibackend=s3 \
  wikibucket=my-wiki-bucket wikiprefix=knowledge/ \
  wikiurl=https://s3.amazonaws.com wikiaccesskey=AKI... wikisecret=xxx wikiregion=us-east-1

# Elasticsearch/OpenSearch-backed wiki
mini-a goal="search and update the team wiki" \
  usewiki=true wikiaccess=rw wikibackend=es \
  wikiurl=http://localhost:9200 wikiprefix=mini_a_wiki \
  wikiaccesskey=elastic wikisecret=xxx

# Wiki + memory for maximum knowledge retention
mini-a goal="deep research with persistent knowledge" \
  usewiki=true wikiaccess=rw wikiroot=/shared/wiki \
  usememory=true memoryuser=true

# Lint the wiki from the console and get a compact summary
mini-a ➤ /wiki lint
mini-a ➤ /wiki context
```

---

## Virtual Skill Library

See [docs/VIRTUAL-SKILLS.md](docs/VIRTUAL-SKILLS.md) for the full picture. A skill
library is a wiki whose pages carry `type: skill` front matter; it can be
searched/inspected/consulted at any scale without loading the catalog into
context. Reuses `usewiki`'s wiki by default -- a wiki can hold ordinary knowledge
and skill pages side by side.

### Related Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `useskillswiki` | boolean | `false` | Must be set to `true` to enable the virtual skill library (exposes the `skillwiki` tool and `/skills context\|search\|recommend\|open\|read\|related` console subcommands) |
| `skillwikibackend` | string | `fs` for a dedicated library | Select the backend for a dedicated skill wiki: `fs`, `s3`, `s3fs`, `es`, or `http` |
| `skillwikiroot` | string | `.` for a dedicated library | Filesystem root for a dedicated skill wiki; prefer an explicit absolute path |
| `skillwikimounts` | SLON/JSON | - | Read-only mounts for a dedicated skill wiki, using the same array shape as `wikimounts` |
| `skillsautosearch` | boolean | Conditional | Defaults off unless `usedecide=true` and `modeldec` or `OAF_DECIDE_MODEL` is set; enabled search tries decide, low-cost, then main on failure |
| `skillsautolimit` | number | `5` | Reserved maximum results per future automatic skill search; not implemented |
| `skillsmaxloaded` | number | `3` | Max distinct skills `open()`-ed per agent run |
| `skillsmaxchars` | number | `12000` | Max skill-body characters `read()` may return per agent run |

To reuse an existing wiki and its mounts, set `usewiki=true useskillswiki=true`
and omit `skillwikibackend`, `skillwikiroot`, and `skillwikimounts`. Supplying any
of these source settings creates a dedicated library. `useskills` controls the
separate local skills tool and is not required for virtual skills. Dedicated
remote libraries use the normal `wiki*` connection and artifact parameters; see
[virtual skill configuration](docs/VIRTUAL-SKILLS.md#configuration).

```bash
# Reuse an existing wiki as the skill library
mini-a.sh useskillswiki=true usewiki=true wikiroot=/shared/wiki goal="..."

# Dedicated skill-only library
mini-a.sh useskillswiki=true skillwikiroot=./skills goal="..."

# Console
mini-a ➤ /skills search postgres index tuning
mini-a ➤ /skills recommend diagnose slow postgres queries
mini-a ➤ /skills open wiki:postgres-index-review.md
mini-a ➤ /skills read wiki:postgres-index-review.md Diagnosis

# Standalone MCP server for external agents (Codex, Claude Code, OpenCode, ...)
ojob mcps/mcp-skills.yaml label="Engineering Skill Library" wikiroot=./skills
ojob mcps/mcp-skills-safe.yaml label="Public Skill Library" wikiroot=./skills wikirestrictprofile=moderate
```

---

## Choosing Knowledge Features

Mini-A has two complementary knowledge persistence mechanisms.  Choose based on the scope, structure, and lifetime of the knowledge.

| Dimension | `usememory=true` | `usewiki=true` |
|-----------|-----------------|----------------|
| **Scope** | Single agent session (session store) or personal across sessions (global store) | Shared across all agents and users pointing to the same root/bucket |
| **Structure** | Typed sections: facts, decisions, evidence, risks, hypotheses, artifacts, summaries | Free-form Markdown pages with YAML front-matter |
| **Granularity** | Short entries (one fact / decision per entry) | Full articles (one concept per page) |
| **Retrieval** | Keyword search via `memory_search` action | Full-text search + list + direct read via `wiki` action |
| **Lifetime** | Session ends when conversation ends; global persists via channel | Persists as files/objects; survives agent restarts and machine changes |
| **Authorship** | Fully automated (agent appends automatically) | Semi-automated (agent writes on demand; you control when) |
| **Lint / QA** | Compaction + dedup | `/wiki lint` validates links, orphans, staleness, near-duplicates |
| **Best for** | Tracking in-flight reasoning, decisions, and evidence during a task | Encyclopaedic knowledge that should outlive sessions and be shared |

### Decision Guide

**Use `usememory=true` when:**
- The agent needs to track its own reasoning across many steps (hypotheses, evidence, risks).
- You want automatic deduplication and compaction without managing files.
- Knowledge is personal to one agent instance or one session.
- You need the agent to recall decisions made earlier in the same run.

**Use `usewiki=true` when:**
- Knowledge must survive across agent restarts and be accessible to other agents or users.
- You are building a shared team knowledge base (architecture decisions, runbooks, API docs).
- Content is encyclopaedic — one well-named page per concept, with links between pages.
- You want human-readable, versionable Markdown files.

**Use both together when:**
- The agent researches and reasons (memory tracks in-flight state), then distils durable findings into wiki pages at the end.
- Multiple agents collaborate: each tracks its own working state in memory, but contributes shared conclusions to the wiki.

```bash
# Recommended combined setup for knowledge-building agents
mini-a goal="research and document X" \
  usememory=true memoryuser=true \
  usewiki=true wikiaccess=rw wikiroot=/shared/wiki
```

---

## Dreams (Sleep Pass)

The dream pass is an LLM-powered off-line consolidation step that runs against the same memory channels and wiki used during a regular session.  It merges duplicate memory entries, marks superseded ones as stale, surfaces cross-cutting insights into the `summaries` section, and produces a lint-clean wiki — without touching the live agent loop.

Think of it as REM sleep for your agent: the active session ends, then the dream pass reorganises what was learned.

### Dream Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `memorych` | string | - | SLON/JSON global memory channel (required for memory dream) |
| `memorysessionch` | string | - | SLON/JSON session memory channel |
| `memorysessionid` | string | - | Session namespace string (e.g. the `conversation=` value used during the goal) |
| `auditch` | string | - | SLON/JSON audit channel — recent events are included as context to surface new insights |
| `usewiki` | boolean | `false` | Enable wiki dream (consolidates the wiki in a full read-write pass) |
| `wikiroot` | string | `.` | Wiki filesystem root path |
| `wikibackend` | string | `fs` | Wiki backend (`fs`, `s3`, `s3fs`, `es`, `http`) — same as regular wiki settings |

For `wikibackend=http`, host pages plus `mini-a-wiki-index.zip` (Lucene and optional graph cache). It is read-only; use `wikihttpindexurl` to override the bundle URL, `wikihttptimeout` to set its timeout, and `wikiartifactrefreshsecs` to refresh a long-lived instance between requests. `s3artifactbundle=true` uses the same zip format under `wikis3artifactprefix`.
| `model` | string | - | SLON/JSON model config used for the memory consolidation LLM call |
| `dryrun` | boolean | `false` | Report what would change without writing anything back |
| `dreamwikimode` | string | `apply` | Wiki mode: `plan`, `apply`, `reorg`, `repair`, `reindex`, `graph`, `indexes` |
| `dreammemorymode` | string | `apply` | Memory mode: `plan` or `apply` |
| `dreamwikidryrun` | boolean | `false` | Propose wiki changes without writing (opt-out of apply) |
| `dreamwikiapproval` | string | `ask` | Reorg approval mode: `auto`, `ask`, `never` |
| `dreamwikireorg` | boolean | `false` | Allow structural wiki reorg |
| `dreamreport` | string | - | Optional JSON output report path |
| `maxauditrecords` | number | `200` | Maximum audit log entries included in the memory consolidation prompt |
| `libs` | string | - | Extra comma-separated libraries to load |

### What each dream pass does

**Memory dream** (`memorych` is set):
1. Loads global (and optionally session) memory from the configured channels.
2. Reads recent audit records for extra context (if `auditch` is set).
3. Calls the LLM with the full memory snapshot.
4. LLM merges near-duplicates, marks superseded entries `stale`, drops dropped-and-superseded entries, and surfaces new insights as `summaries` entries.
5. Writes the consolidated snapshot back (pre-dream state is backed up to a sibling namespace).

**Wiki dream** (`usewiki=true`):
1. Runs `tree`, `browse`, `search`, `backlinks`, and `lint` to build a reorganisation plan.
2. Spawns a full MiniA agent with `wikiaccess=rw` whose goal is to apply high-confidence moves with link repair, create missing section indexes, fix index links, merge near-duplicates, repair broken links/front-matter/headings/orphans, and rerun lint.

### Console Command (interactive sessions)

The `/dream` command is available in the interactive console when at least one of `memorych` or `usewiki=true` was set at startup.

| Command | Description |
|---------|-------------|
| `/dream` | Run memory + wiki dream (whichever are configured) |
| `/dream memory` | Run memory dream only |
| `/dream wiki` | Run wiki dream only |
| `/dream dryrun` | Report what would change without writing (both) |
| `/dream memory dryrun` | Dry-run memory dream only |
| `/dream wiki dryrun` | Dry-run wiki dream only (proposal package) |
| `/dream wiki plan` | Explicit wiki proposal mode (same path as `dryrun` today) |
| `/dream wiki apply` | Safe wiki apply mode (write gate on) |
| `/dream wiki reorg` | Structural wiki reorg mode (gates on) |
| `/dream wiki repair` | Deterministic-only lint fixes (no finalize) |
| `/dream wiki reindex` | Search-index-only rebuild (no lint/repair/graph) |
| `/dream wiki graph` | Knowledge-graph-only rebuild (requires `usewikigraph=true`) |
| `/dream wiki indexes` | Index.md-only regeneration (no lint/repair/search/graph) |

Notes:
- For wiki dreams, `dreamwikimode=plan` and `dryrun=true` currently run the same no-write proposal flow.
- Use `plan` for explicit wiki mode selection; use `dryrun` when you also want the generic dry-run flag semantics.

### Standalone usage

Use `mini-a dream=true` with the same channel and model arguments you used during the session:

```bash
# Memory dream only (dry-run preview)
mini-a dream=true dryrun=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Full memory dream (writes back)
mini-a dream=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  auditch='(name: mini_a_audit, type: file, options: (file: /tmp/mini-a-audit.log))' \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Wiki dream (requires rw wiki)
mini-a dream=true \
  usewiki=true wikiroot=/shared/wiki \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Combined memory + wiki dream
mini-a dream=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: /tmp/js/memory/mini-a-memory.json))' \
  usewiki=true wikiroot=/shared/wiki \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Non-interactive nightly proposal (no writes) + JSON report
mini-a dream=true \
  usewiki=true wikiroot=/shared/wiki \
  dreamwikimode=plan \
  dreamreport=/var/log/mini-a/dream-wiki-plan.json \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Non-interactive safe apply + JSON report
mini-a dream=true \
  usewiki=true wikiroot=/shared/wiki \
  dreamwikimode=apply \
  dreamreport=/var/log/mini-a/dream-wiki-apply.json \
  model='(type: anthropic, model: claude-sonnet-4-6)'

# Isolated batch modes (no LLM): repair, reindex, graph, indexes
mini-a dream=true usewiki=true wikiroot=/shared/wiki dreamwikimode=repair
mini-a dream=true usewiki=true wikiroot=/shared/wiki dreamwikimode=reindex
mini-a dream=true usewiki=true usewikigraph=true wikiroot=/shared/wiki dreamwikimode=graph
mini-a dream=true usewiki=true wikiroot=/shared/wiki dreamwikimode=indexes
```

### Examples (interactive)

```bash
# Start a session with persistent memory and wiki
mini-a usememory=true memoryuser=true usewiki=true wikiaccess=rw wikiroot=/shared/wiki

# ... work on goals ...

# When done, run the dream pass from the console
mini-a ➤ /dream

# Or run it as a separate invocation (same channels as the session above)
mini-a dream=true \
  memorych='(name: mini_a_global_mem, type: file, options: (file: ~/.openaf-mini-a/memory-global.json))' \
  usewiki=true wikiroot=/shared/wiki \
  model='(type: anthropic, model: claude-sonnet-4-6)'
```

### Programmatic API (embedding use)

`mini-a-dreams.js` exposes a `MiniADreams` class. Load it as a library (set `global.__mini_a_dreams_lib_mode = true` first to suppress the standalone CLI entry point that would otherwise run immediately on load):

```javascript
global.__mini_a_dreams_lib_mode = true
loadLib("mini-a-dreams.js")

var dreamer = new MiniADreams({
  memorych: "(name: mini_a_global_mem, type: file, options: (file: '/tmp/js/memory/mini-a-memory.json'))",
  auditch: "(name: mini_a_audit, type: file, options: (file: '/tmp/mini-a-audit.log'))",
  usewiki: true,
  wikiroot: "/shared/wiki",
  model: "(type: anthropic, model: claude-sonnet-4-6)",
  dryrun: false
}, log)

// Run whichever passes are configured (memory when memorych is set, wiki when usewiki=true)
var result = dreamer.run()
// => { ok: true, memory: {...}, wiki: {...} }

// Or call a single pass directly
var memResult  = dreamer.dreamMemory()   // { ok, reason? } — merges/compacts the memory channel(s)
var wikiResult = dreamer.dreamWiki()     // { ok, reason? } — runs the wiki consolidation agent
```

`run()` picks passes based on `memorych` (memory dream) and `usewiki=true` (wiki dream), or use `dreammode="memory"|"wiki"|"both"` to force a selection. Pass a `dreamreport` path in the constructor args to also write the combined result as JSON.

---

## Mode Presets

Quick configuration bundles for common use cases.

Modes can inherit from other modes using `include` (string, comma-separated string, or array). Included mode params are merged first, then local params override them.

| Mode | Description | Equivalent Parameters |
|------|-------------|----------------------|
| `shell` | Read-only shell access | `useshell=true` |
| `shellrw` | Shell with write access | `useshell=true readwrite=true useutils=true shellallowpipes=true shellbatch=true showexecs=true mini-a-docs=true` (includes `shell`) |
| `utils` | Utilities mode | `useutils=true mini-a-docs=true usetools=true` |
| `shellutils` | Shell + Mini Utils Tool | `useshell=true useutils=true mini-a-docs=true usetools=true` (includes `shell`) |
| `internet` | Internet-focused MCP mode | `usetools=true mini-a-docs=true mcpproxy=true mcp=[mcp-time, mcp-web, mcp-weather, mcp-net]` |
| `news` | News from the internet mode | `mcpproxy=true mcp=[mcp-time, mcp-web, mcp-rss]` (includes `internet`) |
| `poweruser` | Power user mode | `useshell=true readwrite=true useutils=true useskills=true usestream=true mcpproxy=true mini-a-docs=true usehistory=true historykeep=true usedelegation=true usestdutils=true ...` |
| `chatbot` | Conversational mode | `chatbotmode=true usestream=true` |
| `web` | Browser UI optimized with tools | `usetools=true usediagrams=true usecharts=true usemaps=true usevectors=true usemath=true usehistory=true useattach=true mcpproxy=true mcp=[mcp-web, mcp-weather, mcp-time, mcp-net]` |
| `webfull` | Full-featured web UI | `usestream=true historykeep=true useplanning=false useascii=false llmcomplexity=true mcp=[web, weather, rss, time, fin, net, oaf, oafp]` (includes `web`) |

**Examples:**

```bash
# Use shell mode preset
mini-a mode=shell goal="list files"

# Use chatbot mode
mini-a mode=chatbot goal="help me plan a trip"

# Use web mode
./mini-a-web.sh mode=web onport=8888

# Custom preset (in ~/.openaf-mini-a/modes.yaml)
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

# Use custom preset
mini-a mode=mypreset goal="your goal here"
```

---

## Delegation

### Delegation Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `usedelegation` | boolean | `false` | Enable subtask delegation (requires `usetools=true`) |
| `workers` | string | - | Comma-separated list of worker URLs for remote delegation (e.g., `workers="http://host:8080"`) |
| `workerreg` | number | - | Port for worker registration HTTP server |
| `workerregtoken` | string | - | Bearer token for registration endpoints |
| `workerevictionttl` | number | `60000` | TTL (ms) before evicting unresponsive dynamic workers |
| `workerregurl` | string | - | Registration URL(s) for worker self-registration (comma-separated) |
| `workerreginterval` | number | `30000` | Heartbeat interval (ms) for re-registration |
| `workerurl` | string | `http://<host address>:<onport>` | Public URL the worker advertises (container name, published port, Service DNS) |
| `maxconcurrent` | number | `4` | Maximum concurrent child agents |
| `delegationmaxdepth` | number | `3` | Maximum delegation nesting depth |
| `delegationtimeout` | number | `300000` | Default subtask deadline (ms) |
| `delegationstalltimeout` | number | `300000` | Idle time before a running delegated subtask is considered stalled (ms) |
| `delegationhardtimeout` | number | - | Optional absolute delegated subtask timeout regardless of activity (ms) |
| `delegationmaxretries` | number | `2` | Default retry count for failed subtasks |
| `showdelegate` | boolean | `false` | Show delegate events as separate console lines |
| `workermode` | boolean | `false` | Launch the Worker API server instead of the console |
| `shellworker` | boolean | `false` | Convenience flag: sets `useshell=true` and advertises the `shell` A2A skill automatically |
| `workerskills` | string | - | Comma-separated skill IDs (or JSON array) advertised by this worker in its AgentCard |
| `workerspecialties` | string | - | Comma-separated specialty tags injected into the `run-goal` A2A skill |
| `workertags` | string | - | Comma-separated tags appended to the default workermode skill in the AgentCard |
| `usea2a` | boolean | `false` | Use A2A HTTP+JSON/REST endpoints for remote worker delegation instead of the default Mini-A protocol |
| `apitoken` | string | - | Bearer token required to authenticate requests to the worker API server (set on both worker and main) |
| `extracommands` | string | | Comma-separated extra directories for custom slash commands |
| `extraskills` | string | | Comma-separated extra directories for custom skills |
| `extrahooks` | string | | Comma-separated extra directories for custom hooks |
| `homedir` | string | | Override the home directory used to locate the `.openaf-mini-a` folder (default: user home) |

### Sub-agents, Forked Sub-agents & Auto-delegation

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `autodelegation` | boolean | `false` | Automatically delegate to a summarization sub-agent when a tool result exceeds `autodelegationthreshold`. Requires `usedelegation=true`. The sub-agent is resolved by forkpolicy; auto uses clean for the supplied summary input. Legacy retains the previous nonempty-memory fork rule. |
| `autodelegationthreshold` | number | `8192` | Byte size of a tool result that triggers auto-delegation (ignored when `autodelegation=false`). |
| `autodelegationmaxperstep` | number | `2` | Maximum auto-delegations per agent step; prevents runaway delegation on large result sets. |
| `noisytools` | string | `""` | Comma-separated tool names always treated as noisy regardless of result size (e.g. `noisytools=shell,web-search`). Always triggers auto-delegation when `autodelegation=true`. |
| `subtasks` | string | `""` | Pipe-separated (`\|`) goals for sub-agents launched at startup before the main loop. Results are fed into working memory as `artifacts`. Parallel by default. |
| `subtasksfile` | string | `""` | Path to a YAML/JSON file containing an array of `{goal, fork, forkscope, forkpolicy, args, timeout}` task objects — alternative to inline `subtasks=`. |
| `subtaskssequential` | boolean | `false` | When `true`, run startup sub-agents (and all delegated subtasks) one at a time instead of in parallel. Sets `maxConcurrent=1` on the SubtaskManager. |
| `forkpolicy` | string | `auto` | Outgoing inheritance: auto, legacy, clean, memory, context, full. Legacy restores previous behavior. |
| `forkdecide` | boolean | `true` | Allow bounded configured decision assistance for ambiguous auto inheritance; usedecide=false also disables it. |
| `forkstatemaxbytes` | number | `65536` | UTF-8 limit on automatic state plus projected context, locally and remotely. Explicit forks retain previous state trimming/errors. |

**Sub-agent vs. Forked sub-agent:**

| Type | Context inherited | When to use |
|------|-------------------|-------------|
| **Sub-agent** (default auto policy) | Automatically selected clean, memory, context, or bounded full inheritance | Independent parallel tasks, research scouts |
| **Forked sub-agent** (`fork=true`) | Working memory + optionally conversation history | Tasks that need parent knowledge to avoid re-doing work |

**Examples:**

```bash
# Local delegation (child agents in same process)
mini-a usedelegation=true usetools=true goal="Coordinate multiple research tasks"

# Remote delegation with worker URLs
mini-a usedelegation=true usetools=true \
  workers="http://worker1:8080,http://worker2:8080" \
  apitoken=secret goal="Distribute analysis across workers"

# Auto-delegation: summarize any tool result > 8KB
mini-a usedelegation=true usetools=true \
  autodelegation=true goal="Scan large log files and report errors"

# Auto-delegation with explicit noisy tools
mini-a usedelegation=true usetools=true useshell=true \
  autodelegation=true noisytools=shell goal="Run diagnostics"

# Pre-specified parallel scout tasks
mini-a usedelegation=true usetools=true \
  subtasks="Summarize README.md|List all open TODOs|Find largest source files" \
  goal="Give an overview of this project"

# Pre-specified tasks from a YAML file
mini-a usedelegation=true usetools=true \
  subtasksfile=scouts.yaml goal="Coordinate research"

# Sequential sub-agents (one at a time)
mini-a usedelegation=true usetools=true \
  subtaskssequential=true \
  subtasks="Step 1: gather data|Step 2: clean data|Step 3: analyze" \
  goal="Run data pipeline"

# Start a worker API server
mini-a workermode=true onport=8080 apitoken=secret maxconcurrent=8

# Start main with registration server
mini-a usedelegation=true usetools=true workerreg=12345 workerregtoken=secret

# Start worker that self-registers
mini-a workermode=true onport=8080 apitoken=secret \
  workerregurl="http://main-host:12345" workerregtoken=secret

# Shell-capable worker (auto-advertises "shell" A2A skill)
mini-a workermode=true onport=8081 apitoken=secret shellworker=true
```

### Console Commands

| Command | Description |
|---------|-------------|
| `/delegate <goal>` | Delegate using the effective forkpolicy |
| `/delegate clean <goal>` | Suppress automatic runtime snapshots and projections |
| `/delegate auto <goal>` | Follow auto for this task |
| `/delegate -- <goal>` | Preserve a literal goal starting with fork, clean, or auto |
| `/delegate fork <goal>` | Delegate a forked sub-goal — child inherits parent working memory and conversation history |
| `/subtasks` | List all subtasks with status (shows `[fork]` badge for forked subtasks) |
| `/subtask <id>` | Show subtask details |
| `/subtask result <id>` | Show subtask result |
| `/subtask cancel <id>` | Cancel a running subtask |
| `/rewind [n]` | Undo the last n exchanges; automatically cancels any pending/running subtasks |

### Worker API Endpoints

| Endpoint | Method | Auth | Description |
|----------|--------|------|-------------|
| `/info` | GET | No | Server capabilities and limits |
| `/task` | POST | Yes | Submit a new task |
| `/status` | POST | Yes | Poll task status |
| `/result` | POST | Yes | Get final result |
| `/cancel` | POST | Yes | Cancel running task |
| `/worker-register` | POST | Yes | Register a worker dynamically (on registration port) |
| `/worker-deregister` | POST | Yes | Deregister a worker (on registration port) |
| `/worker-list` | GET | Yes | List all workers with status (on registration port) |
| `/healthz` | GET | No | Health check |
| `/metrics` | GET | No | Task/delegation metrics |

See **[Delegation Guide](docs/DELEGATION.md)** for full documentation.

---

## Advanced Features

### Chatbot Mode

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `chatbotmode` | boolean | `false` | Run as conversational chatbot instead of goal-oriented agent |

```bash
mini-a chatbotmode=true goal="draft a friendly release note"
```

### Audit Logging

| Parameter | Description |
|-----------|-------------|
| `auditch` | SLON/JSON definition of audit channel to record agent activity |
| `toollog` | SLON/JSON definition of tool-log channel to record MCP tool call arguments/results |
| `metricsch` | SLON/JSON definition of a metrics channel to collect per-run performance counters |
| `showthinking` | Surface XML-tagged `<thinking>...</thinking>` blocks as thought logs |

```bash
mini-a goal="perform audit" \
  auditch="(type: file, options: (file: '/tmp/mini-a-audit.log'))"
```

### MCP Working Directory

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `nosetmcpwd` | boolean | `false` | Prevent setting `__flags.JSONRPC.cmd.defaultDir` to mini-a oPack location |
| `noagentsmd` | boolean | `false` | Disable automatic discovery and injection of the nearest `AGENTS.md` file as a rule |

```bash
# Use system default working directory for MCP commands
mini-a goal="run command" nosetmcpwd=true
```

### Browser Context

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `browsercontext` | string/boolean | - | Browser context configuration (SLON/JSON) or `true` to auto-enable when needed. Used by MCP tools that control a browser session |

### Web UI Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `onport` | number | - | Start the Mini-A web UI on the provided port |
| `webembed` | boolean | `false` | Enable the [iframe bridge](docs/WEB-EMBED.md) at `?embed=1` |
| `webembedorigins` | string/array | - | Exact permitted parent origins; required with `webembed=true` |
| `webembedfields` | string/object | `{}` | Allowed context fields with a type and optional required flag |
| `webembedcontextrequired` | boolean | `true` | Require context before embedded goals; false permits prompt-only embedding |
| `webembedprompt` | boolean | `false` | Allow one same-origin initial draft or submitted goal |
| `webhandoffsecret` | string | - | Enable [signed goal drafts](docs/WEB-HANDOFF.md) from another site at `POST /handoff` |
| `webhandofforigins` | string/array | - | Exact origins allowed to POST `/handoff`; required with `webhandoffsecret` |
| `webhandoffttl` | number | `300` | Maximum signed handoff age in seconds |
| `maxpromptchars` | number | `120000` | Maximum accepted prompt size in characters for web mode |
| `ssequeuetimeout` | number | `120` | Web SSE queue timeout in seconds |
| `logpromptheaders` | string | - | Comma-separated HTTP request header names to log alongside incoming web prompts |
| `mcpheaders` | string | - | Required request header names for server-configured HTTP MCP connections (e.g. `authorization,x-tenant`). Values stay bound to the web session. Disabled by default. |
| `usehistory` | boolean | `false` | Enable conversation history persistence in web mode |
| `historykeep` | boolean | `false` | Keep (persist) finished conversations instead of discarding them |
| `historypath` | string | - | Directory path used to store web conversation history files |
| `historyretention` | number | `600` | Web history retention window in seconds |
| `historykeepperiod` | number | - | Delete kept conversation files older than this many minutes |
| `historykeepcount` | number | - | Keep only the newest N kept conversation files |
| `historys3bucket` | string | - | S3 bucket used to mirror history files |
| `historys3prefix` | string | - | S3 key prefix for mirrored history files |
| `historys3url` | string | - | S3 endpoint URL for history mirroring |
| `historys3accesskey` | string | - | S3 access key for history mirroring |
| `historys3secret` | string | - | S3 secret key for history mirroring |
| `historys3region` | string | - | S3 region for history mirroring |
| `historys3useversion1` | boolean | `false` | Use S3 path-style (v1) signing for history mirroring |
| `historys3ignorecertcheck` | boolean | `false` | Disable TLS certificate checks for history S3 access |
| `useattach` | boolean | `false` | Enable file attachment support in web mode |

```bash
# Web UI with history and file attachment support
./mini-a-web.sh onport=8888 usehistory=true historykeep=true useattach=true

# Limit prompt size and log User header
./mini-a-web.sh onport=8888 maxpromptchars=40000 logpromptheaders=X-User-Id

# Persist history to S3
./mini-a-web.sh onport=8888 usehistory=true historykeep=true \
  historys3bucket=my-hist-bucket historys3prefix=mini-a/ \
  historys3url=https://s3.amazonaws.com historys3region=us-east-1
```

### Adaptive Tool Routing

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `adaptiverouting` | boolean | `false` | Enable rule-based route selection (`js/core/mini-a-router.js`) — chooses between direct/proxy/shell/utility/delegation based on intent, payload size, latency, and route history |
| `routerorder` | string | - | Comma-separated preferred route order (e.g. `mcp_direct_call,mcp_proxy_path,shell_execution`) |
| `routerallow` | string | - | Comma-separated allowlist of route types the router may use |
| `routerdeny` | string | - | Comma-separated denylist of route types the router must not use |
| `routerproxythreshold` | number | - | Payload size in bytes where proxy-style handling is preferred (falls back to `mcpproxythreshold` when unset) |

Supported route types: `direct_local_tool`, `mcp_direct_call`, `mcp_proxy_path`, `shell_execution`, `utility_wrapper`, `delegated_subtask`.

Route decisions are logged as `[ROUTE ...]` records in context when `debug=true`.

```bash
# Enable adaptive routing
mini-a goal="query remote API" adaptiverouting=true mcp="..." usetools=true

# Prefer direct MCP calls, fall back to proxy
mini-a goal="fetch data" adaptiverouting=true routerorder="mcp_direct_call,mcp_proxy_path"

# Allow only safe non-shell routes
mini-a goal="read data" adaptiverouting=true routerdeny="shell_execution"

# Debug route decisions
mini-a goal="investigate" adaptiverouting=true debug=true
```

### Environment Variables

| Variable | Description |
|----------|-------------|
| `OAF_MODEL` | Primary LLM model configuration |
| `OAF_LC_MODEL` | Low-cost model for dual-model optimization |
| `OAF_VAL_MODEL` | Dedicated validation model for deep research scoring |
| `OAF_MINI_A_CON_HIST_SIZE` | Console history size (default: JLine default) |
| `OAF_MINI_A_LIBS` | Comma-separated libraries to load automatically |
| `OAF_MINI_A_NOJSONPROMPT` | Disable promptJSONWithStats for main model, force promptWithStats (default: false). Gemini main models auto-enable this behavior when unset |
| `OAF_MINI_A_LCNOJSONPROMPT` | Disable promptJSONWithStats for low-cost model, force promptWithStats. Defaults to true for Gemini when unset; false otherwise |

```bash
export OAF_MODEL="(type: openai, model: gpt-4, key: '...')"
export OAF_LC_MODEL="(type: openai, model: gpt-3.5-turbo, key: '...')"
export OAF_VAL_MODEL="(type: openai, model: gpt-4o-mini, key: '...')"
export OAF_MINI_A_CON_HIST_SIZE=1000
export OAF_MINI_A_LIBS="@AWS/aws.js,custom.js"
export OAF_MINI_A_NOJSONPROMPT=true  # Optional override (Gemini main auto-enables when unset)
export OAF_MINI_A_LCNOJSONPROMPT=true  # Required for Gemini low-cost model
```

---

## Rate Limiting & Performance

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `rpm` | number | - | Maximum requests per minute |
| `rtm` | number | - | Legacy alias for `rpm` |
| `tpm` | number | - | Maximum tokens per minute (prompt + completion) |

---

## Deep Research Output Files

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `outfile` | string | - | Save final answer to file |
| `outfileall` | string | - | Deep research mode: save complete cycle output (history, verdicts, learnings) |

**Examples:**

```bash
# Limit to 20 requests per minute
mini-a goal="process API requests" rpm=20

# Limit tokens per minute
mini-a goal="analyze large dataset" rpm=20 tpm=80000

# Use with MCP
mini-a goal="query multiple sources" \
  mcp="[(cmd: 'docker run --rm -i mcp/dockerhub') | (cmd: 'docker run --rm -i mcp/wikipedia-mcp')]" \
  rpm=20 tpm=80000
```

---

## Security & Safety

### Command Filtering

**Banned by default:**
- File system: `rm`, `mv`, `cp`, `chmod`, `chown`
- Network: `curl`, `wget`, `ssh`, `scp`
- System: `sudo`, `shutdown`, `reboot`
- Package managers: `apt`, `yum`, `brew`, `npm`, `pip`
- Containers: `docker`, `podman`, `kubectl`

**Examples:**

```bash
# Explicitly allow banned commands
mini-a goal="download file" useshell=true shellallow=curl,wget

# Ban additional commands
mini-a goal="safe operations" useshell=true shellbanextra=lsblk,ifconfig

# Require confirmation for all commands
mini-a goal="modify files" useshell=true readwrite=true checkall=true
```

### Sandboxing

**Docker Sandbox:**
```bash
docker run -d --rm --name mini-a-sandbox -v "$PWD":/work -w /work ubuntu:24.04 sleep infinity
mini-a goal="analyze files" useshell=true shell="docker exec mini-a-sandbox"
```

**Podman Sandbox:**
```bash
podman run -d --rm --name mini-a-sandbox -v "$PWD":/work -w /work fedora:latest sleep infinity
mini-a goal="process data" useshell=true shell="podman exec mini-a-sandbox"
```

**macOS sandbox-exec:**
```bash
mini-a goal="catalog files" useshell=true shell="sandbox-exec -f /usr/share/sandbox/default.sb"
```

---

## Docker Usage

Mini-A can run inside Docker containers for isolated execution and portability.

**Recommended:** Use the `openaf/mini-a` image for the simplest approach.

### CLI Console in Docker

```bash
# Basic console
docker run --rm -ti \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/mini-a

# Console with MCP and custom rules
docker run --rm -ti \
  -e OAF_MODEL=$OAF_MODEL -e OAF_LC_MODEL=$OAF_LC_MODEL \
  openaf/mini-a \
  mcp="(cmd: 'ojob mcps/mcp-time.yaml')" \
  rules="- the default time zone is Asia/Tokyo"

# Console with file access
docker run --rm -ti \
  -v $(pwd):/work -w /work \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/mini-a useshell=true
```

### Web Interface in Docker

```bash
# Basic web UI
docker run -d --rm \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  -p 12345:12345 \
  openaf/mini-a onport=12345

# Full-featured web UI with multiple MCPs
docker run -d --rm \
  -e OAF_MODEL="(type: openai, key: '...', model: gpt-5-mini, timeout: 900000)" \
  -p 12345:12345 \
  openaf/mini-a \
  mcp="[(cmd: 'ojob mcps/mcp-web.yaml') | (cmd: 'ojob mcps/mcp-time.yaml')]" \
  onport=12345 usecharts=true usediagrams=true usetools=true mcpproxy=true
```

### Goal-Based Execution in Docker

```bash
# Simple goal
docker run --rm \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/mini-a \
  goal="your goal here" useshell=true

# Goal with file output
docker run --rm \
  -v $(pwd):/work -w /work \
  -e OAF_MODEL="(type: openai, model: gpt-5-mini, key: '...', timeout: 900000)" \
  openaf/mini-a \
  goal="analyze code and create report" useshell=true outfile=/work/report.md

# Goal with MCPs and planning
docker run --rm \
  -v $(pwd):/work -w /work \
  -e OAF_MODEL="(type: openai, model: gpt-4, key: '...', timeout: 900000)" \
  openaf/mini-a \
  goal="research and report on topic" \
  mcp="[(cmd: 'ojob mcps/mcp-web.yaml')]" \
  useplanning=true planfile=/work/plan.md outfile=/work/report.md
```

**Advanced:** For custom oPack combinations, use `openaf/oaf:edge` with `OPACKS=mini-a` and `OPACK_EXEC=mini-a`.

See [USAGE.md](USAGE.md#running-mini-a-in-docker) for comprehensive Docker examples.

---

## Common Examples

### File Analysis

```bash
mini-a goal="analyze JavaScript files and suggest improvements" \
  useshell=true maxsteps=30
```

### Database Query

```bash
mini-a goal="create table with European countries" \
  mcp="(cmd: 'ojob mcps/mcp-db.yaml jdbc=jdbc:h2:./data user=sa pass=sa')" \
  knowledge="generate H2 compatible SQL"
```

### Web Search with Wikipedia

```bash
mini-a goal="research quantum computing and summarize" \
  mcp="(cmd: 'docker run --rm -i mcp/wikipedia-mcp')" \
  rpm=20 knowledge="give final answer in markdown"
```

### Multi-MCP Orchestration

```bash
mini-a goal="get latest ubuntu tags from Docker Hub and cross-check with Wikipedia releases" \
  mcp="[(cmd: 'docker run --rm -i mcp/dockerhub') | (cmd: 'docker run --rm -i mcp/wikipedia-mcp')]" \
  rpm=20 format=md
```

### Generate Documentation with Diagrams

```bash
mini-a goal="document system architecture" \
  useshell=true usediagrams=true usecharts=true \
  outfile=architecture.md
```

### Generate Changelog

```bash
mini-a goal="generate CHANGELOG.md from git history" \
  useshell=true shellbatch=true shellallowpipes=true \
  outfile=CHANGELOG.md
```

### Cost-Optimized Complex Task

```bash
# Requires OAF_MODEL and OAF_LC_MODEL set
mini-a goal="analyze codebase and prepare comprehensive report" \
  useshell=true useplanning=true \
  planfile=analysis-plan.md \
  maxsteps=50 maxcontext=10000
```

### Interactive Planning Workflow

```bash
# 1. Generate plan
mini-a goal="migrate database to new schema" \
  planmode=true planfile=migration-plan.md useshell=true

# 2. Validate plan
mini-a goal="migrate database to new schema" \
  planfile=migration-plan.md validateplan=true useshell=true

# 3. Execute plan
mini-a goal="migrate database to new schema" \
  planfile=migration-plan.md useplanning=true useshell=true \
  mcp="(cmd: 'ojob mcps/mcp-db.yaml jdbc=...')"

# 4. Resume if failed
mini-a goal="migrate database to new schema" \
  planfile=migration-plan.md resumefailed=true useshell=true
```

### Web UI with History

```bash
./mini-a-web.sh onport=8888 \
  usehistory=true historykeep=true \
  useattach=true usediagrams=true usecharts=true

# Restrict accepted prompt size (default is 120000 chars)
./mini-a-web.sh onport=8888 maxpromptchars=40000
```

### SSH Remote Execution

```bash
mini-a goal="check disk usage on remote server" \
  mcp="(cmd: 'ojob mcps/mcp-ssh.yaml ssh=ssh://user@host:22')"
```

### S3 Operations

```bash
mini-a goal="list latest files in S3 bucket" \
  mcp="(cmd: 'ojob mcps/mcp-s3.yaml bucket=my-bucket prefix=data/')"
```

### Email Notification

```bash
mini-a goal="send status report email" \
  mcp="(cmd: 'ojob mcps/mcp-email.yaml smtpserver=smtp.example.com from=bot@example.com user=bot pass=xxx')"
```

---

## Console Commands

When using the interactive console (`mini-a` or `opack exec mini-a`):

| Command | Description |
|---------|-------------|
| `/show` | Display all current parameters |
| `/show <prefix>` | Display parameters starting with prefix (e.g., `/show plan`) |
| `/set <key> <value>` | Update a Mini-A parameter (use `"""` for multi-line values) |
| `/toggle <key>` | Toggle boolean parameter |
| `/unset <key>` | Clear a parameter |
| `/reset` | Restore default parameters |
| `/restore` | Restore a saved conversation like `resume=true` |
| `/clear` | Reset the ongoing conversation and accumulated metrics |
| `/context` | Show visual token usage breakdown (using internal estimates or API stats) |
| `/context llm` or `/context analyze` | Analyze conversation tokens using LLM (prefers low-cost model if configured) |
| `/stats memory` | Show working-memory statistics, keyed upserts, expirations, and validated-contract use for the active session |
| `/stats detailed memory` | Show full metrics plus the focused memory view (`out=file.json` also supported) |
| `/stats wiki` | Show wiki operation statistics (list/read/search/write/lint counts and errors) |
| `/dream [memory\|wiki] [dryrun]` | Run memory and/or wiki dream consolidation pass (only shown when `memorych` or `usewiki=true` is set) |
| `/compact [n]` | Summarize older messages, keep last n exchanges (default: 6) |
| `/summarize [n]` | Generate full narrative summary, keep last n messages (default: 6) |
| `/rewind [n]` | Undo the last n exchanges and remove them from conversation history (default: 1); cancels any active subtasks |
| `/sources`, `/sources all`, `/sources N [open]` | List sources, include uncited records, inspect excerpt N or open its current wiki page |
| `/last [md]` | Reprint the previous final answer (`md` emits raw Markdown) |
| `/save <path>` | Save the last final answer to the provided file path |
| `/history [n]` | Show the last n user goals (one per line) |
| `/models` | List current main, low-cost, and validation models |
| `/cls` | Clear the console screen |
| `/<name> [args...]` | Execute slash template from `~/.openaf-mini-a/commands/<name>.md`, `~/.openaf-mini-a/skills/<name>.md`, or `~/.openaf-mini-a/skills/<name>/SKILL.md` |
| `/help` | Show help information |
| `/quit` or `/exit` | Exit console |

**Custom Slash Commands (`~/.openaf-mini-a/commands/*.md`):**

- Command file: `~/.openaf-mini-a/commands/my-command.md` is invoked as `/my-command ...args...`
- Placeholders: `{{args}}`, `{{argv}}`, `{{argc}}`, `{{arg1}}`, `{{arg2}}`, ...
- Built-in commands always take precedence (`/help`, `/show`, etc. cannot be overridden)
- Missing or unreadable command templates fail with an explicit hard error
- Use `extracommands=<path1>,<path2>` to load commands from additional directories (default dir wins on name conflicts)

**Skill Slash Templates (`~/.openaf-mini-a/skills/`):**

- Same placeholder support as command templates (`{{args}}`, `{{argv}}`, `{{argc}}`, `{{argN}}`)
- Invoked with the same `/<name> ...args...` syntax
- Supported layouts:
  - `~/.openaf-mini-a/skills/<name>/SKILL.md` (Claude Code-style folder skill)
  - `~/.openaf-mini-a/skills/<name>.md` (legacy file skill)
- Folders ending in `.disabled` are ignored during skill discovery
- If both folders define the same name, `skills` takes precedence over `commands`
- Skills downloaded from sites like `skillsmp.com` can be copied as folders under `~/.openaf-mini-a/skills/` when each folder includes `SKILL.md` (or `skill.md`)
- Use `extraskills=<path1>,<path2>` to load skills from additional directories (default dir wins on name conflicts)

**Console Hooks (`~/.openaf-mini-a/hooks/*.{yaml,yml,json}`):**

- Supported events: `before_goal`, `after_goal`, `before_tool`, `after_tool`, `before_shell`, `after_shell`
- Key fields: `event`, `command`, optional `toolFilter`, `injectOutput`, `timeout`, `failBlocks`, `env`
- Hook runtime env vars include `MINI_A_GOAL`, `MINI_A_RESULT`, `MINI_A_TOOL`, `MINI_A_TOOL_PARAMS`, `MINI_A_TOOL_RESULT`, `MINI_A_SHELL_COMMAND`, `MINI_A_SHELL_OUTPUT`
- `failBlocks=true` can stop the associated goal/tool/shell action when a hook fails
- Use `extrahooks=<path1>,<path2>` to load hooks from additional directories (additive — hooks from all dirs are merged)
- Use `homedir=<path>` to read the entire `.openaf-mini-a` folder from a different base directory instead of the user home

Example template:

```markdown
Follow these instructions:
Target: {{arg1}}
All args: {{args}}
Parsed args: {{argv}}
```

Run it:

```bash
mini-a ➤ /my-command repo-a --fast "include docs"
```

**File Attachments in Console:**

> **Tip:** Slash commands that accept file paths (like `/save`) include filesystem tab-completion, and discovered command/skill slash templates also appear in command completion via <kbd>Tab</kbd>.

```bash
# Single file
mini-a ➤ Review the code in @src/main.js

# Multiple files
mini-a ➤ Compare @config/dev.json with @config/prod.json

# Files in natural language
mini-a ➤ Follow these instructions @docs/guide.md and apply rules from @policies/standards.md
```

---

## Quick Tips

1. **Start simple** - Begin with basic goals and add complexity gradually
2. **Use knowledge** - Provide context to improve results
3. **Enable safety** - Use `checkall=true` for file operations
4. **Save conversations** - Use `conversation=` for multi-step tasks
5. **Rate limit** - Use `rpm=` when working with API-limited services
6. **Dual-model optimization** - Set `OAF_LC_MODEL` for cost savings
7. **Planning for complex goals** - Use `useplanning=true` for multi-step tasks
8. **Validate before executing** - Use `validateplan=true` to check plans
9. **Sandbox for safety** - Use `shell=` prefix for isolated execution
10. **Monitor with metrics** - Call `agent.getMetrics()` in library mode

---

## Getting Help

- **Website**: https://mini-a.ai
- **Toolkit**: https://tk.mini-a.ai
- **Full Documentation**: [USAGE.md](USAGE.md)
- **MCP Catalog**: [mcps/README.md](mcps/README.md)
- **Creating MCPs**: [mcps/CREATING.md](mcps/CREATING.md)
- **External MCPs**: [EXTERNAL-MCPS.md](mcps/EXTERNAL-MCPS.md)
- **Contributing**: [CONTRIBUTING.md](CONTRIBUTING.md)
- **Issues**: https://github.com/openaf/mini-a/issues
- **Email**: openaf@openaf.io
# Wiki

`ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=/tmp/wiki ingestmode=auto`

`mini-a dream=true usewiki=true dreamwikimode=plan` — estimates only; never calls a model.
# Evaluation

```bash
mini-a eval=true evalfile=evals/core.yaml evalout=/tmp/js/core/mini-a-eval.json
mini-a eval=true evalfile=evals/core.yaml evalbaseline=evals/baseline.json
```

Suites can be YAML/JSON files or a directory of them. See `USAGE.md` for the
scenario schema and baseline workflow.

# Adaptive orchestration

`mini-a goal="..." orchestration=auto` enables deterministic selection of the
existing planning, advisor, and evidence-gate controls. The default is
`orchestration=manual`; explicit flags override automatic selections.

### Reconcile ingestion-managed wiki pages

```sh
# Plan only: no wiki changes or model calls
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=normalize ingestprune=true ingestdryrun=true
# Apply verified scoped removals
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=normalize ingestprune=true
# Also authorize a completely observed empty folder
ojob mini-a-ingest.yaml ingestsource=./docs wikiroot=./wiki ingestmode=normalize ingestprune=true ingestallowemptyprune=true
```

Default `ingestprune=false` preserves disappeared sources. `ingestsourceid` keeps a
logical origin stable across physical moves. `ingestforce` does not permit deletion
or overwrite edited pages. See [safety and recovery limits](docs/WIKI.md#safe-repeated-ingestion).

## Additional parameter quick reference

These grouped tables complete the parameter entries above. `unset` means no explicit launcher/session value; the runtime selects its fallback. Defaults can depend on the entry point or mode. Types describe command-line values; map/array configurations use JSON or SLON.

### Session — Goals and prompts

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `agent` | string | unset | Markdown agent profile path or inline content with YAML metadata to prefill args |
| `agentcomms` | string | unset | Opt-in communication profiles, grants, delegation allowance and limits (JSON/SLON); see USAGE.md |
| `agentfile` | string | unset | Legacy alias for agent |

### Session — History and attachments

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `resume` | boolean | `false` | Resume the last console conversation/history entry on startup. |

### Session — Context management

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `contextvirtualization` | boolean | `false` | Enable experimental hierarchical context retrieval and active provider projection (requires historyvm) |
| `contextvirtualizationshadow` | boolean | `false` | Measure Phase 2 projection while sending Phase 1 context (requires historyvm and contextvirtualization) |
| `historyvm` | boolean | `false` | Enable durable bounded virtual conversation history (requires conversation path) |
| `historyvmmode` | string | `safe` | Virtual history policy mode |
| `historyvmshadow` | boolean | `false` | Capture and measure virtual history without changing requests |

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
| `mode` | string | unset | Apply comma-separated presets from mini-a-modes (later presets win). |
| `useeditor` | boolean | `false` | Compose each console goal in an external editor ($EDITOR or vi) |

### Models and execution — Model selection

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `contractargs` | string | unset | Positional supervised contract inputs. |
| `contractfile` | string | unset | Explicit supervised CONTRACT.md. |
| `modelvisual` | string | unset | Override OAF_VISUAL_MODEL for image analysis (defaults to main model) |
| `reusecontract` | boolean | `false` | Reuse applicable supervised contracts in the workspace. |
| `savecontract` | boolean | `false` | Save accepted supervised contracts. |

### Models and execution — Decisions and advisors

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `lcreplytool` | boolean | `false` | Use a capture-only MCP tool for LC JSON retries (OpenAI-compatible/Ollama). |
| `usedecide` | boolean | unset | Enable decision-assisted selection, complexity, and bounded wiki auto link repairs with modeldec or OAF_DECIDE_MODEL (false disables). |

### Models and execution — Budgets and limits

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `lccontextlimit` | number | `0 (disabled)` | Estimated low-cost model context token threshold for escalation; 0/unset disables context-based escalation. |
| `maxtotalsteps` | number | `0` | Hard ceiling on total steps regardless of progress (0=disabled) |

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
| `fileallow` | string | unset | Allowed built-in file paths (comma-delimited list or JSON/SLON array); server-controlled in web sessions |
| `toolargcheck` | boolean | `true` | Reject schema-declared missing parameters and unknown parameters when additionalProperties is false |
| `toolargrepair` | boolean | `true` | Repair obvious tool argument typos, wrappers, and JSON strings before dispatch |

### Tools and permissions — MCP connections

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `mcptest` | boolean | `false` | Start the MCP test mode instead of the console. |
| `mcptestmaxresultmib` | number | `6` | Maximum serialized response size in MiB for the MCP browser tester. Use 0 for unlimited. |
| `mcptestreport` | boolean | `false` | With `mcptest=true mcp=...`, print a non-interactive MCP feature report and exit non-zero on failure. |
| `sessionprewarm` | boolean | `true` | Prepare wiki and external MCP resources while composing a prompt |

### Tools and permissions — MCP proxy and programmatic calls

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `mcpproxyallow` | string | unset | Comma-separated allowlist of downstream tool names exposed through proxy-dispatch |
| `mcpproxydeny` | string | unset | Comma-separated denylist of downstream tool names hidden from proxy-dispatch |
| `mcpproxynative` | boolean | `true` | Enable native function calling for proxy-dispatch (defaults to true; set to false for action-based JSON) |

### Tools and permissions — Skills and extensions

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `skillcontextchars` | number | `8000` | Maximum characters read from each auto-loaded SKILL.md. |
| `skillmanifestchars` | number | `1536` | Approximate character budget for skill descriptions in the system prompt manifest. |
| `skillmaxautoload` | number | `1` | Maximum number of matching skills to auto-load into runtime context. |

### Memory and knowledge — Memory stores and retention

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `memoryartifactttldays` | number | `7` | Expiry in days for working-memory artifacts (default 7; negative values fall back to 7). |
| `memorybudget` | number | `1500` | Token budget for the memoryinject=relevant durable-memory block |
| `memorycandidatedays` | number | `30` | Expiry window for an unconfirmed model-authored global candidate before a second session confirms it |
| `memoryindexttldays` | number | `1` | Expiry in days for working-memory indexes (default 1; negative values fall back to 1). |
| `memorymd` | boolean | `false` | Store global memory as path-keyed markdown strings in memorych (one .md record per entry) |
| `memorypersistevery` | number | `1` | Persist the memory store every Nth mutation instead of every single append/upsert (1 = unchanged synchronous behavior) |
| `memoryreflect` | boolean | `true` | After a successful run, make one extra LLM call to extract durable memories (default true when usememory=true) |
| `memoryreflectmode` | string | `background` | Schedule eligible reflection in the background; `sync` waits for reflection before returning |
| `memoryreflectmin` | number | `2` | Minimum total tool/shell calls a run must have made to qualify for reflection |
| `memoryreflectmodel` | string | unset | Model config for the reflection pass (falls back to OAF_REFLECT_MODEL, then the low-cost model, then the main model) |
| `memoryrelevantcap` | number | `8` | Maximum durable memory entries auto-injected when memoryinject=relevant |
| `memorysearchbudget` | number | `1200` | Token budget for a single memory_search action's results |
| `memorysessionmaxdays` | number | `14` | Session namespaces under memorysessionch older than this (and not the current session) are garbage-collected on init |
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

### Memory and knowledge — Wiki retrieval and maintenance

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `dreamwikipolicy` | string | unset | Wiki writes under Dream (preserve or manage, default manage). |
| `wikilintresultlimit` | number | `0` | Default maximum lint issues returned to an agent (0 returns all; dream reorg defaults to 25). |
| `wikiretrievalconfig` | string | unset | Validated SLON/JSON passage/cache/artifact budgets; readPolicy auto (default) adopts published analysis for read-only V2 wikis, strict requires a configured match. |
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
| `ingestchunkchars` | number | unset | Maximum characters per distillation chunk during ingest. |
| `ingestconcurrency` | number | unset | Number of parallel source distillations during ingest. |
| `ingestdryrun` | boolean | `false` | Report what would be ingested without writing. |
| `ingestexclude` | string | unset | Comma-separated path fragments to exclude when ingesting. |
| `ingestforce` | boolean | `false` | Re-ingest sources the ledger reports as unchanged. |
| `ingestinclude` | string | unset | Comma-separated path fragments to include when ingesting. |
| `ingestindependent` | boolean | `false` | Allow a disjoint ingestion while preserving pending recovery journals. |
| `ingestlayout` | string | `source` | New-page layout: flat or source folders. |
| `ingestledger` | string | unset | Override the ingest ledger file path. |
| `ingestmaxfilekb` | number | unset | Skip ingest sources larger than this many KB. |
| `ingestmode` | string | `auto` | Ingestion mode: auto (default; deterministic normalization first), normalize, distill (legacy model distillation), or raw. |
| `ingestprune` | boolean | `false` | Remove verified missing sources within this ingestion scope. |
| `ingestsection` | string | unset | Wiki section ingested pages are written into. |
| `ingestsource` | string | unset | Folder, git repository or page URL to ingest into the wiki. |
| `ingestsourceid` | string | unset | Stable logical ingestion origin identity. |
| `ingesttype` | string | unset | Ingest source type: markdown, repo or url (auto-detected when unset). |

### Memory and knowledge — Dream consolidation

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `dream` | boolean | `false` | Run a dream (sleep) pass — LLM-powered memory and/or wiki consolidation — instead of the console. |
| `dreammaxsteps` | number | `40` | Total model step budget for wiki auto/reorg. |
| `dreammode` | string | unset | Dream mode selector for dream=true: memory, wiki, or both (default auto: memory when memory is configured, otherwise wiki). |
| `dreamwiki` | boolean | `false` | Force wiki dream when dream=true and memory is also configured. |
| `dreamwikiinstructions` | string | unset | Additional guidance appended to the wiki reorg objective. |
| `dreamwikilintresultlimit` | number | `25` | Maximum lint issues returned per dream-agent request (default 25). |
| `dreamwikillm` | boolean | `true` | Allow semantic wiki auto repairs, using configured decide for bounded link choices and the main model for remaining proposals. |
| `dreamwikimaxaffected` | number | `100 (preview only)` | Maximum affected pages in wiki dream plan/dry-run dirty-set previews (default 100). |
| `dreamwikimaxdepth` | number | `3` | Maximum folder depth considered during wiki reorg planning. |
| `dreamwikiminpages` | number | `ignored` | Legacy compatibility option; the current dream runner ignores it and finalizes indexes regardless of page count. |
| `dreamwikiorganize` | string | `none` | Explicit reorg organization: none or topics. |

### Delegation and servers — Web interface

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `path` | string | unset | Static asset path used by the web UI/worker modes. |
| `webadvanced` | boolean | `false` | Enable trusted Advanced web console APIs (generates a token and opens the browser when webtoken is omitted). |
| `webartifacts` | boolean | `false` | Web-only: enable isolated artifact generation. |
| `artifactworkerurl` | string | unset | Web-only: private worker URL ending in `/artifact-worker`. |
| `artifactdir` | string | private default | Web-only: private artifact storage directory; 24 hour expiry. |
| `webadvancedpath` | string | unset | Local Advanced session journal and preset directory. |

### Output and diagnostics — Display and visualizations

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `useasciiviz` | boolean | `false` | Render oafPrintChart Markdown fences as console charts and expose printChart for interim charts. |

### Output and diagnostics — Files and logging

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `debugtrace` | boolean | `true` | Capture the previous goal trace for /debug in a temporary file |
| `debugvisualch` | string | unset | Debug channel definition or native file path for the image-analysis model. |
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
| `baseline` | string | unset | Optional baseline report JSON filename. |
| `evalArgs` | map | `empty map` | Shared agent argument map; scenario args and setup.args take precedence. |
| `evaluatorOptions` | map | `empty map` | MiniAEval constructor options; default empty map. |
| `file` | string | unset | An existing evaluation YAML/JSON file or directory. |
| `key` | string | unset | Optional $set key for the full evaluation report. |
| `output` | string | unset | Optional evaluation report JSON filename. |
| `scenario` | map | unset | One inline scenario. Supply exactly one of scenario, scenarios or file. |
| `scenarios` | array | unset | An array of inline scenarios using the existing eval schema. |
| `suite` | string | `Mini-A evaluations` | OpenAF test suite name (defaults to Mini-A evaluations). |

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
| `wikimountshint` | boolean | false | Opt-in: list mounted wikis (name, label, description) in the system prompt so the model knows which topics they cover. |
| `wikimountshintmax` | number | 12 | Maximum mounts listed by wikimountshint; the rest are summarized as +N more. |
| `wikiontology` | boolean | unset | Enable local typed Wiki evidence and the `wiki_ontology` action (off by default) |
| `wikiontologyadvisor` | boolean | unset | Enable explicit ontology model proposals in WikiMan |
| `wikiontologyadvisordream` | boolean | unset | Run incremental advisor after writing Wiki Dream with advisor and ontology refresh enabled |
| `wikiontologyadvisorbudget` | number | unset | Dream advisor total token budget per run (default 32768) |
| `wikiontologyadvisorcalls` | number | unset | Dream advisor maximum model calls per run (default 4) |
| `wikiontologyadvisorseconds` | number | unset | Dream advisor model time budget in seconds (default 120) |
| `wikiontologyingest` | boolean | unset | Refresh ontology after verified ingestion |
| `wikiontologydream` | boolean | unset | Refresh ontology after offline Wiki Dream |
| `citations` | string | `auto` | Show numbered sources for each answer. Use `always` for all evidence, `strict` to require resolved markers or `off` to disable collection. [Details](USAGE.md#checking-numbered-citations) |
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
| `adaptivecontext` | boolean | true | Size omitted tool result and progress limits using remaining input tokens |
| `maxcontextdiscovery` | boolean | true | Discover model limits for display and use them for request budgeting when maxcontext is unset or zero |
| `delegationmaxrepairs` | number | 2 | Maximum targeted deliverable repairs per automatic sub-agent task |

### Worker startup

| Parameter | Type | Default / fallback | Description |
| --- | --- | --- | --- |
| `apiallow` | string | unset | Comma-separated IP allowlist |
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

See the [wiki guide](docs/WIKI.md), [delegation guide](docs/DELEGATION.md), and [absorption guide](docs/ABSORB.md) for operation-specific examples and restrictions.

| Parameter | Description | Default |
| --- | --- | --- |
| `runmaxtokens` | Aggregate model-token admission cap for `orchestration=auto`, including descendants and acceptance review. Provider usage is preferred; missing usage is estimated. In-flight responses may exceed estimates. | `0` (unlimited) |
| `runmaxtimems` | Aggregate elapsed-time admission cap in milliseconds for `orchestration=auto`. Prevents new calls and dispatch after expiry; existing transport/tool timeouts govern in-flight work. | `0` (unlimited) |

Wiki graph extraction, model budgets, saved defaults and resume controls are documented in [Graph builds](docs/GRAPH-BUILDS.md).

### Human review

Use `/set hitl auto` or `/set hitl off` between goals. For a one-shot review, run
`ojob mini-a.yaml goal="Review this draft" hitl=strict hitlcheckpoints=action,result`.
For unattended work, add `durable=true runid=review-1 shellbatch=true`. Inspect with
`ojob mini-a.yaml runstatus=review-1` and follow the [approval and resume instructions](USAGE.md#human-review).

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
