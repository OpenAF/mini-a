# OpenAF repository discovery trial

25 December 2026. Mini-A checkout starting at `425a8b4`. Public default branch heads verified with Git. The trial used committed Markdown only, isolated from working changes. It sampled 29 documents and did not index implementation code, binaries or the whole repositories.

| Repository | Git revision | Files | Staged candidates | Graph nodes / edges | Semantic Discovery documented / candidate | Linked ontology edges |
|---|---|---:|---:|---:|---:|---:|
| OpenAF/openaf | 4c6b9b3b | 7 | 104 | 382 / 465 | 14 / 117 | 136 |
| OpenAF/oJob-common | 5c5944ed | 6 | 53 | 219 / 263 | 10 / 88 | 99 |
| OpenAF/oJob.io | 5ac64727 | 3 | 14 | 32 / 31 | 0 / 35 | 35 |
| OpenAF/openaf-opacks | 241123a1 | 8 | 69 | 155 / 175 | 0 / 130 | 137 |
| OpenAF/mini-a | 04b0be05 | 5 | 49 | 231 / 258 | 4 / 87 | 98 |
| Combined, repository folders | Same commits | 29 | 289 | 1050 / 1287 | 28 / 457 | 505 |

## Procedure

- Include each root README. Add OpenAF docs for getting started, ojob, opacks, cli, ojob-recipes and openaf. Include all five oJob-common docs and oJob.io Docker and template guides. Select AWS, Docker, Kafka, Kube, Lean, MCPAuthd and Redis READMEs. Include Mini-A WIKI-QUICKSTART, WIKI-GRAPH-V2, WIKI-RETRIEVAL-V2 and WORKERS-QUICKSTART.
- Stage each folder with `utils/wikiDiscovery.yaml` and a private state directory. Hydrate the same files using `utils/wikiHydrate.yaml mode=none ingestmode=raw compact=false semantic=false`. Reconcile page ontologies. Investigate the indexed wiki again with scope all, semantic, statements and links enabled, model assistance off and publishing disabled. Link that public run via the root-bound integration profile. Repeat with all sources in repository folders.
- Staged headings, semantic candidates and documented references have different meanings. The combined linked view contains 485 Discovery edges plus 20 prose candidates from pages. Pagination returned 500 and 5 under one snapshot. A standalone HTML comment in the OpenAF README keeps the page projection partial. Semantic Discovery completed 29 reads without failures. The sample left 116 unresolved relative links. The graph found three shared-concept paths from OpenAF's oPacks guide into openaf-opacks, including Redis and Docker. Three other starting pages returned none.
- Use `ojob mini-a.yaml` with read-only wiki access, Retrieval V2, graph, ontology and unified retrieval enabled, shell disabled and eight steps. Compare a primary OpenAF wiki with four mounts against a single combined wiki. The primary profile binds only its own run. Querying the combined ontology is a separate operation. No automatic equivalence between similarly named entities is assumed.

## Answer checks

| Question | Evidence checked |
|---|---|
| Install and list oPacks | `opack install <path\|name\|url>` and `opack list` in OpenAF docs/opacks.md |
| Three search integrations and automatic submission | Browse, optional wiki search and optional chat handoff without submission in oJob-common docs/search.md |
| Catalog and hello world | `ojob ojob.io` and `ojob ojob.io/hello/world` in oJob.io README |
| Redis installation and loading | `opack install Redis` and `loadLib("redis.js")` in Redis/README.md |
| Model-free hydration and subsequent query | `ingestmode=raw` and `wikiquery=true` in Mini-A docs/WIKI-QUICKSTART.md |

All five individual linked runs found the expected material. An earlier search answer listed three Browse backends. The combined final answer covered all five topics, including `options.query.enabled: true`. The final mounted answer substituted the template job for hello world and lexical graph reconciliation for raw ingestion. An earlier combined answer borrowed a Redis hello-world example. Check the cited passages even when Mini-A reports success.

The configured Ollama cloud models were ergo and gemma4:31b. Across 18 agent trials the session counters reported 878,052 input and 14,585 output tokens. Billing was unavailable. Discovery and hydration used no model calls. The initial mounted run used 129,065 tokens and the first retry used 33,518. The final linked mounted and combined trials used 76,328 and 183,946 tokens over 24.4 and 30.4 wall seconds. Prompt changes, repeated context and provider variation prevent causal speed or accuracy claims.

A direct linked combined answer exceeded the two-second budget on cold start. Two warm repetitions returned five citations and both search and Discovery routes. The debug traces do not establish that each live agent received an ontology packet. Direct ontology queries and graph results were verified separately.

