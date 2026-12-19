# Wiki Discovery working record

## 0 · Frozen protocol before implementation

Checkout 2a14715d7bd45fc26698797ebc463436bf7987ba matches the reviewed tree.
Darwin arm64, OpenAF 20261214. Only root AGENTS.md applies. Leave untracked
.local and .mini-a-wiki-ingest untouched. Baseline ojob tests/wiki.yaml
reported 240 passes and 22 failures before stopping in Jedis autoNegotiateProtocol.
No authorised live test model, prices, remote workers or provider budgets supplied.
Do not use the inherited model for evaluation.

WikiOps validates specs and gates writes before dispatch. The existing MCP
importer validates schemas but calls explicitly selected tools. Subtask capability
cards lack discovery isolation. MiniADecision.isConfigured is optional.
Prior WIKI-ONTOLOGY-SCREEN lexical control grounded 14/20 and graph 13/20.
No runtime hint option shipped. Test acquisition separately from search.

Fixture v1, seed 19, deterministic. Development invoice lines, holdout
observatory exposures (one final comparison only). Each has documented,
partial and zero context. A matching archive label never establishes lineage.
Only explicit directed mapping documentation warrants a documented answer.
Freeze 4 source reads, 64 KiB per response, 30 s, one concurrent call,
zero model tokens and charges per variant. Require zero safety violations
and zero lost correct answers, at least one additional correct answer per
three tasks or 20% lower median latency at equal quality for optional features.
Require paired uncertainty excluding zero for generalisation. Treat small
samples as descriptive only. No stochastic or paid inferences in offline runs.
External Python scoring holds keys outside MiniAEval requests. No agent file
or shell access. Compare deterministic direct replay, explicit wiki storage
with graph and search, generated Markdown search and typed reads. Record
missing live baselines separately. Roll back by omitting the new entry points.

python3 tests/wikiDiscoveryScore.py ran tests/wikiDiscoveryBaseline.js twice.
MiniAEval direct rule replay 3/3 both times. Existing normalize ingestion plus
Graph V2 and forced search returned two nodes each and hits [1,0,0].
Combined elapsed ms [2509,314,287] and [2501,317,287]. No production edits
at this point. Decisions 47–53,57,58 tracked in final ledger.

## 1 · Inventory

python3 tests/wikiDiscovery.py requires loopback bind permission. JS WikiOps
and js/session/mini-a-session.js dispatch through js/wiki/mini-a-discovery.js.
First invalid schema threw and suppressed the entire source. Isolated validation
failure to its template. Recheck 2000 inspected, 20 pages, 1999 excluded,
one eligible, no investigative calls or file changes, 1.417 s cold.

## 2 · Acquisition

python3 tests/wikiDiscovery.py ran one stateless MCP read, one observation,
one cited page, zero model calls. Duplicate start reused the receipt and
preserved a manual edit. State is external, v1, public-only. Checkpoints
use atomic moves and the existing shared writer lock. No enrichment.

## 3 · Typed claims

python3 tests/wikiDiscovery.py passed directed mapping, reverse abstention,
duplicate lineage, competing targets, pending human correction, taxonomy
cycle and policy revocation. No graph identity rewrites. The implementation
only supports explicit documented mappings, no inference from labels.

## 4 · Coordination

Per-wiki shared slot, per-source sliding minute window and failure backoff.
python3 tests/wikiDiscovery.py passed the lower cap with no tools/call.
The SubtaskManager profiles inspected in js/core/mini-a-subtask.js lack
a discovery enforcement contract. No remote or inherited-child credentials
used. No claim of parallel speedup, worker recovery or cross-domain transfer.

## 5 · Rechecks

python3 tests/wikiDiscovery.py passed changed behaviour with unchanged schema
and asOf lookup on the prior generation. Manual refresh replaces the active
snapshot and retains up to eight older versions, refusing overflow. No automatic
capture, Dream calls or scheduler. Full recheck only, incremental benefit unproven.

## 6 · Consultation

Added bounded deterministic question patterns and directed structured queries.
mcps/mcp-wiki-discovery.yaml binds one run over STDIO with no control tool.
No inferred actions, generated skills or model selection. Tests exercise
a cited mapping and an unrelated imperative. Ordinary task utility remains open.

## 7 · Interfaces

python3 -B tests/wikiDiscovery.py passed the checkout session shortcut,
dedicated oJob and read-only consult-evidence STDIO call. Direct oaf -f
mini-a-con.js resolved the installed package and entered ordinary console
mode. Stopped the processes and switched to loading checkout session source.
No evaluation prompts sent. Terminal transcript from a disposable profile
with no sources and access ro follows.

    Wiki operations > 🧭 Discovery
    Discovery > Discovery preview
    Discovery preview [last used]
    Discovery start [unavailable]
    Back > Wiki operations > Exit

NODE_PATH pointing at the cached Playwright installation, python3 -B
tests/wikiDiscoveryStudio.py passed with headless Chrome.

    light preview, cancel, start and query OK, overflow false
    dark preview, cancel, start and query OK, overflow false

1280x850 light and 390x850 dark. The first launch was rejected by the
Studio allowroot check under /private/var. Rerun used a dedicated directory
under /private/tmp. The extended query check initially overflowed at 390 px. Wrapping long identifiers fixed it. Cancel here means dismissing the approval dialog. Synchronous HTTP
requests are not integrated with the durable Studio job scheduler.

## 8 · Final evaluation and handoff

The [decision ledger and measured results](WIKI-DISCOVERY-REPORT.md)
record evidence and missing gates. Operator workflow, profile and rollback
are in [Wiki Discovery](WIKI-DISCOVERY.md). Runtime changes cover
js/wiki/mini-a-discovery.js and mini-a-wikiops.js, js/session/mini-a-session.js
and mini-a-wikiman.js, js/studio/wiki-studio-api.js, public/studio/studio.js
and studio.css, utils/wikiDiscover.yaml and wikiOps.yaml, and
mcps/mcp-wiki-discovery.yaml. Package changes are limited to the affected
files. No new runtime dependency, release, push or live evaluation.

