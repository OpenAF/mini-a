# Five-corpus discovery evaluation

The baseline is `3f74470`. Both checkouts read the same public inputs.
The [machine-readable results](results.json) include missing labels, model
receipts summarized by generation, message hashes and memory measurements.
No labels, predictions or operator reviews enter the inference request.

## Deterministic discovery

Each cell gives the baseline followed by the new result. Entities are distinct
endpoint IDs. Relationships are distinct directed ID triples, including
topic links, scoped rule nodes and structured fields. They are candidates,
not a count of approved ontology assertions. Time covers a single cold JVM
launch including indexing. Peak RSS uses macOS `time -l`. Other jobs were
running, so these timings do not establish a speedup.

| Public input | Examined / indexed | Entities | Relationships | Label hits | Seconds | Peak MiB |
|---|---|---|---|---|---|---|
| RFC 9110–9114 | 2324/2324 → 2324/2324 | 1168 → 1308 | 1086 → 1194 | 0 → 10/10 | 8.86 → 22.83 | 1650 → 1511 |
| Kubernetes controllers | sampled → 612/623 | 136 → 140 | 127 → 130 | 0 → 2/6 | 3.15 → 9.41 | 551 → 601 |
| Python library | sampled → 673/673 | 51 → 54 | 48 → 51 | 0 → 3/6 | 3.40 → 8.47 | 545 → 629 |
| Petstore OpenAPI | sampled → 25/25 | 91 → 91 | 138 → 138 | 6 → 6/6 | 4.73 → 12.42 | 631 → 749 |
| OurAirports | sampled → 808/808 | 378 → 378 | 336 → 336 | 6 → 6/6 | 11.31 → 38.48 | 1884 → 1423 |

A final deterministic RFC rerun under
`OAF_JARGS="-XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Xmx768m"`
used 461.9 MiB peak RSS and 12.96 seconds. All 1,242 observation labels,
predicates and passage and statement hashes matched the uncapped run.
This is a local JVM option for reproduction. Production defaults were
left unchanged. The model-backed run was not tested with this cap.

The two baseline model roles saw 16 and 24 postings respectively in six
calls each. The snapshot yielded 111 selected postings under the old
policy, compared with the historical 113. Full mode uses all 2,324.

The old non-RFC sampler did not report a full passage denominator. Eleven
Kubernetes postings intersected comments and were excluded. The real raw
Petstore import produced 25 indexed passages. The existing 160-excerpt
saved-review fixture is a different test. CSV records were split into
three files before indexing on both sides to respect the page size limit.
Deterministic runs make no inference calls.

The unchanged RFC evaluator measured 67/67 registry relations with zero
false positives on both sides. Scoped observations rose from 665 to 750.
Normative recall rose from 17/19 to 19/19 and stratified recall from
14/28 to 28/28, with zero extra statements in those final samples.
After collapsing repeated citations, all 650 baseline rules survived
and 85 were added. A separate [post-run review](rule-audit.json) of
20 baseline and 20 added rules (seed 411) found the subject, modality
and lookup verb supported by the full cited text in 20/20 for both.
This is sampled precision, separate from the prelabelled recall tests.
The frozen free-form score rose from 1/20 to 3/20. Most of the difficult
relations still require reasoning beyond direct clauses. Only 617/2324
postings supplied a non-topic candidate before model review.

The separate [source probes](labels.json) were labelled from the documents
and inspected during development. Their combined recall increased from
12/34 to 27/34. Neither run hit a reversed control. These probes cannot
estimate precision on unlabelled facts. Independent field oracles found
122/122 Petstore relationships and 288/12465 OurAirports fields on both
runs, with 100% measured precision. The 96-field-per-page extraction limit
leaves field recall at 2.31% on the latter. Full traversal does not remove
that limit.

