# Scoped recall and model discovery yield from c429e6a

The [results](round5.json) compare [frozen inputs](sha256.json) with
[round four](ROUND4.md). The [scorer](round5.py) runs offline. It
compares original bytes, exact spans, directions, predicate names and
witness passages. It fails on lost statement citations or unreviewed
changes to the [adjudicated rows](round5-review.json). The inference
runner sees neither the labels nor any previously extracted facts.

## Local extraction

Examined counts are independent of candidate counts. Entities are
distinct endpoint IDs. Relationships are directed triples, including
rules, structured records and topics. Each checkout used a fresh wiki.
Times include indexing and a cold JVM. Memory is process peak RSS from
macOS `time -l`. Other jobs ran concurrently, so wall times vary.
Local runs used no model tokens.

| Corpus | Examined both | Entities | Relationships | Positive probes both | Seconds | MiB |
|---|---:|---:|---:|---:|---:|---:|
| RFC 9110–9114 | 2324/2324 | 1344 → 1352 | 1217 → 1222 | 10/10 | 27.82 → 28.72 | 527 → 495 |
| Kubernetes | 612/623 | 152 → 155 | 138 → 140 | 6/6 | 12.17 → 11.37 | 201 → 191 |
| Python | 673/673 | 60 → 62 | 55 → 56 | 6/6 | 10.27 → 9.96 | 224 → 235 |
| Petstore | 25/25 | 91 | 138 | 6/6 | 11.88 → 12.02 | 380 → 351 |
| OurAirports | 808/808 | 12469 | 12513 | 6/6 | 83.27 → 409.25 | 1072 → 1142 |

Eleven Kubernetes postings intersect comments and remain excluded.
The Petstore row uses raw ingest. The separate archived replay covers
160 excerpts. OurAirports checks nonempty name, code and ISO country
values in the frozen countries and regions sample. The slow OurAirports
run overlapped severe host contention and several test timeouts.
A second cold run with less contention took 60.37 → 68.35 seconds at
1146 → 1153 MiB. Every non-timing metric matched, including field
coverage. These measurements do not establish a speed improvement.
All three registry oracles retained 100% precision and recall on 67 RFC,
122 Petstore and 12,465 OurAirports facts. All public probes passed
with zero reversed hits. These are sparse checks on the public data.
No estimate of precision across all unlabelled prose is available.

The RFC free-form score rose from 17/20 to 18/20. The normative and
stratified samples stayed at 19/19 and 28/28.
All 750 scoped rule citations remain. The new free-form hit combines
an explicit alternative with its adjacent restatement. Together they
require rejection or removal. Inferring either action unconditionally
would be incorrect. The other two passages now yield conditional
storage capability and a possible mechanism for negotiation. Their
sources say “can” and “could” while the frozen keys use “may”. Neither
receives credit. These development questions informed error analysis.

All ten added statement citations passed review. Five come from RFCs,
two describe Kubernetes columns and three link Python version directives
to the same parameter relationship. Each retains the relevant context.

| Authored set | Parent recall | Current recall | Precision both | Negative hits both |
|---|---:|---:|---:|---:|
| Blind | 14/14 | 14/14 | 100% | 0/10 |
| Challenge | 13/13 | 13/13 | 100% | 0/10 |
| Transfer | 19/20 | 19/20 | 100% | 0/10 |
| Contrast | 13/17 | 17/17 | 100% | 0/10 |
| Variants | 1/18 | 17/18 | 100% | 0/10 |

All authored sets are scored exhaustively on non-topic predictions.
The [new inputs](variants) were written after the grammar changes
with [separate labels](variants.json). There is no second human
annotator. The new set missed an iterator yielding elements.
An optional trailing component in the older transfer set
remains unsupported. The frozen safety check still declines that
construction.

## Live inference

The configured Ollama roles were main `ergo:cloud` and LC
`gemma4:31b-cloud`. Only public RFC text was sent. Both used temperature
zero, 16,384 input and 2,048 output tokens reserved per call, a
1,048,576-token limit per generation and a 300-second deadline.
Pricing was unavailable. Token totals include reported usage on
failures. A timeout can leave usage unknown.

### Matched trials

Each selected run examined 12 postings. All three request hashes
matched across both roles and both checkouts. All rejected proposals
were statement mismatches. The GET transfer relationship was new to
the deterministic layer. The other accepted proposals confirmed facts.

| Selected trial | Tokens in / out | Accepted / proposed | Audited new | Seconds | MiB |
|---|---:|---:|---:|---:|---:|
| Parent main | 2649 / 4292 | 3/8 | 1 | 28.05 | 582 |
| Current main | 2649 / 4292 | 3/8 | 1 | 28.57 | 585 |
| Parent LC | 2657 / 115 | 3/6 | 0 | 15.50 | 583 |
| Current LC | 2657 / 113 | 3/6 | 0 | 15.99 | 576 |

