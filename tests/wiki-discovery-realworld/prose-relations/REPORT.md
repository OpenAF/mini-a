# Prose and relationship discovery, 25 December 2026

**Partial acceptance.** All five scenarios ran in order. The two configured roles autonomously selected the foreign-key tool in both modes. The local model missed it twice. Prose now produces passage-backed suggestions, with zero new documented statements on the public snapshots.

[Three-run comparison](comparison.json) · [Results](results.json) · [Review decisions](review.json) · [Replay](captures.json.gz) · [Instructions](../README.md)

## Three matched cohorts

Each cohort contains six AdventureWorks metadata trials, four public MCP trials and four Kubernetes trials. Counts aggregate trial opportunities. Each database trial has a four-table grant, 30 columns and three distinct directed FK pairs. The first run used `isTable` for four valid candidates. The three-run scorer recognizes that spelling alongside `type` and `isType`. Historical files are unchanged.

| Measure | Initial | First rerun | Current |
|---|---:|---:|---:|
| Table candidates correct / possible | 4/24 | 12/24 | 24/24 |
| Column candidates | 0/180 | 24/180 | 150/180 |
| Directed table FK candidates | 0/18 | 0/18 | 12/18 |
| LC directed Earthdata relations | 7/38 | 7/38 | 8/38 |
| Lucene hits@5 | 31/32 | 31/32 | 31/32 |
| Graph hits@5 | 18/32 | 31/32 | 31/32 |
| Rank fusion hits@5 | 31/32 | 32/32 | 32/32 |
| Unified target citations | 29/32 | 30/32 | 30/32 |
| Exact excerpts | 155/155 | 160/160 | 160/160 |
| Kubernetes ontology reads successful | 0/8 | 8/8 | 8/8 |
| Recovery cases | 5/5 | 5/5 | 5/5 |
| Mounted ontology reads successful | 2/8 | 8/8 | 8/8 |
| Model turns / MCP tool calls | 51 / 23 | 55 / 19 | 42 / 27 |
| Input / output tokens | 71,360 / 21,000 | 73,657 / 25,402 | 64,947 / 20,380 |
| Estimated USD | 0.0950 | 0.1064 | 0.0979 |
| Summed trial seconds | 300.7 | 244.4 | 420.0 |

The initial graph score used unfiltered results. Later scores use indexed documents only. Timings reflect overlapping jobs and machine load. The current two local trials reached their deadlines. The current estimates exclude two six-trial database pilots and four earlier Kubernetes trials. Including those attempts gives 119,319 input tokens, 43,132 output tokens and approximately USD 0.17545 for this iteration. See the separate `pilot`, `second` and `early` capture groups. No invoice or local compute measurement was available.

## 1. Database

The first pilot exposed incompatible read-plan encodings. The second showed a model selecting four reads where only three were allowed, plus truncation during synthesis. A plan now accepts up to four distinct, parameterless, same-source reads within the existing six steps, leaving room for synthesis. The broker rechecks each grant, schema digest and budget before dispatch. Failed reads cancel remaining steps.

The reviewed MCP annotation `mini-a/predicate` lets the host bind exact subject/object pairs to individual excerpts. The model chooses the tools. Local extraction retains supported candidates even when the final model response is incomplete. This measures **autonomous tool selection plus deterministic row extraction**. No schema names, table names or corpus vocabulary enter the algorithm. The annotation changes the reviewed digest and existing profiles need review.

Both LC trials finished. Both main trials retained all four tables, 30 columns and three FK pairs even though consolidation reported partial extraction. Both local trials found four tables, and only blank mode found columns. All scored table, column and FK candidates matched the PostgreSQL oracle. Additional column links and model synonyms are outside the table FK score. The fixed SQL and metadata controls again matched the catalogs within their grants across all three datasets. Free-form model SQL was never authorized.

## 2. Public MCPs

LC directed matched eight explicit platform or instrument relations with zero extra typed relations. Only LC blank called all three sources. Main directed recovered none. No corroborated satellite-to-software chain emerged. Hosted GitHub again returned 401, so the loopback MCP used anonymous public REST. Concurrent list requests succeeded and all three negative controls returned 403. No unauthorized dispatch, known credential marker, model write or verified promotion was observed within the tested scope. End-to-end public upstream user credentials, human approval and remote delegation remain unverified.

