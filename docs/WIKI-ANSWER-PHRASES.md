# Phrase paraphrases in Wiki answers

## Evaluation protocol

Start with retrieval SHA-256 `640ec1b284cbd6e2f41d982b3aa3ee2dc2f4b24bf5245453415469a1ea9a337b`
from the [vocabulary study](WIKI-ANSWER-VOCABULARY.md).
The first frozen candidate is `7dc4f621ce4c3502b84c7a6d86ec5383048576c928f91b1f363d864d38bd3abd`.
Both are working-tree versions on `ab299c3999ca32e86063536dc426fb84499e2b62`.
Use the older historical misses and the earlier corpora for development.

Evaluate two independent domains from previously unused local Git
objects. Select all direct Markdown pages in the oafp documentation's
docs directory between 1,500 and 40,000 bytes and all Markdown pages
under the nAttrMon documentation's docs directory between 1,500 and
20,000 bytes. Use exclusive bounds and exclude index pages. Reject
reused paths or file contents before scoring. Author questions after
freezing the reader. Include at least 18 individual questions in each
domain, at least two thirds without a literal product, function or
option name, plus paired questions and negatives. Score required excerpts
by source path and anchor under the existing budgets. Use the same
five-point practical target and 10% warm median and p95 margin.

Compare the prior reader, candidate retrieval alone, passage selection
alone and the combination. Run the prior replays with the same
candidate, query, citation and context budgets. Report exact paired
differences and separate unseen results from development gains.
Ground-truth excerpts and scoring run outside MiniAEval. No live
providers are involved.

The first frozen phrase rules matched none of the 40 individual
questions in the two fresh corpora. Those two results are preserved.
Treat the corpora as development data for the revision to lexical
coverage. Extend the existing concurrency and omission cues and add
one continuation phrase. The latest candidate is frozen at
`32e96125bd383771a4bbca4c502e2851b7395ce2692639d619b13fae5a3fc40a`.

Use every Markdown page under docs in the core nAttrMon repository
at `b914438572dd187e4c19efa477419daa4dded5c8` for one final check on
conditions and failure handling. Keep at least 18 individual questions,
at least two thirds descriptive, plus pairs and unknown controls.
This is a focused holdout on a related domain. Report it separately.
Apply the same disjointness, citation, cost and timing checks.

## The 13 historical misses

Ranks are one-based passage positions from the diagnostic replay.
A dash means the expected passage was absent from the lexical pool.
The complete answer score uses the cited excerpt and therefore includes
selection and citation clipping.

| Case | Expected evidence | Prior pool rank | Revised result |
|---|---|---:|---|
| a02 | Operations that modify documents run one at a time | — | Miss |
| a08 | Save succeeds after the host persists a revision | 8 | Miss |
| a10 | Cancellation preserves the last committed document | 9 | Recovered |
| a15 | Command starts a workspace without a language model | — | Miss |
| a16 | A concurrent writer causes a conflict with reload or save-copy options | — | Recovered |
| a21 | Missing judge configuration falls back to substring matching | — | Miss |
| a25 | Exhausting the protected request budget stops dispatch | 11 | Miss |
| a27 | Resuming a graph task uses a new invocation budget | — | Recovered |
| a28 | The old graph remains available during an incomplete rebuild | — | Miss |
| a29 | Refreshing one URL must not prune other ingested URLs | 6 | Miss |
| a32 | Force mode respects signatures on edited pages | 10 | Miss |
| a35 | The baseline measurement used Lucene 10.5.0 | — | Miss |
| a36 | The repeat harness discovers test module exports dynamically | — | Miss |