## Regression checks

The fenced HTML and inline CLI placeholder cases are in `tests/wiki-discovery-realworld/prose.js`. Core tests cover wrapped read actions, refusing to unwrap writes and preserving Markdown placeholders. The last rendering change was tested with local replay. `python3 -B tests/wikiIntegrated.py` passed including linked conflicts and revocation. The general wiki suite produced 248 passes and 22 failures with the host's lexical override and 270 passes with `OAF_MINI_A_WIKI_LEXICAL` unset. Those suite runs preceded the final page-catalogue optimization and terminal rendering change.

## Follow-up on cross-wiki consistency and cold answers

The follow-up reuses the same pinned wikis, goals, models and agent flags on both sides. The baseline includes the fixes from the initial trial above. Five single-wiki goals run once each. The same comparison runs twice per layout, once per fresh Mini-A process. The final panel combines the last five individual runs with four new comparisons after a comparison-only ranking change. These small, repeated development cases measure regressions on known questions. They do not measure held-out accuracy.

| Goal | Correct before → after | Seconds before → after | Model calls before → after | Tokens before → after |
|---|---:|---:|---:|---:|
| oJob.io | 1 → 1 | 11.2 → 10.8 | 4 → 3 | 18,190 → 23,462 |
| oJob-common | 1 → 1 | 13.1 → 11.9 | 3 → 2 | 14,357 → 15,339 |
| OpenAF | 1 → 1 | 17.7 → 12.3 | 8 → 4 | 120,871 → 39,458 |
| openaf-opacks | 1 → 1 | 15.1 → 13.5 | 5 → 5 | 44,960 → 59,233 |
| Mini-A | 1 → 1 | 12.0 → 12.7 | 4 → 4 | 26,060 → 27,944 |
| Combined 1 | 3/5 → 5/5 | 15.4 → 12.3 | 5 → 1 | 50,636 → 7,564 |
| Mounted 1 | 3/5 → 5/5 | 18.5 → 14.2 | 8 → 1 | 129,332 → 7,960 |
| Combined 2 | 3/5 → 5/5 | 13.2 → 12.4 | 5 → 1 | 40,521 → 7,459 |
| Mounted 2 | 2/5 → 5/5 | 15.7 → 16.2 | 6 → 1 | 65,526 → 9,135 |
| Five individual goals | 5/5 → 5/5 | 69.1 → 61.2 | 24 → 18 | 224,438 → 165,436 |
| Four comparisons | 11/20 → 20/20 | 62.8 → 55.1 | 24 → 4 | 286,015 → 32,118 |
| Nine runs | 5 → 9 fully correct | 131.9 → 116.3 | 48 → 22 | 510,453 → 197,554 |

Seconds include CLI startup and provider latency. Tokens sum reported prompt and completion counts per call. Prompt tokens fell from 500,679 to 183,497. Completion tokens rose from 9,774 to 14,057. Four single-wiki token counts increased. OpenAF accounted for the individual savings. Provider prices were unavailable. Two intermediate comparison panels scored 17/20 and 19/20 and consumed 66,233 and 33,494 tokens respectively. The table excludes intermediate tuning runs.

### How to score the answers

Use the five individual checks above. Score the requested material only. For example, an extra baseline claim about lexical reconciliation being the default was incorrect even though the required ingestion and query flags were present.

For the mounted layout the comparison goal was

> Use all five wikis. Give one documented command or setting per repository: OpenAF installing packages, oJob.io hello world, oJob-common federated search enabling Browse queries, openaf-opacks Redis installation, Mini-A model-free wiki hydration. Cite each wiki and path.

For the combined layout replace “all five wikis” with “the five repository folders in this wiki”. Append the following to every goal.

> Use only wiki evidence. Verify exact syntax in source passages before answering. Distinguish ingestion from graph reconciliation. Cite source paths. Keep it brief.

Count one point for each correct command or setting with a path to the right repository. All four final comparisons supplied the following evidence.

| Repository | Accepted final example | Mounted wiki path |
|---|---|---|
| OpenAF | `opack install Kube -deps` | `source/docs/opacks.md` |
| oJob.io | `ojob ojob.io/hello/world` | `@ojob-io/source/readme.md` |
| oJob-common | `options.query.enabled: true` | `@ojob-common/source/docs/search.md` |
| openaf-opacks | `opack install Redis` | `@openaf-opacks/source/redis/readme.md` |
| Mini-A | `ingestmode=raw` | `@mini-a/source/docs/wiki-quickstart.md` |

