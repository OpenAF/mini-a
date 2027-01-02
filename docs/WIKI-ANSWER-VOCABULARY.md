# Low-overlap Wiki questions

## Protocol

The starting point is the previous [paraphrase study](WIKI-ANSWER-PARAPHRASES.md)
working tree at ab299c3999ca32e86063536dc426fb84499e2b62. Retrieval
SHA-256 before this change was
`e22486269ab172cd9005e5ad5c48b12e5e8384d0eafa49df72a60406e2f0fb64`.
Use the previous corpora for development. Freeze the candidate before
authoring new questions. The retrieval SHA-256 for the new trial is
`4beb3f6a2032cd6c005b20cc8a217f4366d67d0f8c0e57b37d897c0897b27507`.

Use all 47 non-hidden, top-level package README files between 1,800
and 40,000 bytes (exclusive) at OpenAF/openaf-opacks revision
`6c4516881f9a6896b153f09f5e3248d7ffde357d`. Reject previously seen
paths and blobs, inaccessible sources, stale revisions and anchors
outside an indexed passage. Target 36 single questions, at least half
without the literal package name, plus pairs and unanswerable controls.
Use the same complete-excerpt criterion, fixed citation budget and
10% median/p95 non-regression margin. Seek five percentage points on
new individual questions with no aggregate loss on previous sets.
Compare the previous reader, expansion, a stricter replacement margin,
and both in rotating order. Do not tune against the new scores.

## Second freeze

The first 47-page set tied at 22/36 and is now development data.
Preserve that trial. Apply the same protocol to a different repository.
Select all direct Markdown children of concepts, reference and howto
under docs at OpenAF/openaf-docs `4ea53299d4cce39ee72dee75d144714e19d7befe`,
excluding index.md and limiting file sizes to 600–28,000 bytes exclusive.
Keep the same split by literal subject name. Final retrieval SHA-256
`6e31b283ccd0a4da56520141d1d51f3f99b68529c02932780ff27bdaaf8f9742`.
Include the new title-aware secondary ranking alone and with the first
combination.

## Diagnosis of the 15 earlier failures

The [historical fixture](../tests/fixtures/wiki-retrieval-v2/answer-archive.json)
uses strict page and excerpt matches. Nine answers were absent from the
original lexical pool. The other six were inside the pool and lost during
selection. Page-only scoring would conceal both problems.

| ID | Original failure | Final result |
|---|---|---|
| a02 | Simultaneous requests described as one document-changing operation at a time | Missing |
| a08 | Save acknowledgment ranked eighth behind unrelated diagram mentions | Missing |
| a10 | Cancellation evidence ranked tenth | Missing |
| a13 | Chat deletion described in terms of conversation history | Recovered by the expanded body search |
| a15 | Workspace instructions separate from the launch command | Missing |
| a16 | A writer beating another to save described as a concurrent modification | Missing |
| a21 | No scoring model described as a missing judge configuration | Missing |
| a24 | A short Files bullet ranked fifth and lost to a graph plan with more keyword matches | Recovered by protecting the leading source |
| a25 | Protected overflow behavior in a long table at rank twelve | Missing |
| a27 | Resuming under a fresh invocation budget | Missing |
| a28 | Old graph serving during a partial rebuild | Missing |
| a29 | Single URL scope ranked sixth | Missing |
| a32 | Force and ownership protections ranked tenth | Missing |
| a35 | September measurement stated in the runtime inventory | Missing |
| a36 | Dynamic test discovery described with a script name and module exports | Missing |

## Decisions

* **Remove broad bidirectional word expansion and automatic promotion
  of the first supplementary match.** On development questions this
  combination fell from 53 to 52 on documentation, 20 to 19 on eligible
  skills and MCP questions and 27 to 23 on the earlier mixed manuals.
  It gained only one on the historical set.
* **Keep bounded English wording hints in the experimental reader.**
  Add up to two terms to the existing body search only when there are no
  configured synonym rules. Matching an alternative earns one additional
  coverage point only with at least two points of original-word support.
  Preserve the literal search, explicit Lucene syntax and clause handling.
  A short vocabulary cannot recover arbitrary paraphrases or negation.
* **Keep the stricter fifth-slot rule.** When the fifth passage and the
  top passage share a page, require one more point before displacing it.
  Applying that margin to all pages lost a07. Retain the previous
  protection on independently matched passages.
* **Keep subject-aware candidate and citation ranking for evaluation.**
  In the first new set the previous reader scored 8/18 on named questions
  versus 14/18 without a package name. A body-only secondary search
  ignored the title, even when the question identified the package.
  Score up to three capitalized words against the title field, including
  indexed tags and aliases. The prose query still has to match. For final
  selection, prioritize up to three leading secondary hits whose subject
  exactly matches a name. Leave the first two results
  undisturbed. This recovered b01, b11, b13, b23 and b27 on replay.
  Capitalization is a heuristic. Common capitalized words can mislead
  and lower-case or non-ASCII names may not benefit.

