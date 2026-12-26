# Paraphrase and cross-page retrieval

See the [subsequent cross-page study](WIKI-ANSWER-CROSS-PAGE.md) for a
comparison against this reader on the existing and new corpora.

## Frozen evaluation protocol

Compare against the previous 16-seed answer reader in WIKI-ANSWER-RETRIEVAL.md,
with 31 Markdown files pinned at 169b952be9e7969238a9f789fff7eb457c386b46.
The original questions and integrated-transfer.json are regression cases.
Use them for development. Do not tune on answer-follow-up.json
(SHA-256 f42daf72109f12c687e0d726a2c6fa21fcb297a86aebecf7463aaeec703f9132).
This separate author-curated set has eight paraphrases, eight compound
questions and two negative controls from the same documentation revision.
Score complete exact anchors on their original pages. Validate excerpt offsets,
revisions, budgets, deterministic repeats and negative controls independently.

Keep the same limits of 32 candidates, five inspected pages, five passages,
16 queries, 12,000 evidence bytes, 3,000 estimated context tokens and a
two-second target. No models or extra persistent index. Compare individual
changes and combinations under identical budgets. Target at least five
percentage points improvement with no aggregate loss on either prior test
set and warm paired median and p95 within 20% of the previous reader.
Report paired wins, losses and two-sided exact sign tests. Require 95%
paired support before claiming general superiority. Preserve access,
source bindings, ordinary search, explicit syntax and typed proofs.

The first candidate failed the follow-up. Treat that split as development
data from that point forward. Freeze the revised reader against a second
check, `answer-confirmation.json` (SHA-256
`00c798c1bcdaebb4153656a816541539bf1e3bba057de2aea0170ae266cfd6d9`).
Use twelve new questions about different facts, then join each to the
next in a cycle to require two pages. These pairs reuse facts. Report
them separately and treat paired tests as descriptive. Keep the same
resource limits and five-point quality target.

The second check also tied initially. After separating independent
sentences, freeze the final version for a composition test. Combine
every follow-up paraphrase with every confirmation paraphrase on a
different page, as separate sentences and with a conjunction. Keep
misses in the denominator. The combinations are new, the individual
questions are known. Reject a component that regresses on this test.

The first composition test caught a loss with conjunctions. After
removing the separate scoring for conjunctions, freeze the simplified
reader (SHA-256 `6bb9aa326839254b3d1bfd4886c57a8444926c54f2770e93a2a125c22cc76fc2`)
for one last check with new facts in `answer-holdout.json` (SHA-256
`5dadeee6da2a34f7e2a3793c7dd4cae181350ba4475190cc922b7af8694d57e8`).
Use twelve paraphrases and the same cyclic pairing, alternating conjunctions
and separate sentences. No tuning on this last set.

## Why the first transfer result was flat

The [previous reader](WIKI-ANSWER-RETRIEVAL.md) had improved the original
held-out set. It still scored 10/16 on transfer. It gained t13 (iframe
goals) and lost t14 (deferred connections). The 31 manuals yielded no
typed assertions, so passage retrieval determined the score. Five misses
were already missing a required passage at rank 16. The sixth was ranked
sixth for five citation slots. Raising the weight of an already selected
passage could not recover the missing ones.

| Question | Diagnosis from the 16-seed reader | Revised result |
| --- | --- | --- |
| t1, t3, t4 | Short mentions outranked the actual rows in long option tables | All three rows cited |
| t12 | The skill precedence lead and ordered filenames are separate passages. The item with the required filename did not match the natural wording | Still missing |
| t14 | The question said “postpone opening” and the documentation said “Defer”. Other matching words put the table at rank six | Table cited |
| t15 | The fork state half dominated the shared search. The page limit from the other manual was absent | Still incomplete |

## Changes and rejected alternatives

* Search only within the existing English answer path and pinned Lucene
  generation. Reserve up to eight of the original 16 slots. Charge the
  extra searches and duplicate hits, and load a shared passage once.
  Keep access, applicability, integrity, current revision, structural
  context, citation, graph and output checks in place.
* For setting questions, look up a long literal token and check for a
  matching key column. For other paraphrases, score the body without
  term frequency or length penalties on a separate searcher. Promote
  structured evidence only from pages already among the leading hits.
  This helps with different phrasing that retains some vocabulary.
* Give two clauses equal search budgets. Use the usual field weights and
  interleave the first two results for each clause. For single questions
  preserve the two leading results and demote a repeated page lacking
  independent support first. Explicit syntax stays on the original path.
* Reject unconditional promotion. It turned 8/16 into 5/16 on first
  exposure to the follow-up. Each separate branch scored 7/16. The
  losses were f4, f8 and f12, all at the fifth citation. An exploratory
  title boost and word-pair proximity search also failed to recover
  t12's filename. Neither shipped. Using one bare clause query for
  complete sentences tied at 12/24 in the first confirmation run.
  Treat both revised splits as regression evidence.
* Remove the separate conjunction search with bare term weighting and
  a numeric-assignment preference. It recovered t15, but fell from
  21/95 to 18/95 complete pairs when joining questions with “and”
  (one gain, four losses). The same questions with a question mark
  and the full field search improved from 21 to 30. Reuse that search
  for both forms. The final rerun on these pairs is a regression test.
* Ordinary retrieval, typed proofs, index format, Markdown, settings,
  dependencies and identities are unchanged. No migration or reindex is
  required. To roll back, restore the previous reader from the same
  integration build, or disable `wikiunifiedretrieval` to stop using
  the answer path.

## Final paired results

