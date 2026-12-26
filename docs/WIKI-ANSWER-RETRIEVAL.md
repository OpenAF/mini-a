# Answer retrieval follow-up

This report describes the original 16-seed reader. See the
[transfer investigation](WIKI-ANSWER-TRANSFER.md) for subsequent changes,
including the current benchmark and reproduction commands.

## Protocol frozen before candidate trials

Use the working-tree integration described in WIKI-INTEGRATION-REPORT.md on
ab299c3999ca32e86063536dc426fb84499e2b62. Keep the 31-document snapshot,
original questions, exact anchor checks, synthetic fixtures, model-free
reads, permission checks, 32-candidate ceiling, 16 queries, five inspected
pages, five passages, 12,000 bytes, 3,000 estimated context tokens and
two-second target. Count missing, clipped or wrong-page anchors as failures.
Only questions and public repository documents go to the evaluator.

The earlier held-out results are now regression data. Tune on the original
development split, then score all chosen variants together. Freeze the
additional transfer set in tests/fixtures/wiki-retrieval-v2/integrated-transfer.json
(SHA-256 1717a62736f671a553bfc435faaba7d05ce946e9af5708529af78cf0789b719b).
It has 16 answerable questions in nine other manuals and two negative
controls. It is author-curated from the same revision and is not an
independent real-user sample. Do not select or retune variants on this set.

Compare the previous answer behavior, lexical, graph, native ranking,
field weighting and combinations with reduced work. Report per-question
wins and losses, two-sided exact paired sign test, response size, median
and p95 over repeated warm requests. Require intact type proofs and source
ranges, no unsupported promotions or control changes, a five-point gain
and at least 20% lower warm p95 for a practical improvement. Keep the
original paired 95% gate for generalization. Never promote defaults based
on this small screen.

## Diagnosis

The earlier documentation result measured retrieval of exact source spans.
It did not test a model's ability to answer from paraphrases. None of the
31 pages produced a typed declaration under the conservative manual grammar.
The reader therefore depended on V2 passages. No source-specific vocabulary
or model was added to compensate.

Two mechanisms lost evidence. The first is candidate generation. The old
title and heading boosts were both twice the prose weight. For example,
repeated headings pushed the correct option row out of the first 32 hits
on development question q01. Consuming all 32 candidates also left no room
for graph or structural follow-ups. The second is selection. After BM25,
the previous selector used substring coverage, novelty and page penalties.
It gave a question word the same coverage weight as a rare identifier.
The correct q05 quickstart command was second in the lexical pool but
absent from the citations. The same happened to the first-ranked rollback
command in q16. Simply increasing the final excerpt length cannot fix that.

The selector repeatedly rescored the remaining pool, checked duplicates
against earlier choices, and resolved every posting on a selected page
before a binary search needed a handful of positions. On the ten warm
requests retaining diagnostics in the initial trace, median selection took
40.39 ms versus 4.71 ms for Lucene. Other requests omitted timing fields
to retain evidence under the output budget.

The original 12 regression questions require 15 source anchors. The
diagnostic replay separates candidates that never reached the lexical
pool from those lost before final display.

| Required anchors | Previous | Revised |
| --- | ---: | ---: |
| Absent from lexical pool | 6 | 5 |
| In pool, missing from final citations | 5 | 1 |
| Cited with exact page and text | 4 | 9 |

The revised reader also found one side of q13, which still counts as a
failed question. For q12 the required revision passage entered at rank 16
and missed the final five. For q09, q10 and q11 the target never reached
the lexical pool. On the 21 original questions, 63 warm diagnostic reads
admitted 69 graph candidates across repetitions versus zero previously.
This measures available traversal capacity. The recovered anchors also
appeared in lexical hits, so there is no evidence for attributing the
gain to graph expansion.

## Changes retained

* Only the opt-in primary Wiki answer path uses new weights. Prose retains
  weight 1, title gets 0.25 and heading gets 0.5. Keep BM25 ordering with
  the bounded graph contribution. Explicit Lucene syntax retains its old
  behavior. Ordinary search and federated retrieval keep their selector.
* Start with 16 lexical candidates and resolve structural support postings
  on demand within the request. The full 32-seed combination had identical
  complete-anchor scores and higher median latency. Keep the smaller seed
  count. This leaves room for context and graph expansion without increasing
  any ceiling. It does not guarantee a graph neighbor will qualify.
* For typed reads, reconstruct declarations and hashes once per authorized
  page from the current pinned body in source order. Compare all rows with
  the derivative and recheck access and pending changes before admission.
  No cross-request answer cache, new provider, index format or migration.
* Drop the field-only and ordering-only alternatives as standalone choices.
  No public tuning switches. Roll back by disabling `wikiunifiedretrieval`
  or reverting this reader change. The existing state remains readable.

## Results

19 December 2026, Darwin arm64, OpenAF 20261214, Java 27.0.1.0.3. The matrix
rotates the seven methods against the same indexed Wiki in one JVM. The
previous answer control runs the original passage path and envelope on
the same questions. The native variant uses the old weights, new ordering,
lazy posting lookup and 16 seeds. Fields uses the new weights alone.
Combined32 keeps 32 seeds with the new weights, ordering and lazy lookup.
All arms used zero model calls, zero investigative calls and zero spend.

