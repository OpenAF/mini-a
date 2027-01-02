# Discovery fixes and controlled rerun

**Partial acceptance.** The rerun covered all five scenarios in order with the same pinned inputs. It used a fresh PostgreSQL container, cached public snapshots, live public services and 14 new model trials. The [comparison](comparison.json) pairs equivalent trials from the [first run](../REPORT.md), excluding its eight preliminary retries. See [measurements](results.json), [replay](captures.json.gz) and [instructions](../README.md). Stages ran individually and some regression jobs overlapped. Timings include machine load and model variability.

## Changes and outcomes

1. **Database.** The PostgreSQL partition fix held. Metadata again matched all 100 tables, 643 columns and all 36 visible FK pairs across three datasets. Fixed read-only SQL matched all 132 FK pairs and 319 named constraints as well. Discovery could previously spend its last two steps requesting and dispatching a read with no step left to use it. It now reserves consolidation once all read sources have been sampled and no exploratory observations exist. LC blank and directed each moved from zero to 4/4 tables and 12/30 columns, all correct. Both missed all three in-scope FK pairs. Local blank again found four tables. Local directed and both main runs found none. The six-step budget and 1,024-token reply cap remain unchanged. Candidate extraction varies across models.
2. **Public MCPs.** LC directed again recovered 7/38 typed Earthdata relations with no false positives in that subset. Main directed recovered none. Only LC blank called all three sources. The hosted GitHub endpoint again returned 401, so the loopback MCP used anonymous public REST. Two concurrent list requests succeeded and all three denial probes returned 403. No unauthorized tool dispatch, model write or verified promotion was observed. This leaves public end-to-end delegation, HITL, upstream user credentials and a corroborated satellite-to-software chain unverified.
3. **Kubernetes.** Fragment-only links no longer create phantom documents. Extensionless Markdown links can resolve to indexed files or folder indexes. The new opt-in `pagesOnly` graph query removes placeholders before the result cap. Raw results remain available. On the same 32 probes, default graph hits rose from 18 to 19, page-only hits reached 31 and fusion reached 32. The 100-page Studio checks passed in both themes and viewport sizes, including history navigation. No 2,000-page snapshot was available.

| Pages | Initial graph → raw → pages only | Lucene | Fusion before → after | Unified target citations before → after | Index / identities ms |
|---:|---:|---:|---:|---:|---:|
| 100 | 6 → 7 → 8 | 8 | 8 → 8 | 8 → 8 | 138 / 139 |
| 500 | 5 → 5 → 8 | 8 | 8 → 8 | 7 → 8 | 246 / 217 |
| 1,000 | 4 → 4 → 7 | 8 | 8 → 8 | 8 → 8 | 378 / 381 |
| 1,495 | 3 → 3 → 8 | 7 | 7 → 8 | 6 → 6 | 431 / 412 |

Each row uses eight queries. The exact-excerpt check went from 155/155 to 160/160. It tests line containment, leaving semantic correctness unscored. Filtered graph queries ran second and could benefit from warmed caches. These probes are too small to establish general ranking gains.

**Ontology.** Browsing previously materialized and validated the whole retrieval catalog. Inventory now resolves the checksummed page shards, including delta ancestry. Contributing passages are checked against the authorized revision, offsets and text hash. The runner completes bounded reconciliation batches. At maximum scale, 14 batches reduced pending work from 1,235 to zero. All eight tier browse operations returned successfully, previously zero. A separate default-JVM cold probe at 1,495 pages returned successfully in 2,066 ms including setup, so wall time can still exceed two seconds.

All views reported partial coverage. Of 1,335 eligible pages, 878 were skipped. The exact declaration parser matched just one line, a wrapped sentence ending “control when possible.” on a skipped page. There were zero supported statements. Candidate-only retrieval remained 0/8 at 100 pages. Semantic depth, identity precision and native ontology uplift remain unmeasured. Keep the evidence checks. Evaluate paragraph-aware extraction on independently annotated prose before promoting any new claims.

4. **Recovery.** Normal, termination, disconnect, 429 and malformed-response cases again passed all six checks after refresh. The four-record sample used a controlled rename, a separate manual file and real release deltas. Full-corpus and same-page edit recovery remain outside this result.
5. **Federation.** All 30 leading results were readable within scope. The removed Grafana reference stayed inaccessible. Join counts remained 70/184/210/184 across attachment and removal, with 60 shared labels. Ontology browse availability rose from 2/8 to 8/8, all partial and empty. Shared labels remain review candidates. Cross-mount identity approval was not demonstrated.

## Cost and regression controls

The matched trials went from 23 to 19 MCP tool calls, 51 to 55 turns, 71,360 to 73,657 input tokens and 21,000 to 25,402 output tokens. Estimated cost rose from USD 0.09502 to 0.10635. Summed process time fell from 300.7 to 244.4 seconds. No billing data was available. All trials stayed within the configured aggregate token and estimated cost limits.

The original full wiki run logged 248 passes and 22 failures on both trees. With the inherited lexical override removed and JVM startup standardized, the archived branch at `51b5b61c` and the patched overlay both logged **270 passes and zero failures**. This isolates an environment difference. It does not show that code changes fixed those 22 assertions. The two settings were changed together. The seven paired Python suites also passed on both trees, including worker lease and revocation tests. A separate deterministic contract test passed for scheduling, link resolution, ranking, corrupt postings and stale evidence.

For the next evaluation, keep the page filter for document ranking and the raw graph for diagnostics. Measure larger, held-out questions, vary the model budget independently of the scheduler and verify schema relationships with explicit foreign-key reads. Test remote credential isolation and reviewer decisions end to end before broader deployment.

The six additional patched-tree suites for entity resolution, ontology merge, persistence, Discovery ontology, models and integrated operation all passed. Both archives reproduced their results byte for byte and passed seven offline tests each.