The [diagnostics](round5-diagnostics.json) match every message hash
between roles, including excerpt IDs, text and prompt. The first three
trials used eight mixed batches from the parent inventory. The last
two used six separate postings from the new order. The counts below
are validation outcomes on those trials alone. They receive no
discovery or coverage credit.

| Trial | Main accepted | Main ceilings | Main output tokens | LC accepted | LC ceilings | LC output tokens |
|---|---:|---:|---:|---:|---:|---:|
| Original single quote | 3 | 1 | 8756 | 2 | 0 | 300 |
| Verb guidance | 2 | 2 | 8822 | 3 | 0 | 286 |
| Up to three quotes | 1 | 6 | 15627 | 2 | 0 | 975 |
| Individual, original | 3 | 0 | 2504 | 4 | 0 | 195 |
| Individual, verb guidance | 5 | 0 | 2081 | 3 | 0 | 181 |

The multi-quote request was expensive on main. Verb guidance had
mixed results. The release keeps the original single-quote prompt
and all hard ceilings. The 36 diagnostic requests per role used
92,785 / 37,790 tokens on main and 93,778 / 1,937 on LC.

### Full RFC inventories

The scheduler spaces the highest-ranked postings one maximum batch
apart. In inventories over 64 postings it can allocate a separate
decision to the first posting in each group of 32 if it contains a
short, direct declarative clause. Other postings fill ordinary batches.
No model sees scores, generated triples or additional instructions
for an individual posting. The input remains the entire posting.
The cost of an independent decision is an additional reservation,
so small budgets can examine fewer postings in a generation.

The scorer reconstructs every request from the original excerpts
and [unchanged direct prompt](round4-prompts.json), matches the
recorded message hashes, compares the full multiset of indexed IDs
and text digests, and credits only successful batches. It checks the
ordered inventory across runs and the first request across paired
roles. Provider retries change subsequent request sizes. A parsed
empty answer contributes only to model passage coverage.

The full parent baselines below are the recorded [c429e6a runs](round4.json).
Only the selected comparisons were rerun live on both checkouts. All
rows below reached 2324/2324 model passages. Their deterministic layer
also covered 2324/2324. The retained model runs left the free-form score
at 18/20. Exhausting the inventory does not imply semantic completeness.

| Run | Requests | Output ceilings | Tokens in / out | Verified / raw accepted / proposed | Audited new | Tokens per new | Seconds | MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Parent main | 106 | 8 | 348592 / 108409 | 8 / 8 / 96 | 5 | 91400 | 773.94 | 1108 |
| Mixed main experiment | 105 | 9 | 349900 / 107162 | 4 / 5 / 96 | 4 | 114266 | 550.89 | 1113 |
| Retained main | 139 | 5 | 339790 / 128989 | 16 / 16 / 132 | 11 | 42616 | 1121.74 | 1059 |
| Parent LC | 103 | 4 | 335771 / 11756 | 7 / 7 / 91 | 4 | 86882 | 352.56 | 1145 |
| Repeat LC | 142 | 7 | 344704 / 19002 | 14 / 14 / 128 | 10 | 36371 | 1063.18 | 1146 |
| Retained LC | 143 | 9 | 343449 / 23217 | 12 / 12 / 128 | 9 | 40741 | 855.61 | 1142 |

Across the two retained roles, eight new relationships overlapped.
That leaves **12 distinct new relationships**, up from eight. New means
absent from deterministic extraction after checking equivalent phrasing.
Examples include frame type determining whether flow control applies,
CANCEL_PUSH carrying a variable-length push ID, and a client sending
the connection preface as its first application data. Candidates still
require normal review and approval. The retained graphs had 1371
endpoints and 1235 triples on main, 1366 and 1232 on LC.

All 28 accepted citations in the retained runs passed exact replay and
review. Main confirmed three deterministic relationships and refined
two. LC confirmed two and refined one. Neither had accepted duplicate
proposals. Both extended the DATA frames relation with its purpose.
The host counted the longer request method as novel on main. Review
classified it as a refinement. No refinement earns novelty credit.

The two configured models used the same Ollama provider. Of 87
distinct byte-identical messages on first attempt, 28 had a single
posting. These yielded all 16 main and 12 LC acceptances, with zero
and one failures respectively. The other 59 matched messages yielded
no acceptances, with two and four failures. This comparison combines
selection and packing effects. The main and LC runs used 2.6% and 5.5%
more reported tokens overall. Tokens per new relationship fell 53%
on both. Both wall times increased and LC hit more output ceilings.
The scheduler makes more requests, and the host was under load.

| Run | Statement mismatch | Invalid fields | Missing label | Invisible evidence |
|---|---:|---:|---:|---:|
| Parent main | 87 | 1 | 0 | 0 |
| Mixed main | 89 | 1 | 1 | 0 |
| Retained main | 112 | 2 | 2 | 0 |
| Parent LC | 76 | 7 | 1 | 0 |
| Repeat LC | 102 | 11 | 0 | 1 |
| Retained LC | 105 | 8 | 1 | 2 |

