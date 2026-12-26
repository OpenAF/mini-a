# LC output limits, latency and semantic recall

This round compares `db8fc51` and the revised extractor on the
[same public snapshots](sha256.json). [Results](round6.json) and
[adjudicated citations](round6-review.json) are checked by an
[offline scorer](round6.py). It pins source bytes, exact UTF-16
spans, statement hashes, witness postings and direction. Inference
has no access to the labels, review decisions or local predictions.
Only the configured LC role was used for live public inference.
The [previous report](ROUND5.md) includes both roles.

## Prose

The frozen RFC free-form questions remained at **18/20**. The two
remaining keys say “may” where the sources describe capability or
possibility using “can” and “could”. One also requires the client to
implement a cache. These remain qualified observations with their
original modality. Neither receives credit. Normative and stratified
recall remained 19/19 and 28/28, with 750 scoped rule citations.

The new [public prose questions](public-prose.json) improved from
**5/17 to 12/17**. The scorer checks the labelled sentence in the
cited text and requires the event qualifier when applicable. It found
no reversed hits. These are development examples selected before
the grammar changes, including difficult constructions. They are a
small targeted set. Neither the source selection nor the annotations
constitute an independent population estimate.

| Public sample | Parent | Current |
|---|---:|---:|
| Kubernetes controllers | 2/5 | 4/5 |
| Python documentation | 1/4 | 3/4 |
| HTTP RFCs | 2/8 | 5/8 |

New examples include a controller ignoring remaining rules once a
job meets a rule, path objects implementing a named interface, and a
request-response pair consuming one stream. The misses concern a
background action, return order, a definition with a purpose, a
derivation and byte ordering.

| Authored set | Parent recall | Current recall | Current precision | Negative hits both |
|---|---:|---:|---:|---:|
| Blind | 14/14 | 14/14 | 100% | 0/10 |
| Challenge | 13/13 | 13/13 | 100% | 0/10 |
| Transfer | 19/20 | 19/20 | 100% | 0/10 |
| Contrast | 17/17 | 17/17 | 100% | 0/10 |
| Variants | 17/18 | 18/18 | 100% | 0/10 |
| Agreement | 0/14 | 13/14 | 100% | 0/10 |

The [agreement fixtures](agreement) and [separate labels](agreement.json)
were authored after the grammar changes. The parent had no predictions
there, so its precision is undefined. All other authored sets retained
100% measured precision. The scorer includes unexpected non-topic
predictions. The optional trailing component in Transfer and the
mirroring verb in Agreement remain unsupported. There was no second
human annotator.

## Deterministic runs

Each checkout started with fresh wikis. Entities are distinct
endpoint IDs. Relationship counts include rules, topics and structured
triples. Wall time includes a cold JVM and indexing. Memory is process
peak RSS from macOS `time -l`. Other jobs ran concurrently. These runs
used no model tokens.

| Corpus | Examined both | Entities | Relationships | Seconds | MiB |
|---|---:|---:|---:|---:|---:|
| HTTP RFCs | 2324/2324 | 1352 → 1368 | 1222 → 1232 | 22.68 → 18.98 | 510 → 425 |
| Kubernetes | 612/623 | 155 → 158 | 140 → 142 | 4.96 → 5.55 | 249 → 234 |
| Python | 673/673 | 62 → 66 | 56 → 58 | 6.17 → 6.95 | 253 → 215 |
| Petstore | 25/25 | 91 | 138 | 7.35 → 6.32 | 352 → 350 |
| OurAirports | 808/808 | 12469 | 12513 | 36.65 → 39.19 | 1151 → 1139 |

The table uses a second timing pass alternating parent and current
checkouts for each corpus. Every non-timing metric and the multiset
of directed observations and citation digests matched the first pass.
The [results](round6.json) record the repeat under `pairedTiming`.
The first run overlapped heavy load. Its RFC times
were 11.98 → 111.56 seconds. These are individual runs, with no
statistical claim about speed.

All earlier statement citations remained present. Review found 15
supported additions, including two Kubernetes event clauses, two
Python relations and eleven RFC citations. Two repeated field name
citations describe the same fact. Review of the first implementation
caught “fully” attached to an actor. Final extraction retains the
adverb with the original statement.

The 34 existing public probes passed without any reversed hits.
Registry precision and recall stayed at 100% on 67 RFC, 122 Petstore
and 12,465 OurAirports facts. All 12,465 eligible nonempty country
and region fields were cited. Petstore also has 160 archived
excerpts. The 11 Kubernetes exclusions intersect comments. Kubernetes
coverage is partial. Precision on unlabelled text is unknown.

## Configured LC inference

