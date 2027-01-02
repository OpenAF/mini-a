# Public MCP discovery log, 23 December 2026

See the [configured-model follow-up](WIKI-DISCOVERY-MODEL-REPLAY.md) for subsequent live and saved-evidence results.

Branch `wiki-discovery`, starting commit `b3f9f51`. Empty disposable wiki per trial, no seed taxonomy. Baseline inventory and eligibility checks in source order, then blank and directed trials per source. Public metadata only. No publication or changes upstream.

| MCP endpoint | Anonymous initialize | Inventory | Reviewed subset and goal |
|---|---|---|---|
| https://wd-mcp.wmcloud.org/mcp/ | 200 | 6 | search_items, search_properties, get_instance_and_subclass_hierarchy. Explore Earth observation satellites and their classes |
| https://cmr.earthdata.nasa.gov/mcp/v1 | 200 | 7 | get_keywords, get_collections. Explore sea surface temperature datasets and instruments |
| https://api.githubcopilot.com/mcp/ | 401 | 13 after authorized gh login | repos toolset, X-MCP-Readonly true, search_repositories with enforced is:public. Explore public Python repositories for satellite imagery |
| https://mcp.openalex.org/mcp | 401 | inaccessible | Blocked. OPENALEX_MCP_TOKEN absent. Confirm free quota before resuming. Explore publications on satellite imagery and research software |
| https://europepmc-mcp-server.quentincody.workers.dev/mcp | 200 | 10 | europepmc_search only. Explore gene expression literature search capabilities |

