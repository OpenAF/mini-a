# Cross-page retrieval

## Evaluation protocol

The working-tree reader from [the first transfer study](WIKI-ANSWER-TRANSFER.md)
at HEAD `ab299c3999ca32e86063536dc426fb84499e2b62` is the paired baseline.
Its SHA-256 is `6bb9aa326839254b3d1bfd4886c57a8444926c54f2770e93a2a125c22cc76fc2`.
Use the previous 105 documentation questions and 190 combinations for
development only. Preserve the same budgets, scorer and synthetic tests.
Require no aggregate regression on either previous benchmark, and warm
median and p95 within 10% of baseline. Check the original regression
splits separately. Score every cited anchor on the requested page.

After selecting and freezing the reader, author fresh questions against
a different corpus in the pinned Git snapshot. Include root Markdown,
MCP guides and skill documentation, preserving nested paths. Use 24
paraphrased facts on this corpus, 12 related pairs, 12 additional pairs
and negative controls. Do not select facts based on retrieval output.
Evaluate all arms together once. Count complete sets, per-anchor coverage,
paired gains and losses and report misses. Seek five percentage points
of fresh improvement. Recombined facts are correlated. Never use timing
repetitions or repeated facts as independent statistical evidence.
Keep the feature opt-in.

## Candidate freeze

The final runtime SHA-256 before creating the new questions is
`e72efa216d32379226ef6a514d2d4db01a19891f0ddab62a23a8cc94f123b92c`
for `js/wiki/mini-a-wiki-retrieval.js`. Compare the previous transfer
reader, a smaller pool alone and the combined change. The new corpus
comes from Git revision `169b952be9e7969238a9f789fff7eb457c386b46`.
The same scoring rules apply when different passages convey equivalent
information. Do not edit the reader or select cases on these results.

The fresh benchmark is `tests/fixtures/wiki-retrieval-v2/answer-generalization.json`,
SHA-256 `64f4bbeda3b94cee7cf51193c4f5dcc2f4612a2a08d77f6f0e1134b3c5dc1704`.
Each anchor is unique in its source page. Each fact appears once on its
own, once paired with related material, and once with a different partner.
The 12 related questions use both joined and separate sentences. The
12 mixed questions use two sentences. Three negative controls check
unsupported assertions. All are author-curated before scoring.

## Diagnosis and implementation

The baseline supplied both exact anchors on 10/37 previous cross-page
questions including tuning. Of 27 incomplete sets, 16 lacked at least
one required passage in the lexical pool. The other 11 had both passages
but missed at least one at citation time. In the previous holdout, several
valid answers ranked third or fourth to a single question. Interleaving
the first two results per clause discarded these while short snippets
and generic FAQ text could win slots in both searches.

The score is intentionally strict. For example, c2 already quoted the
WorkIQ guide's explanation of a five-minute sign-in wait, but missed the
required 300,000 ms configuration entry. Conversely, quoting an anchor
does not establish that the agent understood it.

Keep the following change within the existing English natural-language
answer route in `js/wiki/mini-a-wiki-retrieval.js`.

1. Parse each clause once. Keep its best ordinary result. Search the
   same pinned reader again with BM25 length normalization disabled
   and the configured term frequency saturation. This lets longer
   passages compete. It leaves the normal searcher's similarity intact.
2. Take up to two results per clause from that second scoring pass and
   four for the joint question. Charge all ten slots including duplicates
   and load each shared passage only once. The existing ceiling of 32
   candidates still includes structural context and graph work.
3. After eligibility checks, preserve both clause leaders and a joint
   match. Interleave the other hits and skip duplicate passages. With
   fewer than four extra queries or ten candidate slots use the previous
   clause route. With fewer than two extra queries use only the original
   question. No new runtime settings, storage, dependencies or model
   access are needed.

During development, removing length normalization without preserving
both original leaders lost q03 and q13. Cleaning the query again before
the second search gave 39/95 and 38/95 on the composition sets. Reusing
the parsed clause gave 44/95 and 43/95. Keep the simpler version. The
new pool reduces loading but cannot guarantee recall. On the original 37,
20 misses now lack a required candidate and one misses at selection.
The total incomplete count fell from 27 to 21.

## Paired results

19 December 2026 on Darwin arm64, OpenAF 20261214 and Java 27.0.1.0.3.
MiniAEval runs methods in rotating order on the same local index.
The scorer is external. Only the questions and public Wiki documents
reach the reader. Each success requires every expected citation on its
own page. Repetitions check stable ordered citations, UTF-16 offsets,
revision and line bindings, response size and request limits. No live
agent, provider usage, external charges or random sampling.

| Set | Previous | Compact only | Revised | Gains / losses |
| --- | ---: | ---: | ---: | ---: |
| Older answerable cases | 62/98 | 62/98 | 68/98 | 6 / 0 |
| Cross-page subset including tuning | 10/37 | 10/37 | 16/37 | 6 / 0 |
| Recombined sentences | 30/95 | 30/95 | 44/95 | 15 / 1 |
| Recombined conjunctions | 32/95 | 32/95 | 43/95 | 12 / 1 |
| Fresh single questions | 17/24 | 17/24 | 17/24 | 0 / 0 |
| Fresh related pairs | 1/12 | 1/12 | 2/12 | 1 / 0 |
| Fresh mixed pairs | 2/12 | 2/12 | 3/12 | 1 / 0 |
| Fresh overall | 20/48 | 20/48 | 22/48 | 2 / 0 |

