# Qualified prose and LC discovery yield

The comparison starts at `5d61d93`. The branch also received an
unrelated outbound ingest change in `5bc68bd`. The discovery code
is in `96d7aba`. Both sides used the [same public inputs](sha256.json).
The [offline scorer](round7.py) checks the [results](round7.json)
against exact source ranges and [reviewed citations](round7-review.json).
Labels and review decisions stayed outside the inference process.

## Semantic recall and precision

| Sample | Parent recall | Current recall | Negative hits |
|---|---:|---:|---:|
| Public prose, Kubernetes | 4/5 | 5/5 | 0/5 |
| Public prose, Python | 3/4 | 4/4 | 0/4 |
| Public prose, HTTP | 5/8 | 8/8 | 0/8 |
| Blind | 14/14 | 14/14 | 0/10 |
| Challenge | 13/13 | 13/13 | 0/10 |
| Transfer | 19/20 | 19/20 | 0/10 |
| Contrast | 17/17 | 17/17 | 0/10 |
| Variants | 18/18 | 18/18 | 0/10 |
| Agreement | 13/14 | 14/14 | 0/10 |
| Adjuncts | 0/13 | 13/13 | 0/12 |

The original RFC free-form questions remained **18/20**. Two keys
express permission where the text says “can” or “could”. One also
requires a cache. The scanner preserves those distinctions. The
optional suffix case in Transfer remains unresolved. The 750 scoped
rule citations, normative 19/19 and stratified 28/28 remained stable.

The [previous public sample](public-prose.json) improved from
**12/17 to 17/17**. It is a targeted development set. The five
recoveries cover background execution, return order, a definition
with a purpose, a derived value and byte ordering. Review found
eight supported additions overall and no lost statement citations.
An early implementation emitted a broader type for a Python subclass.
The revised grammar leaves such cases to the existing subtype rule.

The new [Adjuncts documents](adjuncts) and [labels](adjuncts.json)
were authored separately from the runtime after the grammar work.
The scorer includes all non-topic predictions and requires the
expected qualifier. The parent emitted two otherwise correct triples
without scope, for zero precision under this stricter score. The
first implementation recovered the 13 scoped relationships but still
emitted both shorter readings. A legacy parser had stopped at the
preposition. The final implementation retains each original citation
and attaches its qualified statement when the same occurrence is
verified. Both shorter readings now carry the correct scope. Measured
precision was 100% on all seven authored sets. No second annotator
participated. The samples cannot establish precision on all public text.

## Deterministic runs

Entities count endpoint IDs. Relationships include topics, structured
fields and rules. Each cold run included indexing. Seconds are wall
time and MiB are peak client RSS from macOS `time -l`. The table
uses the second pass, alternating the two checkouts by corpus.
Every score and the multiset of observations and citation digests
matched the first pass. Other jobs ran concurrently. The initial
OurAirports times were 26.92 → 68.04 seconds. These timings vary
with host load. Neither pass consumed model tokens.

| Corpus | Examined both | Entities | Relationships | Seconds | MiB |
|---|---:|---:|---:|---:|---:|
| HTTP RFCs | 2324/2324 | 1368 → 1376 | 1232 → 1238 | 17.21 → 17.23 | 470 → 471 |
| Kubernetes | 612/623 | 158 → 160 | 142 → 143 | 5.63 → 6.01 | 236 → 237 |
| Python | 673/673 | 66 → 68 | 58 → 59 | 5.31 → 5.25 | 229 → 227 |
| Petstore | 25/25 | 91 | 138 | 6.70 → 6.59 | 354 → 351 |
| OurAirports | 808/808 | 12469 | 12513 | 36.28 → 34.36 | 1131 → 1138 |

Kubernetes remains partial because 11 postings intersect comments.
The separate archived Petstore replay covers 160 excerpts. All 34
previous public probes passed. Registry precision and recall were
100% on 67 RFC, 122 Petstore and 12,465 OurAirports facts. All
eligible nonempty country and region fields had citations.