For each available source the relay initializes one upstream MCP session per pair and serves that inventory over loopback to Mini-A. Tool calls use live upstream responses. No replay or scripted planner. Exclude SQL, SPARQL, code execution, feedback and arbitrary dispatch. Europe PMC search describes a catalog, so this test cannot measure article retrieval. GitHub uses an existing broad credential only with the approved host and filters. No cloud inference. Local Ollama gemma4:12b-mlx, temperature 0. Per trial ceilings of 7 combined steps, 4 model turns, 69,632 reserved tokens, 180 seconds and 65,536 bytes per result. Relay limits NASA and GitHub to 3 results and Europe PMC to 2 per kind. No paid calls authorized. Anonymous reads and existing GitHub access incur no observed incremental charges. No billing telemetry, local compute or subscription cost included. OpenAlex [uses account credits](https://help.openalex.org/how-to/ai-assistants/).

## Checkpoints

Baseline a0, a1, a2 and a4 each rejected every selected schema in both goal configurations before model dispatch. Zero tools called, zero tokens, no ontology to score. Elapsed discovery time inapplicable. The initial post-change b0 harness used an invalid response ceiling and was discarded.

## Measurement and scoring

Times are Mini-A start wall time in seconds, including its local inventory, checkpointing and inference. Initial remote catalog setup and later ontology query are separate. Counts below omit initialize, initialized and tools/list from tool calls. Each successful inventory involves these three messages. Input/output counts come from provider usage, so timeouts can undercount actual computation. All reported model costs are zero USD at local rates. The runs are small exploratory samples, without statistical significance. Concurrent model loading affected the first Wikidata runs. Do not compare their timings as a speedup.

Manually check retained directed triples against the returned records. Count a correct direction and relation with matching endpoints as supported, allowing equivalent labels. Precision is supported/retained and undefined on empty output. Recall here is recovery of explicit facts in a small audit sample, selected from the responses, never population recall. Tool coverage is distinct dispatched tools divided by the reviewed subset. An accepted candidate is still unverified until reviewed. Schema requirements are access constraints, not discovered ontology axioms.

| Trial | Tool calls | Model turns | Input / output | Seconds | Retained | Notes |
|---|---:|---:|---:|---:|---:|---|
| c0 blank | 1 | 4 | 7315 / 1017 | 96.842 | 0 | Three invalid arguments. Search text contained IDs outside standalone JSON values |
| c0 directed | 3 | 4 | 6105 / 759 | 180.101 | 0 | Deadline during final turn. Partial usage only |
| d0 blank | 2 | 4 | 11332 / 272 | 174.384 | 0 | Searched its role. Rejected object-shaped claim and quoted evidence ID |
| d0 directed | 2 | 4 | 10805 / 1274 | 83.804 | 0 | Explicit default language failed selector check, then malformed decision |

c0 used gemma4:12b-mlx. From d0 onward, local gemma4:e4b with JSON format and thinking disabled via loopback. The second c0 trial loaded the new line-ID reader. The blank d0 trial searched “ontology investigator” and proposed P31 as an instance of P279, then treated an ontology infrastructure project as a kind of philosophy. Both proposals failed structural checks. Those checks cannot establish meaning. Directed c0 read Q854845 at depth two. The five reference edges are Q854845 P31 Q131610589, Q854845 P279 Q12832168, Q131610589 P31 Q24017414, Q131610589 P279 Q21146257 and Q12832168 P279 Q26540. Recovery 0/5. A property search after finding the hierarchy consumed the remaining acquisition slot without resolving more edges.

| Trial | Tool calls | Model turns | Input / output | Seconds | Retained | Notes |
|---|---:|---:|---:|---:|---:|---|
| d1 NASA blank | 1 | 4 | 11230 / 274 | 77.777 | 1 | 1/2 tools, 8 proposals, 7 rejected |
| d1 NASA directed | 0 | 3 | 6164 / 166 | 25.713 | 0 | 0/2 tools. Same array for a scalar keyword three times |
| d2 GitHub blank | 1 | 4 | 12461 / 356 | 60.144 | 0 | 1/1 tool, 5 malformed claims |
| d2 GitHub directed | 1 | 4 | 12748 / 406 | 67.374 | 0 | 1/1 tool, 3 invalid decisions |
| d4 Europe PMC blank | 1 | 4 | 6313 / 269 | 16.662 | 0 | 1/1 tool, 3 invalid decisions |
| d4 Europe PMC directed | 2 | 4 | 6927 / 359 | 24.978 | 0 | 1/1 tool, 3 malformed claims |

- NASA blank chose a schema example matching the directed topic. Three of 5,121 hits were returned. SLSTR has_instrument Sentinel-3 reversed the roles. Precision 0/1. Reference collection-to-instrument facts C2586786218-POCLOUD → ABI, C1588876556-EUMETSAT → SLSTR and C1588876559-EUMETSAT → SLSTR scored 0/3. No in-sample recall for the directed failure.
- GitHub supplied repository instances and nested owner records. Owner recovery 0/3 in each trial. Blank results were obi-ontology/obi, casework/CASE and alephdata/followthemoney (3/77). Directed results were satellite-image-deep-learning/techniques, plant99/felicette and kvos/CoastSat (3/750). All six were public. Only plant99/felicette listed Python as the primary language. A text match does not establish a language constraint.
- Europe PMC returned one of nine endpoint definitions for gene expression, zero workflows. The extra category-filtered call returned no matches. Neither run recovered the endpoint's required articleIds or optional type and section parameters (0/3 each). No article entities were obtained. The server also offered executable recipes and feedback, excluded throughout.

## Changes and restart procedure

1. Read-only Discovery now supports scalar default annotations, a specific JSON Schema 2020-12 declaration and a checked nullable pair. Exact schema defaults can be supplied explicitly. Default insertion stays off. Legacy policy checks and write tools retain their restrictions.
2. Configure [per-tool generated search fields](WIKI-DISCOVERY.md#autonomous-exploration) only for the public plain-text searches above. Keep the existing read allowlist and schema pins. A new search can use plain words. Subsequent reads can select source-local line-leading IDs. The planner sees the usable scalar branch for nullable search fields. The dispatch validator sees the original.
3. Reserve the last read-only model turn for extraction if evidence exists but no relationships survived, including when cost or token limits bind before the call ceiling. Direction and numeric evidence references are explicit in the prompt.
4. To resume, check each endpoint with initialize, notifications/initialized and tools/list. Review current schemas, annotations, quota and grants against the table. Use isolated roots, select the local recipient, set the limits above and disable publication. Run discovery.start with an empty goal then the listed goal on a new root. Save discovery.query with view ontology and the run's usage and rejection reasons. Repeat on schema or grant changes with new pins. Never reuse credentials across hosts.
5. Next blocked checkpoint is OpenAlex. Require the authorized MCP bearer variable and confirmed free quota. Review the catalog before selecting read tools. Then repeat federation with all three sources and check explicit software identifiers, repository links and scholarly references. Do not equate name similarity with identity.

## Paired reruns

Suffix 0 denotes blank, 1 directed. Source numbers 0, 1, 2 and 4 indicate Wikidata, NASA, GitHub and Europe PMC. GitHub blank e2-0 reached the remote inventory but the local relay timed out during catalog review after the preceding NASA deadline. No tools or model calls occurred in that attempt. r2-0 is the replacement with independent HTTP handling. Relay startup did not affect the upstream URL or grant.

| Trial | Tool calls | Model turns | Input / output | Seconds | Retained / proposed | Stop |
|---|---:|---:|---:|---:|---:|---|
| e0-0 | 2 | 4 | 10022 / 456 | 50.812 | 0/1 | budget |
| e0-1 | 3 | 4 | 9751 / 240 | 73.230 | 0/1 | claims rejected |
| e1-0 | 1 | 4 | 11241 / 411 | 166.683 | 0/13 | claims rejected |
| e1-1 | 2 | 3 | 5604 / 126 | 180.174 | 0/0 | deadline, partial usage |
| r2-0 | 1 | 4 | 11111 / 462 | 98.774 | 0/8 | claims rejected |
| e2-1 | 1 | 4 | 12010 / 381 | 154.009 | 0/1 | budget |
| e4-0 | 1 | 4 | 5460 / 99 | 41.336 | 0/1 | claims rejected |
| e4-1 | 1 | 4 | 5488 / 96 | 49.560 | 0/1 | claims rejected |

All eight reruns dispatched a tool, up from seven in d and zero in a. No retained triples means undefined precision for all eight. No usable classes, subclass hierarchy, instance links, predicates or ontological constraints survived. More tool coverage did not establish better discovery accuracy.

- Wikidata tool coverage 2/3 and 3/3. Blank exploration again echoed the role. Directed search identified Q854845, but the default-depth hierarchy response was a wrapped server error despite HTTP 200 and isError false. This response entered evidence in e0-1. The subsequent fix rejects standalone server errors, including the observed result wrapper. Tested offline against that shape. No credit for the five c0 reference edges, which were unavailable from this failed hierarchy call.
- NASA coverage 1/2 and 2/2. Both obtained the same collection records, 0/3 reference links each. The new scalar prompt removed the invalid keyword array in the directed trial. The additional vocabulary search returned no matches and the extraction timed out. The blank model again reversed instrument direction in a malformed claim. Structural rejection alone cannot prevent that semantic mistake.
- GitHub coverage 1/1 both times, same records, owner recall 0/3 each. A model proposal requesting 100 results had the wrong call shape and never reached GitHub. The relay enforces public scope, three results and expanded metadata independently of the model.
- Europe PMC coverage 1/1 in each run, parameter recovery 0/3 each. Both proposed a tool-to-endpoint link whose tool label was absent from the cited passage. Both were rejected. The second zero-result call from d4-1 was avoided.

## Regression checks

Offline fixtures and in-memory tests are separate from live accuracy. Run `oaf -f tests/wikiDiscoverySearch.js`, `python3 -B tests/wikiDiscoveryAutonomous.py` with and without `--native`, plus `tests/wikiDiscoveryModels.py`, `tests/wikiDiscoveryPolicy.py` and `tests/wikiDiscoveryLimits.py` via Python. These passed. A first version of the final-turn change broke wiki-only planning. Restricting it to existing MCP evidence restored the fixture. The wrapped error check was added later and covered by the focused search test. During development `ojob tests/wiki.yaml` had 248 passes and the same 22 failing test names as an isolated git archive of the starting commit. A redundant later full-suite run was stopped during resource contention. No claim of a clean final full suite.

## Partial federation

OpenAlex returned 401, no authorized token was present and no substitute was used. These are **two-source** Wikidata and GitHub results only. The directed goal was “Explore Astropy software and identify its public repository across sources using explicit identifiers and links”.

| Run | Sources read | Tool calls | Model turns | Input / output | Seconds | Retained / proposed |
|---|---:|---:|---:|---:|---:|---:|
| f02 blank | 1/2 | 2 | 4 | 10899 / 324 | 59.958 | 0/1 |
| f02 directed | 2/2 | 2 | 4 | 12057 / 110 | 33.535 | 0/2 |
| g02 blank | 1/2 | 1 | 3 | 6141 / 148 | 27.584 | 0/2 |
| g02 directed | 2/2 | 2 | 4 | 12082 / 146 | 37.179 | 0/2 |

The g02 change ranks an unvisited source's usable text search first among equally ranked tools after a successful read. The fixture verifies ordering without hiding alternatives. Both blank trials still sampled only Wikidata. The second avoided a property search but stopped early. Neither recovered a cross-source edge.

Both directed runs retained separate acquisition records with source, tool, request signature, revision hash, block and character offsets. Wikidata identified Astropy as Python software Q16971196. GitHub returned three of four results, including astropy/astropy-data and spacetelescope/PyFITS. The PyFITS description explicitly points to [astropy/astropy](https://github.com/astropy/astropy). The data repository, the owner organization, the deprecated project and the software are distinct. A URL mention is a lead pending direct repository verification. Each run missed the one candidate software-to-repository link (0/1). A malformed proposal associated astropy with astropy-data. No false merge was accepted. No accepted links means undefined match precision and no end-to-end provenance proof. Three-source resolution, publication relationships and OpenAlex costs remain unmeasured.

## Overall result

Across 22 live starts, the relay dispatched 33 upstream tools, alongside 85 model turns and 211,417 reported input plus output tokens. Two deadlines make this usage a lower bound. The first eight single-source trials used 10 tool calls and 81,356 tokens. The rerun used 12 and 72,958 respectively, including partial timeout usage. Neither produced a correct retained edge. Exclude handshake traffic from those counts. The initial Wikidata GET returned 406, while MCP POST initialization succeeded. A reachable MCP with reviewed schemas can still return no usable facts. The largest unresolved issues are malformed model output, choice of irrelevant blank-goal searches, incomplete cross-source sampling and the inability of literal endpoint checks to validate predicate direction.
