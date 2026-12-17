# Wiki retrieval candidate evaluation

## Evaluation contract

Frozen source and baseline commit: `169b952be9e7969238a9f789fff7eb457c386b46`. Extract
the top-level Markdown files under `docs/` from that commit, preserving their bytes
and relative names. Run filesystem retrieval V2 with the default analyzer and
an explicitly built deterministic semantic graph with lexical reconciliation.
Lexical and graph-assisted controls differ only in graph expansion. All variants
use the same source, model and prompt, with temperature zero and one answer call
per query. No web, shell, or repair tools are available to the answer model.

Use the reviewed evidence anchors and expected claims in
`tests/fixtures/wiki-retrieval-v2/documentation-questions.json`. Tune only on
the tuning split. Hold out the remaining questions and score them by paired question.
The important class for a correctness lift is paraphrase discovery. Score an
answer as grounded only if all required claims are correct, every required claim
has an eligible citation, and there are no unsupported material claims. For
unanswerable questions, grounded success requires explicit abstention. Score
retrieval evidence against source anchors independently of generation.

For retention, require at least a five-point grounded improvement overall or
in paraphrase discovery, or 20% lower amortized cost per correct answer with
at most a one-point grounded loss. Require paired 95% support for a benefit and
no material aggregate quality regression. The per-request retrieval ceiling is
2 seconds, 32 candidates, 16 queries, 32 inspected pages, 16,000 bytes, 4,000 estimated
tokens and five evidence records. Allow at most a 20% increase in warm end-to-end
p95, 128 MiB extra peak process RSS and 100 MiB extra derived disk on this corpus.
The reference volume is 1,000 queries and 10 edited pages per month, amortizing
initial indexing over 12 months. A cost claim requires measured usage and stated
unit costs. Citation integrity, evidence access, compatibility and crash recovery
are hard gates for any implementation that advances beyond the experiment.

Compare lexical, graph, each feature added to graph, the three pairwise combinations,
and all three together. The pairs are also the leave-one-out ablations. Compare
fixed detail and adaptive detail with the same discovery routes. Report separately
by split and category. Report missing usage, cold starts, warm repeats, duplicate
model inputs, and any unmeasured hard gates. This corpus is a screening workload
for technical documentation. A small or inconclusive result does not qualify a
runtime change.

See also the [ontology and Dream follow-up](WIKI-ONTOLOGY-SCREEN.md).

## Decision

| Candidate | Decision | Held-out evidence |
| --- | --- | --- |
| Hierarchical community summaries | REMOVE | 6/14 grounded, tied with graph. Removing summaries from the full bundle preserved 8/14 and slightly reduced delivered context. Six extra generation calls used 9,218 reported tokens on the held-out setup. |
| Independent concept discovery | REMOVE | 8/14 grounded versus 6/14. Two gains and zero losses give +14.3 points (approximate paired 95% CI −23.0 to +44.0, exact McNemar p=0.50). The important paraphrase class showed no gain. Standalone p95 was 834 ms versus 601 ms for the paired graph control. |
| Adaptive detail | REMOVE | 6/14 grounded and 5.5% fewer estimated context tokens versus graph. With both discovery routes enabled, adaptive and fixed detail each scored 8/14 and adaptive cut estimated context by 3.9% (paired bootstrap 95% CI 0% to 12%). |
| Current lexical and graph-assisted retrieval | KEEP | Both delivered 6/14 grounded at the predeclared ceiling. The final control replay reproduced all 28 prompt hashes with the original runtime paths. |

Runtime code and the packaging manifest contain no experiment. The screening
implementations are available in the separate replay bundle alongside raw
results, reviewer judgments and the maintenance probe. The screen did not
qualify an automatic migration or a production rollout.

## Corpus and methods

The corpus is 31 public documentation pages. The fixture has seven tuning
questions and fourteen held-out questions, two per held-out category. Each
answerable question includes a checked source anchor and a claim checklist.
One reviewer read answers and the cited spans, including alternate valid
sources. Strict scoring requires all requested parts. For example, explaining
browser session storage without explaining how to initiate the signed handoff
does not satisfy that paraphrase. Evidence recall counts the annotated anchors
and can be lower than answer correctness when an alternate passage supports
a claim. The unmatched-excerpt count is an upper bound on irrelevant context
because it also counts useful corroboration and structural support.