## Model-assisted discovery

Live inference used the configured `OAF_LC_MODEL`, Ollama
`gemma4:31b-cloud`. No `OAF_MODEL` inference or provider substitution
was used. Pricing was unavailable. The fresh parent differs from
[its earlier measurement](ROUND6.md), which yielded 10 new facts
in 135 requests. Temperature zero did not make results identical.

Both versions used the same two prompts, recipient, temperature,
verification of exact evidence, and budgets. The selected controls
each used three identical messages covering 12/2,324 postings with
2,657 input and 113 output tokens. Both accepted three confirmations
and rejected three mismatches. Neither yielded a new relationship.

For full exploration, each generation allowed 54 calls, 300 seconds
and 1,048,576 tokens, reserving 16,384 input and 2,048 output tokens
per request. Reprocessing used a new explicit generation budget.
The scheduler now prioritizes more finite verbs and terminal
references. Additional verbs require a quoted complete sentence
and a direct object. Legacy label-only tuples cannot assert them.
A change of rank can change the order and packing in a fresh run.
Reopening a saved run preserves its inventory. The scorer reconstructs
every message hash against the actual order and verifies identical
posting multisets by page, offsets and text hash. It checks the union
of successful requests against the checkpoint after each generation.

| Full LC scan | Requests | Output stops | Input / output tokens | Accepted / proposed | New | Tokens per new | Seconds | MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Fresh `5d61d93` | 134 | 2 | 328170 / 7419 | 14 / 85 | 11 | 30508 | 185.83 | 1139 |
| Trial | 156 | 1 | 328234 / 6002 (partial) | 18 / 103 | 14 | unknown | 247.44 | 1137 |
| Current | 154 | 1 | 328231 / 6015 | 17 / 105 | 14 | 23875 | 209.62 | 1163 |

All three scans covered 2,324/2,324 postings with none pending.
The parent reached 567 and 1,605 after one and two generations.
The current version reached 545 and 1,152. Allowing the third
generation matters for comparisons. Full passage coverage does
not measure semantic recall.

The two fully metered scans used 335,589 → 334,246 tokens (−0.4%),
with 61 more input tokens and 18.9% fewer output tokens. Reviewed
new relationships rose 27.3% and tokens per new relationship fell
21.7%. The extra 20 calls came with 12.8% higher elapsed time and
113.22 → 132.48 CPU seconds. These are single runs under load.
The short controls took 15.30 → 16.58 seconds at 549 → 530 MiB.

All 49 accepted citations across the full scans passed review and
replay. Each metered scan had two confirmations and one refinement,
excluded from new discoveries. The trial had three confirmations
and one refinement. New relationships were compared with the
deterministic layer of their own checkout. Ten new facts were shared.
The revised scan added HTTP/2 and HTTP/3 permitting protocol extension,
SETTINGS affecting connection state and PUSH_PROMISE modifying it
in two ways. Only the parent recovered the HTTP-date relationship
to Coordinated Universal Time. The combined graphs went from
1,386 to 1,396 entities and 1,244 to 1,253 relationships.

Individual prompts accounted for 13 acceptances in 27 calls on the
parent and all 17 in 44 calls on the revised scan. The remaining
110 compact requests in the latter produced no acceptances. The
fraction of proposals accepted fell from 16.5% to 16.2%. Statement
mismatches rose from 65 to 82, invalid fields from two to four,
invisible references stayed at two and missing labels fell from
two to zero. The trial rejected 80 mismatches, three invalid field
sets and two invisible references.