These are ranking signals. There are no new index fields, public options,
identity mappings, provider requests or rights to read content. The
five-citation, 32-candidate, 16-query, five-page, 12,000-byte context and
3,000 estimated token bounds and the cooperative two-second deadline
remain in place. The tests check exact UTF-16 offsets against unmodified
files, including CRLF sources.

## Final freeze

On the second test, the broader title rule lost g28 and gained nothing.
The page titled Java support displaced guidance on verifying the selected
Java launcher. Keep the title boost during candidate retrieval. Require
an exact page title for direct promotion. A partial title match alone
no longer gets a citation slot. The revised reader tied on replay.
Both previous test sets are now development data.

For final confirmation use all 94 non-index Markdown tutorials in
docs/guides at the same OpenAF documentation revision between 3,500
and 16,000 bytes inclusive. Require the previous disjointness and index
checks again. Use 18 pairs of single questions, one with an explicit
subject or operation name and one relying on descriptive wording,
eight combined questions and three negatives. Retain the five-point
target and timing margins. This is the last confirmation round.
Before any tutorial scoring, a replay showed exact comparison to
`page.title` retained just one of the five package gains. V2 stores a
path as the title when frontmatter lacks one. For those pages compare
the file stem, or the containing folder for a README, without changing
the stored title, path or identity. The final retrieval SHA-256 is
`640ec1b284cbd6e2f41d982b3aa3ee2dc2f4b24bf5245453415469a1ea9a337b`.

## Reproduction

Run in a full Mini-A clone (including the historical `origin/evals`
object) with OpenAF, Lucene and Python 3. The two public documentation
checkouts default to sibling directories. Set `OPACKS_CHECKOUT` and
`OPENAF_DOCS_CHECKOUT` if they live elsewhere. Tests use local Git
objects, ignore working files and do not fetch or execute the examples.
The documentation represents the referenced revisions only.

```sh
python3 -B tests/wikiIntegratedBenchmark.py --tutorials --check-eligible
python3 -B tests/wikiIntegratedBenchmark.py --tutorials
python3 -B tests/wikiIntegratedBenchmark.py --guides --compare
python3 -B tests/wikiIntegratedBenchmark.py --packages
python3 -B tests/wikiIntegratedBenchmark.py --historical --vocabulary
python3 -B tests/wikiIntegratedBenchmark.py --vocabulary --compare
python3 -B tests/wikiIntegratedBenchmark.py --vocabulary --fresh --compare
python3 -B tests/wikiIntegratedBenchmark.py --vocabulary --unseen --compare
python3 -B tests/wikiIntegrated.py
(
  unset OAF_MINI_A_WIKI_LEXICAL OAF_MODEL OAF_LC_MODEL OAF_EMBED_MODEL OAF_DECIDE_MODEL MINIA_DISCOVERY_PROFILE MINIA_WIKI_INTEGRATION
  ojob tests/wiki.yaml
)
```

The previous reader is reconstructed on a disposable instance by
turning off the new ranking functions in the test harness. The arm
`expand` includes the wording match bonus. The arm `select` uses just
the stricter replacement margin. The arm `both` combines these two,
`subject` runs the title-aware search and selection alone, and
`integrated` uses all three. The comparison flag runs only prior and
integrated. The older benchmark modes retain their previous readers.
CASE rows give one bit per required anchor. A question passes only if
every bit is one. Multiple questions drawn from a manual and paired
questions reusing anchors are correlated.

The timed operation is the local answer call inside MiniAEval. One
initial round precedes five warm rounds. Starting arms rotate. Cold
first-call numbers share a JVM and are not directly comparable. Use
only paired timings within each run. Host load varied substantially
during the study. Reads used default English analysis on macOS arm64,
OpenAF 20261214, Java 27.0.1.0.3 and Python 3.15.2 on 20 December 2026.
No external models, model charges, live applications or network
benchmarks were involved.

Rollback requires no migration. Restore the earlier retrieval module
from the same integration build to undo the ranking changes, or turn
off `wikiunifiedretrieval` to disable the whole optional reader.

## Final unseen results

The final [tutorial set](../tests/fixtures/wiki-retrieval-v2/answer-tutorials.json)
contained 94 V2-searchable pages, 2,237 indexed passages and 52 verified
anchor references. Twelve pages independently skipped typed extraction.
No typed statements were generated. No page was dropped from passage
scoring. We measured citation retrieval, not the quality of generated prose.

| Question group | Prior | Final | Gains / losses |
|---|---:|---:|---:|
| Individual | 21/36 | 22/36 | 1 / 0 |
| Explicit subject or operation | 11/18 | 12/18 | 1 / 0 |
| Descriptive wording | 10/18 | 10/18 | 0 / 0 |
| Combined, complete | 2/8 | 2/8 | 0 / 0 |
| Combined, anchors | 8/16 | 8/16 | 0 / 0 |
| Negatives without asserted claims | 3/3 | 3/3 | 0 / 0 |

