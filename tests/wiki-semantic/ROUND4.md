# Scoped prose and model output from 723d0d5

The [results](round4.json) compare the [frozen inputs](sha256.json)
against [round three](ROUND3.md). Every run started with an empty wiki
and separate state. The [citation review](round4-review.json) records
directions, literal spans and digests. The [offline scorer](round4.py)
checks those against the checkpoint and source bytes, including any
witness passages. Neither the inference code nor the scheduler reads
the labels, scores, or review.

## Local extraction

Entity counts are distinct endpoint IDs. Directed relationships include
topics, rules and structured fields. The coverage column counts examined
postings, independently of how many relationships were found. Timings
include indexing and JVM start. Memory is process peak RSS from macOS
`time -l`. Deterministic runs use zero model tokens.

| Corpus | Examined | Entities | Relationships | Label hits | Seconds | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| HTTP RFCs | 2324/2324 | 1336 → 1344 | 1213 → 1217 | 13 → 17/20 free-form | 22.09 → 23.64 | 498 → 503 |
| Kubernetes | 612/623 | 152 → 152 | 138 → 138 | 6 → 6/6 | 7.33 → 7.56 | 245 → 247 |
| Python | 673/673 | 60 → 60 | 55 → 55 | 6 → 6/6 | 7.67 → 7.69 | 244 → 246 |
| Swagger Petstore | 25/25 | 91 → 91 | 138 → 138 | 122 → 122/122 structured | 10.36 → 11.30 | 374 → 352 |
| OurAirports | 808/808 | 12469 → 12469 | 12513 → 12513 | 12465 → 12465/12465 structured | 69.73 → 97.58 | 1182 → 1160 |

The table shows the second run, paired by corpus. Concurrent workloads
affected timings. Both passes gave identical non-resource measurements.

Eleven Kubernetes postings intersect comments and remain excluded.
The Petstore row measures raw ingest. A separate archived replay covers
160 excerpts. OurAirports checks all nonempty name, code and ISO country
values in the frozen countries and regions sample. The RFC, Petstore
and OurAirports registry oracles retained 100% precision and recall.
All public probes passed, with no reversed hits. These sparse probes
cannot establish precision over all candidates.

The RFC normative and stratified samples stayed at 19/19 and 28/28.
All 750 scoped rule citations remain, including 448 conditions and
89 exceptions. Four additional statements were supported on inspection.
The comparison retains the omission exception. The conditional list
item cites both the heading and the item. The ordering requirement
retains its qualification about multiple items. The upper bound
retains the actor and exception about state changes. The frozen
free-form questions guided development. Three misses remain, including
an alternative action and statements where capability cannot safely be
converted to permission.

| Exhaustively labelled authored set | Hits | Precision | Negative hits |
|---|---:|---:|---:|
| [Original](heldout.json) | 14 → 14/14 | 100% → 100% | 0/10 |
| [Challenge](challenge.json) | 13 → 13/13 | 100% → 100% | 0/10 |
| [Transfer](transfer.json) | 14 → 19/20 | 100% → 100% | 0/10 |
| [New contrasts](contrast) and [labels](contrast.json) | 1 → 13/17 | 100% → 100% | 0/10 |

The additional cases were authored after the initial grammar changes
and have no second human annotator. The scorer includes all non-topic
predictions. The four misses include an irregular plural, a passive
mounting relation and two verbs outside the vocabulary. The labels
remain separate from the public input and the model requests.

## Configured inference

The configured providers were Ollama `ergo:cloud` (main) and Ollama
`gemma4:31b-cloud` (LC). Pricing was unavailable. The same temperature
of zero, 16,384 input and 2,048 output reservation per request,
1,048,576-token limit per generation and 300-second deadline applied
to both roles. Token totals include reported usage on failed requests.
Unreported usage at a timeout is unknown. Several JVMs and both main
experiments ran concurrently, so wall times are descriptive.

### Matched trials

Each selected run reviewed 12 postings in three calls. The actual
message hashes matched across roles and versions. All rejections
were statement mismatches. The GET transfer relationship was new to
the deterministic layer. All other accepted proposals confirmed facts.

| Selected trial | Tokens in / out | Accepted / proposed | Audited new | Seconds | MiB |
|---|---:|---:|---:|---:|---:|
| Parent main | 2649 / 4292 | 3/8 | 1 | 28.99 | 582 |
| Current main | 2649 / 4292 | 3/8 | 1 | 43.22 | 551 |
| Parent LC | 2657 / 116 | 2/6 | 0 | 16.70 | 577 |
| Current LC | 2657 / 113 | 3/6 | 0 | 30.71 | 589 |

