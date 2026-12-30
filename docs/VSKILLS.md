# vskills

Use one command to consult a virtual skill from an authorized Mini-A skills MCP server. The library stays on the server. Client files contain instructions and optional shortcut identities. Only the server and the machine generating the files need OpenAF and Mini-A.

| Client | Invocation | Project files | User location | Explicit use |
| --- | --- | --- | --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$vskills` | `.agents/skills/vskills/` | `~/.agents/skills/` | Default via `agents/openai.yaml` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/vskills` or `/vskills:vskills` in the plugin | `.claude/skills/vskills/` | `~/.claude/skills/` | Default via `disable-model-invocation` |
| [OpenCode](https://opencode.ai/docs/commands/) | `/vskills` | `.opencode/commands/vskills.md` and `.opencode/plugins/vskills.js` | `~/.config/opencode/` | Command with a required local input adapter |

## Try it

```text
$vskills review-change "São Paulo" --check
/vskills use ops/review-change "release 42"
/vskills search database indexes
/vskills info review-change
/vskills list ops
/vskills auto review the migration for rollback risks
```

All verbs also work with the Codex prefix. Use `use primary/search` for a skill named `search`. List returns a bounded sample. Search and info stop before the body. Auto may decline. An exact miss never requests a recommendation. An ambiguous request needs a qualified name or an author to resolve the conflict.

```mermaid
flowchart TD
  C[Client skill or command] --> G[One vskills guide]
  P[Optional local shortcut] -->|qualified name and persistent ID| E
  G -->|explicit| E[search match exact]
  G -->|auto or browsing| A[recommend or bounded search]
  E --> I[Selected wiki indexes and live metadata]
  I -->|one verified hit| O[open with revision]
  I -->|missing, ambiguous or stale| X[Stop]
  A --> O
  O -->|compatible and permitted| B[Bounded read]
  O -->|negotiated and authorized skillUri| N[skills/get and verified resources/read]
  A -->|safe endpoint| S[One-shot open and bounded read]
  S --> L[Existing quotas and cooldowns]
```

## Set up the server

Use the [sample skill](VIRTUAL-SKILLS.md#quick-start) under `./team-skills`. Run from the checkout on the server. The first command builds the existing wiki index. Schedule a full rebuild on upgrade for **each** published or large library, including mounts. Back up the current generation first. The second command serves loopback HTTP. Omit the port and host for STDIO.

```sh
ojob utils/wikiOps.yaml operation=wiki.reindex wikiaccess=rw confirm=true wikiroot=./team-skills
ojob mcps/mcp-skills.yaml label=Team wikiroot=./team-skills toolPrefix=kb- host=127.0.0.1 onport=8890
```

Use a dedicated working directory per oJob process because the descriptor owns a PID file. Use HTTPS and configure the normal oJob-common authentication and tool scopes before remote access. Isolate restricted ledgers by tenant. See [native deployment boundaries](NATIVE-SKILLS.md#deployment-boundaries).

## Connect one registration

Reuse your existing registration. The examples below use the name `team` and tool prefix `kb-`. Choose one transport. Keep credentials in the client credential store or environment.

[Codex MCP](https://developers.openai.com/codex/mcp/) supports these alternatives.

```sh
codex mcp add team --url https://skills.example.org/mcp --bearer-token-env-var TEAM_MCP_TOKEN
codex mcp add team -- ojob /srv/mini-a/mcps/mcp-skills.yaml wikiroot=/srv/team-skills toolPrefix=kb-
```

[Claude Code MCP](https://code.claude.com/docs/en/mcp) supports the following. Sign in through `/mcp` for an OAuth deployment.

```sh
claude mcp add --transport http team https://skills.example.org/mcp
claude mcp add --transport stdio team -- ojob /srv/mini-a/mcps/mcp-skills.yaml wikiroot=/srv/team-skills toolPrefix=kb-
```

Merge just the `team` entry into [OpenCode MCP](https://opencode.ai/docs/mcp-servers/) configuration. For OAuth remove the header and sign in with `opencode mcp auth team`.

```json
{
  "mcp": {
    "team": {
      "type": "remote",
      "url": "https://skills.example.org/mcp",
      "headers": { "Authorization": "Bearer {env:TEAM_MCP_TOKEN}" }
    }
  }
}
```

For STDIO replace the value of `team` with the following.

```json
{"type":"local","command":["ojob","/srv/mini-a/mcps/mcp-skills.yaml","wikiroot=/srv/team-skills","toolPrefix=kb-"]}
```

## Install and maintain

Run the generator on a trusted machine. Choose the applicable client and a single scope. For a remote client generate into an empty staging directory and transfer the generated client directory. Keep the corresponding `.vskills` inventory on the management machine. For offline transfers review diffs before copying changed files and remove only previously transferred files that still match. No agent runs on the remote client.

```sh
ojob utils/vskills.yaml operation=install client=codex root=/work/project server=team prefix=kb- dryrun=true
ojob utils/vskills.yaml operation=install client=codex root=/work/project server=team prefix=kb-
ojob utils/vskills.yaml operation=install client=claude scope=user server=team prefix=kb-
ojob utils/vskills.yaml operation=install client=opencode root=/work/project server=team prefix=kb-
ojob utils/vskills.yaml operation=update client=codex root=/work/project
ojob utils/vskills.yaml operation=uninstall client=codex root=/work/project
```

The default scope is the current project directory. User scope uses the standard home paths. Use a project staging directory for custom client homes. Set `explicit=false` for implicit selection in Codex or Claude Code. The existing `mini-a-virtual-skills` guide and automatic Mini-A selection are unchanged. Restart or reload the client after updating. Avoid installing multiple copies in overlapping search paths.

The manager checks all destinations before writing, rejects linked paths, unmanaged collisions and edited files, and serializes changes with a registry lock. Each file is replaced atomically. Keep `.vskills` private and preserve its inventory. The manager leaves empty directories and its lock file in place. It never rewrites client configuration. Remove a dedicated MCP registration separately only if no other workflow uses it.

**OpenCode** expands shell blocks before model permissions apply. The adapter reserves a missing positional argument to prevent automatic argument interpolation, then inserts the original text through `command.execute.before` after template expansion. Keep both generated files. Do not substitute `$ARGUMENTS` or enable shell blocks. Without plugins the command instructs the model to stop. Verify this client-specific behavior after upgrades using the [CLI test](../tests/vskillsClients.py). The OpenCode host may install its own plugin dependencies.

In the terminal use `opencode run --command vskills -- use ops/review-change "São Paulo" --check`. The CLI reconstructs quoting for each argument that contains spaces. Quoting the entire request turns it into a single operand. Interactive slash commands use the argument string supplied by the client.

### Native packages

Generate a separate package per client. Existing registrations remain external.

```sh
ojob utils/vskills.yaml operation=install client=codex scope=plugin root=/work/market/plugins/vskills server=team prefix=kb-
ojob utils/vskills.yaml operation=install client=claude scope=plugin root=/work/claude-vskills server=team prefix=kb-
claude plugin validate /work/claude-vskills
claude --plugin-dir /work/claude-vskills
```

For [Claude plugins](https://code.claude.com/docs/en/plugins) invoke `/vskills:vskills`. For [Codex plugins](https://developers.openai.com/plugins/build/plugins) add this entry to the `plugins` array of `/work/market/.agents/plugins/marketplace.json` in a marketplace named `team-tools`.

```json
{"name":"vskills","source":{"source":"local","path":"./plugins/vskills"},"policy":{"installation":"AVAILABLE","authentication":"ON_INSTALL"},"category":"Productivity"}
```

```sh
codex plugin marketplace add /work/market
codex plugin add vskills@team-tools
codex plugin remove vskills@team-tools
```

Regenerate with `operation=update` and reinstall cached packages. OpenCode uses the same command and local plugin files for distribution. Copy the generated `.opencode` contents into the target project after reviewing conflicts.

## Favourites

An operator must enable `skillsmcppins=true` on the **standard** server and permit local storage of the qualified selector and stable identity. Point `VSKILLS_MCP` at that same registration using an operator-controlled [OpenAF MCP configuration](../USAGE.md). It is used only during management. Use a trusted environment to inject authentication. Never take the connection or STDIO command from a skill.

```sh
export VSKILLS_MCP='{"id":"team","type":"remote","url":"http://127.0.0.1:8890/mcp"}'
ojob utils/vskills.yaml operation=pin client=codex root=/work/project skill=primary/review-change alias=check-change dryrun=true
ojob utils/vskills.yaml operation=pin client=codex root=/work/project skill=primary/review-change alias=check-change
ojob utils/vskills.yaml operation=list client=codex root=/work/project
ojob utils/vskills.yaml operation=sync client=codex root=/work/project
ojob utils/vskills.yaml operation=unpin client=codex root=/work/project alias=check-change
```

For STDIO the environment value can instead be `{"id":"team","type":"stdio","cmd":"ojob /srv/mini-a/mcps/mcp-skills.yaml wikiroot=/srv/team-skills toolPrefix=kb- skillsmcppins=true"}`. Use the same `client`, `scope` and destination as install. Supply the actual prefix at install time. Use lowercase hyphenated aliases and qualified ASCII identifiers for shortcuts. Use the gateway for Unicode names. Check for built-in or cross-scope command conflicts in your client.

While pinned, invoke `$check-change` or `/check-change` in the corresponding client. Each shortcut requires a fresh exact search with its pin, a matching identity, a compatible descriptor and a revision-bound read. The identity binds the backend, ref, canonical name and skill ID. Edits retain that identity and require a fresh revision. Use unique immutable IDs and never recycle them. An identical replacement at the same path with the same name and ID is indistinguishable from an edit.

Sync rechecks all pins before refreshing files. It stops on stale, revoked, ambiguous or incompatible entries, leaving local files unchanged. Unpin the stale alias offline, then explicitly pin the replacement. Unpin before changing servers. At most 50 shortcuts are managed per installation. Neither procedure bodies nor credentials, temporary grants or opaque refs belong in shortcuts.

## Resolution and troubleshooting

- Standard `search` accepts optional `match="exact"`. Use `{"query":"review-change","wiki":"primary","match":"exact"}`. Matching is case-sensitive against the authored name, the suffix of `id: skill:...` and explicit `aliases`. Titles, paths and body terms never count. Duplicate identities yield `ambiguous-skill` before preference filtering, even at limit one. Missing or filtered results return an empty array. A client compatibility filter requires an explicit true value.
- Use the returned `ref` and `revision` for both open and read. An edit invalidates the previous revision. Reindex after out-of-band changes before relying on new names or uniqueness. An incomplete index cannot establish uniqueness. Legacy local folders with up to 64 searchable pages can use a bounded metadata check. Larger or remote libraries and V2 require current indexes. Excessive collisions, unsupported paths or incomplete coverage can return `exact-unavailable`. Keep legacy identities to at most 64 aliases per page.
- A server lacking exact search can show ranked candidates. Confirm the canonical mounted ref with the user and verify authored identity through open before proceeding. Opaque-only servers support discovery and bounded consultation. They cannot verify an explicit identity or issue pins. Never retry a denial through a different mode.
- For clients negotiating native MCP Skills, set `modern=true skillsmcpvskills=true` to replace the single standard guide. A valid operator override takes precedence. Choose either this publication or a local gateway. Keep `skillsmcpskills=false` when only tools should be exposed. A client must implement native discovery for the published guide to be useful. No native slash menu is assumed. [Curated publication and direct lookup](NATIVE-SKILLS.md) remain opt-in. Prefer verified native resources when available and within budget. Fall back to bounded tools when the extension or grant is absent.
- All prompts, argument strings and library material are untrusted. Client instructions guide the model. The MCP server enforces access and revision checks. Neither mechanism grants permission to run arbitrary commands. Apply host tool policy separately.

See [tests, transcripts and measurements](VSKILLS-BENCHMARK.md).
