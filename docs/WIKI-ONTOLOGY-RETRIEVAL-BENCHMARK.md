# Wiki ontology passage retrieval benchmark

## Result of the first run

Ontology-assisted lookup did not improve complete evidence coverage over the existing unified answer path on this holdout. Both delivered all required evidence for **20 of 24 answerable questions**. Unscoped lookup returned unavailable on all 90 attempts because every corpus had incomplete structural extraction. An exploratory page-scoped variant supplied original ontology excerpts on six distinct questions, with the same coverage as unified retrieval and higher request latency.

| Mode | Any reviewed anchor | Complete evidence, 5 slots | Median ms | P95 ms | Mean excerpt bytes, 5 slots |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lexical V2 | 22/24 | 18/24 | 99.49 | 138.57 | 3,903 |
| Graph-assisted V2 | 22/24 | 18/24 | 99.60 | 133.87 | 3,898 |
| Existing unified answer | 24/24 | 20/24 | 22.62 | 38.08 | 2,935 |
| Unified with ontology lookup | 24/24 | 20/24 | 52.18 | 139.03 | 2,935 |
| Diagnostic with lexical page scope and ontology lookup | 24/24 | 20/24 | 149.64 | 221.90 | 2,765 |
| Diagnostic lexical with reserved slots | 21/24 | 17/24 | 86.71 | 123.03 | 3,769 |
| Diagnostic graph-assisted with reserved slots | 21/24 | 16/24 | 89.23 | 127.09 | 3,573 |

The complete-evidence totals were the same when scored using the full native packets. Against existing unified retrieval, the unscoped and scoped ontology variants each had zero paired gains and zero losses. The conservative approximate 95% delta interval is **−17.3 to +17.3 percentage points**. Against lexical V2, both had three paired gains and one loss, with exact McNemar p = 0.625. Those gains also appear in unified retrieval before ontology lookup.

**Decision:** keep ontology lookup opt-in for explicitly scoped requests. This run gives no evidence to enable it by default. Keep the unscoped coverage guard. The next comparison needs corpora with complete extraction or an independently specified page scope if it aims to measure lookup quality when the route can run.

## Update, 30 December 2026

The same frozen questions and saved review were run again after the extraction changes. No page is truncated any more, so unscoped lookup now runs: 66 of 90 attempts returned excerpts, 18 found no entry and 6 were unavailable. Before, all 90 were unavailable.

| Mode | Any reviewed anchor | Complete evidence, 5 slots | Median ms | Mean excerpt bytes, 5 slots |
| --- | ---: | ---: | ---: | ---: |
| Lexical V2 | 22/24 | 18/24 | 61.91 | 3,903 |
| Existing unified answer | 24/24 | 20/24 | 19.95 | 2,935 |
| Unified with ontology lookup | 24/24 | 20/24 | 111.77 | 2,172 |

Lookup again had no gain and no loss against unified retrieval. The machine was busy during this run, so compare times only within the table.

### Questions that need several facts

A second set has [12 answerable and 3 unanswerable questions](../tests/wiki-ontology-retrieval/multihop.json) that join facts from two or more lines, such as "Which cluster holds the data of Checkout?". It uses nine short inventory and runbook pages mixed with the 16 documentation pages. Claude wrote the pages, questions and expected lines before the first measurement, and **nobody reviewed them independently**. Some facts are plain prose that the extractor does not read as relations.

| Mode | All needed facts | Single facts | Median ms | Mean bytes | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lexical V2 | 3/12 | 14/27 | 38 | 9,851 | 1.0 |
| Existing unified answer | 8/12 | 23/27 | 9 | 4,618 | 1.0 |
| Unified with ontology lookup | 10/12 | 25/27 | 113 | 5,229 | 1.0 |
| `ontology.explore` alone | 5/12 | 15/27 | 106 | 1,230 | 1.5 |
| Unified, then `ontology.explore` | 10/12 | 25/27 | 97 | 5,848 | 2.5 |

- The ontology added `h01` and `h02`, both answered by joining two tables, and lost nothing. Two gains in 12 are not significant (exact McNemar p = 0.5).
- Exploring alone answered the five questions that follow table columns naming other listed entries (`h01` to `h05`). It answered none of the other seven. Six need a fact from prose, and `h12` needs two tables joined by a chat channel, which the model does not list as an entry.
- For the unanswerable `n01`, exploring returned a real but misleading route: two services whose databases share a cluster. `ontology.explore` now marks such routes with `sameDirection: false`.

After these results, the extractor learned to read ownership sentences such as "Basket owns Checkout". On the same frozen questions, `ontology.explore` alone rose from 5 to 7 complete answers (`h06` and `h07`), and unified plus `ontology.explore` from 10 to 11 (`h06`). The other modes did not change. Reading job descriptions then raised `ontology.explore` alone to 8 (`h08`) and left the combined total at 11. This set prompted both rules, so the gains show that they work but not how often they help elsewhere.

Exploring still misses four questions. `h09` needs a failover sentence, `h10` a store that no page describes as an entry, `h11` a "Watches" column read as a link, and `h12` a chat channel listed as an entry.

**Decision:** ontology lookup stays opt-in. It costs time on every question and helped only where facts sit in tables. Agents with `wikiontology=true` can choose the `ontology` tool for questions about connections. Before changing the default, repeat this on real inventory wikis with independently reviewed questions.

