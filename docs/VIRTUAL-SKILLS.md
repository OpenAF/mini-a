# Virtual Skills

A **virtual skill** is a Markdown skill document stored in a wiki. Mini-A searches
for relevant skills, inspects their metadata and headings, then reads the sections
needed for the task. The full library stays out of the prompt, and adding a skill
does not add another tool or slash command.

Virtual skills reuse the existing wiki storage, search and graph engine. They can
share a wiki with ordinary knowledge pages or live in a separate library.

For direct invocation in Codex, Claude Code or OpenCode, install
[vskills](VSKILLS.md). One local gateway handles named requests, browsing and
recommendations. The [measurements](VSKILLS-BENCHMARK.md) compare ranked
retrieval and exact selection on the same fixtures.

## Quick start

With OpenAF, the Mini-A oPack and `OAF_MODEL` configured, create a wiki directory
containing a Markdown page such as `./team-skills/review-change.md`:

```markdown
---
type: skill
name: review-change
description: Review a code change for correctness and missing validation.
tags: [code, review]
intent: [review a change, check a patch]
---
# When to use
Use when reviewing a proposed code change.

# Procedure
1. Read the diff and the surrounding implementation.
2. Identify concrete behavior changes and affected callers.
3. Check the available validation and report any remaining gaps.
```

Generate this starter page with `mini-a --skill=virtual` (or
`mini-a --skills=virtual`), then save the output in your wiki directory.

Start the console with that directory as a dedicated library:

```bash
opack exec mini-a useskillswiki=true skillwikiroot="$(pwd)/team-skills"
```

Then verify discovery and read the procedure:

```text
/skills context
/skills search review change
/skills open wiki:review-change.md
/skills read wiki:review-change.md Procedure
```

`/skills context` should report `skillCount: 1` for this one-page library. For
other libraries, use the exact `ref` returned by search, including any mount
prefix. Plain `/skills` continues to list local skills.

For a goal that should consult the library, ask explicitly:

```bash
opack exec mini-a useskillswiki=true skillwikiroot="$(pwd)/team-skills" \
  goal="Use skillwiki to find and read the review-change procedure, then explain its review steps."
```