The baseline omitted the full OpenAF install command or attributed it to another wiki four times, missed hello world twice and confused graph reconciliation with ingestion three times. No baseline comparison received an initial evidence packet. All four final comparisons received scoped excerpts. A CLI example on the same page can supply an executable missing from a verb table. Ranking gives more weight to an option explained alongside the requested operation. The agent can still choose an incorrect setting, as one intermediate run did.

### Cold linked retrieval

Each root ran one fresh JVM with three consecutive read-only `wiki.answer` calls. Timing covers the operation, excluding JVM startup and model calls. The six-root sweeps overlapped agent testing. Each separate combined repeat started a fresh JVM in isolation with the question “How do I install Redis and use oJob.io in OpenAF?”.

| First call | Before ms | After ms |
|---|---:|---:|
| OpenAF | 1,261 | 1,100 |
| oJob-common | 1,201 | 858 |
| openaf-opacks | 1,629 | 869 |
| Combined | 2,247 | 1,241 |
| oJob.io | 864 | 876 |
| Mini-A | 1,436 | 973 |
| Median of six cold calls | 1,348.5 | 924.5 |
| Median of twelve warm calls | 301.5 | 135 |
| Isolated combined cold median, three calls | 1,787 | 1,006 |
| Isolated combined warm median, six calls | 588 | 170.5 |

The initial trial recorded a cold timeout. In this paired sweep the baseline combined response exceeded two seconds but returned excerpts. Neither panel returned a time-limit error. All nine final cold calls finished within the cooperative target. The oJob.io direct question “How do I use oJob.io?” still reported `unknown` with five citations in both panels. The agent's specific catalog and hello-world question passed.

Free-text linked answers can skip reconstructing every page claim when there are no edits or merges. The reader validates cited page shards and linked evidence against the current snapshot. Typed proofs, curated answers and full ontology inventories retain separate checks. The latency figures apply to the free-text cases only.

### Fresh rebuild and timeout fallback

A separate run verified all 29 source files against Git, rebuilt each wiki in a new directory and repeated Discovery, hydration, reconciliation and linked queries. Every count in the opening table matched. Pagination again returned 500 and 5 edges with the same snapshot. The oJob.io graph search for “hello world” returned zero entries, as in the original build. The README passage was available through search.

With several test JVMs active, a two-page regression fixture returned an empty limit response. The final change retrieves verified passages before optional Discovery leads and passes the remaining deadline to Discovery. A delayed projection test verifies that a late lead lookup leaves a partial answer with citations. The separate stale-file test checks that changing a cited page removes its evidence.

After that change, a fresh nine-goal agent run on the rebuilt wikis scored **5/5 individual and 20/20 cross-wiki**. The first part overlapped the full wiki suite. Elapsed time increased substantially under load.

| Fresh run | Seconds | Calls | Input | Output | Total tokens |
|---|---:|---:|---:|---:|---:|
| Individual | 149.9 | 21 | 200,713 | 3,795 | 204,508 |
| Combined and mounted | 75.1 | 4 | 22,039 | 9,637 | 31,676 |
| Total | 225.0 | 25 | 222,752 | 13,432 | 236,184 |

All four comparisons again supplied all five cited settings or commands in one call each. Across the 40 follow-up agent runs, including intermediate versions and the fresh rebuild, usage was 1,290,889 tokens.

A separate stress probe ran alongside both the agent and suite. Three of six direct cold calls returned an empty limit response (OpenAF, oJob-common and combined). The two direct comparison probes missed one and four sources. A shared deadline still limits the initial search. An agent can follow up on missing sources. These stress probes have no matched baseline.

The default wiki suite passed 271 tests with `OAF_MINI_A_WIKI_LEXICAL` unset. The suite started before the last fallback edit. The linked-answer fixture, including the forced timeout, and the prose checks passed on the final code. The loopback integration suite passed, including disputed runs, access restrictions and revocation.

After all other test jobs stopped, the final code completed nine cold calls without a limit response. Three isolated combined calls took 1,035, 1,118 and 1,311 ms (median 1,118 ms, down 37% from 1,787 ms). Their six warm calls had a 211 ms median. The separate six-root cold median was 1,510.5 ms, higher than the earlier sweep, and the slowest was 1,806 ms. The two direct comparison probes found all five expected excerpts in 1,581 ms for the combined wiki and 1,626 ms for the mounted wikis. Timing varied with system load.