The trial preceded the fix for duplicate prefix scope. Its RFC
deterministic layer matched the final scan. Two replies lacked usable
usage counters. Neither received coverage or acceptance credit.
The reservations stayed charged. The model reported 334,236 tokens
on the other requests. Adding both full missing reservations gives
371,100 tokens, or 26,507 per new relationship. This is a conservative
accounting scenario. Actual usage for those replies is unknown.
Across the three full scans and two short controls, 450 requests
reported a subtotal of 989,949 input and 19,662 output tokens,
excluding the two missing counters.

## Regression runs

- `ojob tests/autoTestAll.yaml` passed 1,063/1,063 with 9,056
  assertions in 2,230.74 seconds at 3,018 MiB peak RSS. The mocked
  executors used inert loopback model descriptors. JVM settings were
  `-XX:TieredStopAtLevel=1 -XX:ActiveProcessorCount=3 -XX:+UseSerialGC -Xmx2304m`.
- All 13 standalone jobs passed. The wiki rerun repeated 271/271
  aggregate cases. The other jobs added 193 distinct passing test
  names for 1,256 overall, plus the separate wiki memory check.
  The evaluation bridge deliberately exercises four failing scenarios
  inside passing tests. These are excluded from the count.
- All four archived public comparisons matched with 31 passes and
  five dataset-specific skips. All six export formats and both Studio
  themes passed. The five operator examples passed. The semantic tests
  covered citation offsets, prefix scope across windows, repeated
  statements, reference scheduling, malformed replies, budget stops,
  outage, quota, cancellation, scope changes, interruption and restart.
- The median incremental refresh took 569.5 ms compared with 1,194.5 ms
  for a full refresh in the same checkout. The paired reduction across
  12 runs was 52.3% with a 95% bootstrap interval of 47.8–53.4%.
- The isolated local `gemma4:e2b` synthetic run used 12 calls,
  871 input and 103 output tokens in 61.92 seconds. All nine paired
  differences were zero and both final answers missed the target.
- 49 of 50 `wikiDiscovery*.py` drivers passed after reruns.
  The Phase 0 assertion expects the exact operation catalog at
  `2a14715`. An untouched `5d61d93` reproduced the failure. A separate
  comparison matched the full `5d61d93` catalog, reads and legacy
  operation order, including all 21 later additions. The test and
  existing public operations are unchanged.
- The initial concurrent run missed the cancellation window
  (2.875 seconds versus 2.8 seconds). Placement and worker overlap
  checks also failed. All three passed serially with the original
  assertions and deadlines, including all 36 placement cases.
  Cancellation took 1.218 seconds on rerun. Set both `OAF_JARGS`
  and `JAVA_TOOL_OPTIONS` to
  `-XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Xmx1000m` to apply
  the same JVM options to fixture workers that clear `OAF_*`.

## Reproduction

Prepare a disposable absolute `D` with the public inputs and
the `before` and `after` runs using the
[previous procedure](ROUND6.md#reproduction). Change the archive
revision to `5d61d93` and include `adjuncts` in both group loops.
Keep the timing loop and replace both round 6 scoring commands with
the commands below. The live commands send only the public RFC
evidence to the LC recipient. Verify the configured recipient before
starting. To stop at the first deadline or output stop, omit the
renewal flags.

```bash
python3 -B tests/wiki-semantic/round7.py "$D" --timing "$D/timing" --review
python3 -B tests/wiki-semantic/round7.py "$D" --timing "$D/timing" --models
for name in qualifiers quotedActions; do
  oaf -f tests/wiki-semantic/"$name".js
done
python3 -B tests/wiki-semantic/prefix.py
# Separate catalog diagnostic against the starting revision
sed 's/d114045/5d61d93/g' tests/wiki-semantic/compatibility.py > "$D/verify-parent.py"
PYTHONPATH="$PWD/tests" python3 -B "$D/verify-parent.py"
```

The trial directory is optional. For each full scan, replay the
checkpoint using the previous report's `revalidate.js` step and save
the log as `recheck`. The combined `--models --review` check applies
only to the exact recorded responses. Different responses require
fresh adjudication after inference.