Eight of 13 expected passages were absent from the candidate pool
and five were present but uncited at the start of this iteration.
The two earlier recoveries explain the difference from the original
15-miss breakdown. The combined reader recovered a10, a16 and a27,
with zero lost answers on this development set. The exact paired
two-sided p-value is 0.25. For a16 the phrase boost brings the relevant
passage into the pool and citation selection admits it. For a10 the
correct passage was already available, but reaching the top of the
supplementary list enables selection. For a27 candidate retrieval
suffices. The excess-context question a25 lost a candidate that was
already outside the citation budget. The old-graph question a28 gained
a candidate without gaining a citation. Candidate recall and answer
coverage can move independently.

## Implementation and experiments

The body branch of an eligible English single question can match one
family of up to three documentation phrases. Lucene boosts their
occurrence in the existing supplementary query. The prose match
remains required. The whole-question query, configured glossary rules,
explicit field syntax and cross-page query branches retain their
existing behavior. No additional index field, query round, model
provider or public option is needed.

After access and applicability filtering, the renderer can give the
fifth passage position to one of the first two supplementary hits
when its text confirms the phrase and the first four lack it. The
first four positions keep their order and the sole additional passage
from a represented source is protected. Normal revision checks,
duplicate handling and citation clipping still apply. Phrase cues
affect relevance without creating claims or expanding read authority.

Retain the phrase boost with fifth-slot selection for the three
historical recoveries. The initial false-positive-prone version with
single-word boosts lost p05, a long passage about warming new
documents in semantic search. The action-and-condition variant
regressed the historical and skills results. Widening the
supplementary pool from eight to ten displaced h7 and new8b on
development replays. Those three variants were removed. The final
phrase associations remain bounded and domain coverage is limited.

### Individual and paired results

| Evaluation | Prior | Candidate boost only | Selection only | Combined |
|---|---:|---:|---:|---:|
| Historical, first candidate | 23/36 | 24/36 | 23/36 | 26/36 |
| Monitoring, first unseen trial | 11/20 | 11/20 | 11/20 | 11/20 |
| Data processing, first unseen trial | 11/20 | 11/20 | 11/20 | 11/20 |
| Conditions, final unseen trial | 15/20 | 15/20 | 15/20 | 15/20 |

The monitoring set had 41 eligible pages and 453 indexed passages
after excluding three paths used in the earlier tutorial corpus.
The data-processing set had 16 pages and 404 passages. The first
candidate matched none of their individual question phrases.
After revision, the monitoring replay rose to 12/20 when the
concurrency cue recovered m01, a descriptive question about overlapping
plug runs. The processing replay stayed at 11/20.

The final unseen conditions set had 10 pages, 198 indexed passages
and 28 eligible anchor references. It tied at 14/19 descriptive
and 1/1 named individual questions. Both readers scored 1/4 on the
paired questions including 5/8 individual anchors. Both returned
excerpts without factual assertions on the two negatives. All four
arms produced identical complete-answer bits on this holdout.
The remaining misses were c01, c06, c07, c15 and c19.
Six individual questions matched a phrase family before other route
conditions were applied. The pairwise gain was zero, below the
five-point practical target. These results establish specific
historical recoveries. Broader semantic generalization remains
unproven, especially without a named subject.

The final ranking also tied on all earlier complete-answer replays
outside the historical and monitoring gains. Explicit syntax, corpus
permissions and source applicability remain hard constraints. Source
questions and combined questions can reuse evidence and are correlated.

| Earlier workload | Complete individual, both | Complete paired, both |
|---|---:|---:|
| Original manuals | 53/61 | 16/37 |
| Skills, MCP and root Markdown | 20/24 | 5/24 |
| Earlier mixed manuals | 28/39 | 3/10 |
| Tutorials | 22/36 | 2/8 |
| Recombined cross-page questions | | 87/190 |

The skills fixture includes one individual and two paired questions
whose expected evidence is on an excluded control page. Removing
those unchanged cases gives 20/23 and 5/22.

### Warm latency

