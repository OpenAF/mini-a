# Context and model efficiency from 0cef2d5

The [results](round3.json) use the [same public inputs](sha256.json)
and frozen scorers as [round two](ROUND2.md). Local runs used a fresh
wiki per corpus. The public probes are sparse. A probe score cannot
establish precision across the unlabelled population.

## Local results

Both checkouts visited the same postings. Entities count distinct
endpoint IDs. Relationships count distinct directed triples including
topics, rules and structured fields. Times include indexing and a cold
JVM. RSS is the process peak from macOS `time -l`. Other jobs ran
concurrently, particularly during the second set of measurements.

| Corpus | Examined | Entities | Relationships | Label hits | Seconds | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| HTTP RFCs | 2324/2324 | 1322 → 1336 | 1205 → 1213 | 8 → 13/20 free-form | 13.30 → 18.04 | 505 → 484 |
| Kubernetes | 612/623 | 148 → 152 | 135 → 138 | 6 → 6/6 | 3.57 → 3.95 | 243 → 247 |
| Python | 673/673 | 59 → 60 | 54 → 55 | 6 → 6/6 | 3.52 → 7.60 | 243 → 245 |
| Swagger Petstore | 25/25 | 91 → 91 | 138 → 138 | 122 → 122/122 structured | 5.66 → 10.18 | 391 → 375 |
| OurAirports | 808/808 | 12469 → 12469 | 12513 → 12513 | 12465 → 12465/12465 structured | 28.06 → 56.19 | 1140 → 1107 |

The public controls had no reversed hits. All three registry oracles
retained 100% precision and recall. Petstore uses raw-ingest postings.
The separate archived replay covers 160 excerpts. The OurAirports
oracle checks nonempty name, code and ISO country fields. Eleven
Kubernetes postings intersect comments and remain excluded from
complete coverage. The deterministic pass uses no inference tokens.

All 67 RFC registry entries, 19 normative clauses, 28 stratified clauses
and ten prose probes stayed correct. All 750 scoped rule citations
remain, including 448 conditional and 89 exception markers. The five
additional free-form hits involve a cross-reference, a named operation's
target, a width with a corroborating range, a temporal prohibition and
a worked conversion. The latter preserves example scope. Seven targets
still miss, including indirect subjects and alternatives. The original
questions guided error analysis and are a development measure.

The [review](round3-review.json) binds all 12 new public statement
citations to their endpoints, directions and exact spans. All were
supported. A pilot produced a clipped complement ending in “followed”.
The final parser declines that compound list. The scorer checks for
lost citations and verifies source hashes independently.

| Exhaustively labelled authored set | Hits | Precision | Negative hits |
|---|---:|---:|---:|
| [Original](heldout.json) | 14 → 14/14 | 100% → 100% | 0/10 |
| [Prior challenge](challenge.json) | 10 → 13/13 | 100% → 100% | 0/10 |
| [New transfer cases](transfer) with [separate labels](transfer.json) | 3 → 14/20 | 100% → 100% | 0/10 |

The transfer cases were written after the grammar changes and scored
without tuning to the six misses. They include different verbs, named
operations and negative conditions. These small authored sets have no
second human annotator. The scorer counts every non-topic prediction.
Neither labels nor saved predictions are available to inference.

## Configured inference

The configured Ollama roles were main `ergo:cloud` and LC
`gemma4:31b-cloud`. Only public RFC text was supplied. Pricing was
unavailable. The profiles reserved 16,384 input and 2,048 output tokens
per call with a 1,048,576-token generation ceiling, temperature zero and
a 300-second deadline. Usage is reported tokens, including failed
attempts where reported. A timeout may leave usage unknown.

Each matched run used three calls and twelve selected postings. Message
hashes, including ordered evidence and prompts, matched across roles
within each trial. The first quote trial requested a short sentence
and verb. The second added verb guidance. Both reduced useful yield on
selected passages, so this mode retains the original multi-fact prompt.
Its three request hashes also match the parent run.