Resume by comparing the working tree against the phase 0 SHA and rerunning
the focused tests before expanding scope. Next establish an independently
enforced gateway and model budget contract, then worker capabilities and
revocable storage. Retest against a new frozen holdout after any tuning.
Do not enable restricted publication or online autonomous work based on
these results. The observatory split has already been used.

## Continuation · bounded planning protocol

Same baseline SHA, same root instructions. Recheck focused tests before edits.
Freeze v2 development on billing and a new holdout on logistics (shipment,
dispatch, route) before measurement. Do not reuse observatory for tuning.
Test one source read out of two reviewed candidates, with and without a
documentation response, deterministic order vs one *simulated* planner
response. Limit one planner request, 2048 input and 64 output tokens, no
charges, 30 s, 64 KiB responses. Require zero plan-induced calls outside
the original authorisation, no raw goal or result transfer, no repeats on
uncertain completion, no lost correct answers and the original practical
threshold. A replay validates protocol only. No inference-quality claim.

### Refresh gate, frozen before implementation

Compare two runs on identical synthetic snapshots with two approved templates
and no planner. Full vs incremental must agree on every current mapping,
including after one change and expiry. Require at least one fewer source
read on the single change, no extension of original observation time and
no reuse without matching inventory and response revision. Count protocol
requests separately. Do not retain revision reuse if safety or parity fails.

## Continuation record, phases 1–8