The mixed main trial exposed an unqualified “field value” that could
refer to different fields. The final verifier excludes that claim.
Its raw receipt and graph counts remain intact. LC started its extra
trial after the switch to individual decisions. It is a repeat of the
new order. Neither extra trial contributes to retained discovery totals.
Main had one deadline stop. The LC repeat had two deadline stops
and resumed from 1967 postings. It reserved 144 calls, including two
that did not register a request. Timing sums process invocations and
excludes gaps between them. The offline checks counted each receipt
once and verified all submitted evidence against the index.

Including selected trials, diagnostics and development runs, main made
286 requests and reported 787,773 input and 282,525 output tokens.
LC made 327 requests and reported 787,245 and 44,384 respectively.
The local synthetic regression is separate.

## Regression results

- `ojob tests/autoTestAll.yaml` passed 1,063/1,063 with 9,056
  assertions in 2262.72 seconds at 2907 MiB peak RSS. The first
  process was killed after 905 passes during host contention. The
  rerun used `-XX:TieredStopAtLevel=1 -XX:ActiveProcessorCount=3 -XX:+UseSerialGC -Xmx2304m`.
  Standalone YAML jobs added 193 distinct passing test labels and
  the separate wiki memory check. The standalone wiki job repeated
  271 passes. Four intentional failures were inside passing evaluation
  tests.
- The four archived public replays matched their comparison files
  with 31 passes and five dataset-specific skips. Studio passed in
  light and dark modes. Twelve paired measurements showed a median
  46.2% incremental refresh time reduction (1687.5 → 908.5 ms,
  bootstrap 95% interval 45.3–48.4%).
- The cloud-disabled synthetic regression used the local Ollama
  `gemma4:e2b` fixture. It timed out under load, then passed in 61.15
  seconds with 12 requests and 871 / 103 tokens. All nine paired
  differences were zero and both final answers missed.
- The new focused tests cover modality, alternatives, version and
  column introductions, phrasal verbs, coverage and checkpoint order.
  The existing semantic tests passed, including retries, grant scope,
  invalid output, outages, quota handling, interruption, source changes,
  duplicate text and exact offsets.
- 49 of 50 Discovery Python drivers passed. Six timed out under load.
  All six passed unchanged on rerun. The frozen Phase 0 assertion
  expects the exact catalog at `2a14715`. An untouched `c429e6a`
  archive reproduces the failure. A separate comparison with
  `c429e6a` confirmed identical reads, legacy operation order and
  catalog, including the same 21 operations added since Phase 0.
  Historical expectations and public operations remain unchanged.

## Reproduction

Follow [input preparation](REPORT.md#reproduction) through creating the
snapshot. Export an absolute `D` pointing to the disposable fixtures.
The model commands send public RFC text to both configured recipients.
Each refresh has a separate budget. Omit the renewal flags to stop at
output or deadline errors. The last argument bounds additional
generations. All normal grant, revision, cost and retention limits apply.

```bash
export OAF_JARGS="-XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Xmx1000m"
mkdir "$D/base" "$D/additional" "$D/transfer" "$D/contrast" "$D/variants"
git archive c429e6a | tar -xf - -C "$D/base"
cp -R tests/wiki-semantic/challenge "$D/additional/blind"
cp -R tests/wiki-semantic/transfer "$D/transfer/blind"
cp -R tests/wiki-semantic/contrast "$D/contrast/blind"
cp -R tests/wiki-semantic/variants "$D/variants/blind"
for prefix in before after; do
  (
    if test "$prefix" = before; then cd "$D/base"; fi
    bash tests/wiki-semantic/run.sh "$prefix-snapshot" snapshot
    for corpus in kube python blind pet air; do
      PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-$corpus" "$corpus"
    done
    for group in additional transfer contrast variants; do
      D="$D/$group" PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-blind" blind
    done
  )
done
python3 -B tests/wiki-semantic/round5.py "$D" --review

for role in main lc; do
  (cd "$D/base"; bash tests/wiki-semantic/run.sh "before-$role" snapshot "$role" 3)
  bash tests/wiki-semantic/run.sh "selected-$role" snapshot "$role" 3
done
RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh direct-individual-lc snapshot lc 54 yes 3
RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh direct-individual-main snapshot main 54 yes 6
python3 -B tests/wiki-semantic/round5.py "$D" --models
for name in scope balance complements context modality introductions individual; do oaf -f tests/wiki-semantic/"$name".js; done
python3 -B tests/wiki-semantic/quotes.py
python3 -B tests/wiki-semantic/throttle.py
```

The optional `direct-mixed-main` and `direct-repeat-lc` runs are absent on a fresh
reproduction. Use `--models --review` only with the exact adjudicated
outputs. For each full inventory run, set `CHECKPOINT` to the stored
run JSON under its disposable `state/*.store` and redirect
`oaf -f tests/wiki-semantic/revalidate.js` to `recheck` beside its
`log`. The offline replay reconstructs claims from recorded quotes,
verbs and confidence. It cannot recover an unrecorded raw response.
Changed predictions require fresh adjudication after inference.