| Reader | Development /6 | Original regression /12 | Transfer /16 | Warm p50 / p95 ms | Mean bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lexical | 2 | 4 | 10 | 50.81 / 94.10 | 4,127 |
| Graph | 2 | 4 | 10 | 50.94 / 93.97 | 4,122 |
| Previous answer | 2 | 4 | 10 | 52.17 / 95.91 | 6,740 |
| Fields | 2 | 4 | 10 | 53.53 / 348.36 | 7,205 |
| Native | 2 | 5 | 7 | 7.17 / 10.84 | 5,305 |
| Combined32 | 5 | 7 | 10 | 10.67 / 12.63 | 5,836 |
| Revised answer | 5 | 7 | 10 | 7.07 / 11.13 | 5,846 |

Each reader saw 39 prompts once plus three warm repetitions, giving 117
warm samples. Timings cover the in-process read. They exclude indexing,
client transport and model generation. Method order affects cold starts.
The previous and revised answers share an envelope. Lexical and graph
control sizes count only the normalized passage projection. Median answer
latency fell 86.4%, p95 fell 88.4% and mean response bytes fell 13.3%.
All repetitions returned stable citations. Revised answer excerpts matched
their source text at the cited UTF-16 offsets. The harness also checked
page and revision bindings and reader budgets.

| Split | Recovered | Lost | Two-sided paired p |
| --- | --- | --- | ---: |
| Development | q01, q03, q05 | none | 0.25 |
| Original regression | q14 Dream overview, q15 lexical grounding, q16 rollback | none | 0.25 |
| Transfer | t13 iframe goal handoff | t14 deferred MCP connections | 1.00 |

The original regression gain was 25 percentage points. The fresh sample
showed no overall gain. Neither establishes statistical superiority. The
speed gate passed, the independent quality gate remains unmet. Keep this
feature opt-in. The original q09–q13 misses remain, including both
cross-page questions and both paraphrases. Four negative controls produced
labeled excerpts and one returned unknown. None produced a supported claim.
A relevant passage alone does not establish a correct answer.

The three synthetic fixtures kept 21/21 statuses and 15/15 exact support
sets. Warm integrated p50/p95 was 2.24/6.88 ms on billing, 2.01/7.83 ms on
inventory and 2.30/7.25 ms on support. Inventory remained above the earlier
20% p95 margin against its graph control (5.98 ms). These small fixtures
are sensitive to scheduling.

## Reproduce from the checkout

The benchmark reads revision `169b952be9e7969238a9f789fff7eb457c386b46`
from local Git. It uses disposable Wiki directories and removes provider,
Discovery and lexical overrides from the evaluator process. Run the matrix
in isolation for timing. The diagnostic command prints the original lexical
pool ranks and citation outcomes by question, with extra tracing overhead.

```sh
python3 -B tests/wikiIntegratedBenchmark.py --docs --matrix --transfer
python3 -B tests/wikiIntegratedBenchmark.py --docs --diagnose
python3 -B tests/wikiIntegrated.py
```

The runner uses MiniAEval, with scoring outside the executor. The five
answerable synthetic questions per domain include the contradiction with
both required sources. Documentation scoring requires **every** expected
anchor in the correct file for a success. Trials with repeated questions
verify stability and latency. They do not increase the statistical sample.

Use the default lexical setup for the repository regression suites. This
checkout inherited `OAF_MINI_A_WIKI_LEXICAL`. An explicit operator override
still applies in normal use. To run these tests without changing a profile
or affecting other processes, use a subshell.

```sh
(
  unset OAF_MINI_A_WIKI_LEXICAL OAF_MODEL OAF_LC_MODEL OAF_EMBED_MODEL OAF_DECIDE_MODEL
  unset MINIA_DISCOVERY_PROFILE MINIA_WIKI_INTEGRATION
  ojob tests/wiki.yaml
  ojob tests/wikiRetrievalV2.yaml
  ojob tests/wikiStudio.yaml
)
```

## Compatibility results

Under default lexical settings, Wiki passed 270/270, Retrieval V2 passed
70/70 and Studio passed 35/35. These jobs share some cases. They include
publication and recovery, structural context, graph expansion, navigation,
moves, lint and restricted MCP behavior. The benchmark runner already
excluded inherited `OAF_*` settings before this change, so the difference
between test environments does not explain the paired retrieval gains.

The focused integration suite passed. It compares ordinary V2 evidence
before and after a question on the same manager, checks explicit Lucene
syntax and applicability, and exercises stale evidence, tampered state,
future versions, edits, move/delete, Dream preservation, STDIO surfaces,
multiple linked runs, session replay and investigation revocation. No
browser presentation changed in this follow-up. No live model or external
provider was exercised.

With the machine's inherited lexical override in place, the original
archived checkout and revised Retrieval V2 suite both recorded 53 passes
and the same 17 failing test names. The custom configuration remains
untouched. This comparison checks for new failing cases under that override,
without claiming that the existing override failures are resolved.