19 December 2026 on Darwin arm64, OpenAF 20261214 and Java 27.0.1.0.3.
The baseline is the working-tree integration at
`ab299c3999ca32e86063536dc426fb84499e2b62`. The uncommitted integration
predates this experiment. The evaluator disables supplemental searches
on the same disposable reader for `prior16`. Method order rotates.
The individual variants enable only the named search. The combined
reader chooses one approach per question. There is no random seed,
model, provider traffic, new index or external charge.

Each success requires **all** expected excerpts on their correct pages.
Only questions and public manuals are sent to MiniAEval. The Python
scorer checks file slices using UTF-16 offsets, page, line and revision
bindings, repeated ordered citations and budget counters. There were
105 requests per pass, including seven negative controls. The five warm
passes contribute 525 latency observations per method.

| Reader | Tuning /6 | Original /12 | Transfer /16 | Follow-up /16 | Confirmation /24 | Final holdout /24 | Warm p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Prior 16 | 5 | 7 | 10 | 8 | 12 | 10 | 7.35 / 12.37 |
| Body only | 5 | 7 | 11 | 10 | 12 | 10 | 7.25 / 12.54 |
| Definition only | 5 | 7 | 13 | 8 | 12 | 10 | 7.38 / 12.36 |
| Clauses only | 5 | 8 | 10 | 8 | 14 | 11 | 7.07 / 11.71 |
| Combined | 5 | 8 | 14 | 10 | 14 | 11 | 6.81 / 11.62 |

* Keep the three routes in the opt-in reader. The body route gained
  t14, f2 and f5. Definitions gained t1, t3 and t4. Clauses gained
  q13, pair5, pair6 and both12. No lost questions in this matrix.
  Across all 98 answerable cases the result rose from 52 to 62.
  Excluding tuning, paraphrases went from 28/38 to 31/38 and cross-page
  cases from 5/36 to 9/36. These totals include development data.
* Two-sided exact sign tests gave p = 0.125 on transfer, 0.5 each on
  follow-up and confirmation, and 1 on the original and final sets.
  **The final holdout fell short of the five-point target**.
  Paraphrases tied at 10/12. Full cross-page support went from 0/12 to
  1/12, a single additional success (+4.2 points overall). These small,
  correlated sets do not establish a general accuracy improvement.
* Mean local index queries rose from 1.87 to 3.39. Mean candidates
  charged rose from 16.87 to 16.93 including graph and structural work.
  Deduplication reduced actual passage loads from 16.87 to 13.05.
  Mean response bytes rose from 6,082 to 6,116. Both latency percentiles
  stayed within the 20% margin. The first call pays shared startup costs,
  so it is excluded from paired warm timings.
* No negative control produced a typed claim. One returned unknown and
  six returned excerpts, which can include irrelevant text. Do not treat
  these as verified answers. Synthetic billing, inventory and support
  retained 21/21 statuses and 15/15 complete evidence sets. The single
  edit matched full reconstruction (12 ms versus 77 ms in this run).


## Composition stress test

Of the 96 possible combinations, one shares a source page. The remaining
95 were asked both ways with the same supporting anchors.

| Form | Prior 16 | Combined | Gains / losses | Descriptive paired p |
| --- | ---: | ---: | ---: | ---: |
| Two sentences | 21/95 | 30/95 | 12 / 3 | 0.0352 |
| Joined with “and” | 21/95 | 32/95 | 13 / 2 | 0.0074 |

Both forms lost f6+c4 and f8+c3. Separate sentences also lost f1+c4.
Giving both topics space can evict a third or fourth match needed by
one topic. This is most visible when the answer is spread over several
passages or an ordered list. No answer slots or context limits were
increased to compensate. These repeated facts are correlated, and the
first pass informed component removal. The p-values cannot establish
independent transfer.

Over 570 warm requests per reader, p50/p95 fell from 8.52/14.01 ms
to 7.76/13.26 ms. Mean local searches rose from 2.63 to 4.57, passage
loads fell from 17.63 to 12.72 and response size fell from 6,295 to
6,223 bytes. No external model or endpoint performance was measured.

## Reproduction and compatibility

Run timing jobs separately on an idle machine. `--follow-up` prints each
arm's score vector in fixture order. `--pairs` iterates the follow-up
set first and confirmation set second. The runners read the pinned
Git revision locally and remove inherited provider and lexical options
from child processes. For the standard Wiki regression jobs, use a
subshell with the repository defaults.

```sh
python3 -B tests/wikiIntegratedBenchmark.py --follow-up
python3 -B tests/wikiIntegratedBenchmark.py --pairs
python3 -B tests/wikiIntegrated.py
(
  unset OAF_MINI_A_WIKI_LEXICAL OAF_MODEL OAF_LC_MODEL OAF_EMBED_MODEL OAF_DECIDE_MODEL
  unset MINIA_DISCOVERY_PROFILE MINIA_WIKI_INTEGRATION
  ojob tests/wiki.yaml
  ojob tests/wikiRetrievalV2.yaml
  ojob tests/wikiStudio.yaml
)
```

Wiki passed 270/270, Retrieval V2 70/70 and Studio 35/35 with default
lexical settings. The suites overlap. They cover tree, browse, backlinks,
moves, lint, MCP metadata, generation recovery and graph expansion. The
focused integration runner passed ordinary retrieval equality, explicit
Lucene syntax, stale pages, applicability, insufficient clause budget,
reversed question order, typed evidence, scripted agent context, trusted
and restricted STDIO tools, local HTTP investigations and revocation.
No UI was changed. No browser, live agent model, production endpoint or
custom lexical profile was tested in this run.