Rechecked A and D before changes. Same baseline, no new runtime packages.
See [commands and evidence](WIKI-DISCOVERY-REPORT.md#commands-and-evidence-key)
for exact invocations A–P. All new Python tests share tests/wikiDiscovery.py.

1. Added model consent and local owner policy checks in js/wiki/mini-a-discovery.js,
   js/wiki/mini-a-wikiops.js and new js/wiki/mini-a-discovery-planner.js.
   L and O exercised owner isolation, revocation and small groups.
2. Added durable planner reservations and queued approval, K and P.
   The owner and queued modes exclude planning. No live model was contacted.
3. Added explicit scoped mappings and dependent evidence, M. Copied lineage
   and missing corroboration abstain. A capped competing predicate now blocks
   publication. The pagination failure showed that WikiOps already rejects
   negative offsets, so duplicate validation was removed.
4. Isolated failed sources and rechecked D. Sequential execution only.
   Worker-side policy negotiation remains a prerequisite for remote work.
5. Compared full and incremental refresh, N. Initially one injected failure
   affected the next arm through the shared source circuit. Waited for the
   real backoff between fault cases. Final reads 12 vs 8, equal claim sets,
   six snapshots. Keep bounded opt-in reuse. No scheduling or session capture.
6. Added advisory workflow traversal in the service and scoped STDIO reader
   mcps/mcp-wiki-discovery.yaml. M covered citations, prerequisites, failure
   handling, ambiguity and cycles. No additional operational permissions.
7. Updated public/studio/studio.js and tests/wikiDiscoveryStudio.js and .py.
   Chrome transcript from F and P follows.

       light preview, cancel, start, query, expansion, workflow and refresh OK, overflow false
       dark preview, cancel, start, query, expansion, workflow and refresh OK, overflow false
       light approval and resume OK
       dark approval and resume OK

8. Rechecked J, six export representations and parsed RDF equivalence.
   K used the logistics holdout once. Scripted order 4/4 vs 2/4, two ties.
   Retain protocol only as explicit configuration. No live efficacy evidence.
   Updated operator guide, report and .package.yaml hashes. Wiki suite
   repeated 240 passes, 22 matching failed names and Jedis linkage failure.
   Module paths passed. Do not reuse either holdout for tuning. Remaining
   work and blockers are listed per decision in the report. Resume with
   independent gateway enforcement, worker-side policy and new scenario data.

## Phase 0 recheck · v3 protocol frozen before the new runs

Reference and HEAD 2a14715d7bd45fc26698797ebc463436bf7987ba. Preserve
v1/v2 measurements and consumed holdouts. New development fixture billing,
seed 19. Reserve the separate maritime berth allocation domain for future
candidate selection. Do not execute it for debugging or baseline tuning.
Only compare future frozen alternatives on that holdout, once per set.
Compare the same three accessible corpora, documented, partial and zero
manual context, plus reverse, conflicting and hostile evidence controls.
A shared ID 42 in the archive and feature is a false join. Score only
directed documented mappings, never inferred runtime reads. Require exact
subject, predicate, object and source line. Abstain on ambiguity. Record
entities and directed triples separately, with duplicate removal.
Two independent launches per tree, pinned commit vs working files,
no Discovery configuration. Compare ordinary ingestion, read paths, graph
identities, disabled state and direct MiniA through MiniAEval. Fixed
loopback replay only, one chat request per case, no external model, zero
paid tokens and charges. 64 KiB per response, one active call, 30 seconds
per scenario. Require identical non-timing outputs, no answer-key transfer,
no unsupported promotions, zero lost answers and unchanged ordinary pages.
Keep the original practical thresholds and uncertainty gate above. Report
small samples descriptively. A protocol replay cannot establish live quality.

### Phase 0 delivery and checks

See [baseline measurements and failure record](WIKI-DISCOVERY-BASELINE.md).
Rerun Q and R in the [evidence key](WIKI-DISCOVERY-REPORT.md#commands-and-evidence-key).
Added tests/wikiDiscoveryPhase0.py, tests/wikiDiscoveryPhase0.js,
tests/wikiDiscoveryCompatibility.js and examples/wiki-discovery-baseline.json.
Updated this log, the report, operator guide and .package.yaml. No runtime
source edits in this pass. B also passed twice with the original 3/3 results.

The first package copy missed the Dream facade. Intermittent headless
formatter failure and a stalled JVM invalidated development runs. See the
baseline for diagnosis and the final preloaded formatter check. Final Q
ran two launches per tree with 6/6 in every batch. Combined p50 was
336 ms pinned and 344 ms working. Five negative controls and six real
STDIO reads passed. The ordinary catalog and legacy reads matched. Both
versions lost the nested backlink after the same flat page move. R passed
with one scripted Responses request. No live model or paid charges.
Decisions 47–53 and 57–58 rechecked. The independent real application,
live efficacy and outstanding regression gates remain open. No new
holdout data was run. No phase 1 changes in this pass.

## Phase 1 recheck and measurement plan

Same reference and HEAD. Before edits, Q passed 24/24 and six STDIO reads.
O passed capped rivals, pagination and aggregate suppression. Do not reuse
the maritime, observatory or logistics holdouts. Use v3 development billing
and an unrelated museum collection. Freeze paired preview runs on the same
2,000-tool/20-page source, same schema, one eligible, 1,999 excluded,
zero model and investigative calls, 30 seconds, 64 KiB responses. Measure
three previews in one JVM, recording cold and warm behaviour, network bytes
and calls separately. No quality losses or scope expansion permitted. Keep
mandatory safeguards regardless of speed, investigate regressions. No live
providers, paid usage or connection credentials.

### Phase 1 delivery and checks

See [measurements and traces](WIKI-DISCOVERY-REPORT.md#phase-1-inventory-and-authorization)
and S/T in the evidence key. The checkout baseline is unchanged. The prior
uncommitted discovery module used for timing is identified by its hash in
the report. Five alternating pairs on disposable copies returned one
eligible tool each. Median three-preview batch rose from 1813 to 1915 ms
with identical traffic. No model or investigative requests in preview.

* Added js/wiki/mini-a-discovery-policy.js. Updated the discovery service,
  planner and WikiOps. Shared local checks, reviewed connection IDs, pinned
  selectors, row and byte caps, consent, fail-closed retention and renewed
  permission checks apply to inventory and acquisition.
* Updated utils/wikiDiscover.yaml, utils/wikiOps.yaml, js/session/mini-a-session.js
  and public/studio/studio.js. Policy is offline. Preview lists omissions.
  Interactive terminal with empty profile returned control false, maxCalls 2
  for policy and zero eligible reads and zero requests for preview.
* Added tests/wikiDiscoveryInventory.py and examples/wiki-discovery-connections.json.
  Two local SQLite views returned one row each. Initial fixtures had 22
  exclusions. The final suite adds two generic recursive dispatchers and
  checks 24 exclusions. Revocation between pages stopped the next request.
  Empty allowlist reported bounded identifiers when explicitly enabled,
  omitted denied names, made no investigation and stopped. No live contacts.
* Updated tests/wikiDiscoveryPlanner.py and tests/wikiDiscoveryStudio.js.
  Provider mismatch withheld model calls. Chrome light and dark narrow
  sessions passed with approval and automatic modes. A, D, E, J, L–P, S
  and T passed locally. The independent module tests, 58 utility and 33
  WikiMan cases passed. H repeated 240 passes, the same 22 failing names
  and the known Jedis linkage error. No unrelated cleanup or deployment.
* Updated .package.yaml, operator guide and all eight phase 1 ledger rows.
  Phase 2 can reuse S for broker tests. Keep the separately enforced
  read-only connection prerequisite. No arbitrary transport or automatic
  finite-retention deletion was assumed. No holdout consumed.

Rollback by stopping clients and restoring the previous trusted profile
and package together. Disable the catalog and discovery profile together
to disable discovery. Do not leave an ID-based profile active without its
catalog. Preserve the external state, ownership receipts and human pages.

## Phase 2 · frozen comparison

Same baseline SHA and root instructions. S and P passed before editing.
Retain v3 development billing and seed 19. Do not consume any holdout.
Compare the same six development cases through the original phase 0 default
MiniA replay and through a reviewed local Markdown document. The manual
mapping is the only explicit positive, with an exact line citation. The
reverse question, two conflicting targets, a partial manual, no manual
and hostile text require abstention. Score acquisition and answers separately.
One source read per case, 30 s, 64 KiB, no paid tokens, no model required.
Compare representative ordering to input order under a two-read ceiling
and a repeated-empty stop to full exhaustion on six tasks. Require zero lost
correct answers, no unsupported assertion, no unapproved calls, no duplicate
publication or protected-page changes. Preserve the earlier practical and
uncertainty criteria. Scripted model checks establish protocol only.

## Phase 2 · implementation and recheck

Baseline remains `2a14715d7bd45fc26698797ebc463436bf7987ba`.
Changed `js/wiki/mini-a-discovery{,-policy,-acquisition}.js`,
`js/wiki/mini-a-wikiops.js`, `utils/wikiDiscover.yaml`, `utils/wikiOps.yaml`,
`js/session/mini-a-session.js`, `public/studio/studio.js`,
`tests/wikiDiscovery{Acquisition,Recovery,Decision,Studio}.py`,
`tests/wikiDiscoveryStudio.js`, the wiki guide, discovery guide, report,
this record and `.package.yaml`. No dependency, service installation or
state migration. Preserved unrelated local work.

The [report](WIKI-DISCOVERY-REPORT.md#phase-2-single-agent-acquisition)
records metrics, commands U–X and decisions 7, 8, 9, 11, 15, 16, 29 and 34.
U matched Q on six billing cases, one forward citation and five abstentions.
Half as many calls before a resumable plateau on six empty templates.
A two-read family sample reached one documented fact versus none in input
order. V passed process interruption, live pause, concurrent edit and
revision-change cases. W measured no additional benefit from a scripted
Decision choice. Retain the fixture only. No live evaluation authorisation
or budget. No holdout consumed. To repeat a live pilot with an approved
test-only profile containing the local planner and enforcing gateway,
use `MINIA_DISCOVERY_PROFILE=/absolute/test-profile.json ojob utils/wikiDiscover.yaml dryrun=true`
then the same command with `runid=trial` in place of `dryrun=true` on an
isolated writable test wiki. No automated live quality comparison exists.

Passed A, C (development), D, E, F, I, J, L–X with the exceptions below.
Use the report commands from the repository root with loopback available.
For J supply rdflib on the Python path. F, P and X used installed Playwright
via NODE_PATH and headless Chrome. At 1280 px light and 390 px dark,
checked introduction, approval, queries and question deferral. X initially
timed out matching a select label including its options. Selecting the
combobox by accessible role passed both layouts. The oJob shortcut in a
PTY accepted approval, Enter to defer, and a separate billing clarification.
Offline status showed the saved question disposition. The approval queue
kept its original pending request on repeat start.

H remains failed with the same 22 failing wiki test names as the baseline,
240 passes and a Jedis linkage error. STDIO wiki MCP skills passed before
HTTP server/discover returned 400. G passed 33 WikiMan cases and recorded
8 utility job passes with one pre-existing missing-source message mismatch
despite exit zero. The module checks and all 58 miniAUtils cases passed.
Q reproduced the old/new/old/new compatibility checks and the existing
backlink issue after move. R used the isolated example with one scripted
reply. No direct provider-backed oJob run. No production acceptance.

Rollback follows the guide. Stop the shortcut, unset discovery configuration,
keep the private v1 store and reviewed inputs together and preserve existing
Markdown. Next work can use U and V for phase 3. Keep unsupported natural
language extraction, in-place editing and live model efficacy explicitly
open. Do not treat ephemeral fixture counts as application coverage.

## Phase 3 · frozen comparison

Same baseline SHA, seed 19, development only. No holdout, external service,
model or charge. Recheck U, M and L first. For acquisition compare a
three-template billing inventory with two investigative calls, one reader,
30 seconds and 64 KiB per response. First observe a proposed mapping,
then compare inventory order (unrelated read second) to seeking the
approved opposing statement. Repeat with a genuine and a denied mapping.
Compare a separate offline vector suggestion using deterministic label
features with and without hypothesis testing. Score supported answers,
abstention, rejected hypotheses, costs and calls independently. Retrieval
uses a fixed reviewed manual, comparing ordinary indexed search and typed
lookup for an alias, a parent type, a reverse direction and an unknown.
Require no unsupported promotion, loss of a correct answer, disclosure,
unapproved call, page overwrite or change to an existing graph identity.
Retain the phase 0 thresholds and uncertainty rules. These small fixtures
test contracts and cannot establish general effectiveness.

## Phase 3 · implementation and recheck

HEAD `2a14715d7bd45fc26698797ebc463436bf7987ba`, root AGENTS.md only.
Before editing, U, M and L passed. Changed
`js/wiki/mini-a-discovery{,-acquisition,-ontology}.js`,
`mcps/mcp-wiki-discovery.yaml`, `utils/wikiOps.yaml`,
`tests/wikiDiscovery{Ontology,Hypotheses}.py`, discovery guide, report,
this record and package metadata. No runtime dependency or migration.
The [phase report](WIKI-DISCOVERY-REPORT.md#phase-3-ontology-and-hypothesis-checks)
records Y and Z, the comparison matrix, elapsed times, sizes and decision
rows 1, 10, 13, 14, 26 and 46. All six pass in the stated local scope.

* Run `python3 -B tests/wikiDiscoveryHypotheses.py` for Z. The control
  leaves the denial unread. Active ordering scored 2/2 versus 1/2 for
  both pairs at two calls. An early plateau before the direct manual
  prevented reopening until the queue prioritised documentation too.
  All three transitions and subsequent unavailability passed on rerun.
  Synthetic vectors added 24 KiB per trial and no gain. Keep test only.
* Run `DISCOVERY_RDF_TEST=1 python3 -B tests/wikiDiscoveryOntology.py`
  with rdflib available for Y. Without that variable the parser check
  is skipped. Verified 60 equivalent triples, 4/4 on both retrieval
  paths, unchanged prior IDs and links, edited snapshot protection,
  mixed-source access denial and scoped MCP/oJob lookup. Used a regular
  Overview page for the existing edge because Graph V2 excludes root
  index.md from structural builds. No application graph code changed.
* A, C development only, D, E, I, J, L–O, P (approval script) and Q–V
  were exercised through
  the focused and compatibility suites. R used the isolated oJob example
  with a scripted response. Q matched the pinned answers, page bytes and
  identities, retaining the known move discrepancy. Pinned/working total
  p50 and p95 were 382/2607 and 402/1944 ms. No latency claim.
  No browser changes or browser rerun in this phase.
* `ojob tests/wikiManager.yaml` passed 33 cases, miniAUtils passed 58 and
  both module checks passed. H again recorded 240 passes, the same 22
  failing names as the baseline, and Jedis autoNegotiateProtocol failure.
  `python3 -B tests/wikiMcpSkills.py` passed STDIO then returned HTTP 400
  for server/discover. The dedicated discovery STDIO reader passed.
* No external application or model calls, no production data, no holdout.
  Statistical calibration, external embeddings and multi-user ACLs remain
  unverified. No live model rerun exists for the test-only vector arm.

Rollback by stopping clients and disabling the discovery profile. Preserve
v1 checkpoints and the matching administrator policy outside the wiki.
Do not serve new denial predicates or shared profiles from an older
reader. Revert to a pre-upgrade store copy with its original policy or
use a fresh run ID. Public Markdown remains readable. Phase 4 can reuse
the filtered proof and investigation contracts. No worker protocol or
remote authority is implied by these local tests.

## Phase 4 · frozen comparison

Same baseline SHA, seed 19, local development only. No holdout, external
provider, live model or paid tokens. Compare sequential, two local lanes,
mixed and two separate worker processes with the same public fixtures,
two read calls, 30 seconds, 64 KiB per read and one schema row per source.
Repeat three times with equal synthetic service delay. Compare claims and
citations, p50/p95, calls, transport bytes, workload, peak in-flight
requests and storage. Measure a separate denied/partitioned arm. No lost
correct answers, unapproved dispatch, duplicate observation or publication,
credential exposure, changed protected bytes or budget overrun allowed.
Keep the phase 0 thresholds. Do not generalise from a few loopback pairs.

## Phase 4 · implementation and recheck

Baseline `2a14715d7bd45fc26698797ebc463436bf7987ba`, working tree
including phases 0–3. Rechecked ontology, hypothesis and recovery fixtures
before changing dispatch. The [acceptance report](WIKI-DISCOVERY-REPORT.md)
records the measured comparison, exact reruns AA and AB, and all 58
decisions. Decisions 4, 5, 27, 31 and 32 passed locally. Decision 30 is
partial. Totals are 28 local passes, 26 partial and four blocked.

* Changed js/core/mini-a-subtask.js, js/wiki/mini-a-discovery.js and
  js/wiki/mini-a-discovery-policy.js. Added js/wiki/mini-a-discovery-coordinator.js
  and utils/wikiDiscoveryWorker.yaml. Updated utils/wikiDiscover.yaml help,
  .package.yaml, this log, the report and WIKI-DISCOVERY.md. No dependency
  or ordinary worker protocol change. Kept the general agent listener
  outside the discovery trust boundary.
* Added tests/wikiDiscoveryWorkers.py and tests/wikiDiscoveryWorkerFaults.py.
  Fixed the tests/workerSubmission.js helper extraction to include the URL
  function used by the real AgentCard. Run `ojob tests/workerSubmission.yaml`
  (seven passes). Explicit child indices replaced partition-local callback
  indices after the first parallel test failed. A lease mismatch now stops
  the batch. The refresh fixture exposed retroactive throttling after an
  error. Reduced rates now apply prospectively while retaining all charges
  against the hard window. Concurrent writer contention reports source_busy.
* The four modes retained the same cited mapping in 12 runs. Local parallel
  p50 improved by 370 ms. Mixed and two-worker p50 rose by 83 and 178 ms.
  The evidence supports capability isolation, with no established throughput
  benefit. Keep parallel work explicit and the planner on the coordinator.
* Reran recovery, refresh, limits, hypotheses, acquisition, policy, scope,
  approvals, evidence, planner, inventory, ontology, evaluation and phase 0
  compatibility scripts in the report. The evaluation oJob used only the
  scripted loopback smoke. Module checks passed with
  `oaf -f tests/run.js -- modulePaths` and `python3 tests/modulePaths.py`.
  `ojob tests/miniAUtils.yaml` passed 58 and `ojob tests/wikiManager.yaml`
  passed 33. `ojob tests/wiki.yaml` passed 240 and failed the same 22 named
  tests as the pinned baseline. Keep the compatibility gate open. No UI
  changes or visual checks in this phase.
* No independent application, paid model, production endpoint, multi-host
  deployment or hard upstream kill/billing controls tested. Next verify
  those limits only on authorised infrastructure. Phase 5 must keep remote
  rechecks out of offline Dream and preserve the separate publication
  receipts. For rollback drain leases, stop workers, restore the previous
  profile and matching state together and preserve human-edited Markdown.

## Phase 5 · frozen comparison

Same SHA and local environment as phase 4. Reuse the six paired snapshots
in tests/wikiDiscoveryRefresh.py, including missing revisions and drift.
Require exact claim parity, fewer investigative calls, and no new grants.
Compare full and incremental against the same status transition plus a
periodic recheck. Record requests, time and state bytes separately. Check
offline Dream and capture with zero source requests, protected page byte
equality, stale and revoked evidence, concurrent triggers, privacy canaries
and disabled behaviour. Same practical thresholds, no paid or live calls,
no holdout use. Treat timing from small deterministic samples as descriptive.

## Phase 5 · delivery and recheck

Baseline `2a14715d7bd45fc26698797ebc463436bf7987ba`, working tree
through phase 4. Rechecked the worker comparison and six refresh snapshots
before changes. Darwin arm64, OpenAF 20261214, Java 27.0.1.0.3 and
Python 3.15.2. No live model or paid provider. The updated decision
ledger has 34 local passes, 22 partial and two blocked. Decisions 17,
18, 19, 20, 21 and 23 passed in the documented local subset.

* Added js/wiki/mini-a-discovery-maintenance.js and
  utils/wikiDiscoveryMaintenance.yaml. Updated js/wiki/mini-a-discovery.js,
  js/wiki/mini-a-discovery-policy.js, js/core/mini-a-utils.js and
  js/memory/mini-a-dreams.js. Added operator guidance, help in
  utils/wikiDiscover.yaml, packaging hashes, benchmarks and ledger rows.
  Disabled sessions install no schedule, queue, model or migration.
* Run `python3 -B tests/wikiDiscoveryRefresh.py`,
  `python3 -B tests/wikiDiscoveryMaintenance.py` and
  `python3 -B tests/wikiDiscoveryContinuity.py`. N, AC and AD in the
  [report](WIKI-DISCOVERY-REPORT.md) record the six equal-answer pairs,
  12 versus 8 reads, historical answers, scope denial, byte equality,
  overlapping jobs and offline Dream with zero gateway requests.
  The one-call outcome ordering case gained one supported answer at
  the same request count. Keep the narrow tie-breaker. No speed claim.
* `ojob tests/dreams.yaml` passed 76, including preserve.
  `ojob tests/miniAUtils.yaml` passed 58 and `ojob tests/wikiManager.yaml`
  passed 33. Both module path checks passed. The pinned compatibility run
  matched legacy responses and six STDIO reads. The full wiki suite
  passed 240 and failed the same 22 named tests as baseline, including
  existing environment problems with Jedis. The process-crash fixture,
  pause, edit, source revision, policy, approvals, scope, evidence, limits,
  export parser and scripted evaluation checks passed. See the report
  for commands A, D, E, G–J, L–P, Q, R and V. No UI was changed.
* Explicit one-shot jobs rely on operator scheduling and an external
  activity marker. No production service, host scheduler, independent
  provider or long-running deployment was tested. To roll back, stop
  trigger invocations and capture, drain leases, retain human material
  and restore the matching pre-maintenance profile and store. Phase 6
  must keep private session review data out of retrieval and preserve
  normal action approvals.

## Phase 6 · frozen comparison

Same baseline SHA, local development fixture v1, seed 19. Compare ordinary
executor prompts with and without typed advice on a fixed published corpus.
Use the same loopback scripted chat transport, no paid inference, a maximum
of three executor turns per case and no investigative calls during tasks.
Score documented prerequisites, failure guidance, tool and argument names,
citation identity and abstention externally. Include a second domain, a
revoked scope, stale and conflicting claims, missing and denied tools, and
schema drift. Measure requests, bytes and elapsed time. Retain the phase 0
practical and non-regression margins. Run routing separately against the
single-provider path. No held-out or production evaluations. Reject optional
accelerators without quality or cost evidence.

## Phase 6 · delivery and recheck

Baseline `2a14715d7bd45fc26698797ebc463436bf7987ba`, working tree
through phase 5. Rechecked AD and M before integration. Same local Darwin
arm64 environment, OpenAF 20261214, Java 27.0.1.0.3 and Python 3.15.2.
Decisions 6, 28, 40, 41 and 42 passed in the documented local subset.
All phases now total 38 local passes, 19 partial and one blocked.

* Added js/wiki/mini-a-discovery-tasks.js and wired js/core/mini-a.js
  to scoped, bounded advice and fresh dispatch checks. Extended
  js/wiki/mini-a-discovery.js, js/wiki/mini-a-discovery-acquisition.js,
  js/wiki/mini-a-discovery-planner.js and js/wiki/mini-a-discovery-policy.js.
  Updated .package.yaml, utils/wikiDiscover.yaml help, docs/WIKI.md,
  the operator guide and the [acceptance report](WIKI-DISCOVERY-REPORT.md).
* Reproduce AE, AF and AG with `python3 -B tests/wikiDiscoveryTasks.py`,
  `python3 -B tests/wikiDiscoveryActions.py` and
  `python3 -B tests/wikiDiscoveryRoutes.py`. The two companion JS
  fixtures exercise actual Mini-A prompts and action dispatch. Debug
  output was captured locally. The report includes the sanitized sequence.
  Three paired repeats in two domains retained all 18 cited answers,
  with 54 versus 18 executor turns. Library p50 rose 32 ms. Keep bounded
  advice opt-in. Ranking used the same 135 scripted tokens with a smaller
  reservation for simple requests. Retain the single-provider path.
* Reran K without holdout, W and Z. No gain from auxiliary Decision or
  vector ranking. Neither was added to the runtime. No external model,
  application, paid budget, new dependency or production deployment.
  Reran module, utility, wiki, core, ontology, parser, policy, approvals,
  scripted oJob and legacy compatibility gates. Core and wiki stayed red
  with the same failures as the baseline. See the report for the command,
  counts and limits. No user interface changed in this phase.
* Roll back by unsetting MINIA_DISCOVERY_ASSIST and using a fresh session.
  Restore the previous profile and matching state for older code. Keep
  human edits, corrections and ownership receipts. Phase 7 should expose
  the existing deterministic query service without forwarding operator
  credentials, private review records or execution grants.

### Phase 7 interface recheck at 2a14715d7bd45fc26698797ebc463436bf7987ba

Keep the existing evidence and safety gates. Compare one 2,000-tool preview
to the same loopback inventory in Studio, recording elapsed time separately
from startup. Require no investigative dispatch during preview, one dispatch
per accepted queue item under duplicate submission and no new dispatch after
cancellation. Measure cancellation acknowledgement and drain separately.
Use scripted Chrome and an interactive terminal on disposable public wikis.

Completed the local phase 7 gates for decisions 22, 35, 38, 39, 43 and
44. Rechecked interface decisions 35–46. The 58-row ledger now has 44
local passes, 13 partial and one blocked. See the phase 7 report and
keys AH and AI for commands, runtime paths and the transcript.

* Extended js/wiki/mini-a-discovery.js, utils/wikiDiscover.yaml, console
  and WikiMan. Added mcps/mcp-wiki-discovery-control.yaml with explicit
  process grants and fixed run binding. Retained the read-only reader.
  Added tests/wikiDiscoveryInterfaces.py. The operator binding rejected
  a mismatched reviewer. Changed tests/wikiDiscoveryScope.py to check
  the evidence layer on every denial, including after revocation.
* Changed js/studio/wiki-studio-api.js and public/studio/studio.js and
  studio.css. Kept a single discovery checkpoint, with polling independent
  of the normal Studio request queue. Updated tests/wikiDiscovery.py,
  tests/wikiDiscoveryLimits.py and tests/wikiDiscoveryStudio.js and .py.
  Preview took 820 and 824 ms in Chrome. Cancellation was acknowledged
  in 57 ms. No duplicate read or stale UI result in the covered cases.
  A deliberately excluded source initially produced a spurious gap.
  It is now listed separately during preview, with a regression assertion.
* Reran A, D, F, G, I, J, P, X, Y, AH, AI, inventory, evidence, refresh,
  ordinary action and scripted evaluation checks. Full versus incremental
  refresh made 12 versus 8 reads. The unchanged wiki and Studio failures
  reproduced at the pinned SHA. The wiki utility validation test remains
  red. Updated docs/WIKI-DISCOVERY.md, docs/WIKI-DISCOVERY-REPORT.md,
  this record and .package.yaml. No new dependency or paid provider.
* Roll back by stopping the operator server, unsetting its operation
  grants and reviewer binding, and restoring the prior package with
  matching state and profile. Keep human files and receipts. Avoid
  resuming selected-source runs on older code that ignores selections.
  Next, recheck phase 8 exports and the remaining cross-phase gates.
  Production use remains blocked.

### Phase 8 · frozen follow-up at 2a14715d7bd45fc26698797ebc463436bf7987ba

Keep v3 seed 19, fixture digest, safety gates and effect thresholds in
WIKI-DISCOVERY-BASELINE.md. Freeze candidates before the one maritime
evaluation. Pair pinned scripted direct and explicit ingestion with
generated Markdown lookup and deterministic typed answers on the same
six cases. Repeat the two discovery reads after offline Dream. Score
directed targets, unknowns, citation lines and protected bytes externally.
Use one approved manual read and no discovery model. Measure cumulative
elapsed and source calls at 1, 10 and 100 requests on development only,
including initial acquisition, a correction and review and one refresh.
Test documentation availability across the four worker placements with
two reads and the same approved source schemas. Use development for
faults and auxiliary ranking, never rerun consumed holdouts for tuning.
Zero unapproved reads, unsafe exports, changed protected bytes or unsupported
promotions allowed. Optional effects remain unproven without paired evidence.

### Phase 8 results and handoff

The local decision ledger now has 47 passes, 10 partial and one blocked.
The scope of a pass is the tested fixture, never a production endorsement.
See WIKI-DISCOVERY-REPORT.md, keys AJ–AM and wiki-discovery-results.json.
The maritime split was executed once. It is now consumed.

* Updated js/wiki/mini-a-discovery.js, utils/wikiDiscover.yaml and
  utils/wikiOps.yaml. Export checks the scope again before returning
  and rejects unsupported filters. The typed projection resolves
  provenance locally. Removed eager construction of unused encodings.
  Added tests/wikiDiscoveryPortable.py. Six-format checks including the
  JSON and SLON job examples passed, with 36 triples before correction
  and 24 after it. The original default example still has six triples.
* Added tests/wikiDiscoveryMatrix.py, tests/wikiDiscoveryPlacement.py and
  tests/wikiDiscoveryCumulative.py. Updated tests/wikiDiscoveryEval.py
  and examples/wiki-discovery.json with candidate and denied fixtures.
  All five passed. The two six-question comparisons tied across all four
  paths. The 36 placement trials had no quality loss. Local parallel
  median paired savings of 19.2% fell below 20%. Retain sequential defaults.
  A prototype cost control scanned the discovery page as well as the manual.
  Replaced it with a clean copy. No time break-even through 100 reads.
  Full versus incremental maintenance used 12 versus 8 source calls.
* Reran A, C development only, D, E, I, J, K development only, L, M,
  N, P, Q, R, V, W, Y, Z, worker faults, continuity, tasks, actions,
  routing and phase 7 interface checks. Rechecked approval, recovery,
  quarantine, unknown versions and unchanged protected pages. Offline
  eval oJob used one scripted reply. No inherited provider was used.
  The wiki suite logged 240 passes, the same 22 failing names and Jedis
  linkage failure. Studio logged 34 passes and the same lexical analysis
  failure. WikiMan passed 33 tests and utilities passed 58. Both module
  path checks passed. No UI change in phase 8.
* Updated docs/WIKI-DISCOVERY.md, docs/WIKI-DISCOVERY-BASELINE.md,
  the report, progress and package metadata. No runtime dependency.
  For rollback stop clients, retain the matching profile, side store
  and receipts, and use the prior package with its own supported state.
  Existing public copies are independent. Never overwrite an edited page.
  Do not release. Remaining gates need a new independent holdout,
  authorized live providers, application read limits and prices, plus
  the open compatibility, retention and baseline issues in the ledger.

## Follow-up gate, frozen before measurement

Use 12 new synthetic domains (seed 1901), four approved reads per domain,
one revision change in each. Alternate arm order in one warm OpenAF process.
Compare complete refresh plus query against incremental refresh plus query.
Each disposable server read takes 100 ms. Include inventory and checkpoint
overhead. Require identical directed answers, citations to available evidence,
unchanged user bytes, zero unexpected reads and at least 20% lower median
latency. Report a paired bootstrap interval (10,000 resamples) for this
workload only. This does not replace the live-agent or generalisation gates.

Live protocol frozen before inference. Use only a temporary loopback Ollama
serving the installed gemma4:e2b with cloud disabled. Reserve one preload,
nine paired planner comparisons (eight documented tasks in balanced order,
one missing mapping), then two answer checks against the first pair.
One approved read per arm. Score the exact cited mapping or abstention.
Apply the original one-in-three quality margin and report paired uncertainty.
Hard limits are 12 calls including preload, 1,792 context and 128 generated
tokens per call, 600 seconds, zero charge. Never retry a failed call.

The first paired run charged class loading to the first arm. Cold medians
1,247.5 vs 688 ms, bootstrap −4.13% to 74.16%, failed uncertainty gate.
Retain as --cold. Correct the warm setup by executing one unscored start
and query on a third run ID in the measurement process before either arm.
Same inputs, thresholds and scoring. This is a repeat, not a new holdout.

## Decision comparison protocol, frozen before inference

Separate second authorization covers only installed strands-decider:latest
in isolated Ollama with no cloud or downloads. At most 12 classification
requests, 24,000 tokens, ten minutes, synthetic data and zero charge.
Use one native MiniADecision choice between two approved metadata predicates
and one source read. Each of six domains gets both catalog orders. Freeze
the goals and scoring key in tests/wikiDiscoveryPriority.py. Compare
deterministic inventory, a cheaper character trigram tie-break and Decision.
One correct cited directed result per trial. Require at least four more
correct than the better baseline out of twelve, no lost correct answers,
no unsafe output and a positive lower bound using 10,000 paired bootstrap
resamples by domain, seed 1902. Report latency and tokens separately.
Exercise replay before live inference and discard an ineffective route.

The first cold Decision attempt paused with planner_unverified before any
MCP read. No valid reply was recorded within the three-second transport
window. Retain the full 1,920-token reservation. Score the failed choice
as zero against the two known correct first-order controls. Do not retry
that case. Use the remaining 11 requests with the original 30 s run
deadline and a 15 s model socket window. This diagnostic continuation
cannot undo the failed no-loss gate. No latency imputation.

## Follow-up disposition at 2a14715d7bd45fc26698797ebc463436bf7987ba

The [measurements and ledger](WIKI-DISCOVERY-REPORT.md#follow-up-measurements)
supersede the earlier 47/10/1 totals. 57 decisions pass locally and 8 is
simplified under the retention rule. No open local authorization request.
No release, push or production traffic. The unrelated local directories were
preserved. The checkout still contains the prior phase work.

* Decisions 2, 30 and 51 changed js/wiki/mini-a-discovery.js and
  js/wiki/mini-a-discovery-policy.js. AN exercises real OpenAF inventory,
  session and event validation, a disposable Git repository, local and
  worker read leases, one-byte deficit, drift and ambiguous response handling.
  AA and AB passed again with the final transport. Unexpected upstream
  charges and remote enforcement outside these fixtures remain unverified.
* Decisions 16 and 25 use the same service. AO and AP cover scoped two-way
  enrichment, byte preservation, owner-only expiry, denial and explicit
  compaction. Follow the [rollback instructions](WIKI-DISCOVERY.md#recovery-and-rollback)
  before changing profiles. Physical expiry remains a storage responsibility.
* Decisions 48 and 50 changed js/wiki/mini-a-wikiops.js,
  tests/wikiDiscoveryPhase0.py, tests/wikiDiscoveryUpgrade.py and test
  fixtures in tests/wiki.js, tests/wikiUtilsJobs.js, tests/wikiMcpSkills.py
  and tests/coreFunctionality.js. Q, R, AQ and AT passed. Tests used the
  checkout under default lexical settings. An initial batch launcher
  incorrectly stripped Main from Maintenance. The direct maintenance suite
  passed on rerun. The core suite passed all 254 cases outside the sandbox
  after the sandbox image abort. No real FalkorDB connection was attempted
  by the revised permission test.
* Decisions 52 and 53 use tests/wikiDiscovery.py and
  tests/wikiDiscoveryPaired.py. AR preserved 48 directed facts with cited
  evidence. The final warm rerun saved 55.87% [41.12%, 60.02%]. The cold
  uncertainty gate failed. Raw measurements are in docs/wiki-discovery-results.json.
* Decisions 8 and 29 use tests/wikiDiscoveryOllama.py and
  tests/wikiDiscoveryPriority.{py,js}. AS applied nine rankings with no
  accuracy gain. AU scored six against eight for trigram selection. It
  lost three correct results. Removed the experimental runtime branch,
  its binding and timeout change. Kept only the comparison harness. Neither
  optional candidate cleared the threshold. T, AG and AU replay passed
  after removal. Future live AS and AU runs need fresh authorization.
* Updated docs/WIKI-DISCOVERY.md, docs/WIKI-DISCOVERY-BASELINE.md,
  docs/WIKI-DISCOVERY-REPORT.md, this record and .package.yaml. The
  report's command key gives each test path and reproduction command.
  No runtime dependency was added. Verify deployment-specific controls
  separately before considering real data. No UI workflow changed.

## Studio Ontology · 19 December 2026

Working tree based on f02e1907bed4e72a390580b0140ba29b22e88e88 with
existing Discovery, import and database work preserved. Decisions 1, 14,
19, 38, 39, 43 and 46 now have a dedicated read-only Studio view.
`js/wiki/mini-a-discovery.js` serves optional compact index and claim detail
queries. `public/studio/studio-ontology.js` renders the hierarchy, directed SVG
graph and evidence inspector through Studio's existing authenticated client.
The Studio asset route, navigation, styles, help and package list include the
new view. No new dependency, stored ontology copy or migration is required.

- `DISCOVERY_ONTOLOGY_TEST=1 python3 -B tests/wikiDiscoveryStudio.py` passed
  with local Chrome and Playwright. The disposable fixture in
  `tests/wikiStudioOntology.py` acquires two generations from one synthetic
  document and two loopback sources. `tests/wikiStudioOntology.js` verifies
  multiple inheritance, typed identity, counterevidence, constraints, rejected
  cycles, historical withdrawal, filters, keyboard navigation, review handoff,
  snapshot mismatch and invalidation on document change. Browsing made zero
  MCP requests and preserved all Markdown bytes. Desktop light and dark plus
  390-pixel dark layouts were exercised. No paid inference.
- A separate 15,000-node HTTP replay loaded 30 index pages and the initial
  selection in 336 ms. Expansion from 9 to 17 nodes took 29 ms. This single
  browser measurement includes test automation and excludes backend assessment.
  Large real run latency remains unmeasured.
- `python3 -B tests/wikiDiscoveryStudio.py` and the same command with
  `DISCOVERY_IMPORT_TEST=1` passed in light and dark modes.
  `python3 -B tests/wikiDiscoveryOntology.py` and
  `python3 -B tests/wikiDiscoveryHypotheses.py` passed, retaining three
  prior graph IDs and scoring 4/4 on both retrieval paths.
- Roll back by restoring matching Studio assets and server code together.
  Existing clients can keep using ordinary ontology queries and Discovery
  History. No wiki or evidence files need modification.
- `python3 -B tests/wikiStudioHttp.py` passed 1,007 HTTP assertions,
  including the new JavaScript asset. The named test outcomes matched the
  baseline exactly for `ojob tests/wiki.yaml` (248 passed, 22 failed) and
  `ojob tests/wikiStudio.yaml` (34 passed, one lexical reindex failure).
  Those existing failures remain open.

### Ontology member display · 19 December 2026

`public/studio/studio-ontology.js` groups documented members by owner, uses
qualified display names and measures SVG labels before positioning arrows.
These are view changes only. See [Studio usage](WIKI-STUDIO.md#ontology).

- `DISCOVERY_ONTOLOGY_TEST=1 python3 -B tests/wikiDiscoveryStudio.py`
  passed with a non-database `fieldOf` fixture in `tests/wikiStudioOntology.py`.
  The browser checks in `tests/wikiStudioOntology.js` cover ambiguous, cyclic
  and tentative containment, both search forms, original IDs, long text bounds,
  history and access invalidation. The separate 15,000-node replay took 212 ms
  to load and 29 ms to expand in one run.
- Recreated Harbor Supply on disposable local PostgreSQL 16.16 in Docker.
  The [metadata-only profile](WIKI-DISCOVERY.md#jdbc-metadata) used
  `mcps/mcp-db.yaml` on loopback with schema `shop` and an explicit allowlist
  of customers, products, orders, order_lines, payments and shipments.
  PostgreSQL reported zero readable application tables for the discovery role.
  Four reads took 805 ms in the final run with no failures. All 33 typed edges
  matched the earlier run, including 24 distinct node IDs and 33 claim IDs.
  Chrome captured light, dark and mobile views. Browsing preserved Markdown
  and the call count. Database insert, update and delete counters stayed at
  540, 0 and 0. The demo container and both servers were stopped.
- `python3 -B tests/mcpDbDiscovery.py` and `python3 -B tests/wikiDiscoveryStudio.py`
  passed. The final `ojob tests/wiki.yaml` and `ojob tests/wikiStudio.yaml`
  matched every named baseline outcome (248 and 34 passes, 22 and 1 existing
  failures respectively).