The provider was Ollama, model `gemma4:31b-cloud`, under
`OAF_LC_MODEL`. Both checkouts received the same public inventory,
temperature setting, 16,384 input and 2,048 output reservations per
call, 54 calls maximum per full-scan generation, a 1,048,576-token
budget and a 300-second deadline per generation. Pricing was unavailable.
The runner did not substitute a different model. The isolated local
regression below has a separate purpose.

The parent repeated one overlong response on an enumerated passage
five times across retries and reprocessing. A diagnostic tried a
prompt beginning with the empty response format and instructions to
skip ambiguous statements and lists. On eight previously failing public
batches from the prior round it used 25,260 input and 165 output tokens
in 4.21 seconds with no ceilings. The three proposals received no
discovery or coverage credit.

Using this prompt everywhere finished without ceilings but yielded only
four new relationships. The adaptive version keeps the transcription
prompt for individual high-ranked passages with plain openings. Mixed
batches, retries and numbered or bulleted openings use the compact
prompt. In the first adaptive trial one individual request and two
overlapping mixed batches reached the ceiling. That trial ran before
the provisional count optimization. The compact trial ran before
correcting the degree modifier. Each trial is compared against its
own deterministic layer.

The scorer reconstructs messages from each prompt and every contiguous
range of up to 32 original excerpts. Each request hash must match.
The complete inventory of posting IDs and text hashes must match the
independently read index. Each seen ID must be covered by a successful
response. All full runs used the same evidence order. Prompt changes
and adaptive retries can change the batch boundaries. The selected
controls use identical prompts and hashes across checkouts.

| Full LC scan | Requests | Output stops | Input / output tokens | Accepted / proposed | New | Tokens per new | Seconds | MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Fresh `db8fc51` | 143 | 9 | 341244 / 23163 | 13 / 128 | 10 | 36441 | 224.90 | 1162 |
| Compact trial | 131 | 0 | 325164 / 3089 | 7 / 75 | 4 | 82063 | 159.40 | 1156 |
| Adaptive trial | 135 | 3 | 328619 / 9412 | 13 / 84 | 10 | 33803 | 229.05 | 1084 |
| Current | 135 | 3 | 328619 / 9360 | 13 / 82 | 10 | 33798 | 200.11 | 1165 |

All four scans covered 2,324/2,324 with zero pending. The current
scan reached 545, 1,573 and 2,324 passages in successive generations.
Wall time includes local indexing, checkpointing and model calls.
One paired run showed an 11.0% wall time reduction. Client CPU time
was 123.21 → 125.44 seconds. Peak RSS increased by 3 MiB. Load and
provider variance limit attribution. Total reported tokens fell 7.3%
(364,407 → 337,979), with 59.6% fewer output tokens. The configured
2,048-token ceiling stayed fixed.

The fresh parent and current run produced identical sets of 13
supported citations, all verified by replay. Each added ten distinct
relationships beyond its own deterministic scan, including the first
status digit defining the response class and the CANCEL_PUSH frame
carrying a push ID. HTTP/3 reliance on the HTTP definition of
authority and on QUIC were confirmations. The purpose of DATA frames
refined an existing relationship. No discoveries were unique to the
current run relative to the parent. Including the model layer, entity
counts were 1,368 → 1,384 and relationship counts 1,233 → 1,243.

All 13 current acceptances came from 27 individually prompted
passages. The 108 compact requests contributed to coverage. One
individual response at index 96 hit the output limit. Two compact
responses starting at index 1,797 did too, first with 32 postings
and then eight. Recovery retained all postings. The parent had 103
statement mismatches, ten invalid fields and two references outside
the visible evidence. The current scan had 65 mismatches, one invalid
field, two out-of-scope references and one missing label. The compact
trial rejected 65, two, one and zero in that order. The adaptive trial
rejected 65, two, two and two. Failed requests are separate from
rejected proposals.

The selected control covered 12/2,324 passages in each checkout.
Three identical requests per checkout used 2,657 input tokens each
run. Output was 121 → 115 tokens. The parent accepted 2/6 and
the current version accepted 3/6. All were confirmations. The other
four and three proposals failed statement matching. Wall time was
17.34 → 21.96 seconds and peak RSS was 582 → 544 MiB. The selected
path retains its original prompt and ceiling.

Across all four full runs, four selected controls and eight diagnostics,
LC reported 1,359,534 input and 45,659 output tokens for 564 requests.
These figures exclude the isolated synthetic test. No live
`OAF_MODEL` inference was requested.

## Regressions

- `ojob tests/autoTestAll.yaml` passed 1,063/1,063 with 9,056
  assertions in 1,243.72 seconds at 3,075 MiB peak RSS. The suite
  used `-XX:ActiveProcessorCount=3 -Xmx2304m` and inert loopback JSON
  model descriptors for mocked executors. Unset variables and then
  invalid SLON failed three executor setups. Invalid SLON also exposed
  two graph failures. Standalone builds now handle a missing secret
  store when resolving a model alias. A focused regression checks
  this without a provider.