Seven separate four-call diagnostics per role used [matched message
hashes](round4-diagnostics.json). Five groups used the difficult
eight-posting batches starting at zero-based offsets 449, 1029, 1034
and 1044 in the parent inventory. Main reached 2,048 output tokens
four times with the prior prompt, four with a native `think: false`
request, three with a schema, twice with a generic shorter prompt
and zero times with the retained prompt. The retained prompt reduced
reported output on these batches from 8,192 to 3,964 tokens. Two
further groups on mixed-length batches compared the original prompt
(one ceiling) with an alternative (three). LC had no ceilings.
The 28 calls per role used 62,760 / 47,779 tokens on main and
63,009 / 1,093 on LC. Diagnostics contribute no discovery credit.
The shipped code changes neither provider settings nor reservations.

### Full RFC scans

The scheduler spreads short declarative prose across the inventory
and alternates large and small postings. The `full-*` experiment
kept the parent prompt. The retained `direct-*` run requests one
complete quote and verb in under 80 tokens. That is a prompt target
and does not constrain internal reasoning. Each pair used the same
ordered evidence and initial message hash, with at most 54 calls per
generation. Retry sizes and later prompts can diverge. The scorer
checks the entire multiset of indexed IDs and digests, unique indices
seen, count pending, and unchanged deterministic layer. An empty
parsed answer contributes to passage coverage only.

The [two prompts](round4-prompts.json) let the scorer reconstruct
each request from its ordered excerpts and compare its hash with
the recorded messages. It counts only successful batches towards
model coverage. The reference full runs below are the recorded
[723d0d5 runs](round3.json). The selected comparisons above were
repeated live on both checkouts.

| Run | Model passages | Requests | Output ceilings | Tokens in / out | Verified / raw accepted / proposed | Audited new | Seconds | MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Parent main | 2324/2324 | 184 | 60 | 500820 / 248573 | 16 / 16 / 92 | 11 | 1409.84 | 1130 |
| Scheduling only, main | 830/2324 | 131 | 56 | 345570 / 191051 | 12 / 14 / 58 | 8 | 1072.63 | 1117 |
| Retained main | 2324/2324 | 106 | 8 | 348592 / 108409 | 8 / 8 / 96 | 5 | 773.94 | 1108 |
| Parent LC | 2324/2324 | 92 | 0 | 322405 / 2935 | 8 / 8 / 78 | 4 | 123.52 | 1140 |
| Scheduling only, LC | 2324/2324 | 92 | 0 | 322405 / 3250 | 9 / 10 / 92 | 5 | 176.51 | 1149 |
| Retained LC | 2324/2324 | 103 | 4 | 335771 / 11756 | 7 / 7 / 91 | 4 | 352.56 | 1145 |

Main used 39% fewer reported tokens (749,393 → 457,001) and hit
87% fewer ceilings. Two deadline stops required renewed budgets.
Total reporting includes 96 parsed responses and ten failures. The
host rejected 87 statement mismatches and one invalid field set.
The eight accepted statements all passed the stricter verifier and
citation review. Five were absent from the local graph even after
checking equivalent statements. One confirmed a fact and two refined
the request method and the purpose of DATA frames. No duplicate
proposals were accepted. The longer request method is counted as novel
by the automated counter. The manual review excludes it from novelty. The parent main rejected
71 mismatches, four invalid field sets and one ungrounded label.
The parent LC rejected 64 mismatches, two invalid field sets and four
ungrounded labels.

The five new relationships cover the first status digit, same-stream
responses, compressed field lines, GET transfer and parser reuse.
Novelty is relative to deterministic extraction, so these may also
have appeared in earlier model runs. **Yield fell** from 11 to five.
Tokens per reviewed new relationship rose from 68,127 to 91,400.
The combined main graph contained 1,355 endpoints and 1,224
relationships. None of the live runs raised the 17/20 score further.
A discovery still requires review before publication.

During the scheduling experiment, main rejected 42 mismatches and
two invalid field sets. LC rejected 80 and two respectively. Review
found three additional weak claims. A parenthesis split a composition
list, a prepositional phrase filled a direct object slot and an indirect
question lost its restriction. These led to stricter checks. The
[offline verifier](revalidate.js) replayed all accepted full-scan
citations, including those from processes started before the fix.
It excluded two main and one LC claim from that experiment. The
machine-readable observations, graph sizes and raw receipt counters
still include them. Nine distinct new facts survived across these
experimental runs. Their results are separate from retained yield.

HTTP 429 responses stopped the main scheduling experiment with
1,494 postings pending and initially blocked LC on the retained prompt.
The native adapter returned an error without usage counters. After three missing-usage
failures, an explicit LC reopen with the new check stopped on the
first quota error. No text from that error was persisted. All four
reservations remain in the totals. Usage for those calls is unknown.
After 15 minutes of backoff, the same LC checkpoint completed with
two more generations. The time column sums the three invocations
and excludes time between them. The configured models were never
swapped.