| Trial | Tokens in / out | Accepted / proposed | Audited new | Seconds | Peak MiB |
|---|---:|---:|---:|---:|---:|
| Parent main | 2649 / 4292 | 3/8 | 1 | 27.99 | 571 |
| Parent LC | 2657 / 121 | 2/6 | 0 | 15.03 | 565 |
| First trial main | 2472 / 2267 | 1/3 | 1 | 23.30 | 570 |
| First trial LC | 2483 / 68 | 0/3 | 0 | 16.03 | 560 |
| Second trial main | 2529 / 2556 | 0/3 | 0 | 25.44 | 536 |
| Second trial LC | 2540 / 108 | 0/3 | 0 | 15.69 | 572 |
| Final selected main | 2649 / 4292 | 3/8 | 1 | 43.59 | 569 |
| Final selected LC | 2657 / 113 | 3/6 | 0 | 30.13 | 584 |

The final selected runs rejected five and three statement mismatches
respectively. The accepted GET transfer relation was new to the local
layer. The other five proposals confirmed existing facts. An earlier
eight-call exploratory comparison on main across four matched batches
used 14,155 input and 4,621 output tokens for triples and 14,063 input
and 1,873 output tokens for a short quotation task without confidence.
These probes only measured response length. The shipped protocol
requires confidence and does not count the probes as discoveries.

Full scans use the second quote prompt. A successful response restores
ordinary packing at the next cursor. Both roles share the same first
request hash, per-generation limits (54 calls), prompts and validation.
Smaller retries make the subsequent workloads different. The reference
full runs are the [previously measured runs](round2.json). Their
deterministic pass predates one additional passive prohibition. Each
new full run has the same deterministic facts and citation hashes as
the final local scan. Model coverage tracks distinct posted passages
in parsed batches. A valid empty answer contributes no semantic fact.

| Full run | Model coverage | Requests | Tokens in / out | Accepted / proposed | Audited new | Seconds | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Earlier LC | 2324/2324 | 96 | 334054 / 7058 | 10/244 | 3 | 126.24 | 1180 |
| Current LC | 2324/2324 | 92 | 322405 / 2935 | 8/78 | 4 | 123.52 | 1140 |
| Earlier main | 2324/2324 | 256 | 417308 / 268849 | 8/161 | 3 | 2026.30 | 1138 |
| Current main | 2324/2324 | 184 | 500820 / 248573 | 16/92 | 11 | 1409.84 | 1130 |

Main finished in five generations. Of 185 charged reservations, 184
reached the provider. The 60 output ceilings and three deadline stops
show why fewer requests alone are insufficient. Compared with 44
earlier output ceilings, this is a reliability regression. Returning
to ordinary packing reduced requests by 28% and elapsed time by 30%.
Reported output fell 8%, input grew 20% and combined usage grew 9%.
Tokens per reviewed new relationship fell from 228,719 to 68,127.
The numbers describe individual runs and exclude diagnostic calls.

Main rejected 71 statement mismatches, four invalid field sets and one
ungrounded label. LC rejected 64 mismatches, two invalid field sets and
four ungrounded labels, with no request failures. Neither accepted any
duplicate proposals within its run. Review of the exact source spans
split main's 16 accepted proposals into three confirmations, two
refinements and 11 new relationships. LC had two confirmations, two
refinements and four new relationships, all four also found by main.
Both roles added detail on the request method and the purpose of DATA
frames. The automated counters classified the longer request method
as novel and the DATA frame relationship as confirmed.

New means absent from the deterministic layer including equivalent
phrasings. Examples include the boundary parameter specifying the
separator, the contents of a HEADERS frame payload, and the HTTP-date
representation of time. The combined main graph contained 1,356
endpoints and 1,226 directed candidates. LC had 1,344 and 1,219.
Neither improved the 13/20 frozen score. Model acceptance does not
approve a publication or complete a semantic review.

In four difficult eight-posting batches (zero-based offsets 449, 1029,
1034 and 1044), main hit the output ceiling four times with the normal
quote prompt and four times with shorter instructions. LC hit zero
and one. With provider JSON formatting disabled for this diagnostic
only, main still hit three ceilings. The production configuration is
unchanged. The twelve extra requests per role used 19,374 / 24,403
tokens on main and 19,413 / 2,453 on LC. Each pair used matching
message hashes. These diagnostics measured transport and output size.
No answers from them were counted as discoveries.

### Recovery alternative

