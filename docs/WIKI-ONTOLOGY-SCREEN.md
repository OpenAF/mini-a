# Wiki Graph V2 ontology and Dream evaluation

## Decision

Keep [Dream preservation](WIKI.md#dream-write-policy) as a user control.
No ontology runtime option, new service, managed knowledge namespace or
automatic MCP refresh ships. The proposed `wikigraphontology=off|auto` setting
was contingent on passing the [retention criteria](WIKI-RETRIEVAL-CANDIDATES.md).
The [experiments](../tests/wikiOntologyScreen.js) run only in the benchmark.

These are results for candidate generation prototypes. They do not establish
the performance of a complete ontology implementation. The experiment adds
hints to Retrieval V2 queries against the same source pages as the graph.
It never uses generated assertions as answer evidence, merges graph IDs,
or writes an ontology into a user wiki.

| Capability | Decision | Grounded /20 | Without it /20 | Evidence |
| --- | --- | ---: | ---: | --- |
| Lexical control | KEEP | 14 | | Existing retrieval |
| Graph control | KEEP | 13 | | Five candidate slots reserved for expansion |
| A. Independent vector discovery | REMOVE | 16 | 16 | Three gains, exact paired p = .25. Online query vectors would violate the model-free read requirement. |
| B. Pattern-based typing | REMOVE | 13 | 19 | Typed mentions found on the small fixture, no isolated answer improvement |
| C. Predicate families | REMOVE | 13 | 19 | Only one of four proposed directed aliases correct |
| D. Bounded taxonomy traversal | REMOVE | 15 | 16 | Three gains and one loss, p = .625 |
| E. Structured MCP hints | REMOVE | 13 | 19 | No gain over selected fields already rendered in Markdown |
| All five | REMOVE | 19 | | Same score without B, C or E |
| A + D | REMOVE | 19 | | Documentation tie and citation regression |
| Generated link catalog | REMOVE | 13 | | No improvement over graph, 1,062 ASCII bytes for one catalog |
| Preserve existing pages | KEEP | 13 | | Explicit user control, protected source bytes unchanged |

The last column of scores removes one capability from the five-way combination.
The generated catalog is a separate retrieval strategy. It renders Markdown
links in a disposable text file outside the page index and routes to original
pages. This tests the value of navigating via a generated catalog. It does
not test publishing summary pages or maintaining a generated knowledge base.

## Quality and resources

The [synthetic fixture](../tests/fixtures/wiki-retrieval-v2/ontology-screen.json)
has 26 prose pages and four projected MCP responses. It covers software,
infrastructure, music, art, astronomy, chemistry, archives and horticulture.
Three tuning questions and 20 held-out questions are separate. A second model
reviewed the questions and source lists independently of candidate answers
([review](../tests/results/wiki-ontology/review.json)). No human panel reviewed
the fixture. The review accepted either after sunset or 21:15 for irrigation.
A correct room number alone cannot substitute for citing Archive. The question
about the dependency of a dependency requires all three sources and Ria.

The scorer checks the answer key and exact cited source set including intact
source ranges, or explicit abstention for unanswerable items. This lightweight
scorer is specific to these short answers. It cannot establish arbitrary claim
entailment. The synthetic pair answered all three paraphrases and all three
taxonomy questions the graph control missed. Both missed the dependency chain.
All three unanswerable questions received explicit abstentions. Six wins and
zero losses give unadjusted exact McNemar p = .0312. The conservative paired
interval spans −7 to +54.9 percentage points. The pair was selected after
ablations on the same questions. This is exploratory evidence with multiple
comparisons, without an independent confirmation split.

| Synthetic arm | Grounded | Correct citations / non-abstentions | Mean support recall | Answer tokens | Embedding tokens | Retrieval p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Graph | 13/20 | 10/12 | .696 | 3,662 | 0 | 20 |
| A | 16/20 | 13/15 | .912 | 4,060 | 819 | 23 |
| D | 15/20 | 12/14 | .725 | 3,673 | 0 | 19 |
| All | 19/20 | 16/16 | .961 | 4,036 | 819 | 21 |
| Reduced-run graph | 13/20 | 10/12 | .696 | 3,662 | 0 | 46 |
| Reduced-run A + D | 19/20 | 16/16 | .961 | 4,008 | 819 | 43 |

The [extraction audit](../tests/results/wiki-ontology/extraction.json) checks
explicit named prose examples against [labels](../tests/fixtures/wiki-retrieval-v2/ontology-labels.json).
Instance classifications matched 15/15 and direct subtypes 5/5, each with
100% precision and recall on templated language. Seven directed links were
correct out of eight proposals, with seven expected. Alias precision was
25% and recall 50%. Shared argument types incorrectly grouped distinct
relations. No identity merges were attempted. The two Mercury pages and
the two db47 records remained separate. Entity resolution across namespaces
was not qualified.

### Frozen documentation transfer

On the frozen Mini-A documentation questions, the reduced pair gained q09
(worker tokens) and lost q08 (graph visit budget). The graph baseline had 58
actual graph expansions across 14 queries. No subtype rule fired on the bounded
document definitions. The pair and vector arms delivered identical contexts.

| Arm | Grounded | Correct citations / non-abstentions | Answer tokens | End-to-end p95 ms excluding offline vectors |
| --- | ---: | ---: | ---: | ---: |
| Lexical | 6/14 | 6/9 | 17,516 | 2,305 |
| Graph | 7/14 | 6/7 | 15,695 | 849 |
| A + D | 7/14 | 6/8 | 16,287 | 867 |

The paired delta is zero, p = 1, conservative 95% interval −34.8 to +34.8
points. The reduced pair used 45 embedding calls and 8,384 reported input
tokens, including 296 for the 14 questions. The cold vector step took 2.46 s
and the MVStore occupied 1,167,360 bytes. The entire multi-arm process peaked
at 1,953,644,544 bytes RSS. This process measurement cannot isolate incremental
RSS per candidate. Accuracy, cost and citation gates did not pass.

### Dream comparison

Each run started with the same 30 synthetic pages. The harness measured
Dream separately, then applied the same search and deterministic graph build
before scoring all three snapshots. Graph-only used Dream graph mode.
Conventional Dream used apply with semantic models disabled. Peak RSS includes
the JVM, indexing and answering. Disk is the final disposable wiki size.

| Maintenance | Dream ms | Markdown count after | Peak RSS MiB | Disk KiB | Grounded | Correct citations |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Graph only | 547 | 30 | 650 | 860 | 13/20 | 10/12 |
| Preserve | 1,108 | 31 | 868 | 1,496 | 13/20 | 10/12 |
| Manage | 3,851 | 33 | 1,166 | 1,716 | 13/20 | 10/12 |

Preserve added one navigation index. Manage also created AGENTS.md and log.md.
No summary pages were produced. Each arm used 3,439 prompt and 223 completion
tokens. Single cold runs do not establish a general speedup. See
[resources](../tests/results/wiki-ontology/resources.json) and
[paired scores](../tests/results/wiki-ontology/scores.json).

### Cost and limits

Reported usage comes from OpenAF provider adapters. Identical prompts within
each question reuse one generation. Arm totals price those prompts as separate
deployments. The full synthetic run reused 203 of 280 answer requests. The
vector step used 30 document and 20 offline question vectors in 1.58 s,
including 617 document and 202 question tokens. Retrieval timing excludes
offline vector preparation. At 1,000 queries/month, ten average-sized page
edits/month and twelve months of initial amortization, the synthetic reduced
pair used 210.95 answer tokens and an estimated 10.90 embedding tokens per
grounded answer. Graph used 281.69 answer tokens. Answer and embedding units
have different prices. A 5,000-sample paired bootstrap of answer-token
savings per grounded answer spans +5% to +48% on the reduced synthetic run
and −60% to +35% on documentation, before any embedding cost. Neither lower
bound clears 20%. No verified rates or statistically supported monetary
saving are available. No cost-based retention claim is made.

The screen uses one public filesystem corpus at a time, exhaustive comparisons
over at most 31 pages, two vector neighbors, up to three type steps and six
query hints. The synthetic detector uses explicit language patterns, broad
argument signatures and selected record IDs. The docs screen uses the first
1,000 characters per document. No ANN service was warranted. The prototypes
do not implement durable ontology receipts, Decision/LLM fallback, namespace
resolution, community validation, multi-parent inference, full predicate
registries, structured refresh, or generated-page ownership. Candidate
authorization across mounts, permission revocation, cycle and contradiction
handling, incremental publication and rollback were not qualified. The
production graph and retrieval contracts remain unchanged.

## Lifecycle and regression checks

The [independent cache replay](../tests/results/wiki-ontology/lifecycle.json)
used a fresh store, then closed and reopened it between passes. Cold preparation
took 3,365 ms and 50 calls. The unchanged replay took 134 ms and zero calls.
One edited definition required one call. Removing that definition stopped
the corresponding taxonomy hint with zero calls. A cyclic definition was
rejected during expansion. A different store missed the identical text.
These are fixture-level checks. They do not prove cache erasure or permission
revocation, and the screen still repeats pairwise comparisons. The separate
graph connection control had 1,027 pending pages under its three-call cap.
A completed three-page sample used three stub calls, then zero on replay.

Local test records on OpenAF 20261214:

- Graph 24, WikiCross 13, Retrieval V2 70, Dreams 76, Studio 35 and Wiki Manager
  33 passed. The Studio job now includes its existing full rebuild case.
- The six graph upgrade process interruptions, both module path checks and the
  loopback MCP import/update tests passed. Chrome checked the policy control
  and preference saves in light and dark at 1,200 px and dark at 390 px.
  The interactive console reported preserve in a wiki plan. The utility
  accepted both a real preserve pass and a dry run. The separate Studio HTTP
  suite passed 957 assertions including saved preference isolation, preview,
  backup and restore. Its aggregate search check now verifies the three wiki
  IDs registered by the fixture, including the read-only export wiki.
- The full wiki job stopped after 262 passes with a Jedis
  `autoNegotiateProtocol(boolean)` linkage error. Ingestion had 113 passes
  and one failed dry migration assertion about incomplete source ownership.
  The utility suite had eight passes and a missing-source message mismatch.
  Parameter coverage failed on `ingestaccesskey` help. The latter three
  failures also reproduced from a clean archive of `f313a1f`.

## Reproduction

Run from the checkout with OpenAF, the configured `OAF_LC_MODEL`
(`gemma4:31b-cloud`), `OAF_EMBED_MODEL` (`embeddinggemma-2`) and, only for the
independent review, `OAF_MODEL` (`glm-5.3-flash:cloud`). The frozen review and
answer hashes apply to the archived runs. Review fresh output independently.
Use disposable directories and public data only. The commands make model
calls. The scorer itself runs offline.

```sh
unset OAF_MINI_A_WIKI_LEXICAL
export JAVA_TOOL_OPTIONS=-Djava.awt.headless=true
work=$(mktemp -d)
rev=169b952be9e7969238a9f789fff7eb457c386b46
git archive "$rev" docs | tar -xf - -C "$work"
oaf -f tests/graphConnectionBenchmark.js
oaf -f tests/wikiOntologyReview.js
oaf -f tests/wikiOntologyLifecycle.js
for split in tuning held-out; do
  mkdir "$work/$split"
  WIKI_BENCH_SCREEN=true WIKI_BENCH_ROOT="$work/$split" WIKI_BENCH_SPLIT="$split" \
    oaf -f tests/wikiDocumentationBenchmark.js > "$work/$split.log"
done
for mode in graph preserve manage; do
  mkdir "$work/$mode"
  WIKI_BENCH_SCREEN=true WIKI_BENCH_ROOT="$work/$mode" WIKI_BENCH_DREAM="$mode" \
    /usr/bin/time -l oaf -f tests/wikiDocumentationBenchmark.js > "$work/$mode.log"
  du -sk "$work/$mode"
done
mkdir "$work/reduced"
WIKI_BENCH_SCREEN=true WIKI_BENCH_PAIR=true WIKI_BENCH_ROOT="$work/reduced" \
  oaf -f tests/wikiDocumentationBenchmark.js > "$work/reduced.log"
WIKI_BENCH_HEADROOM=true WIKI_BENCH_ROOT="$work/docs" \
  oaf -f tests/wikiDocumentationBenchmark.js > "$work/docs.log"
WIKI_BENCH_PAIR=true WIKI_BENCH_ROOT="$work/docs" \
  oaf -f tests/wikiDocumentationBenchmark.js > "$work/docs-pair.log"
python3 tests/wikiDocumentationBenchmark.py "$work/docs-pair.log" --review

# Re-score archived runs
python3 -B tests/wikiOntologyScore.py
python3 tests/wikiDocumentationBenchmark.py tests/results/wiki-ontology/docs-pair.jsonl \
  --judgments tests/results/wiki-ontology/docs-judgments.json
```

The [raw results](../tests/results/wiki-ontology/) retain per-question answers,
usage, timing, budget counters, source offsets and prompt hashes. The connection
benchmark is a separate fixture with a stub extractor and estimated token cost.