The previous tuning, original and transfer scores remained 5/6, 8/12 and
14/16. Follow-up rose from 10/16 to 11/16, confirmation from 14/24 to
17/24, and the previous holdout from 11/24 to 13/24. On the 190 reused
pairs the only losses were both forms of f7+c7. The reader retained
Studio reauthentication but missed the graph cancellation passage.
The two-sided paired sign tests for the recombinations give descriptive
p-values of 0.00052 and 0.00342. They reuse questions and informed
development, so these values cannot establish independent transfer.

### Fresh corpus and limitations

Of 38 files, 37 are eligible for passage retrieval. The fixture
inadvertently includes one fact from `AGENTS.md`, a protected control
page excluded by `_isSearchExcludedPath`. Keep new12b, related12 and
mixed11 in the frozen denominator as failures. Excluding them only
for sensitivity analysis gives 20/45 to 22/45 overall and 3/22 to 5/22
cross-page. No permissions were relaxed. All three negative controls
returned excerpts without asserted claims.

* Complete fresh pairs improved by 8.3 percentage points. The combined
  gain of 4.2 points falls short of five. The two-sided sign test gives
  p = 0.5. This is a small positive observation with substantial uncertainty.
  Keep the feature opt-in.
* Individual anchors rose from 37/72 to 41/72. The two additional
  complete answers were related7 (contract metadata and report checks)
  and mixed5 (a Wiki grep cursor and chart axis guidance). Fourteen
  of the 24 pairs still returned only one required anchor and five
  missed both. Multiple documents, overlapping terminology and separate
  evidence fragments remain difficult. Single-question accuracy was flat.
* Comparing each pair with its standalone questions helps isolate the
  remaining bottleneck. In 13 pairs at least one fact was already missing
  when asked alone. Of the 11 pairs with both facts available separately,
  the old reader retained both three times and the new reader five times.
  The remaining six lost at least one fact when the questions were
  combined. Wording also differs for the related pairs, so this comparison
  does not isolate a ranking effect.

### Resource use

| Workload | Warm samples per arm | Prior p50 / p95 ms | Compact p50 / p95 ms | Revised p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: |
| Older documentation | 525 | 7.03 / 12.15 | 6.86 / 11.43 | 6.87 / 11.83 |
| Recombined pairs | 570 | 7.60 / 12.54 | 6.69 / 11.62 | 7.46 / 12.15 |
| Fresh corpus | 255 | 8.33 / 15.04 | 7.79 / 13.75 | 8.11 / 13.99 |

All warm medians and p95s stayed within the 10% limit. The first
iteration includes shared startup and is excluded. On the fresh corpus
mean index queries rose from 3.10 to 4.08, passage loads fell from
12.69 to 10.41 and response bytes rose from 6,198 to 6,886. On the
recombined pairs queries rose from 4.57 to 6.47, loads fell from 12.72
to 8.65 and bytes rose from 6,223 to 7,323. Compact alone was faster
but did not improve complete support. The additional index calls could
cost more on other hardware. Agent generation time and cost were not measured.


## Reproduction and compatibility

Run each benchmark separately. The previous behavior is exercised on
the same read-only search path by limiting supplementary attempts to two
without changing public limits. There are no optional query expansion
rules on these default test indexes. The compact arm additionally caps
the two-part seed pool at ten. The revised arm uses the normal settings.
The runner emits a `CASE` line per answerable question with one bit per
required anchor in fixture order. The regular regression suites use the
same default lexical setup, isolated from local configuration.

```sh
python3 -B tests/wikiIntegratedBenchmark.py --generalization
python3 -B tests/wikiIntegratedBenchmark.py --generalization --pairs
python3 -B tests/wikiIntegratedBenchmark.py --fresh
python3 -B tests/wikiIntegrated.py
(
  unset OAF_MINI_A_WIKI_LEXICAL OAF_MODEL OAF_LC_MODEL OAF_EMBED_MODEL OAF_DECIDE_MODEL
  unset MINIA_DISCOVERY_PROFILE MINIA_WIKI_INTEGRATION
  ojob tests/wiki.yaml
  ojob tests/wikiRetrievalV2.yaml
  ojob tests/wikiStudio.yaml
)
```

The focused suite passed the two-part and reversed-order questions,
applicability filtering, stale edits, budgets of two through five queries,
duplicate charging, explicit syntax, ordinary retrieval equality, typed
proofs, disabled and restricted STDIO tools, scripted agent context and
revocation on disposable loopback fixtures. Synthetic cases retained all
21 statuses and 15 complete support sets. Fresh incremental maintenance
after one edit matched the full rebuild (14 ms versus 90 ms in this run).

This changes no public request or response schema, storage, Graph V2
identity or Markdown file. To revert only this optimization restore
the previous version of `js/wiki/mini-a-wiki-retrieval.js` from the same
integration build. No reindex is needed. The existing
`wikiunifiedretrieval` switch still controls the entire answer route.


Default-configuration regression checks passed 270/270 Wiki, 70/70
Retrieval V2 and 35/35 Studio tests. These suites overlap. Coverage
includes tree, browse, backlinks, moves, lint, MCP metadata, controlled
publication crashes and recovery. No presentation changes, browser
exercise, custom lexical profile or live provider test were involved.