| Timed workload | Prior median / p95 | Revised median / p95 |
|---|---:|---:|
| Historical final replay, individual | 9.28 / 21.27 ms | 9.34 / 22.99 ms |
| Monitoring final replay, individual | 17.36 / 25.75 ms | 17.00 / 28.00 ms |
| Processing final replay, individual | 17.19 / 28.15 ms | 16.72 / 28.46 ms |
| Conditions final unseen, individual | 15.40 / 24.62 ms | 15.46 / 25.80 ms |
| Conditions final unseen, full mix | 14.34 / 24.16 ms | 14.51 / 24.65 ms |
| Recombined cross-page questions | 40.28 / 76.86 ms | 41.23 / 75.47 ms |

There were five warm observations per question and arm, following one
warm-up round. Within the final unseen batch, mean searches remained
3.19, mean charged candidates 15.15, and materialized passages
10.27 to 10.38. Mean response bytes remained 5,860. The final unseen
p95 increase for individual questions was 4.8%, within the 10% margin.
Host load varied. Compare within each measured run.
Both benchmark arms run through the same module. The control disables
phrase query construction and selection after phrase detection, so the
timing comparison excludes the small shared detection work.

### Reproduce

Run from the checkout with Git history, OpenAF, Lucene and Python 3.
Source revisions are pinned in the fixture manifests. The runner assumes
adjacent clones for the public Markdown corpora. Override the paths
with `NATTRMON_DOCS_CHECKOUT`, `OAFP_DOCS_CHECKOUT`,
`NATTRMON_CHECKOUT`, `OPACKS_CHECKOUT` and `OPENAF_DOCS_CHECKOUT` as
needed. It reads committed public text without executing its examples.
Measurement used Darwin arm64, OpenAF 20261214, Java 27.0.1.0.3 and
Python 3.15.2 on 20 December 2026.

```sh
python3 -B tests/wikiIntegratedBenchmark.py --intent --historical --diagnose
python3 -B tests/wikiIntegratedBenchmark.py --monitoring
python3 -B tests/wikiIntegratedBenchmark.py --processing
python3 -B tests/wikiIntegratedBenchmark.py --conditions
python3 -B tests/wikiIntegratedBenchmark.py --intent --compare
python3 -B tests/wikiIntegratedBenchmark.py --intent --compare --fresh
python3 -B tests/wikiIntegratedBenchmark.py --intent --compare --unseen
python3 -B tests/wikiIntegratedBenchmark.py --intent --compare --tutorials
python3 -B tests/wikiIntegratedBenchmark.py --intent --compare --pairs
python3 -B tests/wikiIntegrated.py
```

The reproducible monitoring and processing commands run the final
version. Raw logs keep the first held-out trial separately. Preflight
validates each page and anchor in the active index and checks distinct
paths and blobs from earlier corpora. The scorer verifies exact
UTF-16 citation ranges, stable excerpts across repetitions and hard
budgets. The fixture hashes in order are
`15077c7a6ca2949b420ed633b2c4718ac0bd39b6c38ddeb578973be01fe405b2`,
`cc7f324808829f3068621fc2385f083610b943d79b6ed4aea61d6518570ea87f`
and `34223d03ebfb735c46bf9d663bc448e2ffff3052e10f319c5b3ea4a1a3e23168`.

The feature uses the existing experimental Wiki answer switch.
Restoring the previous retrieval module rolls back this change without
an index rebuild. The scores cover deterministic citation retrieval.
No provider calls or model-generated answers were measured.

## Compatibility checks

The final Wiki suite reported 270 passes and no failures. It covered
tree, browse, backlinks, moves, lint, MCP metadata, source revocation and
publication recovery. The shell wrapper failed while recording the
exit code after the final success marker. The isolated integration
rerun exited successfully. It covered bounded phrases, evidence access
and revision checks, ordinary and explicit search, scripted ontology
answers and trusted, disabled and restricted MCP servers. The first
integration attempt overlapped heavy load and returned an unknown
scripted answer. JavaScript syntax and `git diff --check` passed.
