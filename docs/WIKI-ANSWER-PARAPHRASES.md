# Single-question retrieval and paraphrases

## Protocol

Start from the [cross-page reader](WIKI-ANSWER-CROSS-PAGE.md) in the working
tree on `ab299c3999ca32e86063536dc426fb84499e2b62`. Its retrieval module
had SHA-256 `e72efa216d32379226ef6a514d2d4db01a19891f0ddab62a23a8cc94f123b92c`.
Use the two previous corpora for development only. Measure against
that reader on identical pages, budgets and questions. Do not select
answers or change the reader on the new test set.

Use different Markdown pages at that Git revision. Exclude all previously
benchmarked pages, hidden paths, control pages and duplicate content.
Before any scoring, check the frozen files against the actual V2 index,
access checks, current revisions and passage ranges. Require every
answer anchor to be unique in the nominated file and wholly inside a
single eligible indexed passage. Verify each negative separately.
Keep questions and keys outside the indexing step. Only send the
questions and public documents to the MiniAEval reader.

Use at least 30 individual paraphrases, separate multi-page checks and
negative controls. Require all anchors on the right page, unchanged
citation bindings and no unsupported claims. Retain the five-passage,
32-candidate, 16-query, five-page, 12,000-byte, 3,000 estimated context
token and 2 s limits. Seek five percentage points on fresh single
questions with no aggregate loss on previous corpora or cross-page
questions and paired warm median and p95 within 10%. Report exact
paired tests and any misses. Multiple questions from one manual are
correlated. Timing repetitions do not expand the statistical sample.

## Reader freeze

The selected retrieval module has SHA-256
`48748704b02a254535ec6757a82e9799270e4d5ec41b0fe55f2d2cf0a21fc9d5`.
Use all 32 distinct eligible pages from the new top-level manuals and
the examples, evals and tests trees, with no question-based exclusions.
Compare both changes separately and jointly in one run.

## Second freeze

The first set regressed by one complete answer. It is now development
data. Preserve the first result below. The revised module has SHA-256
`e22486269ab172cd9005e5ad5c48b12e5e8384d0eafa49df72a60406e2f0fb64`.
Apply the same gates to 16 previously unused historical Markdown pages
from local Git objects (521 indexed passages). The manuals describe their
own snapshots, including retired experiments. Treat them as evidence of
what was written at the time, never as current feature documentation.
Use at least 30 individual questions plus pairs and negatives.

## Findings and implementation

On the original two corpora, 69 of 84 eligible individual questions
had complete supporting excerpts. For 13 of the 15 failures the right
page was already in the lexical pool, and for 11 it was cited at the
wrong location. Ten lacked the target passage in the pool and five
lost it during selection. Page recall alone concealed both failures.

* **Keep marginal coverage in the opt-in reader.** The secondary body
  search finds longer passages with different wording. Its hits can have
  a zero native score and previously lost to repeated short mentions.
  Compare up to 16 distinct question fragments, with one extra point
  for a fragment missing from all five leaders. A different page can
  take a weak fifth slot if it beats both two points and that slot's
  count. Preserve dual-supported hits, a unanimous page and duplicate
  suppression. The score uses lexical substrings. It cannot recognize
  arbitrary synonyms and can match incidental strings.
* **Keep bounded example lookup for split instructions.** A question
  about running the test suite found the sentence introducing the
  command. The command itself shared no useful terms. Follow at most
  two short leads to contiguous structured passages in the same section,
  page and revision. Require a two-passage note, agreement of both
  searches on a code introduction, or both leading hits on the page
  introducing a list. Reuse an existing hit when possible. Charge the
  probe before lookup and the query before a new search. Keep separate
  passage IDs and recheck access on materialization. This helped three
  development cases and was neutral on the historical holdout. Its
  standalone generalization remains unproven.
* **Remove broad expansion and aggressive reordering.** Following
  arbitrary nearby structures lost c4, c9 and new9b. Stripping common
  words from the main search lost h4 and new2b. Swapping the weakest
  of two trailing hits lost h3 and new8a. A fallback for questions
  containing multiple conjunctions traded f1-c6 for f1-c10. Keep
  whole-query selection for these. No new settings or dependencies.