LC used 7% more tokens than its parent run and hit four ceilings.
It rejected 76 mismatches, seven invalid field sets and one ungrounded
label. Its seven accepted claims passed final verification. Two
confirmed existing facts, one refined the DATA frame relation and four
were new. Its graph contained 1,351 endpoints and 1,222 relationships.
The two retained runs shared the same GET transfer claim. Counting
it once leaves eight distinct discoveries, down from eleven. These
are single runs. In particular, the short prompt was less efficient
on LC, and neither run measured precision on unlabelled text.

Across selected runs, experiments, diagnostics and the LC retry, main
made 271 requests and reported 762,220 input and 355,823 output tokens.
LC made 229 requests and reported 726,499 input and 16,328 output tokens.
These figures exclude the isolated synthetic test.

## Regression results

- `ojob tests/autoTestAll.yaml` passed 1,063 of 1,063 with 9,056
  assertions in 1,426 seconds at 4,148 MiB peak RSS. Standalone jobs
  added 193 distinct passing labels, plus the separate wiki memory
  check. The wiki job repeated 271 passes. Four intentional evaluation
  failures occurred inside passing negative tests.
- All four archived public replays matched their comparison files.
  They reported 31 passes and five dataset-specific skips. Studio
  passed in light and dark modes. Twelve paired measurements showed
  a 37.1% median time reduction on incremental refresh, with a
  bootstrap 95% interval of 27.6–52.3%.
- The cloud-disabled synthetic Ollama regression independently used
  its installed `gemma4:e2b` fixture for 12 requests in 58.16 seconds
  and 871 / 103 tokens. All nine paired differences were zero.
  Both final answers missed. This fixture is separate from the
  configured provider comparison.
- A local HTTP regression checks an unmetered quota error, redaction,
  the explicit reopen and charging of a metered invalid answer.
  Tests for exact scope, evidence, reopening, timeouts, malformed
  output, duplicate text, source changes, budgets and isolation passed.
- 49 of 50 Discovery Python entry points passed. The matrix and
  placement tests first hit a timeout and unavailable tools under load,
  then passed unchanged in isolation. The frozen Phase 0 assertion
  still requires the exact catalog from `2a14715`. Untouched
  `723d0d5` also fails that assertion. The separate comparison against
  `723d0d5` found identical reads, catalog and legacy operation order,
  including the same 21 operations added since Phase 0. No historical
  expectation or public operation changed.

## Reproduction

Follow [input preparation](REPORT.md#reproduction) through creating the
snapshot. Export an absolute `D` pointing to the disposable fixtures.
The model commands send public RFC text to both configured recipients.
Each refresh has a separate budget. Omit the renewal flags to stop at
output or deadline errors. The last argument bounds additional
generations. All normal grant, revision, cost and retention limits apply.

```bash
export OAF_JARGS="-XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Xmx1000m"
mkdir "$D/base" "$D/additional" "$D/transfer" "$D/contrast"
git archive 723d0d5 | tar -xf - -C "$D/base"
cp -R tests/wiki-semantic/challenge "$D/additional/blind"
cp -R tests/wiki-semantic/transfer "$D/transfer/blind"
cp -R tests/wiki-semantic/contrast "$D/contrast/blind"
for prefix in before after; do
  (
    if test "$prefix" = before; then cd "$D/base"; fi
    bash tests/wiki-semantic/run.sh "$prefix-snapshot" snapshot
    for corpus in kube python blind pet air; do
      PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-$corpus" "$corpus"
    done
    for group in additional transfer contrast; do
      D="$D/$group" PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-blind" blind
    done
  )
done
python3 -B tests/wiki-semantic/round4.py "$D" --review

for role in main lc; do
  (cd "$D/base"; bash tests/wiki-semantic/run.sh "before-$role" snapshot "$role" 3)
  bash tests/wiki-semantic/run.sh "selected-$role" snapshot "$role" 3
done
RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh direct-lc snapshot lc 54 yes 3
RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh direct-main snapshot main 54 yes 6
python3 -B tests/wiki-semantic/round4.py "$D" --models
for name in scope balance complements context; do oaf -f tests/wiki-semantic/"$name".js; done
python3 -B tests/wiki-semantic/quotes.py
python3 -B tests/wiki-semantic/throttle.py
```

The optional development directories `full-*` are absent on a fresh
reproduction. Use `--models --review` only with the exact adjudicated
outputs. For each full inventory run, set `CHECKPOINT` to the stored
run JSON under its disposable `state/*.store` and redirect
`oaf -f tests/wiki-semantic/revalidate.js` to `recheck` beside its
`log`. The offline replay reconstructs claims from recorded quotes,
verbs and confidence. It cannot recover an unrecorded raw response.
Changed predictions require fresh adjudication after inference.
