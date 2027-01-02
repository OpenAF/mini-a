# Discovery coverage and local planning · 25 December 2026

**Partial acceptance.** Both local goals selected every granted metadata read, including the foreign keys. All six model trials recovered all three distinct directed table pairs. The local model still failed to consolidate them cleanly. The prose parser found 245 suggestions across 172 pages. None became documented statements.

[Four-run comparison](comparison.json) · [Results](results.json) · [Review decisions](review.json) · [Replay](captures.json.gz) · [Instructions](../README.md)

## Four matched runs

Each cohort contains six database, four public MCP and four wiki trials. Counts include repeated opportunities across models and goals. The comparison recognizes the initial `isTable` spelling and leaves all historical artifacts unchanged.

| Measure | Initial | First rerun | Prose and relations | Coverage |
|---|---:|---:|---:|---:|
| Tables | 4/24 | 12/24 | 24/24 | 24/24 |
| Columns | 0/180 | 24/180 | 150/180 | 180/180 |
| Directed FK pairs | 0/18 | 0/18 | 12/18 | 18/18 |
| Local FK subset | 0/6 | 0/6 | 0/6 | 6/6 |
| LC directed Earthdata relations | 7/38 | 7/38 | 8/38 | 8/38 |
| Prose candidates at largest tier | unavailable | unavailable | 71 | 245 |
| Pages with candidates | unavailable | unavailable | 61/1,335 | 172/1,335 |
| Reviewed textual support | unavailable | unavailable | 64/71 | 222/245 |
| Positive development probes | unavailable | unavailable | 10/16 | 14/16 |
| Offline prose label hits@5 | unavailable | unavailable | 4/32 | 8/32 |
| Lucene hits@5 | 31/32 | 31/32 | 31/32 | 31/32 |
| Graph hits@5 | 18/32 | 31/32 | 31/32 | 31/32 |
| Rank fusion hits@5 | 31/32 | 32/32 | 32/32 | 32/32 |
| Unified target citations | 29/32 | 30/32 | 30/32 | 30/32 |
| Recovery cases | 5/5 | 5/5 | 5/5 | 5/5 |
| Turns / tool calls | 51 / 23 | 55 / 19 | 42 / 27 | 43 / 32 |
| Input / output tokens | 71,360 / 21,000 | 73,657 / 25,402 | 64,947 / 20,380 | 64,642 / 21,313 |
| Estimated USD | 0.0950 | 0.1064 | 0.0979 | 0.0935 |
| Summed trial seconds | 300.7 | 244.4 | 420.0 | 191.0 |

The initial graph score used unfiltered results. Later runs use document filtering. Timings depend on load and overlapping processes. This run used staged commands, locally cached hash-checked inputs, fresh indexes, real model requests and MCP transports. Including the six pilot trials and two supplemental local requests gives 75,957 input tokens, 29,168 output tokens and approximately USD 0.1044 at the suite's assumed rates. Local electricity and actual billing are unknown.

## 1. Database discovery

Metadata and fixed read-only SQL matched the PostgreSQL oracle within their separate grants on AdventureWorks, Pagila and Chinook. Model discovery was limited to four AdventureWorks tables. All 18 expected pairs were found. Main blank also labeled a column-to-column link as `references`. The table oracle counts it as an extra result, giving strict precision of 18/19 (94.7%). The local subset scored 6/6 precision and recall. Parallel foreign keys with the same directed endpoints count once. The model chose tools and the host bound exact row pairs to excerpts using the reviewed annotation. These scores do not establish free-form SQL ability or independent model reasoning about joins.

The prior local traces showed serial reads and missed deadlines. The first planning prompt now uses one output format for independent read-only inventories. A pilot recovered relationships in blank mode. Directed mode returned a boolean map instead of tool IDs. A complete unambiguous boolean inventory now goes through the same bounded validator as an ID list. The prompt shows an ID array sized to the current grant and remaining budget. The host still checks each dispatch and cancels pending reads after an error.

All six final trials selected the four IDs shown in the example. In a separate local model-only control, two irrelevant tools occupied positions 0 and 1 and the relationship tool moved outside the example. Both goals selected 2–5 and omitted both distractions. This control used the recorded prompt with the local chat API and dispatched no tools. The local blank trial still reported partial extraction and directed synthesis returned an invalid decision. Both LC trials completed cleanly. Main directed reported partial extraction.

## 2. Public MCPs