The additional [held-out texts](heldout) are small, authored domain
paraphrases frozen separately from the [answers](heldout.json) before
running either checkout. Scoring **every non-topic prediction** gave
5/14 → 11/14 recall (35.7% → 78.6%), 100% precision both times and
zero hits on ten explicit negative controls. Kubernetes improved from
1/3 to 3/3, Python stayed at 1/3, HTTP improved from 1/3 to 2/3,
Petstore from 1/2 to 2/2 and airports from 1/3 to 3/3. The scorer
normalizes listed inverses and class predicates independently. This
controlled challenge is small and separate from the public-document
measurements. It has no second human annotator.

## Configured inference

The provider for both roles was Ollama. The local gateway used the
configured cloud models. Only public RFC text was supplied. Pricing was
unavailable. The token figures below are actual provider usage for the
specified runs, excluding exploratory trials. The request reserves the
maximum even on failure. The default matched test used three calls,
16,384 input and 2,048 output tokens per call, a 300-second deadline,
temperature zero and identical validation. The three SHA-256 digests of
the role-independent messages match exactly. Each model saw the same
12 postings. Full runs adapt to responses and are not matched pairs.

| Run | Calls | Input / output tokens | Accepted / proposed | Audited new | Seconds | Peak MiB |
|---|---|---|---|---|---|---|
| Baseline ergo:cloud | 6 | 6446 / 11059 | 2/4 | 0 | 45.91 | 1261 |
| Baseline gemma4:31b-cloud | 6 | 6137 / 447 | 4/8 | 0 | 12.53 | 1327 |
| Matched ergo:cloud | 3 | 2649 / 4120 | 1/8 | 0 | 38.03 | 1750 |
| Matched gemma4:31b-cloud | 3 | 2657 / 139 | 2/7 | 0 | 26.18 | 1553 |
| Full mode ergo:cloud (partial) | 3 | 7625 / 4385 | 0/0 | 0 | 142.66 | 2302 |
| Full gemma4:31b-cloud | 99 | 340962 / 7384 | 10/259 | 4 | 237.09 | 2435 |

The historical 1/46 result was a different run. The two fresh baseline
runs used the old sampler with a six-call ceiling. Main had two invalid
decisions and two missing labels. LC rejected one each for statement,
shape, self-link and field errors. The new matched pair rejected seven
and five respectively for statement mismatch. Literal occurrence alone
does not establish the grammatical subject, predicate or complete object.

The main model initially returned three invalid responses at its
2,048-token ceiling. Smaller retries at 8 and 2 postings recovered a
valid empty batch after two invalid decisions. That separate three-call
budget ended at **2/2,324**, with no new relationship. There is no
full-corpus main model score. A later diagnostic change separates
`output_limit` from other invalid decisions. The recorded receipts keep
the original error codes.

Including development trials, recorded generation receipts account
for 318 LC calls (1,038,715 input and 34,696 output tokens) and 31 main
calls (54,389 input and 50,001 output tokens). These are provider usage
figures from the harness, not a billing reconciliation.

The final LC pass traversed all 2,324 passages in two confirmed generations
(54 and 45 calls). Rejections included 206 statement mismatches, 17 invalid
fields, 13 invalid shapes, 12 missing labels and one duplicate. Unlike the
earlier 92-call trial, no batch remained partial. The [post-run audit](review.json)
binds all ten accepted candidates to their exact source spans. All ten
were supported. Four exact confirmations and two refinements are excluded
from the **four new facts**.

- TRACE requests a remote application-level loop-back of the request message.
- The first status-code digit defines the response class.
- HTTP/2 is an instantiation of the HTTP message abstraction.
- A server uses HTTP/3 settings values to determine whether to accept 0-RTT data.

The LC checkpoint contains 1,316 endpoint IDs and 1,200 distinct ID
triples. The six additional triples include the two refinements.
The DATA frames purpose and delta-seconds time qualification were already
covered by shorter relationships. The recorded counter classified the
second as novel. The audit excludes it and the subsequent counter also
normalizes trailing participial clauses. This changes classification only.
The evidence remains intact. These are reviewable candidates. Model
coverage measures evidence sent in parsed batches, never completeness
of the semantics. Candidate coverage reached 619/2324.

## Reproduction