OpenAF 20261206 ran on macOS arm64 with Java 27.0.1.0.3. All arms used the
filesystem V2 English analyzer with synonyms, shingles, n-grams, expansion and
feedback off, equivalent to explicitly passing `wikilexical: {}` to the manager.
The graph contained 3,107 nodes and 7,348 edges. Ollama served
`gemma4:31b-cloud` (tag digest prefix `c382fbfbc73b`) through `OAF_LC_MODEL`
for both summaries and answers, with temperature 0 and a 320-token generation
option. It served `embeddinggemma-2` (digest prefix `eaff2253e2ba`, 768
dimensions) through `OAF_EMBED_MODEL`. Main and decision models were unused.
Tag digests describe the local model manifests. The cloud backend itself
could not be pinned. Repeating an identical prompt across runs sometimes
changed the wording even at temperature zero.

The screen captured intermediate Louvain partitions, then used six compact
revision-bound summaries as page discovery hints for overview questions.
Concept discovery scored 2,347 grounded concept vectors independently of
lexical hits, with a threshold and bounded top-five selection. Both routes
fetched exact original passages under the existing collector. Generated
summaries never entered the answer prompt. The adaptive route used a
confidence-based two- or three-passage cutoff for simple questions and the
existing structural support reader. It screened reduced presentation detail
after candidate discovery. It did not measure savings from a staged
catalogue lookup, adaptive code-window growth, or provider-call suppression.

Arm order rotated by question. Identical prompts within a question shared one
generation. Per-arm token totals and end-to-end times attribute the measured
generation to each matching arm. Retrieval was measured per arm. Embedding
query time was charged once per embedding arm using the shared measured
duration. The resulting latency distribution is a paired estimate from real
calls, with timing reuse for identical prompts. It does not measure concurrent
service load. All experiments used a single local wiki and the tested
paraphrases did not establish gains on a zero-lexical-candidate population.

## Held-out results

The lexical and graph controls produced identical evidence. At 32 candidates,
lexical materialization exhausted the shipped graph control's room for
expansion. In a post-hoc sensitivity replay with five of those same slots
reserved for existing graph expansion, the graph attempted 58 expansions and
scored 7/14. That replay explains the default comparison's limitation and
narrows the observed gap to the concepts arm. The sensitivity run did not
change the prespecified retention decision.

| Arm | Grounded / 14 | Recall | Correct cited responses | Unmatched excerpts / query | Estimated context tokens / query | Retrieval p50/p95 ms | End-to-end p50/p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lexical | 6 | 33.3% | 7/8 | 4.71 | 1,183 | 49/312 | 522/749 |
| Graph | 6 | 33.3% | 7/8 | 4.71 | 1,183 | 44/85 | 517/601 |
| Communities | 6 | 33.3% | 7/8 | 4.71 | 1,169 | 45/86 | 516/604 |
| Concepts | 8 | 45.8% | 11/11 | 4.57 | 1,079 | 148/285 | 623/834 |
| Adaptive only | 6 | 33.3% | 7/8 | 4.50 | 1,118 | 46/112 | 520/600 |
| Fixed detail, both discovery routes | 8 | 45.8% | 11/11 | 4.57 | 1,103 | 146/255 | 613/708 |
| Full minus concepts | 6 | 33.3% | 7/8 | 4.50 | 1,103 | 44/66 | 493/615 |
| Full minus communities | 8 | 45.8% | 11/11 | 4.36 | 1,036 | 147/244 | 615/947 |
| Full adaptive bundle | 8 | 45.8% | 11/11 | 4.36 | 1,060 | 146/212 | 609/698 |

Every held-out arm abstained on both unanswerable questions. All 618 delivered
source ranges passed raw text, revision, line and character validation.
Complete grounded citations on answerable questions were 4/12 for lexical,
graph, communities, adaptive and full minus concepts, and 6/12 for each
concept-enabled arm. The gains were worker authentication settings and the
rollback preview command. Overall tuning results were 4/7 for controls and
arms without concepts and 5/7 for arms with concepts.

| Held-out category | Lexical, graph, communities, adaptive, full minus concepts | Concepts, fixed, full minus communities, full |
| --- | ---: | ---: |
| Exact identifier | 1/2 | 2/2 |
| Paraphrase | 0/2 | 0/2 |
| Cross-page reasoning | 0/2 | 0/2 |
| Overview | 0/2 | 0/2 |
| Code and prerequisites | 1/2 | 2/2 |
| Version and applicability | 2/2 | 2/2 |
| Unanswerable | 2/2 | 2/2 |

## Cost, lifecycle and limits

