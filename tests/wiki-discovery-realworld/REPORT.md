# Real-world Discovery acceptance, 25 December 2026

See the [follow-up fixes and controlled rerun](rerun/REPORT.md). The numbers below are the original observations.

**Incomplete.** Branch `wiki-discovery`, baseline `51b5b61c`. Tests were run in stages on macOS, with reruns during development. Some regression, fetch and model processes overlapped. Timings are observations under load. The final shell wrapper was assembled from these stages and has not run end to end as one command. See [instructions](README.md) and [results](results.json).

## 1. PostgreSQL

Actual STDIO mcp-db metadata and fixed read-only SQL, checked against psql system catalog exports. Counts below are unique identities. SQL recovered every listed item with zero extras. Metadata recovered all columns and all FK pairs visible inside each four-table grant.

| Dataset | Tables before → after | Columns | FK pairs visible / total | Named constraints via SQL |
|---|---:|---:|---:|---:|
| AdventureWorks | 68 → 68 | 456 | 23 / 86 | 247 |
| Pagila | 20 → 21 | 123 | 7 / 35 | 50 |
| Chinook | 11 → 11 | 64 | 6 / 11 | 22 |

**Product fix.** PostgreSQL JDBC reports partition parents as `PARTITIONED TABLE`. mcp-db returned their columns but filtered their tables. Accepting that type recovered Pagila's payment table, lifting table recall from 95.24% to 100%. The fixed Pagila run took 13.68 s for 18 metadata calls and 2.34 s for one SQL call. Only Pagila needed a new capture for this change. Named constraints are outside the metadata contract.

**Model gap.** The catalog numbers measure the transport, independently of model extraction. Six HTTP trials on the same four AdventureWorks tables produced four correct table candidates in local Ollama blank mode and none elsewhere. No model recovered an FK. SQL was operator-supplied, never free-form model SQL. This does not establish autonomous database coverage.

## 2. Public MCPs and authorization

The hosted GitHub MCP returned 401. The three-source retry used a loopback GitHub MCP implementation querying anonymous public REST, plus live Earthdata and Wikidata MCPs. Two harness problems were corrected. NASA expects `limit`, and textual searches need explicit per-tool generated-query grants. The earlier two-source trials retained no claims. Only LC blank sampled all three sources on the retry. LC directed produced seven correct instrument/platform edges out of 38 in the three returned collection records, precision 100% and recall 18.42%. Main directed recovered none. An eighth LC claim points to generic software linked as a data recipe. It is unverified and excluded from the typed score. No independently corroborated satellite-to-software chain emerged.

Two concurrent authenticated list requests succeeded. Cross-scope, write and revoked-session probes returned 403 before upstream dispatch. No model write or verified promotion was recorded. No known credential marker was found in the distributed captures. This is bounded evidence. The gateway used disposable capabilities, and the public endpoints used anonymous upstream access. Credential forwarding, human approval and remote workers were tested separately with existing fixtures. End-to-end per-user upstream credentials, HITL and delegated workers on the public federation remain unverified.

## 3. Kubernetes documentation

Pinned release-1.33 English docs contained 1,495 Markdown files. Maximum imported folder depth was five. Eight fixed target pages were present at each size.

| Pages | Lucene hits@5 | Graph V2 hits@5 | Rank fusion | Unified target citations | Exact excerpts | Median Lucene / graph ms |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 8 | 6 | 8 | 8 | 40/40 | 156.5 / 26.5 |
| 500 | 8 | 5 | 8 | 7 | 35/35 | 128.5 / 80 |
| 1,000 | 8 | 4 | 8 | 8 | 40/40 | 98 / 29 |
| 1,495 | 7 | 3 | 7 | 6 | 40/40 | 140 / 57.5 |

The 2,000 tier was unavailable. Graph results included unresolved Hugo links and fragments. The full-size Lucene miss ranked an API reference to persistent volume claims first, a relevant alternative to the predefined concept page. Chrome followed nested links and back navigation without horizontal overflow in [light desktop](light.png) and [dark mobile](dark.png) on 100 pages. The Markdown preview exposed raw Hugo shortcodes.

Ontology reads exceeded the two-second application deadline. One reconciliation pass left 1,235 pages pending at maximum scale. Unified answers returned excerpts or abstained. These results cannot establish native ontology uplift, semantic hierarchy depth or entity resolution quality. At 100 pages, the four model trials retained 38–42 candidates each, mostly structural mentions. Offline candidate label matching alone scored 0/8 and added no hits to either retriever. Keep Lucene as the baseline. Normalize site links and measure complete reconciliation before deciding whether graph or ontology assistance improves accuracy.

## 4. Change and recovery

The 1.32 → 1.33 manifests identified 58 additions, 15 deletions, 293 modifications and 1,144 unchanged pages. No exact-content rename was available. A controlled path move was applied to one unchanged document identity. A four-record metadata sample exercised the real HTTP fixture and Discovery checkpoint path. Normal refresh, SIGKILL in flight, disconnect, 429 and malformed JSON each recovered the expected claim set after explicit refresh. Repeated start was idempotent, stale triples were absent, a separate manual file stayed byte-identical and a fresh run agreed. The killed call remained uncertain on resume. This is not a full-corpus rebuild or proof of same-page edit preservation. The existing recovery fixture separately exercised edits during publication.

## 5. Federation

Independent Kubernetes, Prometheus, OpenTelemetry and Grafana wikis used 100, 30, 100 and 100 pages. Six queries at each of five stages yielded 30 readable first results. No result path escaped the active mounts. A saved Grafana reference stopped returning content after removal. Shared-concept joins from Kubernetes returned 70, 184, 210 and 184 entries as other sources were attached then Grafana removed. Sixty case-folded concept labels appeared in multiple sources, including generic labels such as “id” and “app”. These are ambiguous candidates, not proven identities. Mounted graph joins and local ontology curation are distinct capabilities. Cross-mount identity decisions and review on these public corpora remain unverified.

## Costs and regressions

The 22 completed model trials including intermediate retries reported 112,677 input and 31,211 output tokens over 76 turns, estimated USD 0.15317. No invoice or local compute measurement was available. Earlier initialization failures and schema rejections before inference are excluded. The initial corrected two-source run and three-source run are separate cohorts. Scores are descriptive and unsuitable for significance claims.

Both full wiki runs logged 248 passes and the same 22 assertion failures despite exit code zero. The inherited lexical settings enabled n-grams, shingles, expansion and feedback, conflicting with at least the defaults test. Causality for the other baseline failures is unresolved. See the names in results.json. Six focused suites passed on both trees. The worker fault suite passed on baseline, then failed twice at preview and once at the held-lease check during retries. The fixture now checks the persisted lease against the original deadline and allows a 30-second window for a second cold JVM. Production lease logic is unchanged.

Separate local entity-resolution and ontology-merge regressions passed, including ambiguity, reviewer decisions and rollback. On the four independent public mounts, reconciliation reported zero statements. Grafana's ontology browser opened empty. The other three mounts hit the read deadline. Neither the empty graph nor timeouts support a semantic precision estimate. Next steps are to profile the read deadline on a completed index, review ambiguous shared labels before identity merges, and repeat fault injection against page content at scale.

The revised worker fault suite passed in a separate rerun with `JAVA_TOOL_OPTIONS=-XX:TieredStopAtLevel=1`. Its lease, revocation, adaptive rate, budget and concurrent reservation assertions all ran. The earlier failures remain in the ledger. Changing JVM startup settings and the fixture together prevents attributing the improvement to either change alone.