- Standalone YAML jobs added 193 distinct passes, plus the wiki memory
  check. The standalone wiki job repeated 271 passes. Four intentional
  failures were inside passing evaluation tests.
- All four archived public comparisons matched with 31 passes and
  five dataset-specific skips. Studio passed in light and dark modes.
  The export driver verified all six formats. Twelve paired measurements
  showed a median incremental refresh time reduction of 44.0%
  (2,822 → 1,581 ms, bootstrap 95% interval 38.5–50.8%).
- The separate cloud-disabled Ollama `gemma4:e2b` fixture completed
  12 requests in 127.85 seconds with 871 input and 103 output tokens.
  All nine paired differences were zero and both final answers missed.
- The new tests cover prompt selection, unchanged input evidence and
  reservations, cancellation while a request is in flight, shared passive
  agents, verb agreement, scope and cross-posting provenance. Earlier
  semantic regressions passed, including retries, malformed output,
  outage, timeout, interruption, scope changes, quota and reopen.
- 48 of 50 Discovery Python drivers passed, including unchanged
  reruns of placement, cancellation and recovery after timing failures.
  The worker overlap assertion also failed on both isolated archives
  (`db8fc51` and `bb02717`). Two independent mixed dispatches showed
  local and remote calls starting 971 and 546 ms apart, beyond the
  fixture's 350 ms window. Each had two scheduled tasks, one actual
  concurrent gateway call, two verified results and no duplicate.
  The worker repeated inventory and authorization before the remote
  read. The scheduler's peak counts concurrent reservations and does
  not guarantee simultaneous gateway activity.
  The frozen Phase 0 comparison expects the exact `2a14715` catalog.
  An untouched `db8fc51` reproduces the failure. A separate comparison
  verified that reads, legacy operation order and the full catalog match
  `db8fc51`, including all 21 operations added since Phase 0.
  This round leaves the public operations and the frozen test intact.

## Reproduction

Prepare the public snapshot and inputs as in the
[original report](REPORT.md#reproduction). Export an absolute `D`
for disposable files. Ensure that `OAF_LC_MODEL` resolves to the
intended authorized recipient. The model commands send the public
RFC evidence. Each reprocess has its own explicit budget. Remove
the renewal flags to stop at the first deadline or output stop.

```bash
export OAF_JARGS="-XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Xmx1000m"
unset OAF_MODEL OAF_DECIDE_MODEL
mkdir "$D/base"
git archive db8fc51 | tar -xf - -C "$D/base"
for group in additional transfer contrast variants agreement; do
  mkdir "$D/$group"
  name="$group"
  if test "$group" = additional; then name=challenge; fi
  cp -R "tests/wiki-semantic/$name" "$D/$group/blind"
done
for prefix in before after; do
  (
    if test "$prefix" = before; then cd "$D/base"; fi
    bash tests/wiki-semantic/run.sh "$prefix-snapshot" snapshot
    for corpus in kube python blind pet air; do
      PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-$corpus" "$corpus"
    done
    for group in additional transfer contrast variants agreement; do
      D="$D/$group" PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-blind" blind
    done
  )
done
mkdir "$D/timing"
for corpus in air air-split snapshot rfc kube python pet; do
  ln -s "$D/$corpus" "$D/timing/$corpus"
done
for corpus in snapshot kube python pet air; do
  for prefix in before after; do
    (
      if test "$prefix" = before; then cd "$D/base"; fi
      export PROSE=yes
      if test "$corpus" = snapshot; then export PROSE=no; fi
      D="$D/timing" bash tests/wiki-semantic/run.sh "$prefix-$corpus" "$corpus"
    )
  done
done
python3 -B tests/wiki-semantic/round6.py "$D" --timing "$D/timing" --review
(
  cd "$D/base"
  bash tests/wiki-semantic/run.sh before-lc snapshot lc 3
  RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh direct-before-lc snapshot lc 54 yes 4
)
bash tests/wiki-semantic/run.sh selected-lc snapshot lc 3
RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh adaptive-lc snapshot lc 54 yes 4
python3 -B tests/wiki-semantic/round6.py "$D" --timing "$D/timing" --models
(unset OAF_LC_MODEL; oaf -f tests/wiki-semantic/alias.js)
for name in agreement promptRouting individual modality introductions; do
  oaf -f tests/wiki-semantic/"$name".js
done
python3 -B tests/wiki-semantic/lease.py
```

The development trials are optional and excluded from retained yield.
To verify recorded decisions, set `CHECKPOINT` to each full run's
saved JSON in `state/*.store`, then redirect the output of
`oaf -f tests/wiki-semantic/revalidate.js` to `recheck` beside its log.
Use `--models --review` only with the exact adjudicated outputs.
Different model answers require a fresh review after inference.