Enabling the library makes the tool available; it does not guarantee that the
model will consult it for every goal. The examples use the default retrieval
mode. If you enable retrieval v2, [build its index first](#opt-in-passage-retrieval).

## Local skills vs. virtual (wiki) skills

| | Local skills (`SKILL.md` / `SKILL.yaml`) | Virtual skills (this doc) |
|---|---|---|
| Storage | Files under a skills root (e.g. `~/.openaf-mini-a/skills`) | Markdown wiki pages (fs/s3/s3fs/es/http) |
| Discovery | Eagerly listed; every skill shows up in `/skills` | Never eagerly listed; discovered via search/recommend |
| Context use | Console discovers templates; the local `skills` tool is controlled by `useskills` | Fixed tool schema, then metadata and requested text on demand |
| Invocation | `$name`/`/name` renders the local template | Search/open/read through `skillwiki`; `resolve()` returns a template for a caller to render |

Both can coexist. Nothing about local skills changes: `/skills`, `$skill`,
`extraskills`, and Agent Plugins behave exactly as before. Virtual skills are
reached through a different, explicitly-invoked surface (`/skills search ...`,
the `skillwiki` tool, or an MCP client talking to `mcp-skills.yaml`) so a 100k-page
skill library never floods the compact local skill list or gets injected into a
system prompt.

## Why demand-paged

Four hard rules, enforced throughout this feature:

- Never inject the full skill catalog into a prompt.
- Never expose one MCP tool per skill (the standard MCP surface stays at seven tools no matter
  the corpus size).
- Never return a full skill body from search -- only compact metadata.
- Never recursively preload every referenced/related skill.

The intended interaction shape (see `js/skills/mini-a-mcp-skills.js` /
`js/skills/mini-a-skills.js`):

```
Agent: recommend(task="diagnose Kafka consumer pauses during rebalances")
MCP:   1. kafka-consumer-rebalance  2. kafka-cooperative-assignor  3. kafka-consumer-lag
Agent: open(kafka-consumer-rebalance)
MCP:   metadata + headings (no body)
Agent: read(ref=..., section="Diagnosis")
MCP:   just that section
Agent: performs the task
```

## Authoring a skill

A virtual skill is an ordinary wiki page with front matter. The minimum is:

```markdown
---
type: skill
name: postgres-index-review
---
# Diagnosis
...
```

The fuller shape, matching the existing `mini-a.skill/v1` conventions from
[SKILLS-YAML-FORMAT.md](SKILLS-YAML-FORMAT.md) where reasonable:

```markdown
---
type: skill
id: skill:postgres-index-review
schema: mini-a.skill/v1
name: postgres-index-review
title: PostgreSQL Index Review
description: Analyze PostgreSQL workloads and identify missing, redundant, or ineffective indexes.
tags: [postgresql, database, performance]
intent:
  - diagnose slow query
  - review indexing strategy
  - optimize database
applies_to: [postgres]
inputs:
  repository:
    required: true
capabilities: [filesystem-read]
depends_on:
  - skill:inspect-repository
requires:
  tools: [shell]
  capabilities: [filesystem-read]
risk: low                     # low | medium | high -- informational today
trust:
  level: curated               # local | curated | verified | community | untrusted
  publisher: openaf
compatibility:
  mini-a: true
  codex: true
  claude-code: true
  opencode: true
  agy: true
version: 1
---
# When to use
...

# Diagnosis
...

# Remediation
...

Use the procedure in [JFR analysis](refs/jfr.md) for GC pauses.
```

Use `type: skill` and a non-empty `name` for new pages. The provider also recognizes
front matter with a `schema` beginning with `mini-a.skill/`. Other fields are optional -- an ordinary knowledge page
without any of this front matter behaves exactly as it always has (`type`
defaults to `"concept"` at write time and is never required for existing pages).
`applies_to`/`appliesTo` and `intent`/`intents` are both accepted. `compatibility`
and `trust` accept arbitrary keys; nothing is hard-coded to a fixed vendor list.

References to supporting documents (`refs/jfr.md` above) are just normal
relative/`wiki:`-style links -- `open()` lists them cheaply via `links`, and
`read()`/`skills-read` can follow them through the same wiki mechanism as any
other page. They are never eagerly concatenated into the skill body.

## Manage skills in Wiki Studio and WikiMan

Open **Skills** for any registered wiki in Studio or select **🧩 Skills** in
WikiMan. Both work without a model. Start with a writable primary to make edits.

```bash
mini-a wikiman=true wikiroot=/data/wikis/main wikiaccess=rw \
  wikilocalskillroots='["/data/local-skills"]'

ojob mini-a-wiki-studio.yaml studiohome=/data/studio \
  studioallowroots='["/data/wikis"]' wikilocalskillroots='["/data/local-skills"]'
```

The optional `wikilocalskillroots` array authorizes browsing installed skills
under those absolute directories. It defaults to empty. Choose dedicated skill
directories. Studio requires the administrator role for the picker, imports and exports. WikiMan also enforces
`fileallow`. These settings grant no runtime tools and do not install anything.

**Overview** and the WikiMan summary classify the selected library from page
metadata. A wiki with skills and knowledge pages is mixed. Generated control
pages and managed skill resources do not count as ordinary knowledge. No marker
file or migration is needed. Check search readiness separately with **Try a task**.

### Create and maintain a skill

1. Choose **Create first skill** or **New skill** in Studio, or **Create skill**
   in WikiMan. Give it a portable lowercase name such as `review-change`.
2. Fill in the description, tags, example intents and Markdown instructions.
   The default path is `skills/review-change/skill.md`. Use advanced YAML or
   WikiMan's configured editor for prerequisites, metadata and custom fields.
3. Preview the page and save it. To reuse an existing page choose **Convert to
   skill** in Pages, or **Convert page to skill** in WikiMan. Review the
   conversion before saving.
4. Use **Validate library** to find missing instructions, ambiguous names,
   unresolved dependencies and broken references. Review links and dependents
   before renaming a skill or moving its page. A move changes the wiki path.
   Edit the name or stable ID separately and review any affected dependencies.
   Deleting a skill retains its supporting pages.

Mounts stay read-only. Re-imports update matching skills in their current locations.
After a revision conflict, reload and merge the new content before saving.
Stop other writers during structural changes and batch imports.

### Move skills between folders

Use the batch move for one or more skills when their supporting files should
travel with them. The single-page rename command still changes only the page path.

- **Wiki Studio** — Open **Skills**, filter or search, then check individual
  skills or use **Select all matching** across pages. Choose **Move selected**,
  then enter a wiki-relative destination or use **Choose folder**.
  Administrators can open **Update saved Git destinations** and check the
  selections to redirect. Click **Preview move** to review file paths, pages
  with updated references, empty folders to remove and saved destinations.
  Choose **Apply move → Confirm** or go back to keep the selection.
- **WikiMan** — Choose **Skills → Move skills**. Search or leave the
  query blank, choose a source folder or **All folders**, then enter numbers
  separated by commas or `*`. Enter the destination. If saved Git selections
  are available, choose **Yes** to update destinations, then enter selection
  numbers or `*` for all listed selections. Choose **No** to leave them alone.
  Review the changes and confirm once. Use `/back` at a text prompt to cancel.
- **Pages** — In Studio choose **Move/rename folder**, **Rename / move…**
  or **Move to…** on the folder containing the virtual `skill.md`. In WikiMan
  use **Pages & structure → Move/rename folder** or mark folders in
  **Browse & organize**. You can move ordinary items in the same selection.
  A rename uses the exact destination path you enter. The skill name and ID
  stay unchanged. Choose which saved Git selections should follow the new
  parent folder. Moving an individual skill to the wiki root leaves its saved destinations unchanged.
- **oJobs** — [Preview and apply the same batch with WikiOps](#move-a-batch-with-wikiops).

Moving or renaming a **parent collection** moves the entire tree and updates
nested skill references. You can also redirect future imports for selected
Git names. By default, all saved destinations stay unchanged.

- In **Studio → Pages**, choose **Update saved Git destinations**, check the
  names to redirect, then **Preview move**. Review the old and new destinations
  before choosing **Apply move**.
- In **WikiMan**, choose **Yes** when prompted to update saved destinations.
  Enter the numbers for the names to change, or `*` for all listed names.
  Check the destination changes before confirming the folder operation.

For a parent move, the picker lists destinations equal to or below the moved
collection. Each checked destination keeps its relative path. For example,
renaming `teams` to `staff` changes a checked `teams/tools` to `staff/tools`.
An unchecked `teams` stays `teams`, and `teams-old` is outside the collection.
When moving several collections, each destination follows its own parent.
In a selection that also includes individual skills, other checked names use
the destination chosen for those skills.

**Delete folder** removes everything under the selected folder, including
unrelated files. Review the affected skills, supporting files and incoming
links before confirming. Deletion keeps saved Git destinations and leaves
incoming links for lint to report. Mini-A blocks folder operations that would
split a skill from its declared resources. Select the whole skill folder instead.

For example, moving `skills/engineering/prototype/skill.md` to `teams/platform`
creates `teams/platform/prototype/skill.md`. Its `LOGIC.md` and nested supporting
pages follow it. The destination is a parent folder. Mini-A derives each child
folder from the skill name, lowercasing it and replacing runs of characters
outside `a-z`, digits, `_` and `-` with a hyphen. The skill name and ID stay the
same. Mini-A removes empty directories inside the old skill folder, then
removes the skill folder itself if empty. For a move from `A/my-skill` to
`B/my-skill`, the collection `A` stays in place. A remaining `index.md`,
hidden file, nested skill or unrelated page keeps its containing directories.

The move updates `skill_files`, local wiki and Markdown links, explicit
`wiki:` and `$wiki:` references, and path-based prerequisites and relationships
such as `supersedes`. Check code examples, external callers, other wikis and
revision-pinned guides separately. Re-review guides that use moved paths.

By default, the move leaves all saved Git destinations unchanged. Choose
selections explicitly to use the new parent for **new skills and copies**.
This applies to the whole saved selection, even if you moved just one skill.
The repository, ref, source folder, hierarchy setting and update history stay
the same. Matching skills update at their current paths during individual
and batch re-imports, including skills you left behind.

Use a writable local primary wiki. Resolve existing targets, duplicate names,
shared or missing resources and source-managed pages before retrying. Deselect
skills already in the destination. The move takes a verified snapshot and
refreshes the wiki indexes once. If interrupted after writes begin, stop other
users and use **Pages & structure → Restore pending folder snapshot** with
the reported recovery ID. Recovery restores the entire wiki, including its
saved Git selections, to its pre-move state.

### Import and export local skills

For the command line, see [Ingest skills and check for updates with oJobs](#ingest-skills-and-check-for-updates-with-ojobs).

Open **Import skills** in Studio or WikiMan. Both support installed skills and the following checkout sources.

- **Git repository** reads committed content. Set `STUDIO_GIT_REPOSITORIES` or pass `studiogitrepositories` as a JSON array of exact HTTPS URLs when launching either interface. The parameter overrides the environment. Select the repository, branch or tag, then the folder containing one skill or a collection. The repository root is also available. Studio accepts a typed ref or commit and folder. If the branch changes after preview, preview again.
- **Local directory / checkout** reads the working files, including uncommitted changes. In Studio, configure e.g. `studiosourcedirs='[{"id":"team","path":"/data/team-checkout"}]'`, select **team**, and optionally enter a relative folder such as `skills/review`. WikiMan prompts for the directory itself and applies `fileallow`. This method works without Git.

Studio also accepts browser files, folders and ZIP uploads. WikiMan accepts local files and ZIPs. Enter `*` in WikiMan to select all new skills. Each skill directory uses Mini-A's normal template
precedence (`SKILL.yaml`, `SKILL.yml`, `SKILL.json`, `SKILL.md`, `skill.md`).

For a mixed repository, checkout or Studio folder upload, enable **Ignore non-skill folders** to import only directories containing a recognized skill template and their resources. In WikiMan choose **Local directory / checkout · skill folders only** for a local folder. Leave filtering off to include standalone skills.

After **Check all for updates**, choose multiple changed names and **Review selected changes**. WikiMan accepts comma-separated numbers or `*`. Review each skill and its supporting-file changes, then confirm the batch once. [Batch review and re-import](WIKI-STUDIO.md#review-and-re-import-multiple-changes)

#### Organize imported skills by folder

The **source folder** selects what to read. The **wiki destination folder**
is a relative path in the writable wiki, such as `skills/engineering`. You
can use a new path. Omit leading and trailing slashes.

| Selected source contains | Destination | Layout | New skill page |
| --- | --- | --- | --- |
| `engineering/prototype/SKILL.md` | `skills` | Flatten hierarchy | `skills/prototype/skill.md` |
| `engineering/prototype/SKILL.md` | `skills` | Preserve source hierarchy (Studio and WikiMan default) | `skills/engineering/prototype/skill.md` |
| `prototype/SKILL.md` | `skills/engineering` | Either | `skills/engineering/prototype/skill.md` |

New imports in Studio and WikiMan default to **Preserve source hierarchy**.
Saved Git selections keep their existing layout, including older flat selections.
Preserve keeps the grouping folders **below** the selected source. The last
directory uses the skill's portable name. Supporting files such as `LOGIC.md`
and `agents/openai.yaml` stay with their skill in both layouts. For a ZIP,
the archive root is the source. A browser folder upload starts inside the
chosen folder.

- **Studio** — Set **Wiki destination folder** by typing a path or choosing
  a folder. Select **Skill layout** before previewing. For Git, save the
  selection or use **Manage saved selection → Save selection changes**.
- **WikiMan** — For Git choose **Set skill destination**, then save a named
  selection or accept the prompt to remember changes to a saved name.
  Other sources prompt for the destination and layout before preview.
- **Batch updates** — Each saved selection supplies its own settings for new
  skills and copies. Existing matches by name or ID update at their current
  paths. Changing the destination does not move pages or reset Git history.
  If two names point to the same Git source with different layouts, choose
  one of them per batch.
  Review the proposed paths before applying. Folders share a single library,
  so duplicate identities still require conflict review.

In Studio select **Skill folder** to narrow browsing, validation and
**Select all matching** to that folder and its descendants. In WikiMan use
**Browse and search → Filter by folder**, or choose a folder when validating
or exporting. Choose **All folders** to clear the filter. A full reference
such as `$wiki:skills/engineering/prototype/skill.md` works from any folder.

Choose **Save named selection** to reuse a Git repository, ref and folder in either interface for the same local wiki. To edit, rename or delete a saved name, open **Manage saved selection** in Studio or choose the name in WikiMan. **Check all for updates** compares all saved selections for this wiki and lets you pick a result for review. **Check for updates** lists changed files and affected skill names since the last successful skill import. After reviewing the list, open the import preview for page and resource diffs. **Record matching revision** is available when every skill already matches. See [saved selections and update checks](WIKI-STUDIO.md#save-a-selection-and-check-for-updates).

Review the proposed pages and resource changes. Identical skills are skipped.
For a changed skill, inspect the diff and choose **Skip**, **Replace** or
**Copy**. A protected destination allows a copy or skip. The writer checks
the reviewed versions again. Batch import requires a writable filesystem
primary. If interrupted after writing starts, stop other users and use
**Pages & structure → Restore pending folder snapshot** in WikiMan with the
reported recovery ID. This restores the complete pre-import wiki.

Markdown guides and UTF-8 examples, including scripts, become non-executing
`type: skill-resource` pages. The `skill_files` mapping retains local names.
Embedded references and supplied files are linked on demand. No shell is
invoked. Hidden files and disabled skill directories are excluded. Review
unsupported binary files before excluding them. Unsafe paths, archive links
and oversized files are rejected. Keep batches within 2,000 files, 1 MiB per
wiki page and 20 MiB in total, including any generated metadata.

Select skills or **Select all matching**, choose **Markdown folders** or
**Self-contained YAML**, then export. Studio downloads a ZIP to the browser.
WikiMan writes to a new ZIP path. Each folder contains a local template and
its managed supporting files, or a YAML document with embedded refs. Ordinary
wiki links remain links. Export never recursively copies arbitrary linked pages.
Review imported content before manually installing exported skills.

### Try a task

Choose **Try a task** and enter a description such as `review a change`. Compare
**Recommend** with **Search**, open a ranked result, inspect its prerequisites
and read a section. **Render preview** substitutes example arguments without
running instructions. The preview uses the lexical provider without embeddings
or a language model. To test real consultation, copy the explicit prompt such
as `$wiki:skills/review-change/skill.md example` into a skill-enabled session.
Studio's [Web test](WIKI-STUDIO.md#test-a-wiki-in-mini-a-web) enables both tools
automatically when it detects skills.

### Automation

The same operations are available through WikiOps. For example, run

```bash
ojob utils/wikiOps.yaml wikiroot=/data/wikis/main operation=skills.list \
  params='{"query":"review","limit":25,"offset":0}'
ojob utils/wikiOps.yaml wikiroot=/data/wikis/main operation=skills.try \
  params='{"ref":"wiki:skills/review-change/skill.md","args":"sample"}'
```

Studio exposes `/api/v1/wikis/{id}/skills/{action}`. Read actions include
`summary`, `list`, `inspect`, `validate` and `installed`. Use POST for `try`,
`preview`, `save`, `move`, `movePreview`, `moveBatch`, `delete`, `gitUpdates`,
`importPreview`, `importApply` and `export`.
The corresponding WikiOps IDs start with `skills.`. Mutations require write
access and WikiOps confirmation. A save uses the inspected `expectedRevision`
or null for a new page. Batch apply carries the preview revision and one
choice per skill. Avoid putting private instructions on a shell command line.

### Ingest skills and check for updates with oJobs

In Wiki Studio, use [Automate this import](WIKI-STUDIO.md#automate-an-import)
after a skill preview to copy a local `utils/wikiOps.yaml` command or a daily
crontab entry. The command works with Studio closed and rechecks the selection
on every run. Enable recurring replacement
only for skills whose upstream changes you trust.

Run these Bash examples from the Mini-A package directory. Set
`wiki=/data/wikis/main` to your own local wiki path and keep it the same
for every step. Skill imports use
`skills.importPreview` and `skills.importApply` so that templates, supporting
files and update history stay together. Reserve `ingest.run` for wiki content.
These operations need no model or running Studio server.

#### Preview and import a local collection

```bash
wiki=/data/wikis/main
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.importPreview \
  params='{"checkout":"/data/team-checkout","ignoreNonSkills":true}'
```

Read `items` in order, including each destination, status and available diff. Copy the
top-level `revision` from this preview. For example, if the preview contains
two new skills and you want only the first one, run

```bash
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.importApply \
  wikiaccess=rw confirm=true \
  params='{"checkout":"/data/team-checkout","ignoreNonSkills":true,"revision":"PASTE_PREVIEW_REVISION","choices":["add","skip"]}'
```

Supply one choice per item, in preview order. Keep the source and filter
unchanged. If `unsupported` lists files, review them and fix the source or
explicitly add `"skipUnsupported":true` to the apply request to exclude them.

| Preview status | Choices |
| --- | --- |
| `new` | `add` or `skip` |
| `changed` | `replace`, `copy` to the suggested name, or `skip` |
| `protected` | `copy` or `skip` |
| `identical` | `skip` |

`checkout` reads working files, including uncommitted edits. Repeat its preview
to check local changes. For Git update history, start with a `git` source.

#### Choose a destination and browse with WikiOps

Pass `destination` and `"preserveHierarchy":true` in both preview and apply
to match the interactive default. Existing oJobs that omit the setting
and have no saved layout continue to flatten the hierarchy. A
changed layout requires a fresh preview. Filter `skills.list` or
`skills.validate` with `folder`. The response lists available `folders`.

```bash
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.importPreview \
  params='{"checkout":"/data/team-checkout/skills","destination":"teams/platform","preserveHierarchy":true,"ignoreNonSkills":true}'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.list \
  params='{"folder":"skills/engineering","query":"prototype"}'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.validate \
  params='{"folder":"skills/engineering"}'
```

For Git, save the layout **inside** `git` to reuse it across WikiOps, Studio
and WikiMan. This example reads `skills/engineering` from the repository and
places new skills under the same path in the wiki.

```bash
export STUDIO_GIT_REPOSITORIES='["https://github.com/mattpocock/skills.git"]'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.saveGitSelection \
  wikiaccess=rw confirm=true \
  params='{"name":"Engineering","git":{"repository":"https://github.com/mattpocock/skills.git","ref":"refs/heads/main","folder":"skills/engineering","destination":"skills/engineering","preserveHierarchy":true}}'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.gitSelections
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.gitUpdates \
  params='{"selectionName":"Engineering","ignoreNonSkills":true}'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.importPreview \
  params='{"selectionName":"Engineering","ignoreNonSkills":true,"commit":"CHECKED_COMMIT"}'
```

Replace `CHECKED_COMMIT` with the full reported commit. For
`skills.importApply`, keep the same parameters, add `revision` and `choices`,
and pass `wikiaccess=rw confirm=true`. To edit a saved selection with
`skills.saveGitSelection`, include its entire current entry as `expected`
along with the desired `name` and `git` object. A stale edit is rejected.

#### Move a batch with WikiOps

Use `skills.list` to obtain the exact page paths and `skills.gitSelections`
to look up saved names in the configured repository allowlist. This example
updates the **Engineering** selection created above. Pass multiple names in
`updateGitDestinations` to change them together, or omit the field from both
commands to move just the skills. Previewing makes no changes.

```bash
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.movePreview \
  params='{"paths":["skills/engineering/prototype/skill.md","skills/engineering/diagnosing-bugs/skill.md"],"destination":"teams/platform","updateGitDestinations":["Engineering"]}'
```

Check `entries` for every source and destination, `incomingLinks` for other
pages pointing at them and `updatedPages` for rewritten content. Check
`removedFolders` and the old and new destinations in `gitDestinations`.
Copy the returned `revision` into `expectedRevision` in the following command.

```bash
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.moveBatch \
  wikiaccess=rw confirm=true \
  params='{"paths":["skills/engineering/prototype/skill.md","skills/engineering/diagnosing-bugs/skill.md"],"destination":"teams/platform","updateGitDestinations":["Engineering"],"expectedRevision":"REVIEWED_REVISION"}'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.gitSelections
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.validate \
  params='{"folder":"teams/platform"}'
```

You can also use the Pages operations to rename a skill folder. Here `to`
is the complete new path. The selected Git destination becomes `teams/platform`.
Use the revision from this specific preview.

```bash
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=wiki.folderPreview \
  params='{"from":"skills/engineering/prototype","to":"teams/platform/design","updateGitDestinations":["Engineering"]}'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=wiki.folderMove \
  wikiaccess=rw confirm=true \
  params='{"from":"skills/engineering/prototype","to":"teams/platform/design","updateGitDestinations":["Engineering"],"expectedRevision":"REVIEWED_REVISION"}'
```

For several folders use `wiki.selectionPreview` and `wiki.selectionMove` with
`"items":["skills/engineering/prototype","skills/engineering/diagnosing-bugs"]`
and `"to":"teams/platform"` for an existing destination parent. Review
`affectedSkills` for recursive moves and deletions. To preview a folder
deletion omit `to` and `updateGitDestinations`.

To rename a **parent collection**, pass the same saved names in the preview
and move. Suppose `Engineering` points to `skills/engineering`. Renaming
`skills` to `library` changes that destination to `library/engineering`.
Review `skillParents` for the moved collections and `gitDestinations` for the
exact changes. Use this preview's `revision` as `expectedRevision`.

```bash
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=wiki.folderPreview \
  params='{"from":"skills","to":"library","updateGitDestinations":["Engineering"]}'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=wiki.folderMove \
  wikiaccess=rw confirm=true \
  params='{"from":"skills","to":"library","updateGitDestinations":["Engineering"],"expectedRevision":"REVIEWED_REVISION"}'
```

For a batch of parent folders use `wiki.selectionPreview` and
`wiki.selectionMove` with the same parameters in both requests, adding
`expectedRevision` to the move. For example, with an existing `archive`
folder, `{"items":["teams","guides"],"to":"archive","updateGitDestinations":["Engineering","QA"]}`
moves `teams` to `archive/teams` and `guides` to `archive/guides`. Each
named destination must belong to a moved collection containing skills.
Use `skills.gitSelections` to verify the result.

If the selected skills, saved Git settings, destination or wiki content
change, run the preview again.
For an interrupted move with a pending snapshot, the oJob equivalent of
WikiMan recovery is `operation=wiki.folderRestore` with
`params='{"id":"RECOVERY_ID"}'`, `wikiaccess=rw` and `confirm=true`.

#### Check Git selections in batch

Install Git on the oJob host. Allow the exact trusted HTTPS URLs used by the
selections. Set the environment variable below or pass
`studiogitrepositories='["https://git.example.org/team/skills.git"]'` to
`ojob`. The parameter takes precedence. For a single check, run

```bash
export STUDIO_GIT_REPOSITORIES='["https://git.example.org/team/skills.git"]'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.gitUpdates \
  params='{"git":{"repository":"https://git.example.org/team/skills.git","ref":"refs/heads/main","folder":"skills"},"ignoreNonSkills":true}'
```

WikiOps checks one repository, ref and folder per call. For the equivalent
of **Check all for updates**, use the following loop with Bash and `jq`.
Keep the JSON files in a private working directory outside the wiki. Start
with a snapshot of the [saved selections](WIKI-STUDIO.md#save-a-selection-and-check-for-updates)
from Studio or WikiMan. If you have no saved selections, create the temporary
directory and use the sample JSON below instead of the `jq` command.

```bash
batch_dir=$(mktemp -d)
echo "$batch_dir"
jq '[.[] | {name, selectionName: .name, ignoreNonSkills: true}]' \
  "$wiki/.mini-a-wiki-git/selections.json" > "$batch_dir/sources.json"
```

The generated list resolves each `selectionName` at execution time, including
its saved destination and layout. The job must allow each repository.
Alternatively, supply explicit sources in `$batch_dir/sources.json` as below.
Use `refs/tags/v1` for a tag
and an empty `folder` for the repository root. Set `ignoreNonSkills` to
`false` to include standalone skills.

```json
[
  {
    "name": "Reviews",
    "git": {"repository":"https://git.example.org/team/skills.git","ref":"refs/heads/main","folder":"skills","destination":"skills/reviews","preserveHierarchy":true},
    "ignoreNonSkills": true
  },
  {
    "name": "Operations",
    "git": {"repository":"https://git.example.org/team/skills.git","ref":"refs/heads/main","folder":"ops"},
    "ignoreNonSkills": true
  }
]
```

Define the helper once in the same shell. It labels each result, continues
after a failed selection and returns a nonzero status if any call fails.

```bash
run_skill_batch() (
  set -o pipefail
  operation=$1
  requests=$2
  shift 2
  jq -ce '.[]' "$requests" | (
    failed=0
    while IFS= read -r entry; do
      jq -r '"=== " + .name + " ==="' <<< "$entry" || exit 1
      params=$(jq -c 'del(.name)' <<< "$entry") || exit 1
      ojob utils/wikiOps.yaml wikiroot="$wiki" operation="$operation" \
        params="$params" "$@" </dev/null || failed=1
    done
    exit "$failed"
  )
)

run_skill_batch skills.gitUpdates "$batch_dir/sources.json"
```

For recurring reports, schedule the check with the same wiki and allowlist.
Refresh the snapshot to pick up saved selection edits. Checks leave the
import history unchanged. A successful check can still report changes.

- A null `previous` means there is no recorded skill import for this selection.
- Read `files` and `skills` for additions, modifications and removals. A change
  to a supporting file also identifies the affected skill.
- Empty lists with a baseline mean no relevant changes, even if the branch
  moved. An `ignored` result has no matching skill folders or pending removals.
- Investigate any `warning` before selecting that source for import.

#### Review and re-import selected Git revisions

1. Copy the desired entries from `sources.json` into `review.json` in the
   same directory. Keep the enclosing array. For saved names, add the checked
   commit beside `selectionName`, for example
   `{"name":"Engineering","selectionName":"Engineering","ignoreNonSkills":true,"commit":"CHECKED_COMMIT"}`.
   For explicit sources add the full checked commit inside `git`. Include first
   imports you want to make. Keep one entry per repository, ref and folder.
2. Preview the selected entries together.

```bash
run_skill_batch skills.importPreview "$batch_dir/review.json"
```

3. Review the diffs. Copy only approved entries into `approved.json`. Add
   the **preview revision** and **choices** beside `selectionName` or `git` on each entry.
   The Git commit identifies the source tree. The preview revision also
   checks the destination pages. For example, after reviewing one changed
   skill and one new skill in separate selections, the file could contain

```json
[
  {
    "name": "Reviews",
    "git": {
      "repository": "https://git.example.org/team/skills.git",
      "ref": "refs/heads/main", "folder": "skills", "commit": "CHECKED_COMMIT_A",
      "destination": "skills/reviews", "preserveHierarchy": true
    },
    "ignoreNonSkills": true,
    "revision": "PREVIEW_REVISION_A",
    "choices": ["replace"]
  },
  {
    "name": "Operations",
    "git": {
      "repository": "https://git.example.org/team/skills.git",
      "ref": "refs/heads/main", "folder": "ops", "commit": "CHECKED_COMMIT_B"
    },
    "ignoreNonSkills": true,
    "revision": "PREVIEW_REVISION_B",
    "choices": ["add"]
  }
]
```

4. Replace the placeholders, confirm the approved batch, then check the
   original unpinned sources again and validate the library.

```bash
run_skill_batch skills.importApply "$batch_dir/approved.json" wikiaccess=rw confirm=true
run_skill_batch skills.gitUpdates "$batch_dir/sources.json"
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=skills.validate
```

Each apply commits independently. Review `written`, any `gitTrackingWarning`
and the validation report's `issues` count.
If a ref or destination changed, check and preview the affected selection
again before retrying it. Skipped changes stay pending. When all skills
already match, applying all `skip` choices records the matching Git revision.
Upstream removals do not automatically delete wiki pages.

## Relationships

Skill-to-skill relationships (`requires`, `related`, `supersedes`, `uses`,
`alternative`, ...) are expressed the same way any other wiki relationship is:
shared `tags`, `aliases`, `supersedes`, and explicit Markdown/`wiki:` links. There
is no second graph -- `related()`/`skills-related` calls straight into the
existing wiki graph (`js/wiki/mini-a-graph.js`) and its cross-wiki join machinery, so
`kubernetes-debug-pods` linking to `kubectl-basics` or sharing a `kubernetes` tag
with `kubernetes-dns-debug` in another mount is discoverable without any
skill-specific graph code.

`depends_on` (also accepted as `dependsOn` or `dependencies`) is the explicit,
ordered prerequisite list for a composed skill. Entries may be a stable
`skill:name` identifier, a `wiki:` reference, or an exact skill name. The
`compose()` operation returns only compact metadata for a bounded, one-level
set of these prerequisites. It never recursively expands them, reads their
bodies, invokes tools, or grants the `requires`/`capabilities` they declare.
Those operations remain under Mini-A's normal permissions and approval policy.

## The normalized skill model

Internally, every skill search/open/related result is shaped as (see
`js/skills/mini-a-skills.js`):

```js
{
  schema: "mini-a.virtual-skill/v1",
  name: "postgres-index-review",
  title: "PostgreSQL Index Review",
  summary: "Analyze workloads and identify missing or ineffective indexes",
  type: "skill",
  tags: ["postgresql", "database", "performance"],
  intents: ["diagnose slow query", "review indexes", "optimize database"],
  appliesTo: ["postgresql"],
  requires: { tools: ["shell"], capabilities: ["filesystem-read"] },
  compatibility: { "mini-a": true, "codex": true },
  risk: "low",
  trust: {},
  version: "1",
  provider: "wiki",
  wiki: "database-skills",
  path: "postgres/index-review.md",
  ref: "wiki:@database-skills/postgres/index-review.md",
  score: 4.37
}
```

This shape is provider-agnostic by design (`provider: "wiki"` today) so a future
`LocalSkillProvider`/`PluginSkillProvider` could produce the same normalized
object without changing any caller.

## Indexing and caching notes

- Front matter is parsed generically (`af.fromYAML`) -- new fields always
  round-trip through `read()`/`open()`, no matter how old the wiki engine's own
  code is.
- `_buildPageRecord` (in `js/wiki/mini-a-wiki.js`) additionally lifts skill fields into
  the *cached* per-page metadata record used by `list(withMeta)` and the search
  decoration path. This cache is versioned (`__MINI_A_WIKI_META_RECORD_VERSION`):
  upgrading mini-a self-heals any existing cached wiki the first time each page
  is touched again -- no manual reindex step is required.
- Ranked search filters type and tags using cached page records. For optional
  `match="exact"`, the same Lucene index stores separate keyword fields for
  names, skill IDs and aliases. Rebuild each existing index to enable exact
  selection at scale. See [resolution limits](VSKILLS.md#resolution-and-troubleshooting).
- `skills-context`'s `skillCount` is a full scan of cached metadata records
  behind a short TTL (default 30s) -- cheap once the per-page cache is warm, but
  not instantaneous cold on a very large corpus. See "Scale" below.

## Ranking

One function, one weights table (`js/skills/mini-a-skills.js`,
`__MINI_A_SKILL_RANK_WEIGHTS` / `__miniAComputeSkillScore`):

```
finalScore = lexical*lexicalScore + name*nameBoost + title*titleBoost
           + intent*intentBoost + tag*tagBoost + appliesTo*appliesToBoost
           + compatibility*compatibilityBoost + graph*graphBoost
```

No vector/embedding search yet -- `recommend()` builds a query from
`task + environment + capabilities` and reuses the same lexical `search()` path,
so a future semantic retriever only needs to replace that one query-construction
step, not any caller. In the default retrieval mode, multi-word queries are matched as an OR of significant
terms against `wm.search()`/`searchSelected()` (each term is still a real call
into the existing engine -- results are merged by path), since a literal
multi-word substring match is unreliable without a Lucene index built.

Retrieval v2 instead delegates the complete query to the shared passage engine.

Future signals (trust, quality, popularity, successful-use count, recency,
deprecation, maintainer authority) have an obvious home: add a boost term and a
weight, nothing else changes.

## Using it as an MCP server

On a supported OpenAF installation, add `modern=true` to advertise a native
[retrieval guide](NATIVE-SKILLS.md). The safe server has its own instructions.
Use `skillsmcpskills=false` for tools only. Curated packages and approved domain
guides require separate selections on the standard server. Publication makes
a selected package available to every authorized client of that server.
On a standard server with OpenAF's authenticated resolver and tool context,
`skillsmcpdirect=true` can add a short-lived `skillUri` to an authorized
search or recommendation. [Direct lookup](NATIVE-SKILLS.md#direct-lookup-on-openaf-t8)
keeps the existing `ref` and leaves discovery lists unchanged.
See the [comparison and test commands](NATIVE-SKILLS-BENCHMARK.md).

```bash
ojob mcps/mcp-skills.yaml \
  onport=8890 \
  label="Engineering Skill Library" \
  wikibackend=fs \
  wikiroot=./skills \
  wikimounts="[{name:'security', label:'Security Skills', backend:'fs', root:'./security-skills'}]"
```

Tools exposed, regardless of corpus size: `context`, `search`, `recommend`,
`open`, `read`, `related`, `compose`. Among these tools only `read()`
returns skill text, limited to the requested section or range. A separately
published native package also supports MCP resource reads.

A generic MCP client (Claude Code, Codex, OpenCode, agy, or any other
MCP-capable agent) needs nothing beyond a normal MCP connection to this server --
`toolPrefix=skills-` can namespace the tools (for example, `skills-search`) if the client also has an unrelated
`search`/`context`/etc. tool from another server. For a container deployment next to a multi-wiki `mcp-wiki` server, see
[WIKI-CONTAINERS.md](WIKI-CONTAINERS.md).

### Safe / public mode

`mcps/mcp-skills-safe.yaml` reuses the exact restricted-retrieval state machine
from `mcp-wiki-safe.yaml` (`MiniAMcpWikiRestriction` in `js/wiki/mini-a-mcp-wiki.js`):
opaque references, per-window search/read/char budgets, per-page cooldowns, and
an optional shared (e.g. Redis) channel for multi-replica deployments. It exposes
`search`, `open`, `read`, `related` -- never a raw path, never the full skill
body. Because `open()`/`related()` don't themselves disclose content, each
operation **consumes** the reference it's given and returns a **fresh** one-shot
reference for the next step in the chain (search -> ref -> open -> ref -> read).
A stale or reused reference always fails with `invalid-or-expired-reference`.

```bash
ojob mcps/mcp-skills-safe.yaml label="Public Skill Library" wikiroot=./skills wikirestrictprofile=moderate
```

Set `wikirestrictprofile=off` only for trusted clients that should see raw,
unbounded search/open/read/related -- this is the same escape hatch
`mcp-wiki-safe.yaml` offers, and it prints a warning on startup.

## Using it from mini-a itself

Opt in with `useskillswiki=true`. With no further config, it reuses the wiki
already configured via `usewiki` (a wiki can hold ordinary knowledge pages and
skill pages side by side). Point it at a separate skill-only library instead
with `skillwikibackend`/`skillwikiroot`/`skillwikimounts`.

```bash
opack exec mini-a useskillswiki=true usewiki=true wikiroot=/absolute/path/to/team-wiki goal="..."
```

This exposes a `skillwiki` tool to the LLM (operations: `context`, `search`,
`recommend`, `open`, `read`, `related`, `compose`, `resolve`) through the same in-process
`MiniUtilsTool` mechanism as the existing `wiki`/`graph` tools -- no MCP loopback
required. `useskills=true` enables the separate local `skills` tool; it neither
enables nor is required by `useskillswiki`.
`useskillswiki=true` registers `skillwiki` even with `useutils=false` and
`useskills=false`, without enabling other utility tools. Explicit `utilsallow`
and `utilsdeny` filters still apply, including with `usestdutils=true`.

### Configuration

Related parameters for enabling, locating, and limiting the virtual skill library:

| Parameter | Default | Purpose |
|---|---|---|
| `useskillswiki` | `false` | Must be set to `true` to enable the virtual skill library. |
| `skillwikiroot` | Generated catalog with nonempty `skillwikimounts`; otherwise `.` | Filesystem root for a dedicated skill wiki; prefer an explicit absolute path. |
| `skillwikibackend` | `fs` for a dedicated library | Select the backend for a dedicated skill wiki: `fs`, `s3`, `s3fs`, `es`, or `http`. |
| `skillwikimounts` | Unset | Read-only mounts for a dedicated skill wiki, supplied as a SLON/JSON array using the `wikimounts` shape. See [both examples](../USAGE.md#wiki-and-ingestion). |
| `skillsmaxloaded` | `3` | Maximum distinct local/wiki skills consulted per run, shared by automatic and tool loading. |
| `skillsmaxchars` | `12000` | Shared local/wiki guidance character budget per run, including rendered invocation arguments, `resolve`, and supporting references. |
| `skillsautosearch` | Conditional | Defaults to `false`, or `true` when `usedecide=true` and `modeldec` or `OAF_DECIDE_MODEL` is set. Explicit overrides win. Set `false` for model-led or explicit loading. |
| `skillsautolimit` | `5` | Combined local/wiki candidate limit for the primary-model selector. |

If any dedicated `skillwiki*` source setting is supplied, Mini-A creates a separate
manager instead of reusing `usewiki`. Its filesystem root defaults to `.` when
omitted, so set `skillwikiroot` explicitly. A dedicated filesystem library does
not require `usewiki=true`. To reuse an existing wiki and its mounts, enable
`usewiki=true useskillswiki=true` and omit the dedicated source settings.

The `skillwiki` interface provides retrieval operations only. It does not author
pages or grant the tools declared in a skill's metadata. Maintain pages and build
indexes through the normal writable wiki workflow.

### Automatic selection and instruction continuity

Enabling `useskills=true` or `useskillswiki=true` makes those skill sources
available. Automatic consultation defaults to off unless `usedecide=true` and
`OAF_DECIDE_MODEL` is set; `skillsautosearch=true` explicitly enables it, and
`skillsautosearch=false` explicitly disables it. Mini-A retrieves at most
`skillsautolimit` compact candidates, then tries the decision model (when
`usedecide=true` and configured), the configured low-cost model, and finally
`OAF_MODEL`. The decision tier asks bounded boolean relevance questions and
selects up to `skillmaxautoload` relevant candidates in discovery order. Chat
selectors use isolated clients without tools. Errors and invalid responses
trigger fallback; a valid empty selection does not. Each attempt reports its
tier and duration. A failure across all available tiers blocks selection.
Explicit requests bypass selection entirely. Fallbacks may increase latency
when a provider is unavailable.

When both `useskills=true` and `useskillswiki=true` are enabled, automatic
selection prefers an eligible bundled Mini-A skill over virtual candidates with
the exact same skill name. Suppressed duplicates appear in activity as a
collision identifying the local winner and ignored wiki reference. This rule
applies to skills from Mini-A's bundled directory; custom local and plugin
skills keep their existing behavior. Differently named virtual skills remain
eligible. An explicit `$wiki:path.md` request or wiki handoff still loads that
source, and an unqualified `$name` remains ambiguous when both sources match.

Use `$local:report` to disambiguate a local skill or `$wiki:report.md` for an
existing wiki reference. `$report` works when exactly one enabled source resolves
the name. Unknown `$name` references are logged as ignored and the task continues.
Markdown inline code and fenced blocks are excluded from explicit request detection,
so shell variables such as `$NF` in an example command cannot request a skill.
Ambiguous requests, loading errors, and unavailable required handoff guidance
block execution with an actionable result. A selection failure
is visible rather than silently switching to general knowledge. Set
`skillsautosearch=false` to keep explicit requests while disabling automatic
consultation. Local default directories remain available when `extraskills` is
set; default skills win local name collisions, which are reported in activity.

The shared runtime tracks discovery, selection, loading, activation, blocking,
and completion. Audit traces use `skill_state`; console/web activity shows skill
state transitions. `state.skills` reports active references, blocked reasons,
and consumed characters. Completion records `complianceVerified=false`: loaded
instructions are not evidence that a model followed every step.

Local automatic activation uses the same Markdown/YAML/JSON parser and argument
renderer as explicit tool invocation. The `skill` alias forwards `args`/`argv`.
`disable-model-invocation` excludes automatic and model tool invocation but still
permits an explicit user request. A skill's `max-context-chars` may reduce, but
cannot enlarge, the configured ceiling. `skillmaxautoload=1` limits automatic
selection; explicit selections remain subject to `skillsmaxloaded=3`.

Long skills load complete sections progressively. The initial page retains the
introduction and recognized safety, permission, prerequisite, and mandatory
sections; omitted sections are listed as pending and must be loaded before their
steps are performed. Unstructured guidance or required sections that cannot fit
block loading. Keep mandatory instructions under descriptive headings so this
conservative paging can recognize them. Supporting local files remain separate:
`skills` with `operation=read`, `name`, and `reference` loads a declared relative
reference under the same budgets and file-access policy. Arbitrary files are not
accepted as supporting references.

Active guidance is retained in the model instructions and runtime anchors,
restored after provider-overflow recovery, and pinned in History VM when enabled.
Each new run resets selection and budgets. Relevant delegated subtasks receive
source-qualified references and revisions; children resolve those references
under their own configuration and permissions. An unavailable or changed required
source produces a blocked child outcome rather than silently using different
instructions. Skills never enable shell access or grant additional permissions.

### Check availability

The presence of `skillwiki` in the available tool catalog means that the virtual
skill library is enabled. It does not reveal the library contents or count. Status
questions must call `skillwiki` with `operation=context` and use the returned
`skillCount`; the ordinary local-skill prompt count belongs to the separate
`useskills` feature and must not be used as virtual-skill status.

These per-run budgets apply to agent-facing local and wiki loading, including
direct `read`, `render`, `invoke`, `open`, and `resolve`. Reads count distinct
skills even without a preceding `open`; `resolve` uses the same remaining
character budget. Console browsing and standalone MCP servers retain their own
retrieval settings.
For public MCP access, use the separate restricted server described above.

From the console:

```
/skills search postgres index tuning
/skills recommend diagnose slow postgres queries
/skills open wiki:postgres-index-review.md
/skills read wiki:postgres-index-review.md Diagnosis
/skills related wiki:postgres-index-review.md
/skills context
```

These subcommands only activate when a skill library is actually configured
(`useskillswiki=true`, or an active agent with one already set up) -- otherwise
`/skills <word>` falls through unchanged to the original local-skill
prefix-filtered listing, so no existing user needs to change anything.

### Agent tool operations

These are JSON arguments to the `skillwiki` tool, not console commands:

```json
{"operation":"context"}
{"operation":"recommend","task":"diagnose slow postgres queries","limit":3}
{"operation":"search","query":"postgres index","wiki":"*","limit":5}
{"operation":"open","ref":"wiki:postgres-index-review.md"}
{"operation":"read","ref":"wiki:postgres-index-review.md","section":"Diagnosis","maxChars":2000}
{"operation":"compose","ref":"wiki:postgres-index-review.md","limit":4}
```

`recommend` requires a non-empty string `task` and returns metadata, not skill
content. To retrieve an existing reference, use `open` with `ref`, then `read`
with `ref` and a bounded `section`.

Call them individually and use returned references for subsequent calls. `compose`
is available through `skillwiki` and the standard MCP server, but there is no
`/skills compose` console command. `resolve` is available through `skillwiki` and
the provider API, but is not exposed by either skills MCP server.

### Resolving a skill for execution

Discovery and execution are kept strictly separate (never treat a search result
as trusted instructions before it's explicitly selected). `skillwiki`'s
`resolve` operation (backed by `MiniAWikiSkillProvider.prototype.resolve`) turns
a chosen skill into the same shape `__miniALoadSkillTemplateDocument` produces
for a local `SKILL.md`/`SKILL.yaml` -- `bodyTemplate` plus `meta` -- so it can be
rendered with the existing `{{args}}`/`{{argv}}`/`{{arg1}}` machinery
(`__miniARenderSkillTemplate`) instead of a parallel remote-execution path.

The provider's `resolve` returns a bounded template (default `maxChars: 32000`)
and a `truncated` flag; callers should check that flag before using it. The
in-process `skillwiki` MCP tool also renders placeholders, accepting `args` as a
command argument string or `argv` as an array. Its shared skill budget includes
the rendered arguments; required guidance that cannot fit is rejected.
Resolving does not execute or install the skill or register a `/name` command.
Linked supporting pages remain separate (`virtualFiles` is empty).

## Multi-wiki / cross-wiki

Skill libraries use ordinary wiki mounts. `search`/`recommend`'s `wiki` parameter
accepts `"*"` (all), a single name, or an array, exactly like `mcp-wiki.yaml`'s
`wiki` selector; every result carries the source `wiki` name and mount-prefixed
`ref` (`wiki:@devops/...`). The selector also applies when browsing without a
query: selecting one mount excludes the primary wiki. Invalid selectors return
an error. `related()` reuses the existing cross-wiki graph join
(`wikigraphcross`) so `coding/java-jfr` can surface a connection to
`devops/kubernetes-cpu-throttling` in a different mount without a second graph.

## Observability

`js/skills/mini-a-skills.js` tracks counters only (`__miniASkillMetricsSnapshot()`):
searches, recommends, opens, reads, sections read, related calls, and characters
returned. Skill body content is never logged. Debug logging (when a `logFn` is
wired in, e.g. via `mcp-skills.yaml`'s `[mcp-skills]` prefix) looks like:

```
[skills] searched "postgres index performance" -> 1 candidate(s)
[skills] opened wiki:postgres-index-review.md (3 headings)
[skills] loaded section "Diagnosis" of wiki:postgres-index-review.md (79 chars)
```

## Troubleshooting

| Symptom | What to check |
|---|---|
| `/skills` is empty or the prompt reports `skills=0` | These describe local skills. Use `/skills context` or `skillwiki` with `operation: "context"` to inspect the virtual library. |
| `/skills search ...` behaves like a local prefix filter | The console has no configured virtual library. Start with `useskillswiki=true` and an explicit root, or reuse an enabled wiki. |
| `skillCount` is zero | Verify the root and mounts in the process/container that serves the request. Pages need skill front matter; local skill folders and YAML bundles are not automatically imported. |
| Count is positive but search has no matches | Check the query, selected wiki and metadata filters. A count confirms recognized pages, not successful indexed retrieval. |
| `skill-search-unavailable: ... v2-build-required` | Build the selected library's serving generation using a writable wiki manager. The read-only skill manager cannot build it. |
| `skill-search-unavailable: ... incompatible-generation` | Match the reader's retrieval and lexical settings to those used to build the index, or rebuild with the intended settings. Check each selected mount. |
| `skills-max-loaded-exceeded` or `skills-max-chars-exceeded` | Narrow the consultation or adjust `skillsmaxloaded`/`skillsmaxchars` for the next run. |
| Safe MCP reports `invalid-or-expired-reference` | Search again and pass the fresh reference returned by each operation to the next call. References are one-shot. |

Legacy skill counts are cached for 30 seconds by default; the provider disables
that count cache under retrieval v2. Legacy descriptor, read, and count caches
include mounted-library identities; descriptor caches also distinguish heading
limits. Tool catalogs and MCP proxy tool searches
show available operations, not the contents of the skill library.

## Scale

Search and recommendation return compact metadata, so library growth does not
require a growing tool catalog or loading every procedure into a prompt. Counts
and metadata-only browsing can still scan page records, and cold-cache cost grows
with the corpus. Retrieval mode and available indexes determine search behavior.

`tests/skillRuntime.yaml` covers automatic/explicit activation, rendering, shared
budgets, progressive loading, continuity, and child handoff. `evals/skills.yaml`
provides paired live scenarios; run it from this checkout with `OAF_MODEL` set.
Inspect skill traces alongside task outcomes, latency, and token usage.

`tests/skills.yaml` covers a small corpus across multiple mounts, V2 metadata
aliases and prerequisite composition, schema-only discovery, mount-only browsing,
and cache isolation between libraries and heading limits. It does not
establish performance at 100k or 1M pages; benchmark index time, size and query
latency against your own corpus before sizing a deployment.

## What's intentionally deferred

- Packaging exported skills as an Agent Plugin.
- **Semantic/vector retrieval, skill quality signals (success/failure counts,
  ratings), recursive dependency execution, adaptive paging, signed skills.** The ranking
  function and normalized model are structured so each can be added without
  changing callers (see "Ranking" above).

## Files

| File | Role |
|---|---|
| `js/wiki/mini-a-wiki.js` | Extended `_buildPageRecord`/`_metaFor` to cache skill frontmatter fields (additive, versioned, backward compatible). |
| `js/skills/mini-a-skills.js` | The facade: normalized model, ranking, context/search/recommend/open/read/related, `MiniAWikiSkillProvider`. |
| `js/skills/mini-a-mcp-skills.js` | MCP bootstrap reusing `js/wiki/mini-a-mcp-wiki.js`'s init and restricted-retrieval engine. |
| `mcps/mcp-skills.yaml` | Unrestricted MCP server. |
| `mcps/mcp-skills-safe.yaml` | Restricted/opaque-reference MCP server. |
| `mini-a.js` | `_initSkillWiki`, `useskillswiki`/`skillwiki*`/`skillsauto*`/`skillsmax*` args. |
| `js/core/mini-a-utils.js` | `MiniUtilsTool.prototype.skillwiki` (the LLM-facing tool) with bounded consultation. |
| `mini-a-con.js` | `/skills search\|recommend\|open\|read\|related\|context` console subcommands. |
| `tests/skills.js`, `tests/skills.yaml` | Unit + multi-mount integration tests, including safe-mode opaque-reference behavior. |

## Default passage retrieval

`wikiretrievalv2` defaults to `true`. Existing V1 libraries keep legacy retrieval
with a warning until explicitly reindexed; `wikiretrievalv2=false` forces legacy
behavior. Build a filesystem library with writable access, then start its reader
with matching lexical settings:

```bash
ojob mini-a.yaml goal="Reindex skills" dream=true usewiki=true wikiroot=/absolute/path/to/team-skills \
  wikiaccess=rw wikiretrievalv2=true dreamwikimode=reindex \
  wikilexical="(language: english, ngrams: true)"

opack exec mini-a useskillswiki=true skillwikiroot=/absolute/path/to/team-skills \
  wikiretrievalv2=true wikilexical="(language: english, ngrams: true)"
```

Use the same Mini-A version for the builder and reader. With mounts, build each
selected library using its effective configuration.

`wikiretrievalv2=true` and `wikiretrievalconfig` reach the shared wiki manager.
CLI, console and web launchers also pass these settings to a dedicated
`useskillswiki=true skillwikiroot=...` manager. Build its serving generation
explicitly with a writable wiki manager to enable V2 in that read-only skill
library; without a V2 publication it continues using legacy retrieval.
`wikitelemetry=true` records aggregate restricted outcomes in memory for read-only
MCP servers. Restricted calls consume quotas and one-shot
references, so their MCP schemas mark them non-idempotent.
For a dedicated remote skill backend, the normal `wiki*` connection and artifact
arguments supply its endpoint, credentials and cache; `skillwikibackend` selects
the backend and `skillwikimounts` supplies any additional read-only libraries.
An explicit writable reindex builds local serving generations; existing ingestion
journals, full-source reconstruction and protected pruning remain authoritative.
Original ingestion chunks and summaries do not become wiki-range quotations.
See [retrieval v2](WIKI-RETRIEVAL-V2.md) for effective capabilities, restricted
presentation policy, rollout and outstanding requirements.

Dedicated mounts-only skill libraries use the same generated, read-only in-memory catalog as ordinary wikis. Set `skillwikiroot=.` explicitly to include the current directory. Reusing the ordinary wiki manager shares its catalog and mounts.