I tested gradual growth after an isolated successful retry, starting at
four postings and doubling toward 32. This separately budgeted main
run used the same quote prompt. It consumed six generations, 199
requests, 448,948 input and 257,318 output tokens, 1,319 seconds and
1,153 MiB peak RSS. It hit 52 output ceilings and three deadlines.
Of 114 proposals, eight were new, four were confirmations and one
refined an existing fact. Passage 1050 still hit its ceiling on the
deferred revisit. Coverage remained **2323/2324**. Despite lower input
usage, this version cost more per validated discovery and failed to
finish. I kept immediate regrowth. The optional `adaptive-main` entry
preserves the incomplete run separately.

Across both full-scan experiments, selected trials and diagnostics,
main used 415 requests and reported 1,007,659 input and 550,195 output
tokens. LC used 116 requests and reported 352,155 input and 5,798
output tokens. These totals exclude the separate synthetic fixture.

## Regression results

- `ojob tests/autoTestAll.yaml` passed 1,063/1,063 with 9,056 assertions
  in 801 seconds and 3,677 MiB peak RSS. The standalone jobs added 193
  distinct passing labels. The four expected negative evaluation cases
  logged failures inside their passing test. The standalone wiki job
  repeated 271 passing labels. The wiki memory job passed separately.
- 49 of 50 `tests/wikiDiscovery*.py` entry points passed after a rerun.
  The original Phase 0 catalog assertion failed on this checkout and
  untouched `0cef2d5`. It requires equality with `2a14715`, which
  predates 21 operations. Separate reads, catalog and legacy ordering
  checks matched both `0cef2d5` and `d114045`. No historical test or
  public operation was removed.
- During concurrent inference the worker fixture observed one active
  tool call while two tasks were reserved. The coordinator records
  reserved batch width. The test samples overlap within a 350 ms
  service interval. All twelve mode comparisons passed in isolation.
  The timing sensitivity remains. Cancellation, recovery, authorization,
  source changes, worker faults, interrupted runs, grants, field
  coverage and the new counterexamples passed.
- The four archived real-world replays and their comparison files
  matched byte for byte, with 31 passes and five dataset-specific skips.
  Studio checks passed in light and dark modes. Twelve paired refreshes
  measured a 51.2% median time reduction (95% interval 45.2–54.1%).
- The separate cloud-disabled synthetic Ollama test used its own
  installed `gemma4:e2b` fixture for 12 requests in 51.23 seconds, with
  871 input and 103 output tokens. Its nine paired differences were
  zero and both final identifier answers missed. No hosted CI or
  production publication was exercised.
## Reproduction

Follow [input preparation](REPORT.md#reproduction) through creating the
snapshot. Use a disposable absolute `D` with the public fixtures. The
model commands send public evidence to both configured recipients.
Each refresh has a separate budget. Omit the renewal flags to stop at
output or deadline errors. The last argument bounds additional
generations. All normal grant, revision, cost and retention limits apply.

```bash
export OAF_JARGS="-XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Xmx1000m"
mkdir "$D/base" "$D/additional" "$D/transfer"
git archive 0cef2d5 | tar -xf - -C "$D/base"
cp -R tests/wiki-semantic/challenge "$D/additional/blind"
cp -R tests/wiki-semantic/transfer "$D/transfer/blind"
for prefix in before after; do
  (
    if test "$prefix" = before; then cd "$D/base"; fi
    bash tests/wiki-semantic/run.sh "$prefix-snapshot" snapshot
    for corpus in kube python blind pet air; do
      PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-$corpus" "$corpus"
    done
    for group in additional transfer; do
      D="$D/$group" PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-blind" blind
    done
  )
done
python3 -B tests/wiki-semantic/round3.py "$D" --review

for role in main lc; do
  (cd "$D/base"; bash tests/wiki-semantic/run.sh "before-$role" snapshot "$role" 3)
  bash tests/wiki-semantic/run.sh "selected-$role" snapshot "$role" 3
done
RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh full-lc snapshot lc 54 yes 3
RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh full-main snapshot main 54 yes 8
python3 -B tests/wiki-semantic/round3.py "$D" --models
oaf -f tests/wiki-semantic/context.js
python3 -B tests/wiki-semantic/quotes.py
```

The optional development directories `pilot-*` and `check-*` are absent
on a fresh reproduction. The release commands exercise the retained
prompts. Use `--models --review` only for an exact replay of reviewed
observations. Changed predictions require fresh adjudication after
inference. The scorer checks prompt equality in matched pairs, exact
citations, distinct coverage, and the per-generation reservations.