- Initial indexing on the cold experiment took 2.03 seconds, and deterministic
  graph construction took 4.45 seconds. Cold concept indexing took 111.1
  seconds and 2,347 reported calls (200,917 embedding input tokens). Reloading
  those H2 entries for held-out queries took 2.0 seconds, with 2,347 hits and
  zero indexing calls. The held-out queries added 14 calls and 296 input tokens.
  A warm rerun of tuning reused the seven cached query vectors without calls.
- Held-out generation made 34 actual answer calls after prompt reuse, with
  39,171 prompt and 1,228 completion tokens. It also made six summary calls.
  No benchmark retry or provider failure occurred in the scored splits.
  End-to-end p95 for the fresh-process graph repeat was 848 ms, illustrating
  latency variation at this sample size. The paired primary run remains the
  comparable measurement.
- The complete held-out experiment peaked at 3.55 GiB process RSS versus
  2.05 GiB for the fresh control rerun. These are JVM-wide peaks and cannot be
  attributed to one function. The 60.0 MiB H2 file was additional disk storage.
  The fresh serving index and graph together occupied about 9.1 MiB.
- At the reference volume, answer-model usage was 2,897 reported tokens per
  grounded graph answer, 2,062 for concepts and 2,755 for adaptive alone.
  Concept indexing amortization adds 16.7 embedding input tokens per query
  over 12 months. A fresh query averaged another 21.1 embedding input tokens.
  Full recurring edit cost, billing rates, local energy and billed amortized
  cost per correct answer were unavailable. The answer-token comparison
  excludes maintenance and cannot satisfy the cost gate.
- The separate Dream graph probe on disposable copies of the real corpus
  took 5.23 seconds initially, 2.01 and 1.57 seconds for unchanged repeats,
  1.87 seconds after one edit, and 2.09 seconds after deleting the page.
  All made zero reported provider calls. Both unchanged stock Dream runs
  updated the graph file. Candidate persistence, selective summary refresh,
  resumable vector maintenance, and candidate-level permission changes were
  outside the screen, so no candidate passed the lifecycle hard gates.

## Replay and baseline validation

Run the retained baseline harness from the repository root with a disposable
corpus. The scorer emits per-category evidence recall, correctness, citations,
latency, usage, paired confidence bounds and bootstrap intervals. Scoring a new
live run requires reviewing its own answers with `--review`. The archived
judgments apply to the exact prompt and response hashes they record.

```sh
rev=169b952be9e7969238a9f789fff7eb457c386b46
work=$(mktemp -d)
git archive "$rev" docs | tar -xf - -C "$work"

# Set OAF_LC_MODEL to the same Ollama model/configuration for live answers.
WIKI_BENCH_ROOT="$work/docs" WIKI_BENCH_SPLIT=held-out \
  oaf -f tests/wikiDocumentationBenchmark.js > "$work/control.log"
python3 tests/wikiDocumentationBenchmark.py "$work/control.log" --review

# Set WIKI_BENCH_ANSWERS=false for a retrieval-only replay.
```

For all experimental arms, use `candidate-replay.js` from the replay bundle in
place of the baseline script and set `OAF_EMBED_MODEL` as well. Run
`WIKI_BENCH_SPLIT=tuning` first on a clean disposable corpus, then
`WIKI_BENCH_SPLIT=held-out` on the same corpus for the warm index replay.
Set `WIKI_BENCH_BASELINE_ONLY=true WIKI_BENCH_GRAPH_HEADROOM=true` to reproduce
the separately labeled sensitivity control.

| Baseline check | Result |
| --- | --- |
| `ojob tests/graph.yaml` | 24 PASS records, including 71 reconciliation and 40 implicit-link assertions |
| `ojob tests/dreams.yaml` | 75 PASS records |
| `ojob tests/wikiRetrievalV2.yaml` | 70 PASS records, including existing permission and mixed V1/V2 reader coverage |
| `python3 tests/graphUpgradeRecovery.py` | Six abrupt-process recovery boundaries passed |
| `ojob tests/wiki.yaml` | 262 PASS records, then a Jedis `autoNegotiateProtocol(boolean)` linkage error in the Falkor section. Full suite verification is incomplete. |

For the default test configuration above, launch jobs with
`env -u OAF_MINI_A_WIKI_LEXICAL JAVA_TOOL_OPTIONS=-Djava.awt.headless=true`.
The first pass inherited a local lexical override and hit Lucene clause
limits on ordinary questions. The clean baseline suite and all scored runs
used the default analyzer configuration. Candidate serving across mounts,
permissions during publication, remote deployment and mixed candidate
artifact versions were not qualified.
