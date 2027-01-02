# Discovery follow-up from d114045

The [offline results](round2.json) compare the parent checkout with
[a7cfcbf](https://github.com/OpenAF/mini-a/commit/a7cfcbf). The
[original report](REPORT.md), questions, controls and answers are frozen.
Both runs use identical archived public inputs checked against
[SHA-256 digests](sha256.json) and the same ingested RFC page envelopes.

## Deterministic results

Coverage counts indexed postings. Entities count distinct endpoint IDs.
Relationships count distinct directed triples including topic and rule
links. These are candidates. The last two columns measure a single cold
process, including indexing, using macOS `time -l`. Other jobs ran
concurrently. The figures do not establish a speedup.

| Corpus | Examined on both | Entities | Relationships | Label hits | Seconds | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| HTTP RFCs | 2324/2324 | 1308 → 1322 | 1194 → 1205 | 3 → 8/20 free-form | 13.48 → 13.00 | 488 → 501 |
| Kubernetes | 612/623 | 140 → 148 | 130 → 135 | 2 → 6/6 | 3.54 → 3.90 | 241 → 244 |
| Python | 673/673 | 54 → 59 | 51 → 54 | 3 → 6/6 | 3.52 → 6.42 | 240 → 242 |
| Swagger Petstore | 25/25 | 91 → 91 | 138 → 138 | 122 → 122/122 structured | 5.65 → 5.54 | 355 → 375 |
| OurAirports | 808/808 | 378 → 12469 | 336 → 12513 | 288 → 12465/12465 structured | 17.70 → 35.79 | 792 → 1156 |

The RFC registry remained 67/67 at 100% precision and recall. All 750
rule citations were retained, including 448 conditional and 89 exception
markers. The normative and stratified samples stayed at 19/19 and 28/28.
The ten separate RFC prose probes remained correct. Scoped rules often
lack the exact relation required by a free-form question. Twelve of the
twenty questions still miss, including indirect requests, alternative
actions and version-specific mappings.

All public probes had zero reversed-control hits. The structured oracles
found zero false positives. Petstore's 25 raw-ingest postings are distinct
from the older 160-excerpt saved review. Eleven Kubernetes postings
intersect comments and remain excluded from complete coverage. Visible
paragraphs within them can provide citations. The CSV oracle covers the
nonempty name, code and ISO country fields in the snapshot. All 12,465
were grounded, with no exclusions or overflow. Public ontology queries at
offsets 0, 12400 and 12500 returned 100, 100 and 13 claims. Large internal
ontology projections retain their existing safety ceilings.

The earlier authored five-domain set improved from 11/14 to 14/14.
On a [second frozen challenge](challenge) with [separate labels](challenge.json),
recall improved from **5/13 to 10/13**. Both challenges score every
non-topic prediction, with 100% precision and no hits on their ten negative
controls each. The new challenge still misses selection, the second verb
of a coordinated action and geographic membership. These are small
authored controls without a second human annotator. They cannot establish
corpus-wide precision. No answer files enter either inference path.

The [post-run review](round2-review.json) binds all 55 additional public
statement citations and three controlled additions to exact spans. All
were supported. These include repeated evidence for 36 numbered names.
They do not represent 58 new distinct facts. The replay check fails if
any old statement citation disappears or a new one lacks adjudication.

## Configured provider comparison

Both configured models ran through the local Ollama gateway. Main used
`ergo:cloud`, LC used `gemma4:31b-cloud`. Only public RFC text was supplied.
Prices were unavailable. The matched trials used three calls, temperature
zero, 16,384 input and 2,048 output tokens per call, a 300-second
generation and identical validation. The three message hashes agree.
Each generation reserved the per-call maximum before dispatch, subject to
a 1,048,576-token ceiling and its own call limit.

| Run | Reviewed | Calls | Tokens in / out | Accepted / proposed | Audited new | Seconds | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Parent main, ambient settings | 4 | 3 | 9016 / 5190 | 1/2 | 0 | 31.22 | 560 |
| Parent LC, ambient settings | 15 | 3 | 5782 / 236 | 1/12 | 0 | 16.00 | 559 |
| Parent main, matched | 12 | 3 | 2649 / 4292 | 3/8 | 1 | 27.33 | 550 |
| Parent LC, matched | 12 | 3 | 2657 / 113 | 3/6 | 0 | 14.61 | 563 |
| Current main, matched | 12 | 3 | 2649 / 4292 | 3/8 | 1 | 32.30 | 561 |
| Current LC, matched | 12 | 3 | 2657 / 113 | 3/6 | 0 | 18.78 | 574 |
| Full LC | 2324 | 96 | 334054 / 7058 | 10/244 | 3 | 126.24 | 1180 |
| Full main | 2324 | 256 | 417308 / 268849 | 8/161 | 3 | 2026.30 | 1138 |

The ambient parent runs used different evidence because configuring
embeddings triggered an extra acquisition decision even for a fixed
wiki-only RFC inventory. Main returned two invalid decisions. Disabling
only that unrelated embedding setting for the parent yielded a real
matched pair. The fix removes that dependency in this path. When both
versions receive identical requests, the outcome is unchanged. Main
and LC rejected five and three statement mismatches respectively.
The matched main run found the GET method's request for transfer of a
current selected representation of the target resource. The other
two accepted main proposals and all three LC proposals were confirmations.

Full scans adapt to failures and are not matched pairs. LC completed in
two budgets. The 234 rejections comprised 177 statement mismatches, 23
invalid fields, 23 invalid shapes, ten missing labels and one duplicate.
Of ten accepted proposals, five confirmed existing facts. Two added
detail about a request method and the purpose of DATA frames. The
automatic page-local counter reported four novel triples. Review reduced
that to three by excluding the longer description of the same request
method. The three new relationships concern the first status-code digit
defining the response class, HTTP/2 instantiating the HTTP message
abstraction and server use of settings when deciding on 0-RTT data.

Both full runs began during development on the same public snapshot.
Their deterministic layer lacks one later passive prohibition citation
about generic stream compression. Comparing all other deterministic
endpoint labels, predicates and posting hashes to the final scan found
no differences. This missing citation does not overlap a model addition.
New means absent from the deterministic layer in this experiment.
Earlier releases may have discovered the same relationship.

Main completed in nine bounded generations. The 259 charged reservations
included 256 provider requests. The logs show 44 output ceilings, four
deadlines and one expired reservation previously classified as a lost
lease. Three reservations expired before dispatch. Time sums the active
harness processes including reopening, excluding operator gaps. Usage
counts reported tokens and can omit unreported work at a timeout.

Main rejected 131 statement mismatches, 13 invalid fields and nine missing
labels. Of eight accepted, four confirmed existing facts. One qualified
the same request method as LC. Three were new. Main independently found
the relationship between the status-code digit and response class. It
also found that a CONTINUATION payload contains a field block fragment
and that CANCEL_PUSH carries a push ID encoded as a variable-length integer.
Together the two full runs found **five distinct new relationships**.
The selected-evidence GET result brings the total to six. None was
automatically promoted.

The two full checkpoints each contain 2,324 unique reviewed postings,
626 candidate-bearing postings, 1,328 endpoints and zero pending
postings. Main has 1,208 distinct triples, LC 1,209. Both scored 7/20
on the free-form set and 67/67 on the registry. The later deterministic
fix brings the former to 8/20. Development proceeded across confirmed
reopens. Main isolated an overflowing passage, stalled again, and
continued after the single-posting prompt and recovery logic changed.
The reserve-before-dispatch check now distinguishes a model deadline
from a lost lease. The run did not require a second pass over deferred
postings. A separate transition test covers that case. These are
longitudinal recovery results, not a clean latency comparison between
providers. The previous [published full-mode results](REPORT.md#configured-inference)
were 2/2324 for main on a three-call budget and 2324/2324 for LC
with four new relationships in 99 calls. Differences in call budgets
and stochastic output preclude attributing the entire improvement to
the fallback.

Across completed benchmark and development harness generations the
receipts record 271 main requests (436,782 input and 291,672 output
tokens) and 111 LC requests (350,329 input and 7,807 output tokens).
These totals include the paired runs. They exclude a stopped main pilot
with 15 dispatches and at least 43,387 input and 23,512 output tokens
recorded before interruption. Separate prompt diagnostics used six main
requests (19,042 input and 6,248 output tokens) and two LC requests
(6,460 input and 180 output tokens). No dollar estimate was available.

## Reproduction

Use the [original preparation steps](REPORT.md#reproduction) through
creating the snapshot. Run from the checkout with a disposable absolute
`D` and both configured model variables. Use a separate directory for
the archive. All inference commands below send public text to the
configured providers. Inspect the recipient and budget first. The last
argument to `run.sh` caps extra generations. Reopening does not reset
the generation history. Omit the renewal flags to stop at a deadline
or output error. For a manually reviewed, non-uncertain stop, passing
`CONFIRM_REVISION` with that exact revision on reopening allows one
reprocess against the existing refresh count. Normal authorization,
revision checks and generation limits still apply.

```bash
export OAF_JARGS="-XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Xmx1000m"
mkdir "$D/base" "$D/additional"
git archive d114045 | tar -xf - -C "$D/base"
cp -R tests/wiki-semantic/challenge "$D/additional/blind"
for prefix in before after; do
  (
    if test "$prefix" = before; then cd "$D/base"; fi
    bash tests/wiki-semantic/run.sh "$prefix-snapshot" snapshot
    for corpus in kube python blind pet air; do
      PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-$corpus" "$corpus"
    done
    D="$D/additional" PROSE=yes bash tests/wiki-semantic/run.sh "$prefix-blind" blind
  )
done
python3 -B tests/wiki-semantic/round2.py "$D" --review

for role in main lc; do
  (
    cd "$D/base"
    bash tests/wiki-semantic/run.sh "old-$role" snapshot "$role" 3
    unset OAF_EMBED_MODEL
    bash tests/wiki-semantic/run.sh "prior-$role" snapshot "$role" 3
  )
  bash tests/wiki-semantic/run.sh "check-$role" snapshot "$role" 3
done
bash tests/wiki-semantic/run.sh full-lc snapshot lc 54 yes 2
bash tests/wiki-semantic/run.sh full-main snapshot main 54 yes 0
# Inspect the receipt and confirm any additional budgets before this optional command.
REOPEN=yes RETRY_OUTPUT=yes RENEW_DEADLINE=yes bash tests/wiki-semantic/run.sh full-main snapshot main 54 yes 8
python3 -B tests/wiki-semantic/round2.py "$D" --models
```

Provider answers vary. The optional `--review` with `--models` also
requires the exact archived predictions. Re-adjudicate changed outputs
separately. Never send the review or expected answers to inference.

```bash
export TMPDIR=/private/tmp   # macOS canonical temporary path
python3 -B tests/wiki-semantic/compatibility.py
python3 -B tests/wiki-semantic/fields.py
python3 -B tests/wiki-semantic/recovery.py
oaf -f tests/wiki-semantic/clauses.js
oaf -f tests/wiki-semantic/windowChecks.js
```

## Regression notes

The original historical Phase 0 script failed its exact catalog comparison
with `2a14715`. Its extraction comparisons, negative controls and six
read-only MCP requests passed. The same catalog difference is present in
`d114045`. The [three-version check](compatibility.py) found identical
read responses and catalogs between the parent and this checkout, and
all earlier operations retained in order. The 21 intervening additions
are `wiki.answer` and 20 ontology operations. A separate move round trip
preserved the marker and body. Both modern versions restored the section
backlink missing from the historical version. The original fixture is
unchanged and still fails.

Focused retry, coverage, recovery and worker scenarios ran
alongside separate provider, authorization and persistence checks. The
cancellation and pause fixtures passed, missed their timing windows on
a repeat under load, then passed again after competing discovery jobs
ended. Cancellation took 2.733 seconds including JVM startup against
a 2.8-second gate. The timeout assertions are unchanged. The bounds
fixture exposed a missing source-list assumption in an early revision.
The final path uses the existing inventory and passed the original test.

All four archived real-world replays and their comparison files matched
byte for byte (31 passed, five dataset-dependent skips). The separate
12-pair local refresh benchmark measured a 41.6% median improvement over
a full refresh, with a bootstrap interval of 36.1% to 48.4%. This
measures existing incremental reuse on the fixture, independent of the
cold five-corpus timings. Studio checks passed in light and dark modes.
Of 50 `tests/wikiDiscovery*.py` entry points, 49 exited successfully and
Phase 0 failed as described above. The separate cloud-disabled Ollama
synthetic fixture used its own installed `gemma4:e2b` model for 12
requests (871 input and 103 output tokens, 56.47 seconds). Its nine
paired differences were zero and both final identifier answers missed.
This describes only the isolated regression. The configured-model
measurements above exclude it. No production publication or hosted CI ran.

`ojob tests/autoTestAll.yaml` passed 1,063/1,063 with 9,056 assertions.
The first aggregate JVM was stopped when its 1,000 MB heap filled.
The complete rerun used `-XX:TieredStopAtLevel=1 -XX:+UseSerialGC -Xmx3072m`,
took 1,991 seconds under concurrent load and peaked at 3,815 MiB RSS.
The earlier reported shutdown exception did not recur. Standalone YAML
jobs logged 193 additional distinct PASS labels, including nested
evaluation fixtures. Four negative evaluation cases intentionally log
FAIL and their enclosing check passed. The separate wiki run repeated
271 aggregate labels. The standalone wiki memory check passed.
