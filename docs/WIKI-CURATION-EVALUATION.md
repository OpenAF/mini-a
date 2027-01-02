# Does ontology curation improve retrieval?

## Phase 5 results

After the reviewer rejected OutdatedChart, Mini-A answered the Launch
question with VHF and Pilot, citing lines 11 and 13 separately. The same
change recovered Guard for the Lathe question. Fallback excerpts now omit
recognized rejected and replaced lines on the edited page. Search still
returns the source. These decisions cannot establish a replacement as fact.

The [new run](../tests/results/wiki-ontology/curation-recovery.json) and
[Phase 4 run](../tests/results/wiki-ontology/curation.json) have identical
input hashes. The harbour questions informed this fix, so the repeat measures
regression coverage. A fresh holdout would be needed to estimate generalization.

| Harbour configuration | Correct | Exact positive answers | Relevant / cited lines | Recall | Answers with obsolete excerpts | Mean estimated tokens | Median / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Phase 5 without edits | 10/14 | 5 | 9/13 | 9/9 | 3 | 424.9 | 1.94 / 5.38 |
| Phase 4 fully curated | 13/14 | 5 | 7/7 | 7/9 | 7 | 512.4 | 3.24 / 7.16 |
| Phase 5 fully curated | 14/14 | 6 | 9/9 | 9/9 | 0 | 529.6 | 2.58 / 8.82 |

**Keep both changes.** Full curation recovered one additional exact positive
answer and cleared obsolete excerpts on all seven previously affected questions.
The cost rose by 17.2 estimated tokens per question compared with Phase 4.
Separate citations preserve exact source ranges. Timings vary between runs.
The current comparison against no edits gives four wins and no losses
(two-sided exact McNemar p = 0.125). Workshop scored 9/9. All six documentation
controls retained their anchors and their partial flags.

Across all 16 combinations the scorer checks each active rejection and
correction against every excerpt. Partial curation can still expose lines
that the reviewer has yet to retire. The check covers exact fixture lines,
and cannot detect paraphrases. Removing the taxonomy additions from the full
configuration left the same scores and token estimates. Keep taxonomy for
editing and review without a retrieval boost.

## Phase 4 findings before recovery

Curation helped Mini-A stop asserting retired facts. It did not recover more
complete positive answers. On the 14 held-out harbour questions, the fully
curated wiki scored **13/14** versus **10/14** without edits. All three gains
were correct abstentions. Both configurations produced five exactly correct
positive answers. Three wins and zero losses give a two-sided exact McNemar
p-value of 0.25. The small, deliberately targeted fixture does not establish a
general accuracy improvement.

### Where the extra context went

The source says Launch requires VHF, OutdatedChart and Pilot. A reviewer
approved suppressing OutdatedChart. When asked what requires OutdatedChart,
Mini-A correctly stopped claiming that Launch does. When asked what Launch
requires, the baseline included all three targets and the curated reader
withheld the whole answer. Neither returned the exact remaining pair. Separate
questions about VHF and Pilot still succeeded.

This matters because the typed answer and the evidence sent to the agent are
different measures. [The proof check](../js/wiki/mini-a-wiki-ontology.js)
abstains when any matching claim is ineligible. Search can still return the
original Markdown. [The agent](../js/core/mini-a.js) includes the response
when it has citations, even for an unknown answer. On **7/14** curated
questions the excerpts contained at least one obsolete line, up from **3/14**.
Counting only correct responses with no obsolete excerpt leaves **7/14 in
both configurations**. This measures exposure, not whether a model repeats
that text.

### Held-out results

The baseline uses the automatic page ontology. Reject and correct apply
manual decisions to existing statements. Taxonomy adds manual vocabulary and
relationships. Assisted adds a maximum cardinality rule per source and
approves a specific suppression from each suggestion queue.

| Configuration | Correct / 14 | Relevant / cited proof lines | Mean estimated tokens | Median ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 10 | 9/13 | 424.9 | 2.06 | 5.51 |
| Reject | 11 | 9/12 | 463.1 | 2.22 | 6.03 |
| Correct | 11 | 9/12 | 434.9 | 2.24 | 5.99 |
| Reject + correct | 12 | 9/11 | 473.1 | 2.24 | 6.17 |
| Taxonomy | 10 | 9/13 | 424.9 | 2.12 | 6.31 |
| Reject + taxonomy | 11 | 9/12 | 463.1 | 2.18 | 6.19 |
| Correct + taxonomy | 11 | 9/12 | 434.9 | 2.27 | 6.35 |
| Reject + correct + taxonomy | 12 | 9/11 | 473.1 | 2.23 | 6.10 |
| Assisted | 11 | 7/9 | 464.2 | 2.28 | 6.99 |
| Reject + assisted | 12 | 7/8 | 502.4 | 2.55 | 6.69 |
| Correct + assisted | 12 | 7/8 | 474.2 | 2.58 | 7.12 |
| Reject + correct + assisted | 13 | 7/7 | 512.4 | 3.19 | 7.00 |
| Taxonomy + assisted | 11 | 7/9 | 464.2 | 2.29 | 7.41 |
| Reject + taxonomy + assisted | 12 | 7/8 | 502.4 | 2.59 | 7.05 |
| Correct + taxonomy + assisted | 12 | 7/8 | 474.2 | 2.45 | 7.41 |
| Reject + correct + taxonomy + assisted | 13 | 7/7 | 512.4 | 3.24 | 7.16 |