**The five-point transfer target was missed.** The 2.8-point increase
came from g29, the offline Kubernetes console question. The exact paired
two-sided p-value is 1.0. Only subject-aware retrieval moved this result.
Neither the vocabulary hints nor the margin showed independent benefit
here. They address separate demonstrated regressions in the older suite.
Keep the reader experimental and off by default. Named versus descriptive
is a question-writing distinction, not a measured token-overlap threshold.
The benchmark does not establish a general solution for synonyms.

The remaining individual misses were g02, g09, g12, g13, g16, g17, g18,
g23, g24, g27, g28, g30, g32 and g35. Negative controls returned
unasserted excerpts. The scorer cannot establish relevance of every extra
excerpt or the semantic equivalence of a different wording.

| Tutorial timing | Prior median/p95 ms | Final median/p95 ms |
|---|---:|---:|
| 180 warm individual calls per arm | 19.68 / 35.96 | 19.66 / 34.40 |
| 235 warm calls per arm, full mix | 18.29 / 35.11 | 18.36 / 33.99 |

Across that mix mean local searches went from 3.26 to 3.23, charged
candidates from 16 to 15.98, materialized passages from 13.13 to 12.89
and serialized response bytes from 5,737 to 5,692. No new query round
was added. These small differences do not establish a speedup.

Manifest SHA-256 values in trial order are
`64aaed5d5dc4fd1ec4893010e36955494da117e50fdda60cd1a57fee0a2e809c`,
`2278c7e724ec3d8937cf914fe78b7fc8ef741c7ab0c9c927554c1b0bd8372279`
and `22b05c4b00143a1bc28a1cc33dbb2f25a0d344013d4f9b99322a53a712d4d06a`.
The corpora differ by path and file content. The OpenAF manuals and
package docs can cover related subjects. The questions were authored
from the source text after each reader freeze and were not independently
judged. Earlier sets used for revision are not independent confirmations.

## Regression and ablation results

| Individual cases | Prior | Expansion | Margin | Both | Subject | Final |
|---|---:|---:|---:|---:|---:|---:|
| Historical 36 | 21 | 22 | 22 | 23 | 21 | 23 |
| Package 36 | 22 | 22 | 22 | 22 | 27 | 27 |
| Tutorial 36 | 21 | 21 | 21 | 21 | 22 | 22 |

Historical gains were a13 and a24 with no lost answers (paired p = 0.50).
The package gains were all named cases (paired p = 0.0625). In the
earlier manuals the final comparison recovered p31, the Studio graph
fallback. No whole-answer regressions were observed in the final paired
runs. In the first broad subject trial one mixed-corpus p95 increased
from 17.74 to 20.68 ms, outside the 10% limit. The final version stayed
within the limit in both the individual and full-mix comparisons.
Load varied and some development replays overlapped regression tests.
The data does not isolate a cause for timing fluctuations.

| Corpus | Individual prior → final | Complete multi-page, both | Full prior median/p95 ms | Full final median/p95 ms |
|---|---:|---:|---:|---:|
| Original manuals | 53 → 53 / 61 | 16/37 | 39.71 / 74.89 | 40.02 / 76.69 |
| Skills, MCP and root | 20 → 20 / 24 | 5/24 | 48.64 / 86.92 | 48.47 / 91.52 |
| Earlier mixed manuals | 27 → 28 / 39 | 3/10 | 45.57 / 76.95 | 46.21 / 77.40 |
| Historical | 21 → 23 / 36 | 3/10 | 10.57 / 18.51 | 10.56 / 18.02 |
| Packages | 22 → 27 / 36 | 0/8 | 12.38 / 25.36 | 12.13 / 24.40 |
| Guides | 18 → 18 / 36 | 3/8 | 44.65 / 75.80 | 43.68 / 77.17 |
| Tutorials | 21 → 22 / 36 | 2/8 | 18.29 / 35.11 | 18.36 / 33.99 |

The older mixed skills fixture includes one individual and two paired
targets on the excluded AGENTS.md page. Its eligible results remain
20/23 and 5/22. All three new sets passed the actual V2 eligibility
check, including positional coverage of every anchor. OpenAF package,
guide and tutorial pages were read as Markdown only. These benchmarks
neither execute their code blocks nor send them to a model.

## Compatibility

The Wiki suite passed 270/270 with the inherited custom lexical setting
unset. That suite started before the final title guard refinement.
The final integrated suite passed on the revised source, including
fallback path identity, bounded expansion, explicit syntax, ordinary
retrieval, one-query fallback, stale evidence, scripted agent context,
disabled and restricted STDIO, link conflicts and revocation. Syntax
checks and `git diff --check` passed. No UI, deployment, release packaging
or live provider testing was performed.