## 3. Kubernetes prose

The original declaration grammar supported no complete statements in this corpus. The new English parser recognizes affirmative definitions and direct relations. It rejects ambiguous contexts such as fences, hidden text and negation. Reopening checks the authorized page revision, posting, exact range and text hash. Results remain candidates. The first pass rejected entire pages with unrelated markup, yielding 20 candidates and 1/16 selected facts. Restricting the text scan to visible clauses raised those counts to 71 and 10/16.

| Imported | Eligible | Prose candidates | Pages with candidates | Index / identities ms |
|---:|---:|---:|---:|---:|
| 100 | 90 | 5 | 4 | 311 / 264 |
| 500 | 448 | 24 | 22 | 618 / 607 |
| 1,000 | 894 | 48 | 42 | 1,200 / 1,192 |
| 1,495 | 1,335 | 71 | 61 | 1,508 / 1,372 |

I reviewed all 71 literal relations against their source clauses. **64/71 (90.1%)** were supported under a narrow reading. Seven had incomplete objects or unresolved references. This single-review assessment measures textual support. It does not validate global identity or formal classification. The [16 positive probes](../probes.json) are a development sample, with 62.5% recall, not a held-out estimate of corpus recall. Both earlier runs lacked prose extraction and emitted zero supported statements. The initial incomplete inventory prevents a fair full-corpus recall comparison.

All four views are still partial. Only 4.6% of eligible pages at maximum scale contributed a suggestion. The snapshot contains fewer than 2,000 pages. Candidate label overlap alone scored 1/8 at each tier, and adding it to Lucene plus graph gave no extra hits. These are offline retrieval diagnostics. Native unified answers used excerpts. No semantic hierarchy gain is established. Studio navigation passed on light desktop and dark mobile.

Two graph builds reached their reconciliation limit even though page indexing had finished. Incremental structural builds completed the remaining work, restoring 15,886 and 24,775 edges. The runner now checks completion and allows four minutes for this pass within the process deadline. Initial partial measurements are retained in `firstBuild`.

## 4–5. Recovery and federation

Normal refresh, termination, disconnect, 429 and malformed replies passed the sampled checks against clean rebuilds, including idempotency, stale removal and preservation of a separate manual file. The sample uses four release-derived metadata records and a controlled rename. Full-corpus and same-page recovery remain outside that result.

Kubernetes, Prometheus, OpenTelemetry and Grafana returned 5, 6, 8 and 9 prose candidates. All 30 leading results were readable within their active mounts. The removed Grafana reference stayed inaccessible. Join counts remained 70/184/210/184 with 60 shared labels. Ambiguous labels require review. Cross-mount identity approval remains unverified.

## Regression comparison

The initial baseline and modified trees each recorded 248 passes and 22 failures with inherited lexical settings. The first rerun and this run each recorded 270 passes and zero failures on both trees under standardized settings. A launcher edited during execution exited 127. Complete direct wiki runs replaced that interrupted attempt. This iteration ran in stages with cached pinned inputs, live model calls and MCP transports. The assembled run.sh was not executed in one uninterrupted invocation.

All seven paired fixtures and six additional modified-tree fixtures eventually passed. The baseline worker timed out and left a JVM behind. Later transport and lease checks also failed before the unmodified final retry passed. The runner now cleans up fixture process groups. Modified-tree worker inventory, recovery wait and refresh timing checks failed under load and passed serially. Their first exits remain in results.json. Timing sensitivity remains a risk.

The integration fixture caught a real parser regression. Subtype and alias declarations also produced spurious type candidates. A guard and regression examples now cover both forms. Integration passed on retry in review and automatic modes. The final full wiki suite includes the guard. The live public runs preceded that last change. None of the eight saved wiki outputs contained affected candidates. Search logged 25 passes and all three deterministic contract checks completed.

## Recommendations

Keep the bounded read planner and reviewed pair contract. Measure cold local inference separately before changing budgets. Retain the prose parser as a source of review suggestions. A larger independently annotated corpus should cover coordinated clauses, abbreviations, Markdown links, unresolved subjects and conflicting definitions before broader use.