The first frozen combination scored **24/39 versus 25/39** on
[32 new pages](../tests/fixtures/wiki-retrieval-v2/answer-paraphrases.json).
It recovered p05 and displaced p16 and p30. In p16 identical headings
would have been deduplicated during citation selection. In p30 all
five leaders already pointed to the right walkthrough. Preserving both
patterns and handling a corroborated list introduction recovered both
losses and p22. That 27/39 result is a regression check only.
The first trial used 8.02/12.32 ms versus 8.14/11.91 ms for individual
questions (warm median/p95). The second freeze was evaluated on
[separate pages and questions](../tests/fixtures/wiki-retrieval-v2/answer-archive.json).

## Final paired results

Each cell counts all required anchors on the expected pages within
five citations. This tests deterministic evidence retrieval. It does
not measure model-generated answer quality. Each arm sees identical
public files and inputs through MiniAEval. The Python scorer checks
passage revisions, page identity, lines, exact UTF-16 excerpts, repeated
results and response size. Timing excludes scoring, graph builds and
indexing. There are five warm observations per question and arm after
one untimed-for-comparison round, three for the 190 recombinations.

| Individual questions | Previous | Examples | Coverage | Both | Gains / losses |
|---|---:|---:|---:|---:|---:|
| Documentation | 52/61 | 52 | 53 | 53 | 1 / 0 |
| Skills, MCP and root, eligible | 17/23 | 19 | 18 | 20 | 3 / 0 |
| First new set, now development | 25/39 | 26 | 26 | 27 | 2 / 0 |
| Historical holdout | 19/36 | 19 | 21 | 21 | 3 / 1 |

The historical change from 52.8% to 58.3% clears the five-point
practical target narrowly. The exact two-sided paired p-value is
0.625. With only four changed outcomes across 16 pages this is weak
evidence of transfer. A descriptive 95% bootstrap interval for the
difference is −5.6 to +16.2 points (Python random seed 19, 10,000
draws of 16 source pages with replacement in first-question order,
pooled question differences, sorted positions 250 and 9,750).
Keep the feature experimental and disabled by default.

Both readers had the same complete cross-page outcomes on documentation
(16/37), the previous mixed corpus (5/22 eligible), recombinations
(87/190), the first new set (3/10) and the historical set (3/10,
9/20 anchors). The old mixed fixture also has three cases depending
on protected AGENTS.md content (new12b, related12, mixed11). Raw counts
including these unchanged failures are 17→20/24 individual and 5/24
paired. Timing includes them. None of the new fixtures use control
pages. All six new negatives returned excerpts with no asserted answer.
This gate does not imply the excerpts themselves were relevant.

### What changed on the holdout

| Question | Effect |
|---|---|
| a07, retrieving a document after uninstall | Recovered the development guide's native download guidance |
| a26, resupplying unchanged memory | Recovered the source identity rule in the review table |
| a33, trusting an old ingestion digest | Recovered the manifest rule |
| a24, inspecting the tree in the Files test | Lost a short bullet at rank five to a graph plan mentioning model tests |

In a separate untimed diagnostic replay the correct page appeared
among candidates on 13 of 15 misses and was cited in eight. In nine
cases the actual passage was absent (a02, a13, a15, a16, a21, a27,
a28, a35, a36). In six it lost at selection (a08, a10, a24, a25, a29,
a32). For instance, “if another writer beats me to the save” describes
a concurrent modification. The lexical search missed the sentence
describing that conflict. Relaxing the page or anchor check would hide
this error. The two-page holdout successes were m01, m04 and m05.

All 16 files are searchable through V2. The independent typed extraction
guard skipped WEB-EXTENSIONS-DEVELOPMENT.md because it contains HTML
script examples. No typed claims were generated on either new corpus.
Restricting the historical score further to the 15 pages also accepted
for typed extraction gives 17/33 to 18/33. This sensitivity check
falls short of five points. The prespecified scope is searchable V2
passages, including documentation with code examples.

### Cost