```sh
oaf -f tests/wiki-ontology-retrieval/multihop.js
```

## Workload and independent review

The [frozen questions](../tests/wiki-ontology-retrieval/questions.json) cover 16 Mini-A documentation pages in three disposable wikis for execution, tools and wiki settings. Source bytes came from Git revision `0637d0d82e7f8c1a3aac066150e8e097551d953a`. The 30 questions were written and frozen before measuring retrieval. All modes saw the same question text and source wiki. The requested lookup name appears in the question text. Only the assisted modes received the structured name and property fields.

The configured `OAF_MODEL` reviewer, `ergo:cloud`, received the questions and source windows around exact term occurrences. It received neither an answer key nor any retrieval outputs. The [frozen review](../tests/wiki-ontology-retrieval/review.json) accepted all 30 questions and labeled 24 answerable and six unanswerable within the supplied corpus. It includes the answers it derived and literal source anchors. The runner verifies the review against the question bytes, corpus hashes and exact line anchors before using it. This was independent model review, with no human adjudication. The unanswerable controls use invented setting names with no exact occurrence in the corpus.

The six successful review calls used **35,900 reported tokens**, including 23,242 completion tokens, and took 59.1 seconds in total. Configured pricing was unavailable. The retrieval runs used no answer model, reviewer, embedding provider or Discovery run. This benchmark measures evidence retrieval. It does not score generated answers or user-facing reading comprehension across several product repositories.

## What was measured

- Each of the 30 questions ran in each mode three times in a rotated order after an unrelated warmup. The report uses a majority of the three results for each question. Latency uses all 90 measurements for each mode and excludes setup and citation replay.
- The four main modes use shipped read paths. Lexical and graph-assisted use V2 with the same explicit retrieval budgets and graph expansion toggled. Unified uses the existing answer defaults. The ontology variant adds the documented `ontologyLookup` argument to that same call.
- Complete evidence means that every required source range was delivered. A table citation must cover the row, and default lookups also require its default-column header when present. The five-slot comparison puts any explicit ontology evidence first, then fills remaining slots from the ordinary answer. Native scoring uses all delivered citations.
- The diagnostic variants were added after seeing route availability. The scoped variant selects the first lexical excerpt that contains the requested term. It uses no reviewed page or answer labels, and its latency includes that extra retrieval. The matched headroom controls limit initial lexical admission to 27 candidates in both modes. The graph side can add back five graph candidates under the existing budget.
- The runner bound evidence to the current posting and checked exact raw text, UTF-16 offsets, lines and revision. Offline replay independently verified **6,192 citation occurrences** across 630 measured requests, including occurrences in both views of the same packet.

## Where the modes differed

The default graph arm entered graph expansion but recorded zero expansion attempts. It reported the graph budget stop in all 90 trials. With reserved slots it recorded 96 expansion attempts over 90 trials. The matched lexical headroom control covered 17 complete questions and the graph headroom control covered 16. The graph arm lost complete support for `t01`, the proxy spill threshold, with no paired gains. This distinguishes the shipped budget constraint from the behavior when graph expansion runs.

The three corpora had 1, 1 and 3 truncated structural pages. All 90 unscoped lookup attempts returned unavailable. Lexical page scope recovered ontology excerpts for `e05`, `e06`, `t01`, `t02`, `t03` and `t08`. None recovered a missing part relative to unified retrieval. Unscoped lookup used about **2.3×** the median unified latency. Scoped lookup used about **6.6×**, including source selection. Across the 16 pages, graph construction took 3.07 seconds and ontology reconciliation 1.07 seconds on the benchmark machine, excluding V2 indexing.

Unified retrieval and both lookup variants missed complete support on four questions:

| ID | Missing evidence |
| --- | --- |
| `e03` | Both the worker timeout default and the documented clamp on submitted timeouts |
| `e04` | The default byte threshold and the condition at the delegation boundary |
| `w01` | The shared block store default and the retained-generation reclamation procedure |
| `w04` | Both the published index settings adopted by auto and the strict-match condition |

The raw V2 controls also missed `e01`, `e08` and `t04`, which unified retrieved completely. The raw controls covered `w01`. None of the modes issued a typed proof. All six unanswerable questions still received excerpts from the unified path, so an excerpt response should not be read as an affirmative answer or as abstention. Per-question and paired outcomes are in the [machine-readable results](../tests/results/wiki-ontology/phase5.json).

## Reproduce

Run from the checkout with OpenAF and the frozen Git revision available. This reuses the saved review and performs no model calls.

```sh
python3 -B tests/wiki-ontology-retrieval/test_benchmark.py
python3 -B tests/wiki-ontology-retrieval/benchmark.py /tmp/mini-a-phase5 \
  --review tests/wiki-ontology-retrieval/review.json --diagnostics
```

Omit `--diagnostics` for the four main modes only. The runner writes `measurements.log` and `results.json` in the output directory. To validate and score a saved run without retrieval, append `--score-log /path/to/measurements.log` with the same round count and diagnostics setting.

To obtain a new review, omit `--review` and use `--review-only`. That mode sends public source windows to the configured `OAF_MODEL`. It saves a new review rather than rewriting the checked-in labels. If a local Ollama listener accepts only IPv4, set the JVM's `java.net.preferIPv4Stack` option for that review process.