Use an empty, absolute fixture directory and run from the project root.
The fetcher checks the recorded SHA-256 values before processing. If
upstream files change, use the matching archived bytes. Preserve the
same ingested RFC page envelopes for every paired run. For the baseline,
copy only the harness directory into a disposable archive of `3f74470`.
Run the following preparation steps once, using that checkout for the
`base-text` step. Keep all credentials outside the fixture directory.

```bash
export D="$(mktemp -d)/inputs"
python3 tests/wiki-semantic/prepare.py "$D"
bash tests/wiki-semantic/run.sh base-text text
mkdir "$D/snapshot"
cp "$D"/base-text/wiki/text/rfc*.md "$D/snapshot/"
```

Run the following on each checkout using unique names. Use `before`
and `PROSE=no` on the baseline, then `published` and `PROSE=yes` on
the new version. The RFC setting is independent of PROSE.

```bash
prefix=published
bash tests/wiki-semantic/run.sh "$prefix-snapshot" snapshot
for corpus in kube python pet air blind; do
  PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-$corpus" "$corpus"
  python3 -B tests/wiki-semantic/check.py "$D" "$corpus" "$D/$prefix-$corpus"
done
python3 -B tests/wiki-semantic/check.py "$D" rfc "$D/$prefix-snapshot"
python3 tests/wikiRfcMetrics.py "$D/$prefix-snapshot/wiki" "$D/$prefix-snapshot"/state/*.store/*.json
python3 -B tests/wiki-semantic/recovery.py
oaf -f tests/wiki-semantic/clauses.js
```

For the six-call reference trials, run the same harness on the baseline
with `bash tests/wiki-semantic/run.sh orig-main snapshot main 6` and
`bash tests/wiki-semantic/run.sh orig-lc snapshot lc 6`. These commands
send public text to the configured models.

The following commands **send public text to the configured providers**.
They confirm the profile and run. The last two arguments opt into all
postings and cap the number of additional confirmed budgets. Reopening
uses the stored recipient. Check receipt status before continuing. Missing
roles fail. The script never substitutes models. Use the scorer only after
inference. The optional `--review` verifies the exact archived LC prediction
set and will reject changed model output.

```bash
for role in main lc; do
  bash tests/wiki-semantic/run.sh "matched-$role" snapshot "$role" 3
done
diff <(grep '^HASH ' "$D/matched-main/log") <(grep '^HASH ' "$D/matched-lc/log")
bash tests/wiki-semantic/run.sh verified-lc snapshot lc 54 yes 2
bash tests/wiki-semantic/run.sh verified-main snapshot main 3 yes 0
python3 -B tests/wiki-semantic/check.py "$D" rfc "$D/verified-lc"
python3 -B tests/wiki-semantic/compare.py "$D" --models
```

## Local validation

The aggregate `ojob tests/autoTestAll.yaml` returned success with 1,063
passes, zero failures and 9,056 assertions. Standalone YAML runs logged
193 additional distinct PASS labels, including nested evaluation fixtures.
The evaluation bridge deliberately exercises four negative outcomes and
passed its outer assertion. The separate wiki run repeated 271 aggregate
labels. The wiki memory job also passed. The first aggregate attempt
exposed lost concurrent subtask submissions. Publishing the queue and
inputs under the transition lock passed 60 repetitions of the original
check. The executor fixtures require the model environment at initialization.

After the successful result was written, an OpenAF shutdown hook logged
a Rhino `EmbeddedSlotMap.removeSlot` null pointer exception. The stack
did not identify the deleting script. Three standalone MVS channel
shutdown checks did not reproduce it. This runtime issue remains open.

The unmodified cancellation, interruption, worker overlap and worker
fault fixtures passed in isolation with the bounded JVM options above.
Under concurrent load, process startup had exceeded fixture timeouts.
All four archived real-world replays and their comparison files matched
byte for byte (31 tests passed, five dataset-dependent skips). The
database, worker and scripted MCP checks used disposable local services.
No production publication, hosted CI or browser testing was performed.