The gateway returned 200 twice and 403 on all three negative controls. Hosted GitHub returned 401, and its loopback tool used anonymous public REST. Only LC blank called all three sources. LC directed matched eight explicit platform or instrument relations with no extra typed pairs. Main directed matched none. The complete satellite-to-software chain, authenticated public-user isolation, end-to-end remote delegation and approval remain unverified.

## 3. Prose and retrieval

| Pages | Eligible | Candidates | Pages with candidates | Index / identities ms |
|---:|---:|---:|---:|---:|
| 100 | 90 | 14 | 9 | 285 / 202 |
| 500 | 448 | 77 | 53 | 778 / 644 |
| 1,000 | 894 | 168 | 113 | 2,162 / 1,435 |
| 1,495 | 1,335 | 245 | 172 | 2,910 / 2,933 |

The parser now handles short multiword subjects, additional affirmative verbs, simple links, emphasis and inline identifiers. Offsets refer to the original page. Link destinations cannot supply a predicate, and a preposition inside a linked title cannot cut the object short. Reconciliation refreshes older projections once. No corpus names or schema labels enter the runtime logic.

Coverage rose from 4.6% to 12.9% of eligible pages. I retained the earlier judgments for unchanged page and relation tuples and reviewed new clauses for literal support. The resulting 90.6% precision compares with 90.1% previously. One reviewer and a small development set limit interpretation. Probe recall rose from 62.5% to 87.5%. The two misses involve nonstandard template markup and a subject inside a continued sentence. Corpus recall and semantic hierarchy improvements remain unknown.

The larger inventory pushed validation past two seconds on both views twice. Explicit index and identities browsing now allow five seconds. Answers and individual details retain two seconds. The table shows reopened views after this change. Initial timings and failures are in `initialBrowse`. All views still report partial coverage. Prose label overlap improved, but adding it to rank fusion yielded no additional hits. Native answers used excerpts. Light desktop and dark mobile Studio history and overflow checks passed. The pinned release contains only 1,495 pages.

All 160 checked excerpts matched their source lines.

## 4–5. Recovery and federation

The first recovery and federation pass overlapped investigation of the browse timeout. Both were repeated in order after the corrected views completed. The release-derived recovery sample covers normal refresh, process termination, disconnect, 429 and malformed replies. It checks clean rebuild consistency, stale removal, repeatability and a separate manual file. Full-corpus and same-page editing remain unverified.

Kubernetes, Prometheus, OpenTelemetry and Grafana yielded 14, 9, 27 and 22 prose candidates. All eight browse operations succeeded. The two federation passes produced identical candidate audits. All 30 leading results stayed within their active mounts. The removed Grafana reference was inaccessible. Join counts stayed at 70/184/210/184 with 60 shared labels. Semantic cross-wiki identity approval and ambiguity resolution require further validation.

## Lessons and next steps

* Preserve candidate evidence separately from model summaries. One extra column link in the main blank trial is present verbatim in the column-link response. Keep it separate from table-pair counts. Add a dedicated column-pair oracle before drawing conclusions about column-level precision.
* Measure local constrained decoding for the final synthesis step. The successful tool decisions did not guarantee a valid final response. All public and Kubernetes model trials reached their step budgets.
* Use a held-out corpus and independent reviewers to assess generalization. Prioritize unresolved subjects and incomplete noun phrases. The 16 probes were already used during parser development.
* Profile passage validation before further increasing deadlines. The five-second browse allowance accommodates the measured workload. It does not improve answer latency or guarantee completion on larger collections.

## Validation details

Baseline commit `51b5b61cfa2b591301c88144be87e333c5549215` and the modified overlay each passed 270 wiki tests and seven focused fixtures. The initial historical environment yielded 248 passes and 22 failures on both trees. The next two historical runs yielded 270 passes on both. This iteration repeated the full wiki suite on a fresh overlay after the browse deadline change, again with 270 passes and zero failures. See `validation.finalWiki` for the final run. All 25 discovery search checks and the planning, prose and discovery contract suites passed.

The first offline replay check incorrectly expected reopened inventories to report newly processed pages. The replay now checks that the original batches processed every eligible page and the follow-up reconciliation changed zero. No unauthorized call, known credential marker, model write or verified promotion was observed within the measured scope. This is a staged run, with no claim that the combined shell launcher was separately tested end to end.

All six additional fixtures passed, including integrated review and automatic modes. All four archives reproduce their saved results. Replay passed 7, 7, 8 and 9 checks respectively, with 2, 2, 1 and 0 skips for missing historical controls. All three saved comparison files reproduced exactly.