The combined configuration needed about 21% more estimated context tokens
per held-out question. The complete review log occupied 4,789 bytes and
took 541 ms to prepare locally, excluding human review time. Timings are
descriptive measurements on one Apple silicon Mac with OpenAF 20261214.
Each held-out timing distribution contains 42 warm calls.

Positive proof precision rose from **9/13 to 7/7** relevant lines. Recall fell
from **9/9 to 7/9**. The mixed-target question accounts for both missing lines.
All returned citations, including search excerpts, matched their original
source ranges. This source-integrity check does not imply that every citation
is relevant or up to date.

The nine workshop development questions went from 5/9 to 8/9. All six
documentation controls retained their expected citation anchors in every
configuration. These are previously used questions against four selected
files at a pinned Git revision. All six carried the partial flag. This is a
small regression check, not a fresh documentation benchmark.

### Decisions

* **Keep rejection and correction as evidence controls.** Each withheld one
  retired harbour answer. A replacement supplied by a reviewer has no
  independent documentary support. Do not treat it as a new verified answer.
* **Keep taxonomy for editing and constraint review.** Adding names, aliases,
  classes, a custom predicate and a range constraint produced no retrieval
  gain alone or in combination. There is no case here for giving manual
  taxonomy a ranking boost.
* **Keep explicit approval for suggested suppressions.** It prevented one
  obsolete reverse answer. The reviewer was scripted to choose the retired
  target. This does not measure reviewer accuracy or justify automatic
  selection. Before expanding its use for answers, evaluate whether remaining
  valid targets can be returned with exact citations and whether obsolete
  fallback excerpts can be identified without hiding counterevidence.
* **Keep the existing proof boundary.** No manual-only entity, alias, correction
  or class was promoted to a cited fact. No retrieval promotion or new model
  call was introduced by this evaluation.

## Reproduce

From the checkout root, with OpenAF on PATH and Git object
`169b952be9e7969238a9f789fff7eb457c386b46` available locally, run

```sh
python3 -B tests/wikiCurationBenchmark.py > /tmp/wiki-curation.json
```

The [fixture](../tests/fixtures/wiki-retrieval-v2/curation.json) defines the
source pages, reviewer instructions and separate grading key. The
[Python supervisor](../tests/wikiCurationBenchmark.py) reads pinned controls
from [the documentation fixture](../tests/fixtures/wiki-retrieval-v2/answer-generalization.json).
It removes model and wiki overrides from the child environment. The
[OpenAF driver](../tests/wikiCurationBenchmark.js) receives pages, review
instructions and questions without expected answers. It uses a fresh temporary
filesystem wiki and V2 index. A long-lived reader and a reopened WikiOps reader
must agree on the snapshot and edge order. Each edit passes through the real
confirmed writer. The test switches the resulting logs outside the timed
interval on the same index and verifies that all source bytes remain unchanged.

All 16 combinations of four factors run on the same 29 questions. The first
pass records outputs and warms the reader. Three timed repeats rotate and
reverse configuration order. All 1,856 calls must return identical response
digests within each question and configuration. The paired test uses distinct
questions, never timing repetitions. Latency measures the local answer call,
excluding setup, log switching, scoring and model inference. The token estimate
uses the V2 convention of UTF-16 length divided by four, rounded up, on the
serialized result when citations are present, otherwise zero. It excludes
prompt framing. Provider usage was zero.

A typed hit requires the expected status, exact page and proof line set and
no partial flag. For a retired fact without independent replacement evidence,
the expected status is unknown. Every supported claim and numbered answer
must reconstruct from the cited line. For search excerpts the scorer checks
page, revision, line metadata and UTF-16 slices. Documentation controls require
all named anchors in the cited excerpts. The [current machine-readable results](../tests/results/wiki-ontology/curation-recovery.json)
include per-question comparisons, per-configuration hit vectors in fixture
order, cost measurements, runtime versions and source hashes.