| Workload | Warm observations per arm | Prior median/p95 ms | New median/p95 ms |
|---|---:|---:|---:|
| Documentation | 525 | 6.90 / 11.55 | 7.04 / 11.99 |
| Previous mixed | 255 | 7.30 / 14.90 | 7.44 / 14.09 |
| Recombined | 570 | 7.79 / 12.92 | 7.76 / 12.76 |
| First set replay | 260 | 7.62 / 11.63 | 7.82 / 11.35 |
| Historical, all | 245 | 7.51 / 13.15 | 7.75 / 13.20 |
| Historical, individual only | 180 | 7.49 / 13.02 | 7.74 / 12.51 |

All final paired timings stayed inside the 10% margin. The historical
mix averaged 3.18 local searches and 11 materialized passages in both
arms. Candidate charges increased from 15.35 to 15.41, serialized
response bytes from 6,762 to 7,025. On the previous mixed set the
example route raised mean local searches from 4.08 to 4.16. No provider
requests, generated tokens or provider charges. No first-call speed
claim is justified because the arms share one warming JVM. The
historical one-edit check matched a full rebuild (10 vs 43 ms).

## Reproduce

Run from the checkout with Git history, OpenAF, Lucene and Python.
The measurements used macOS arm64, OpenAF 20261214, Java 27.0.1.0.3,
Python 3.15.2 and the default English index on 20 December 2026.
The baseline is the previous working tree, including the cross-page
reader. The disposable benchmark disables the two new selectors
independently. The fixtures pin the source objects, including revisions
of removed pages. The evals manual uses `011f7a8` from `origin/evals`.
A shallow or single-branch clone may lack those objects. The
SHA-256 hashes of the two frozen manifests in evaluation order are
`e31baeedb52ce9b15768bd277cb43d415be978e9b6847ae8325b47d5c6a74566`
and `dc0d343df1ba70d696de11c3ed9d0ea347c74a5d2fef4fe8797669db4d1178ca`.

```sh
python3 -B tests/wikiIntegratedBenchmark.py --unseen --check-eligible
python3 -B tests/wikiIntegratedBenchmark.py --historical --check-eligible
python3 -B tests/wikiIntegratedBenchmark.py --paraphrases
python3 -B tests/wikiIntegratedBenchmark.py --paraphrases --fresh
python3 -B tests/wikiIntegratedBenchmark.py --paraphrases --pairs
python3 -B tests/wikiIntegratedBenchmark.py --unseen
python3 -B tests/wikiIntegratedBenchmark.py --historical
python3 -B tests/wikiIntegratedBenchmark.py --historical --diagnose
python3 -B tests/wikiIntegratedBenchmark.py
python3 -B tests/wikiIntegrated.py
(
  unset OAF_MINI_A_WIKI_LEXICAL OAF_MODEL OAF_LC_MODEL OAF_EMBED_MODEL OAF_DECIDE_MODEL MINIA_DISCOVERY_PROFILE MINIA_WIKI_INTEGRATION
  ojob tests/wiki.yaml
  ojob tests/wikiRetrievalV2.yaml
  ojob tests/wikiStudio.yaml
)
```

The two new workloads run preflight automatically before scoring.
Use the diagnostic flag for pool ranks, never for comparing latency.
The scorer emits one bit per required anchor in each CASE row.
Retain existing Markdown, graph IDs and index formats. Disable
`wikiunifiedretrieval` to leave the optional reader or restore the
previous retrieval module from the same integration build to roll
back only these selectors. No index migration or rebuild is required.

## Compatibility checks

The diagnostic run reproduced every historical per-anchor result
across the four arms. The synthetic billing, inventory and support
fixtures retained all 21 expected statuses and all 15 complete support
sets. The integrated suite exercised the real V2 index, separate example
citations, active revisions, restricted budgets, no extra example on
ordinary retrieval, protected final slots, disabled and restricted STDIO,
scripted agent context, loopback investigation and revocation. No live
provider or application calls were made. There was no UI change, browser
test, custom analyzer benchmark or release build.

With the inherited custom lexical configuration unset for the test
processes, Wiki passed 270/270, standalone Retrieval V2 70/70 and
Studio 35/35. These suites overlap. Coverage included navigation,
moves, lint, MCP metadata, source revocation and publication crash
recovery. JavaScript syntax and `git diff --check` passed.
