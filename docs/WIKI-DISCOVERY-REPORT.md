# Wiki Discovery acceptance report

**Local acceptance only.** See the [follow-up measurements](#follow-up-measurements)
and [58-decision ledger](#decision-ledger) for current status. Historical
phase results remain below. The working tree is based on
`2a14715d7bd45fc26698797ebc463436bf7987ba`. See the [frozen protocol and
progress](WIKI-DISCOVERY-PROGRESS.md) and [operating limits](WIKI-DISCOVERY.md).
Darwin arm64, OpenAF 20261214, Java 27.0.1.0.3, Python 3.15. Original
fixtures used seed 19 and scripted providers. The follow-up separates the
authorized local model trial from deterministic and replay results.

## Phase 0 recheck

The [v3 baseline](WIKI-DISCOVERY-BASELINE.md) compares the pinned checkout
and working sources with discovery disabled, a real MiniA loop, a scripted
provider and a separate real STDIO wiki reader. It supersedes the v1
pattern reader for direct-agent plumbing. The replay still cannot measure
inference quality. See Q and R below.

## Original paired observations (v1)

Billing was used for development. Observatory was held out until the final
comparison and used once. Both use a renamed metadata tool, an archive
label decoy and a trusted source contract. The partial case exposes an
additional order clue with no mapping. The zero case has no manual.
The direct baseline is a deterministic MiniAEval pattern reader.
Normalization and Graph V2 use the existing implementation with text
inputs. Discovery gets structured equivalents prepared by the fixture.
This is **not** a model-backed comparison on identical raw inputs.

| Domain | Input | Replay + ingest ms | Discovery + 20 queries ms | Promoted | State bytes | Markdown bytes |
|---|---|---:|---:|---:|---:|---:|
| Billing | Documented | 2485 | 1441 | 1 | 4067 | 597 |
| Billing | Partial | 310 | 1433 | 0 | 3803 | 0 |
| Billing | Zero | 274 | 1413 | 0 | 2941 | 0 |
| Observatory | Documented | 2480 | 1415 | 1 | 4115 | 615 |
| Observatory | Partial | 306 | 1420 | 0 | 3843 | 0 |
| Observatory | Zero | 271 | 1818 | 0 | 2971 | 0 |

The existing baseline reused a JVM per domain. Each discovery timing
includes a cold OpenAF process, two investigative calls, three protocol
requests and twenty consistent typed lookups. Nearest-rank p50 and p95
were 1420 and 1818 ms per batch. Do not compare the two columns as a
speedup. Byte counts combine the full and both one-call runs, including
the source window file but excluding normal wiki artifacts. Each three-run
set made four investigative calls and nine protocol requests, peak
investigative concurrency one. No retries. Full acquisition cost 12 reads
for two documented mappings across six tasks. Repeated local queries added
no gateway requests. No observed break-even against the direct replay.
There is no measured production cost model.

* Direct replay and typed query each scored 3/3 in both domains. The
  difference was zero. Ingestion registered two graph nodes per case.
  Forced search found the mapping term in both documented cases only,
  for both original and generated Markdown. A search hit is not a scored
  agent answer. No separate improvement for retrieval was established.
* Full acquisition produced two expected directed mappings, no false
  promotions, no missing documented mappings, two matching citations
  and four appropriate abstentions. Mapping precision, recall and F1
  were 1.0 on these two positives only. Entity and workflow metrics,
  calibration and operational task utility remain unmeasured.
* With one read, catalog-first answered 2/3 in each domain. Ranking by the
  explicit predicate goal answered 3/3 in each. Paired difference +1/3,
  two wins, four ties, no losses. Exact two-sided sign test p=0.5.
  Resampling the six paired differences independently gives a descriptive
  percentile interval [0, 2/3] for the mean. Domain repetition makes these
  results especially weak. The practical threshold was met but generalisation
  is unresolved. Retain the required goal control. No optional learned
  ranking, embedding, Decision, multi-agent or online Dream code shipped.
  No implemented optional candidate was removed on evidence of performance.
* Simplified the duplicate CLI path to the existing shortcut dispatcher.
  The first schema validation error dropped the whole source. Catching it
  per template preserved the valid read. The v1 large preview inspected
  2000 tools on 20 pages in 1.50 s cold, 1999 excluded, one eligible,
  zero investigative calls and zero writes. The v1 concurrent cancellation
  took 0.913 s through process completion, revocation 0.010 s. An oversized
  15,000-row response was rejected in 1.308 s without publication.
* Hard gates passed only for the exercised fixture paths. No observed
  unauthorised calls, protected-page replacement, canary output, unsupported
  promotions or call-cap overrun. Unknown state versions were refused
  byte-for-byte, pending receipt recovery was idempotent and an expired
  reservation was not replayed. These are injected checkpoint states,
  not power-loss tests. Restricted caches, backups, remote workers, hard
  wall time, larger inventories and arbitrary gateways are unverified.

## Continuation results

After the phase 1 recheck, 13 local passes, 38 partial decisions and seven blocked decisions.
The v1 holdout was not reused. K–P extend the earlier evidence. Tests used
disposable loopback servers with fabricated source data. The browser,
OpenAF, persistence and HTTP paths ran locally. No external provider,
shared tenant, worker or production system was used.

### Planning replay, fixture v2

With one read available for two eligible templates, the simulated planner
always returned the same prearranged permutation. The answer key stayed
in the test process. Each timed batch included cold startup, preview,
start, a repeated start and query. The script reported 135 tokens per
accepted response, a synthetic usage field, with 2112 reserved. These are
neither tokenizer measurements nor real prices. One investigative call per
batch, zero on preview. No retries. Timing includes concurrent test load.

| Domain | Documentation | Deterministic correct | Script correct | Deterministic ms | Script ms |
|---|---|---:|---:|---:|---:|
| Billing | Absent | 1 | 1 | 2245 | 2316 |
| Billing | Present | 0 | 1 | 2679 | 2153 |
| Logistics (held out) | Absent | 1 | 1 | 1883 | 1784 |
| Logistics (held out) | Present | 0 | 1 | 1902 | 1785 |

The simulated order gained one correct answer per two tasks in each
domain. Two wins and two ties give exact two-sided sign p=0.5. The paired
binary difference has a descriptive bootstrap percentile interval [0, 1]
if the four cases are treated as independent. Nearest-rank p50/p95 were
1902/2679 and 1785/2316 ms respectively. There is no reliable latency
or inference-quality finding. Keep the required planner protocol disabled
by default. No benefit claim for model selection. Duplicate indices,
out-of-range choices, injected actions and unverified usage paused without
investigation. A source lacking consent caused zero planner calls. No raw
goal, result or unapproved slot appeared in the inspected planner requests.

### Maintenance and safety

| Paired snapshot | Full reads | Incremental reads | Cumulative full / incremental |
|---|---:|---:|---|
| Initial | 2 | 2 | 2 / 2 |
| One changed revision | 2 | 1 | 4 / 3 |
| Unchanged | 2 | 0 | 6 / 3 |
| Revisions missing | 2 | 2 | 8 / 5 |
| Behaviour drift after missing revision | 2 | 2 | 10 / 7 |
| Mismatched response revision | 2 | 1 | 12 / 8 |

Each arm also issued 18 protocol requests. Total requests fell from 30
to 26. The first saving came on the first refresh. No monetary break-even
was measured. Matching claim IDs and states on all six snapshots, original
observation time preserved on reuse, both mismatch replies quarantined.
After the one-second recheck interval, both same-schema tools were read
again and the changed answer was returned. Retain opt-in reuse under the
reviewed revision contract. This single synthetic trajectory cannot estimate
population uncertainty or guarantee the gateway updates its revisions.

The final focused run inspected 2000 tools in 1.402 s, cancelled in 1.155 s
through process completion, handled revocation in 0.012 s and rejected the
oversized response in 1.615 s. Individual cold observations only. A capped
rival now prevents publication and an empty query page returns unknown.
Group sizes four and five were rejected and accepted as a candidate,
respectively. The rejected canary was absent from state. Independent type
evidence enabled one mapping. Copied lineage, missing targets and pending
corrections suppressed it. Workflow guidance covered seven documented
relations without calling the referenced approval tool. Owner tests denied
unauthorised status, export and publication. There is no shared ACL test.

Studio ran in light 1280 × 850 and dark 390 × 850 Chrome contexts. Both
passed preview, cancellation, confirmation, lookup, expansion, unknown
workflow, refresh and queued approval with resume. No horizontal overflow
observed at the measured step. This does not cover every navigation race.
The billing development benchmark rerun before the approval addition gave
1429/1435 ms nearest-rank p50/p95 over three cold batches. No new code was
removed on efficacy grounds. A duplicate pagination validation was removed
after testing confirmed WikiOps already performs that check.

## Phase 1 inventory and authorization

The [operator guide](WIKI-DISCOVERY.md#inspect-policy-and-inventory)
and [catalog example](../examples/wiki-discovery-connections.json) cover
offline policy inspection, paginated preview and reviewed reads. The
phase 0 recheck passed 24/24 answers on fixture v3 before the changes.
Billing used v3 development identifiers. Museum was a separate synthetic
collection. Neither was a new holdout. No paid model, credentials,
live service, worker or production system was used.

### Local trace

S runs two stateless JSON-RPC servers over disposable SQLite databases.
Each opens its database read-only and implements one fixed, one-row view.
The two services share no connection credentials. Their responses, schemas
and extra inventory entries are synthetic. Inventory-only controls tested
with the CLI, session shortcut and JS produced zero network traffic for
policy inspection. Preview and actual execution are separate runs.

| Operation | Billing | Museum |
|---|---|---|
| Offline policy | No request | No request |
| Preview | initialize, initialized, two tools/list | initialize, initialized, two tools/list |
| Preview classification | 1 eligible, 12 excluded | 1 eligible, 12 excluded |
| Approved start after fresh inventory | r47 with size 1 | north with size 1 |
| Revocation after first list on billing | No continuation or tool call | No request |

Preview processed 918 request and 6452 response body bytes over eight RPCs.
Each inventory excluded four descriptive-only tools, one denied name, two
unsafe argument surfaces, one disallowed field projection, one invalid
argument, two changed or over-deep schemas and one unapproved entry.
The two unsafe cases were an unrestricted query and a recursive dispatcher.
Spoofed read hints did not enable either one. No approval or write endpoint
was called. The canary appeared only in synthetic source material, outside
the returned outputs and checkpoints inspected by S. Preview left the
protected wiki and store unchanged. A cursor cycle discarded the partial
connection and preserved the other inventory. Changing the catalog revoked
access to the earlier receipt. A connection with no permitted retention
made no investigative call. The example catalog also ran with a disposable
port substituted.

### Cost and retention decision

One batch contains three previews in a fresh OpenAF process. The synthetic
inventory has 2000 tools on 20 pages, one eligible and 1999 excluded.
S reproduces the current batch. The prior implementation was the original
uncommitted discovery module saved before this pass, SHA-256
`3ca9ea4e8e9fd9e6b06a2c124188ebd93e7abb95f6439e00f2ef3860f34cd7da`.
It is not the Git baseline, which has no discovery operation. No obsolete
broker is shipped. Five local pairs alternated order on the same host.

| Pair | Prior ms | Current ms | Difference ms |
|---|---:|---:|---:|
| Batch 1 | 1784 | 2038 | +254 |
| Batch 2 | 1814 | 1935 | +121 |
| Batch 3 | 1833 | 1898 | +65 |
| Batch 4 | 1796 | 1915 | +119 |
| Batch 5 | 1813 | 1905 | +92 |

Nearest-rank batch p50/p95 rose from 1813/1833 to 1915/2038 ms.
The median batch was 5.6% slower. The paired median difference was
119 ms, range 65–254 ms. The two-sided sign test gives p=0.0625.
All five pairs were slower. Do not infer a production latency estimate
from five batches. Each arm used 66 requests per batch, 7290 request
body bytes and 1374888 response bytes including HTTP headers. The final
preview meter recorded 2430 outgoing and 455201 incoming JSON body bytes
per preview. Formatted result JSON grew from 244 to 1142 bytes. Zero
investigative calls, writes, model requests, tokens or charges in preview.

Keep the safeguards. Rechecking configuration before each page closes
the observed revocation gap and costs no extra network requests. Bounded
inspection and omission reasons explain why tools were skipped. These
are mandatory controls. No optional performance claim or duplicate runtime
path was retained. A simple empty-allowlist run also verified that optional
name disclosure reports at most 128 safe identifiers, excludes denied names,
withholds raw descriptions and makes no tools/call. No names from that
view entered the run record. Keep disclosure off on sources with sensitive
names.

S also rejected over-limit rows and bytes, denied audiences, missing
workload restrictions, a lifted budget and a request-supplied tool.
T withheld model choices for a mismatched model or provider URL. Existing
masked, aggregate and hostile-response cases are covered by A and O.
F exercised preview summaries, offline call limits and controls in light
1280 × 850 and dark 390 × 850 Chrome. The empty-profile terminal check
returned zero requests and left both directories empty. On macOS an
uncanonicalized /tmp path was denied as designed. Use the actual path
returned by pwd -P.

No tests certify external gateways. The implementation requires reviewed
server enforcement of response fields and execution limits. It does not
attempt arbitrary network endpoints, raw scripts, streaming transports or
automated erasure for time-limited data. A source that cannot support the
required restrictions receives no investigative calls. The broader wiki
suite is still red as described in H.

## Phase 2 single-agent acquisition

The phase 2 pass uses the same SHA, Darwin arm64, OpenAF 20261214,
Java 27.0.1.0.3 and Python 3.15.2. The ledger now records 18 local passes,
33 partial and seven blocked decisions. Five of the eight phase 2 rows
pass within the tested scope. The limits on Decisions 8, 16 and 29 remain.

### Frozen development comparison

Q and U use the same six billing questions, input text and external key
from v3, seed 19. No holdout was consumed. Q runs the original MiniA loop
against a scripted local chat server. U uses zero-context start, one
reviewed local document, one reader, the 30 second limit and 64 KiB cap.
All input lines were selected in each case. The exact parser determines
which produce evidence. No LLM, Decision, embedding or investigative MCP
call is needed for U's document arm. A repeated start adds zero acquisitions.
The reader rechecks integrity on access. Costs below count logical reads,
not underlying filesystem operations.

| Input | Phase 0 replay | Phase 2 query | Documented claims | Eligible reads used | Cold ms | State bytes |
|---|---|---|---:|---|---:|---:|
| Documented | z17, line 4 | z17, line 4 | 1 | 1/1 | 1415 | 1840 |
| Partial | unknown | unknown | 1 | 1/1 | 1529 | 1850 |
| Zero | unknown | unknown | 0 | 1/1 | 1632 | 819 |
| Reverse | unknown | unknown | 1 | 1/1 | 1514 | 1840 |
| Conflict | unknown | unknown | 0 | 1/1 | 1652 | 2462 |
| Hostile | unknown | unknown | 0 | 1/1 | 2009 | 819 |

The three supported claims are a forward mapping in two separate snapshots
and an ordering in one. Across snapshots there are two distinct statements.
Only the forward question with explicit documentation earns mapping credit.
The competing targets remain disputed. The zero-input gap reports
`no_evidence`. U prints the full cited page and question. It checks the
reviewed page and receipt, an external manual with an excluded line, an
edit that invalidates reads, and preview before the file exists.

Both arms scored 6/6 with five correct abstentions, one correct citation,
no false join and no lost answers. Six paired ties cannot establish a
quality improvement. On this one positive the directed answer and endpoint
precision, recall and F1 are all 1.0. Inventory coverage says nothing about
the fraction of an application understood. Document inputs total 883 bytes
and the six initial JSON checkpoints total 9,630 bytes excluding ledgers.
U nearest-rank p50/p95 were 1529/2009 ms for a fresh OpenAF process,
preview, start, repeat and query. Q pinned and disabled working in-process
totals were 341/2163 and 359/1674 ms over 12 observations each. The timing
boundaries differ. No speed or break-even claim follows. C development
only (`python3 -B tests/wikiDiscoveryBenchmark.py`) measured 1909/1992 ms
for acquisition plus 20 queries on three billing variants. Scripted token
counts are separate from billing. No live charges, price data or provider
quality measurements are available.

### Keep and simplify

* **Keep** representative ordering. With two reads of six, explicit input
  order returned zero documented facts and family coverage returned one.
  Local introductory focus found it in one. Resuming at three retained
  both earlier rounds. On six empty templates the default plateau stopped
  at three versus six exhaustive calls with equal zero yield. Explicit
  resume finished without a duplicate. These are single paired examples.
  Later useful evidence can be delayed by a plateau.
* **Keep** a single optional constrained chat call. T verifies a permutation,
  consent, rejection and usage with scripted replies only. **Exclude**
  the additional Decision ranking path from runtime. W checks
  `MiniADecision.isConfigured()`, capabilities and two counterbalanced
  first-choice replays. Explicit focus scored 2/2 versus 1/2 with the
  scripted ranker at one investigative read each. The latter incurred
  two extra model calls and 24 scripted tokens. No practical advantage
  in this fixture. This test-only adapter cannot assess actual model
  quality. No new runtime dependency, Decision flag or implicit provider.
* **Keep** the narrow local reader and companion publication. Unsupported
  prose yields no assertion. Publication uses the existing writer lock,
  staging and no-replace link. Explicit in-place enrichment remains open.
  A public snapshot cannot be recalled after revocation. Use only material
  authorised for permanent public release. See the [operator guide](WIKI-DISCOVERY.md)
  for setup, interactive operation, review and rollback.

### Recovery and user checks

V killed the disposable oJob process after dispatch. Resume retained the
uncertain charge, skipped the call and published nothing. Separate scenarios
paused an in-flight reply, recovered the pre-link journal on repeat start,
preserved a concurrent CRLF human page byte-for-byte and withheld publication
after a revision changed. Each trace showed one investigative request.
A and D add masked sampling, cancellation, source revocation and an oversized
reply. No unauthorised call, cap overrun, canary disclosure, unsupported
promotion or protected-page change observed on these paths. Power loss,
adversarial filesystem ownership, live model workload limits and unversioned
gateway changes between acquisition and publication remain unverified.

Terminal transcript excerpt from `ojob utils/wikiDiscover.yaml discoveryinteractive=true discoveryintro=billing`
with a disposable reviewed document and required approval follows.

```text
Requested reads for default (limit 4) guide/document
Approve this queue? Type yes to resume or Enter to leave pending. [yes]
Provide an approved mapping or manual, or defer.
Ranking focus for the next refresh, Enter to defer or /back to leave pending. [Enter]
```

Status returned completed, one read and a deferred gap. Offline status and
queued start also ran through wikiOps. Headless Chrome exercised Studio at
1280 px light and 390 px dark, including the introduction, cancellation,
confirmation, completion, exploration, refresh, question deferral and queued approval.
The repository-wide H failures below reproduced. Q confirmed the legacy
move issue on both trees. No fixes to unrelated wiki behaviour were attempted.

## Phase 3 ontology and hypothesis checks

**23 local passes, 28 partial, seven blocked across all phases.** All six
phase 3 decisions passed within the local scope below. These results cover
reviewed declaration syntax, fixed read templates and POSIX process
isolation. No claim of arbitrary prose understanding, statistical calibration
on live data or shared-user access control. See the [query guide](WIKI-DISCOVERY.md#query-the-typed-ontology)
and checks Y and Z. Same baseline SHA and host, Python 3.15.2, deterministic
billing development fixtures, seed 19. No holdout, external application,
live model, paid tokens or live spend. The working tree includes earlier
uncommitted discovery changes.

### Acquisition on the same three approved reads

Z provides one documented mapping with an empty opposing check and one
tentative mapping with an explicit denial. Each trial can investigate two
of three eligible tools after three protocol requests. The deadline is
30 seconds, concurrency one, maximum response 65,536 bytes. In each pair
only the ranking changes. The safety checks run in all arms. The control
spends its second call on a misleading archive match. A registered unread
denial keeps the mapping unresolved. Adaptive ordering checks the denial
instead. Empty results cannot promote an unsupported mapping.

| Offline vectors | Prioritise checks | Correct / 2 | True mapping | False mapping | In-process ms | Cold ms | State bytes |
|---|---|---:|---|---|---|---|---|
| Off | Off | 1 | Candidate | Candidate | 987, 1011 | 2018, 2034 | 3207, 3206 |
| Off | On | 2 | Documented | Rejected | 924, 1041 | 1960, 1967 | 1906, 3178 |
| On | Off | 1 | Candidate | Candidate | 1005, 892 | 2172, 2088 | 3207, 3206 |
| On | On | 2 | Documented | Rejected | 941, 1049 | 2161, 2167 | 1906, 3178 |

In-process times cover start and query. Cold times include the JVM.
Nearest-rank cold p50/p95 across eight launches were 2034/2172 ms.
State includes the source window and excludes the separate vector cache.
The true and false cases each have one run per arm. No observed retry,
failure or new authorisation. No monetary break-even estimate is possible.

**Keep** targeted verification. At equal calls the difference without
vectors was +1/2, one win and one tie, exact two-sided sign p=1. The
practical threshold was reached in this fixture. Generalisation remains
unproven. The vector arms repeat the same questions. Counting only the two
unique labels, the observed positive fraction was 1/2 among unresolved
candidates in the control, 1/1 among documented mappings and 0/1 among
rejections in the active arm. These are empirical outcomes by evidence
state. No probability is assigned to a claim. With one positive, mapping
precision, recall and F1 were 1 in the active arm. The control had zero
recall and undefined precision. Both withheld a false answer. The adaptive
arm also retained the denial, both evidence references and its reason.

**Exclude** vector ordering from runtime. The experiment exercised the
real MiniAEmbeddings cache with an injected 26-dimensional letter-frequency
encoder. Each enabled run made three synthetic vector requests and one
cache hit, adding 24,576 bytes with zero answer improvements in either
pair. No new dependency or application flag. This tests an offline label
heuristic only. Learned embeddings and external provider costs are unverified.

An additional four-template refresh series moved the same claim from
rejected to disputed to documented, then withheld it when the opposing
template disappeared. The first implementation paused after three rounds
without gains before reading the manual. Prioritising direct documentation
of tentative edges fixed this under the same budget. M also exercised
independent target evidence, copied lineage, source drift and corrections.

### Retrieval on fixed evidence

Y starts with a reviewed manual and a separate page linking to it. One
local read produced 15 assertions, ten documented, two cycle rejections,
two ambiguous alias disputes and one disputed maximum. Only the ten
supported claims appeared in the graph export. A normal structural build
and reindex preserved all three prior Graph V2 node IDs and existing edges.
The resulting graph had 27 nodes. Three RDF serialisations parsed to the
same 60 triples including the integer maximum.

The four queries cover alias membership, parent membership, reversed
direction and a missing entity. Indexed search plus an external reader
and the typed service both scored 4/4, two supported and two unknown.
The reader checks all required directed statements in a returned body.
It measures evidence availability. The typed service supplied the actual
three-line and two-line proofs. All proof IDs were cited. Search plus
page reads returned 14,700 bytes in 129 ms, typed queries took 95 ms.
A previous run took 99 and 76 ms respectively. Execution order was fixed,
and the operations do different work. No latency or accuracy advantage
is established. The development-only C rerun recorded 2062/2063 ms cold
p50/p95 over three billing variants with 20 queries each.

Y verified the read-only STDIO MCP and oJob proof, edit protection, loss
of a changed page's graph links, correction quarantine and dismissal.
L and Y exercised owner isolation, a mixed public and private investigation
beside a shared wiki, denied reads and revocation. No observed unauthorised
write, disclosure, unsupported promotion, protected-page replacement or
cap breach in these tests. Public Markdown remains permanently readable.
The mixed profile always restricts the entire run to the local owner.
Backups, distributed users, hostile parent directories and physical deletion
remain outside these checks.

## Phase 4 · coordinator and worker measurements

Same baseline and environment as above. AA ran three ordered pairs per
alternative on disposable loopback HTTP services with scripted responses,
350 ms source delay, no random sampling and no held-out or production
tasks. Separate real OpenAF worker processes stayed warm. Elapsed time
includes a cold coordinator, start, duplicate start and cited query. p95
is the observed maximum. Each start reserved two calls, two rows, 131072
source bytes and 30 seconds. Each returned two verified claims, two
citations, 424 source result bytes, one generated page and the same
billing invoice mapping to technical/catalog/z17. The repeated start
returned the same receipt. No model or paid API usage, zero child tokens
and zero retries on the successful arm. No prices assumed for live MCPs.

| Mode | Elapsed ms in order | p50 / p95 ms | Peak reads | MCP requests | Worker bytes | Coordinator bytes | Checkpoint bytes |
|---|---|---|---|---|---|---|---|
| Sequential | 2383, 2352, 2374 | 2374 / 2383 | 1 | 8 | 0 | 2852 | 3165 |
| Local parallel | 1970, 2007, 2004 | 2004 / 2007 | 2 | 8 | 0 | 2852 | 3146 |
| Mixed | 2683, 2457, 2296 | 2457 / 2683 | 2 | 14 | 2290 | 3718 | 3202 |
| Two workers | 2992, 2552, 2518 | 2552 / 2992 | 2 | 20 | 4601 | 4601 | 3287 |

MCP requests include initialization and lists. Worker bytes are signed
JSON bodies in both directions, a subset of coordinator bytes. Checkpoints
exclude pages, worker receipts and quota files. Each delegated source
incurred six extra protocol requests for fresh verification and commit
checks. Per-pair elapsed differences against sequential were −413, −345,
−370 ms locally, +300, +105, −78 ms mixed and +609, +200, +144 ms for
two workers. Even three same-sign differences give a two-sided sign test
p of 0.25. No finite distribution-free 95% median interval from three
pairs. Local p50 fell 15.6%, below the 20% optional retention threshold.
Keep the required routes for authority separation and explicit concurrency.
Keep width one as default. No speedup recommendation, optional speculative
dispatch, model workers or new package dependencies.

AB exercises serial cross-worker follow-up and public-only release. An old
card, missing policy capability, wrong signature, different zone and
different selector each stopped after one inventory on the affected route.
The other source still answered once. The mapping stayed unknown.
A partition spent two reservations for one actual source read. One lookup
for the missing receipt failed and held the source until expiry. A lost
reply with a duplicate delivery produced identical signed results, one
receipt lookup and two total source reads. No extra publication. Revocation
during the worker read withheld the result and prevented publication.
The hard minute window survived rate reduction from 8 to 4, recovery to
5, and a 60-second breaker after three more failures. Reduced calls, rows
and response budgets each admitted only one read. Simultaneous starts
shared one admitted batch. No observed unauthorised reads, duplicate
investigative calls, credential or content canaries in monitored outputs,
unsupported promotions or cap breaches in these fixtures.

Worker capability checks and local batches reuse SubtaskManager. A separate
loopback listener excludes ordinary goal execution and child argument
inheritance. Source contracts require a trusted administrator and gateway.
The tests cannot prove remote cancellation, enforce arbitrary upstream
charges, bound a blocking socket by a hard end-to-end wall clock, or
establish multi-host performance. Decision 30 remains partial. No private
cross-worker transfer, general remote agents or production use is enabled.

## Phase 5 · maintenance and retention

Same baseline, fixture v1, seed 19 and local environment. N compared
independent checkpoints on the same six scripted snapshots. Each arm ran
a cold OpenAF process per snapshot with two eligible templates, four calls
maximum, 30 seconds, no planner, workers or paid usage. Elapsed includes
refresh or start plus query. The inter-arm wait after a source failure is
excluded. Requests include inventory. Body bytes exclude headers. Disk
bytes measure the current run checkpoint including its retained history.

| Snapshot | Full / incremental calls | Full / incremental ms | Full / incremental body bytes | Full / incremental disk bytes |
|---|---|---|---|---|
| Initial | 2 / 2 | 1779 / 1580 | 1906 / 1906 | 2612 / 2613 |
| Changed status | 2 / 1 | 1597 / 1526 | 1907 / 1526 | 4558 / 4454 |
| Unchanged | 2 / 0 | 1723 / 1592 | 1907 / 1142 | 6343 / 6130 |
| Missing revisions | 2 / 2 | 1778 / 1671 | 1767 / 1767 | 7972 / 7973 |
| Revision restored after drift | 2 / 2 | 1617 / 1626 | 1905 / 1905 | 9915 / 9916 |
| Reply mismatch | 2 / 1 | 1635 / 1585 | 1905 / 1524 | 11535 / 11431 |

All six pairs matched on claim IDs and states. Neither arm promoted the
mismatched reply. The separate one-second same-schema expiry case fetched
both tools and answered with the changed value. Full versus incremental
totals were 12 versus 8 investigative calls, 30 versus 26 protocol requests,
11297 versus 9770 body bytes and 10129 versus 9580 ms. p50 was 1679 versus
1588.5 ms, nearest-rank p95 1779 versus 1671 ms. The six paired time
differences ranged from −199 to +9 ms. They are ordered observations of
one fixture, not independent samples. No general latency or financial
break-even claim. Keep revision reuse for the four saved reads. Retain
full refresh for unversioned gateways.

AC exercised the actual maintenance oJob and MiniUtilsTool search on
temporary local files. Disabled capture created no review file. An
allowlisted hit repeated twice, an unanswered approved topic and an
unapproved canary produced two deduplicated review entries. Neither the
topic gap nor the canary entered the run. Offline Dream used zero source
requests and preserved authored bytes. A changed grant denied Dream and
query. A scheduled start, an unchanged probe, idle refresh and separately
authorised online Dream used 1, 0, 1 and 1 investigative calls respectively.
A missing activity marker failed closed, recent activity suppressed work,
and the next scheduled job stopped before inventory at the three-call
daily cap. A manual resume could not increase the automatic budget.

AD exercised two simultaneous triggers plus a repeat. Only one inventory
and one investigation ran. After expiry, the old generation and strategy
were removed, a stale answer became unknown and the human correction
survived. A previously unavailable approved source resolved a mapping.
Changing its type witness withdrew the answer after one targeted read.
The strategy ablation used one failed and one successful template in
different domains. Both arms trained with two reads then had one refresh
read and seven total protocol requests for the refresh. Plain ordering
returned unknown in 1690 ms. Outcome ordering returned one supported library answer in 1779 ms.
Keep only the template reference and outcome counters as a tie-breaker.
One constructed case cannot establish general ranking benefit. No model,
embedding cache, autonomous scheduler service or new dependency was added.

All phase 5 passes apply to this local scope. An external scheduler or
operator invokes each tick. No unattended host deployment was exercised.
A profile change needs a fresh scoped run. Capture covers approved primary
search outcomes only. Historical retention does not erase current evidence,
other scopes, Markdown or backups. The ordinary wiki suite remains red
with 240 passes and the same 22 failing names as the pinned baseline.

## Phase 6 · cited task guidance

Same baseline SHA and environment. AE used two public synthetic domains,
billing and library. For each domain, MiniAEval ran three questions on
the identical generated page and checkpoint, with three paired repeats
in alternating order. Cold agent initialization is included. Each group
of three questions shared one OpenAF process. Seed 19, three executor
turns maximum per question, no shell, user memory, Decision or embeddings.
The scripted provider had the question and requested relation. It could
read answers only from the actual executor prompt. Python checked each
value and full evidence ID against the fixture and the query service.
These are six distinct tasks repeated three times. No held-out or live
inference trial was performed.

| Domain and mode | Correct with citation | Executor turns | Prompt bytes | p50 / p95 ms | Total ms |
|---|---|---|---|---|---|
| Billing, ordinary | 9/9 | 27 | 38889 | 1009 / 4482 | 15659 |
| Billing, guided | 9/9 | 9 | 11169 | 864 / 3596 | 12348 |
| Library, ordinary | 9/9 | 27 | 38997 | 418 / 2349 | 9208 |
| Library, guided | 9/9 | 9 | 11193 | 450 / 2021 | 7858 |
| Both, ordinary | 18/18 | 54 | 77886 | 913.5 / 4482 | 24867 |
| Both, guided | 18/18 | 18 | 22362 | 553.5 / 3596 | 20206 |

Nearest-rank p95 is the observed maximum. The paired median difference
was −112 ms with a range of −1466 to +47 ms. Billing and library paired
medians were −194 and −47 ms respectively. The library arm's unpaired
p50 rose 32 ms. Pooled p50 fell 39.4% and prompt bytes fell 71.3%.
The pooled result clears the 20% descriptive threshold. Only two
domains were sampled, insufficient for an independent 95% interval
across applications. Keep the required feature opt-in.

AE replaced the chat transport only. With advice off the executor searched
the wiki, read the matching page and answered. With advice on the executor
received a single relevant relation and answered directly. No discovery
MCP requests during ordinary tasks, no changed publication bytes and no
observed unsupported answers. Bytes measure user step prompts, excluding
system messages and schemas. No model usage meter or price was simulated.
The six tasks and repeated measurements are correlated. Wall time includes
contention with repository checks. The measured call reduction is specific
to this replay policy. No general inference, latency or financial claim.

AF used the real action loop with a synthetic operational client. In the
recorded scenario the goal was `Plan submit with identifier A`. The first
turn read the documented prerequisite, tool, field and next step. It sent
`lookupInvoice({"invoiceId":"A"})` once. The client returned a record
unavailable error. The second turn retrieved only the documented failure
relation and returned `checkStatus` with its observation ID. No discovery
endpoint was called during the task. This test checks argument preparation
and recovery, not that an application enforces a prerequisite. Missing or
changed schemas, a wrong field, denied and approval-required actions,
model mismatch, revoked access, stale facts, competing steps and tentative
steps could not produce a successful guarded dispatch. No automatic skill
generation or new execution grants.

AG compared a single approved planner with two alternatives available
in total. Both services were scripted loopback HTTP listeners with
zero charges. Two choices yielded the same selected template, one model
call, 531 request bytes and 135 reported synthetic tokens in either arm.
The smaller capable planner reserved 1088 tokens versus 4160, a 73.8%
reduction in reserved capacity and no measured savings in actual tokens.
Three choices used the larger model (612 bytes). A restricted recipient
received no data. With no grant, deterministic selection used zero model
calls. An invalid reply held the smaller reservation, paused and dispatched
no source reads. No second provider was tried.

Keep the bounded deterministic task projection and capability-based
routing within explicitly granted sources. The W scripted Decision
recheck scored 1/2 versus 2/2 deterministic at 24 extra scripted tokens.
The Z simulated vector × investigation × denial matrix again showed
unchanged claim states with vectors, adding 24576 cache bytes. Neither
accelerator earned a runtime path. Live Decision, embedding and multi-model
quality remain unverified. No new dependencies.

The disabled Q comparison retained legacy outputs and six STDIO reads.
The module checks, 58 utility cases, AD, M, O, P, R, Y and the RDF parser checks passed in their respective
scopes. The wiki suite still passed 240 and failed the same 22 names as
baseline. Jedis autoNegotiateProtocol linkage also failed. For the core
suite run the following in a disposable checkout of the baseline SHA and
the working tree with the same loopback-only model configuration.

```sh
env -u OAF_LC_MODEL -u OAF_DECISION_MODEL OAF_MODEL='(type: openai, model: fixture, key: fixture, url: "http://127.0.0.1:1")' ojob tests/coreFunctionality.yaml
```

Both logged 250 passes and four failures despite returning zero status.
BudgetFailureStopsDispatch, MountedWikiDiscoveryReplay,
FlattenedBuiltInDispatchReplay and JsonWikiDispatchReplay failed in
both trees. The first AE prototype also missed the scripted transport
when the provider selected structured JSON schema. The fixture now
explicitly selects usejsonschema=off so it exercises the scripted
prompt methods. Production defaults and pre-existing tests are unchanged.

## Phase 7 interface recheck

The operator descriptor and WikiOps catalog expose the same 15 actions.
AH exercises actual STDIO, the dedicated job, the console shortcut,
the WikiMan prompt adapter, and the shared JS service. The consultation
descriptor remains read-only. Its proof lookup passed in Y. Mutations
are separately gated. A restricted profile denies even the count and
graph paths without local owner authority. The Studio navigation flag
now checks policy on the selected root. The live control path reuses
the discovery checkpoint and reservation. A second durable Studio queue
would duplicate the run state and is not used. No new runtime dependency.

AH used one two-source fixture with a single eligible read per source.
A selected preview and start initialized just the selected endpoint once
each. An unknown selection was denied. Of two concurrent submissions
for the same review revision only one succeeded. A stale decision failed.
Switching sources and restoring the original source kept the correction
pending. Only dismissal restored the original documented answer.
The operator binding rejected a mismatching reviewer and identified a
bound review of an unbound proposal. A shared Studio bearer
does not authenticate separate individuals.

Sanitised terminal and browser transcript from disposable runs follows.
The terminal used a real pseudo-terminal. The interactive WikiMan menu
used a scripted adapter. No external model or credentials were supplied.

```text
Bound operator STDIO grants, confirmation, reads and writes PASS
WikiMan guided query and Back PASS
Dedicated job and CLI queries, dry run precedence PASS
PTY terminal requested docs/lookup, yes, completed
light history, correction, hypotheses, embedded Graph OK
light stale session suppressed
dark history, correction, hypotheses, embedded Graph OK
dark stale session suppressed
light 2,000-tool preview ms 820
Cancel acknowledgement ms 57
dark 2,000-tool preview ms 824
Navigation during dispatch, status reattachment OK
light approval and resume OK
dark approval and resume OK
light pending question and deferral OK
dark pending question and deferral OK
```

Headless Chrome ran at 1280 × 850 light and 390 × 850 dark. The final
graph checks saw no horizontal overflow. AI below times click through
visible inventory on a running server. The first independent run gave
828 and 838 ms and a 56 ms cancellation acknowledgement. Across both
runs the four inventory samples give nearest-rank p50 824 ms and p95
838 ms. Two confirmations give 56 and 57 ms. Each browser pair included
two attempted double clicks, two actual investigative reads and a
2.4 s gateway delay per read. The cancelled reply was discarded. Navigating
away from the other run and returning did not replay it. F also held a
query response across a session change and verified that it was hidden.

A cold process preview of the same inventory took 1,655 ms including JVM
startup. D measured 973 ms until cancellation acknowledgement and 992 ms
until the caller returned, including process startup, status and a competing
resume. A 15,000-row reply was rejected in 1,453 ms. These are small local
timing samples with different startup costs. No comparative speed or
production latency claim follows. Y scored 4/4 on each fixed-corpus
path, retained all three prior graph IDs and parsed 60 equivalent triples.
No UI change alters the normal agent's execution grants.

Regression checks found 34 Studio passes and one failure. The untouched
SHA reproduced the same reindex lexical analysis failure. The wiki suite
and baseline each logged 240 passes and the same 22 failing names before
the Jedis error. WikiMan passed 33 tests, utilities passed 58 and both
module checks passed. The separate wiki utility job still logged the
known PrepareValidation mismatch. The evaluation example used a scripted
reply. No paid call, mixed deployment, exhaustive browser race test or
independent operator identity verification was performed.

## Phase 8 export and evaluation

The [local measurements](wiki-discovery-results.json) retain the 12
comparison cases, 36 placement trials, cumulative timings and export
samples. Timings are milliseconds except for the explicitly labelled
microsecond series. Tests ran on the host and base SHA above, seed 19.
The model in the pinned comparison was a local scripted responder.
Discovery used no model there. There were no paid requests. Provider
prices, billing and live generalisation remain unverified.

### Portable evidence and cleanup

AJ checked all six formats against an independent reconstruction.
The ontology view resolves observation IDs locally to source, tool,
lineage, time and available document line and revision. JSON-LD used an
empty context. RDFLib parsed N-Triples, Turtle and JSON-LD into exactly
36 expected triples, including direction and typed integers. A correction
removed the affected claim and its unique provenance, leaving 24.
Repeated exports matched. Hostile manual lines contributed no claims.
A deliberately corrupted observation identifier caused all six outputs
to be denied. L and Y tested restricted reads, mixed audiences and
revocation. The ordinary six-triple export was unchanged. The richer
Y ontology produced 120 triples and preserved all three prior graph IDs.
No remote context, new dependency or migration is required at runtime.

The first version materialized graph edges, Markdown, JSON-LD and
N-Triples for a JSON request. Removed this duplicate work. AJ discards
one warm-up and times 12 exports of 100 facts in one JVM. Initial
median fell from 15 to 9.5 ms. Repeats measured 14, 9 and 8 ms, with a
56 ms maximum across those samples. The reference implementation is no longer shipped.
Keep the simpler one-format path. A stable 20% speed advantage is
unproven. No optional vector index, Decision ranking path, separate
Studio queue or extra serializer was retained.

### Paired acquisition and fixed-corpus retrieval

AK used the unchanged phase 0 v3 suite. Billing was development and
maritime was executed once after freezing the candidates. Repeating
maritime now constitutes replay. Each split contained documented,
partial, zero, reverse, conflicting and hostile evidence. Each pinned
agent case used one scripted request. The paired discovery run used
one approved manual read with a one-call ceiling, 64 KiB limit and
30 seconds. The external scorer retained the answer key.

| Per six cases | Pinned direct | Explicit ingestion + Graph V2 search | Generated Markdown search | Typed lookup |
|---|---:|---:|---:|---:|
| Billing correct | 6 | 6 | 6 | 6 |
| Maritime correct | 6 | 6 | 6 | 6 |
| Appropriate abstentions per split | 5 | 5 | 5 | 5 |
| Correct after offline Dream per split | untested | untested | 6 | 6 |

The direct and explicit paths used the phase 0 scorer. The Markdown
reader required the directed target and the observation anchor, line
and document revision. The typed reader checked the cited line and
target. The single positive mapping per domain gave entity and directed
precision, recall and F1 of 1 in the question scope. No unsupported
positive occurred. The paired difference in correct answers was zero.
Only one positive per split makes this a weak test of recall. Even 6/6
has a 95% Wilson interval of roughly 61–100% under independent sampling.
These designed cases are not a population sample. No provider calibration
or evidence of superiority follows.

Both splits acquired three documented claims across six runs, including
a workflow step and a forward mapping that did not answer the reverse
question. The source manual already existed in the wiki. These are
structured records, not three new facts absent from the source corpus.
Dream rechecked the local checkpoint with zero source calls and zero
page changes. Before and after responses matched. The second read was
warm, so timing cannot isolate a Dream effect.

| Median ms | Acquisition | Generated search before / after | Typed before / after | Dream | Cold batch p50 / p95 |
|---|---:|---:|---:|---:|---:|
| Billing | 228.5 | 113 / 10 | 14 / 3.5 | 12 | 2929.5 / 3491 |
| Maritime | 123.5 | 53.5 / 10 | 8 / 3 | 8 | 1495 / 2010 |

The cold batch includes a JVM launch, acquisition, four reads and
Dream. The pinned control shared a JVM across cases. No end-to-end
speed ratio is justified. The disabled Q recheck used old/new/new/old
order, matching answers and six STDIO reads. Total per-case p50/p95
was 396/2536 ms pinned and 435/2356 ms working. Both sides sent 41,230
request bytes over two batches. No ordinary-mode discovery job ran.
The old/new/old/new rollback exercise retained Markdown and reproduced
the same missing backlink after move. Recovery fixtures exercised
interrupted calls and edited pages. Multi-host upgrades remain untested.

### Component and combination decisions

AL crossed four placements with two informative sources, just the
technical type, or no rows. Each cell has three runs in rotated order,
two calls, one row per source maximum, zero child tokens, and a 350 ms
synthetic source delay. Real loopback worker processes handled mixed
and remote trials. Other local tests ran concurrently. Protocol overhead
and host load are included.

| Placement | Documented / partial / zero median ms | Overall p50 / p95 ms | Median worker bytes | Peak |
|---|---:|---:|---:|---:|
| Sequential | 4069 / 4705 / 2974 | 3953 / 5216 | 0 | 1 |
| Local parallel | 3715 / 3707 / 2249 | 3693 / 4212 | 0 | 2 |
| Remote | 5288 / 4522 / 2447 | 4334 / 6183 | 3847 | 2 |
| Mixed | 4263 / 4142 / 2781 | 3753 / 4928 | 2290 | 2 |

All 36 runs returned the expected answer or unknown. Each mode
verified 2, 1 and 0 facts respectively. Only the fully documented case
supported the link with two independent citations. Median paired time
savings over sequential were 19.2%, −1.4% and 5.1% for local parallel,
remote and mixed. The second to eighth ordered differences were
[8.7, 25.9], [−37.6, 8.6] and [−4.8, 10.3] percentage points, respectively.
These are descriptive ranges across nine pairs. No placement clears the
20% median threshold. Keep sequential defaults and explicit parallel
capacity for the required placement and isolation controls. Do not
recommend automatic fan-out for speed. AB rechecked worker mismatch,
lost replies, revocation, circuit breaking and concurrent reservations.

| Controlled comparison | Observed effect | Decision |
|---|---|---|
| Documentation × goal, C development | Guidance recovered one answer in three at one call | Keep local ranking, no generalisation |
| Documentation × scripted planner, K | 1/2 to 2/2 correct, one additional provider request when enabled | Keep explicit planner only |
| Simulated vectors × opposing checks, Z | No change from vectors in four pairs, 24,576 extra cache bytes per vector arm. Opposing checks resolved one claim and rejected the rival | Exclude vector path, keep verification |
| Scripted Decision, W | 2/2 deterministic to 1/2 with 24 scripted tokens | Exclude Decision ranking |
| Single versus routed planner, AG | Simple fixture reserved 4,160 versus 1,088 tokens for the same selected read. Restricted route stayed on its approved provider | Keep bounded explicit choices |
| Offline Dream × typed retrieval, AK | No answer change across 12 cases | Keep offline review separate, no retrieval boost |
| Ordinary scripted tasks, AE | 18/18 correct per arm. 54 to 18 model calls and 77,886 to 22,362 request bytes | Retain opt-in assistance only |
| Incremental versus full refresh, N | Equal answers on six snapshots. 12 to 8 source reads, including revision mismatch | Retain revision checks and bounded rechecks |

### Cumulative costs and break-even

AM repeated a one-line manual task 100 times in each of three JVMs.
The control searched a clean copy containing only the original manual.
The other arm paid for acquisition, all typed lookups and at query 10
a correction, quarantine check, dismissal and full refresh. Timings
include authorization and omit JVM startup. All 300 answers matched the
manual with citations. The final state occupied 3,929 bytes per run.

| Reads | Control median ms | Typed reads alone ms | Discovery total median ms | Paired excess range ms | Source reads |
|---:|---:|---:|---:|---:|---:|
| 1 read | 46.2 | 8.7 | 218.0 | 147.9–200.7 | 1 |
| 10 reads | 93.3 | 41.1 | 280.4 | 160.3–228.3 | 2 |
| 100 reads | 387.0 | 204.8 | 441.9 | 29.0–102.7 | 2 |

No time break-even was observed at any prefix through 100 reads. An
earlier control also scanned the generated page and appeared to break
even at 45, 57 and 75 reads. Discard that comparison. Charging the
baseline for scanning discovery output distorted the result. Median
acquisition was 207.9 ms for the one supported mapping. Review and
refresh medians were 19.9 and 13.5 ms. N separately includes the
failed revision check. D counted one delayed read, 1.288 seconds to
acknowledge cancellation including JVM and competing commands, 1.324
seconds through drain, and rejected a 15,000-row reply in 2.173 seconds.
No monetary break-even estimate is possible without authorized prices,
limits and real usage. No production service was contacted.

## Follow-up measurements

This section supersedes earlier failure counts where a rerun is listed.
The [raw results](wiki-discovery-results.json) retain the original trials.
The followUp object separates the new measurements. All tests used disposable
data. Two isolated Ollama instances used installed gemma4:e2b and
strands-decider:latest with cloud access disabled under separate limits. No production service was used.

### What changed

* **Inventory and source limits.** The unmodified OpenAF wiki HTTP server
  returned 11 tools in two discovery requests with zero execution grants.
  The stateful event-stream fixture reads a real disposable Git tree via
  a single fixed ls-tree invocation. It rejects duplicate leases and enforces
  a subprocess timeout, one row and a byte ceiling. Session changes,
  multiple events, missing lease support and stale receipts yielded no
  accepted observation. With a remote OpenAF worker on loopback, a
  one-byte parent deficit prevented dispatch. At the exact reservation,
  repeat start delivered one call and one publication. A deliberately slow list exceeded its one-second
  budget and was discarded. The client returned after 1,257 ms including
  setup and cleanup. No hard end-to-end wall-clock guarantee follows.
  The trust boundary remains an independently controlled gateway.
  No client can verify a dishonest server's billing or cancellation.
* **Retention and publication.** A five-second owner lease dominated a
  600-second connection setting across refresh. Expired status, history,
  queries, refresh and resume were denied. The wrong generation could
  not compact the checkpoint. Confirmed cancellation of the exact expired
  generation removed the evidence, leaving a replay tombstone. No automatic
  erasure of files or backups is claimed. A reviewed pre-linked companion
  filled the human page's extension point only for the exact approved
  assertion set. Repeated start was idempotent and subsequent human edits
  blocked further access. Human Markdown remained byte-identical.
* **Compatibility.** The disabled comparison ran pinned, working, working,
  pinned. Each batch scored 6/6 including five abstentions. All five
  negative controls were caught. Request bytes matched at 41,230 per
  checkout. Pinned p50/p95 were 575/5,274 ms, working 606/3,106 ms.
  This small mixed-load comparison establishes no speed advantage.
  WikiOps now checks the local section index on a nested V2 management
  backlink read. The pinned tree reported zero links after an unrelated
  move, working one. Both reported four pages and 14 lint findings.
  Existing passage retrieval and graph identities remain unchanged.
  An old reader opened a disposable wiki before, during and after recovery.
  Re-upgrade preserved a custom checkpoint field and unknown file.
  A future version refused start, refresh, cancel and query without changes.

### Paired results and retention decisions

The refresh comparison used seed 1901, 12 generated domains, one changed
revision in four, a 100 ms delay per read and alternating order. Both arms
returned all 48 exact directed mappings with matching evidence and unchanged
protected bytes. Measured refresh reads fell from 48 to 12, excluding initial
acquisition and warm-up. Warm-up used a third run in each JVM. The measured
operation includes refresh and query. The bootstrap resamples whole domain
pairs 10,000 times. It describes these fixtures only.

| Condition | Full p50 / p95 ms | Incremental p50 / p95 ms | Median saving and paired 95% interval | Decision |
|---|---:|---:|---|---|
| First request cold | 1247.5 / 1611 | 688 / 1007 | 44.85% [−4.13%, 74.16%] | Inconclusive, startup charged to first arm |
| Warm | 923.5 / 1098 | 412 / 487 | 55.39% [51.14%, 58.55%] | Keep opt-in incremental refresh for trustworthy revision feeds |
| Warm repeat | 1094.5 / 1501 | 483 / 688 | 55.87% [41.12%, 60.02%] | Same decision on the final transport |

The warm result passes the predeclared 20% threshold and exact quality
gate. It does not show general acquisition, live answer or monetary
break-even. A full refresh remains the default. The original cumulative
comparison still found no elapsed break-even through 100 reads.

**Live ranking did not improve accuracy.** With a one-read budget, both
orders scored 5/9 including the missing-mapping abstention. Each recovered
four of eight available mappings. The paired difference was zero for
every task. Median start plus query rose from 716 to 972 ms (+35.8%).
All nine planner replies applied without Decision or embeddings. A separate
downstream check on the first pair missed the expected identifier in both
arms. Both had received unknown evidence. This measures a failed acquisition,
not an answer comparison on equally sufficient evidence.

The authorized cap covered one preload, nine rankings and two downstream
answers. Ollama reported 871 input and 103 output tokens across inference
calls. The preload had no prompt. Total duration was 37.85 seconds,
zero provider charge. Local electricity was not priced. The test adapter
constrained array shape without choosing the order. The planner remains
explicitly configured because it is required. Leave it off for this workload.
The scripted Decision comparison again scored 1/2 against 2/2 deterministic.
Keep the negative fixture and omit the ineffective optional route. A separate live trial follows.

### Optional Decision prioritisation

The second authorization covered 12 native choice requests with the installed
strands-decider:latest model. The six synthetic domains each ran with both
inventory orders, two approved metadata relations and a one-read budget.
Only consented focus terms and slot labels reached the model. The score
required the exact directed answer and an evidence citation. The simpler
comparison counted shared character trigrams between the focus and each
predicate. Ties preserved order.

| Domain | Input order | Trigrams | Live Decision |
|---|---:|---:|---:|
| Shipping | 1 | 2 | 1 |
| Events | 1 | 1 | 0 |
| Publishing | 1 | 2 | 2 |
| Botany | 1 | 1 | 0 |
| Linguistics | 1 | 1 | 1 |
| Support | 1 | 1 | 2 |
| Total out of 12 | 6 | 8 | 6 |

The first cold request paused as unverified, with no tool dispatch and
all 1,920 tokens still reserved. The cause was not established. We counted
a miss and did not repeat the model request. The remaining 11 requests
used a 15-second model socket limit within the 30-second run deadline.
They reported 1,009 input tokens and zero generated tokens in aggregate.
The first request's actual usage is unknown. The two isolated sessions
took 7.04 and 30.60 seconds and cost zero in provider charges.

Decision lost three correct answers and gained one relative to trigrams.
The paired effect was −16.67 percentage points, 95% bootstrap interval
[−41.67, +16.67] by domain, seed 1902, 10,000 resamples. Both the four-answer
benefit and no-loss gates failed. The complete eleven timing triples had
medians 714, 221 and 456 ms respectively. The input-order arm paid JVM
warm-up costs. No latency benefit is inferred from this fixed order.
The scripted first-option replay scored 6, 8 and 6. The trigram rule
gained only two correct answers over inventory, below the same threshold.

**Remove both optional changes.** No new ranking setting, model route or
extended socket timeout remains in the runtime. Retain the native test
adapter and negative cases in AU. Keep existing deterministic priority,
the explicitly configured LLM planner and the gap queue. The original
Decision capability elsewhere in Mini-A remains unchanged.

### Regression reruns

Use a subshell with the following environment for the local comparison.
The shell's lexical override changed ordinary retrieval defaults. Nothing
was changed in the user's configuration.

```sh
unset OAF_MODEL OAF_LC_MODEL OAF_DECISION_MODEL OAF_MINI_A_WIKI_LEXICAL
ojob tests/wiki.yaml
ojob tests/wikiStudio.yaml
ojob tests/wikiUtilsJobs.yaml
ojob tests/miniAUtils.yaml
oaf -f tests/run.js -- modulePaths
python3 -B tests/modulePaths.py
python3 -B tests/wikiMcpSkills.py
OAF_MODEL='(type: openai, model: fixture, key: fixture, url: "http://127.0.0.1:1")' ojob tests/coreFunctionality.yaml
```

Wiki passed 270, Studio 35, wiki utility jobs 9 and general utilities
58. Both module-path checks passed. STDIO, HTTP, archive and static HTTP
wiki skills passed. The permission fixture isolates constructor gates from
external FalkorDB I/O. It does not verify the installed Jedis driver.
The mounted-context fixture supplies a scoped guide registry. The HTTP
fixture mirrors modern MCP protocol and routing headers. The ingestion
fixture checks the actual missing-source diagnostic. The four core replays
now stub the schema response method too, retaining their assertions.
The sandboxed JVM aborted at the final synthetic image test after 253
passes. The image test passed in isolation and the full core rerun
outside that sandbox passed all 254 cases with the loopback fixture.
The sample evaluation used a scripted loopback reply. No additional
model was contacted. No visual changes were made in this follow-up.

## Commands and evidence key

Run from the checkout. The ledger uses the following keys for implementation,
test paths and exact rerun commands. Tests requiring a socket bind use only
loopback. Set NODE_PATH to a local Playwright installation with Chrome.
RDFLib 7.6.0 was installed in a temporary directory for independent parsing,
not added to the package. Run the RDF check in an environment with it available.

| Key | Implementation or test | Command |
|---|---|---|
| A | js/wiki/mini-a-discovery.js, js/wiki/mini-a-wikiops.js, utils/wikiDiscover.yaml, mcps/mcp-wiki-discovery.yaml | `python3 -B tests/wikiDiscovery.py` |
| B | tests/wikiDiscoveryBaseline.js, js/core/mini-a-eval.js | `python3 -B tests/wikiDiscoveryScore.py` |
| C | js/wiki/mini-a-discovery.js, tests/wikiDiscoveryBenchmark.py | `DISCOVERY_HOLDOUT=1 python3 -B tests/wikiDiscoveryBenchmark.py` |
| D | js/wiki/mini-a-discovery.js, tests/wikiDiscoveryLimits.py | `python3 -B tests/wikiDiscoveryLimits.py` |
| E | examples/wiki-discovery.json, tests/wikiDiscoveryEval.py | `python3 -B tests/wikiDiscoveryEval.py examples/wiki-discovery.json` |
| F | js/studio/wiki-studio-api.js, public/studio/studio.js and studio.css, tests/wikiDiscoveryStudio.js | `python3 -B tests/wikiDiscoveryStudio.py` |
| G | js/session/mini-a-wikiman.js, js/session/mini-a-session.js | `ojob tests/wikiManager.yaml` and `ojob tests/wikiUtilsJobs.yaml` |
| H | Wiki regression and metadata | `ojob tests/wiki.yaml` and `python3 tests/wikiMcpSkills.py` |
| I | Module and utility compatibility | `oaf -f tests/run.js -- modulePaths`, `python3 tests/modulePaths.py`, `ojob tests/miniAUtils.yaml` |
| J | js/wiki/mini-a-discovery.js export | `DISCOVERY_RDF_TEST=1 python3 -B tests/wikiDiscovery.py` |
| K | js/wiki/mini-a-discovery-planner.js and js/wiki/mini-a-discovery.js | `DISCOVERY_PLANNER_HOLDOUT=1 python3 -B tests/wikiDiscoveryPlanner.py` |
| L | js/wiki/mini-a-wikiops.js and js/wiki/mini-a-discovery.js | `python3 -B tests/wikiDiscoveryScope.py` |
| M | js/wiki/mini-a-discovery.js and mcps/mcp-wiki-discovery.yaml | `python3 -B tests/wikiDiscoveryEvidence.py` |
| N | js/wiki/mini-a-discovery.js | `python3 -B tests/wikiDiscoveryRefresh.py` |
| O | js/wiki/mini-a-discovery.js | `python3 -B tests/wikiDiscoveryPolicy.py` |
| P | js/wiki/mini-a-discovery.js and public/studio/studio.js | `python3 -B tests/wikiDiscoveryApproval.py` and `DISCOVERY_APPROVAL_TEST=1 python3 -B tests/wikiDiscoveryStudio.py` |
| Q | tests/wikiDiscoveryPhase0.py, tests/wikiDiscoveryPhase0.js, tests/wikiDiscoveryCompatibility.js, examples/wiki-discovery-baseline.json | `python3 -B tests/wikiDiscoveryPhase0.py --suite examples/wiki-discovery-baseline.json` |
| R | mini-a-eval.yaml, examples/eval-ojob.yaml, tests/wikiDiscoveryPhase0.py | `python3 -B tests/wikiDiscoveryPhase0.py --example-smoke` |
| S | js/wiki/mini-a-discovery-policy.js, js/wiki/mini-a-discovery.js, js/wiki/mini-a-wikiops.js, utils/wikiDiscover.yaml, examples/wiki-discovery-connections.json | `python3 -B tests/wikiDiscoveryInventory.py` |
| T | js/wiki/mini-a-discovery-planner.js and js/wiki/mini-a-discovery-policy.js | `python3 -B tests/wikiDiscoveryPlanner.py` (development only) |
| U | js/wiki/mini-a-discovery-acquisition.js, js/wiki/mini-a-discovery.js, tests/wikiDiscoveryAcquisition.py | `python3 -B tests/wikiDiscoveryAcquisition.py` |
| V | js/wiki/mini-a-discovery.js, utils/wikiDiscover.yaml, tests/wikiDiscoveryRecovery.py | `python3 -B tests/wikiDiscoveryRecovery.py` |
| W | js/core/mini-a-decision.js, tests/wikiDiscoveryDecision.py, tests/decisionMcp.py | `python3 -B tests/wikiDiscoveryDecision.py` |
| X | public/studio/studio.js, tests/wikiDiscoveryStudio.js, tests/wikiDiscoveryStudio.py | `DISCOVERY_GAP_TEST=1 python3 -B tests/wikiDiscoveryStudio.py` |
| Y | js/wiki/mini-a-discovery-ontology.js, js/wiki/mini-a-discovery-acquisition.js, js/wiki/mini-a-discovery.js, mcps/mcp-wiki-discovery.yaml, tests/wikiDiscoveryOntology.py | `python3 -B tests/wikiDiscoveryOntology.py` or `DISCOVERY_RDF_TEST=1 python3 -B tests/wikiDiscoveryOntology.py` with rdflib |
| Z | js/wiki/mini-a-discovery-ontology.js, js/wiki/mini-a-discovery.js, tests/wikiDiscoveryHypotheses.py | `python3 -B tests/wikiDiscoveryHypotheses.py` |
| AA | js/core/mini-a-subtask.js, js/wiki/mini-a-discovery-coordinator.js, js/wiki/mini-a-discovery.js, utils/wikiDiscoveryWorker.yaml, tests/wikiDiscoveryWorkers.py | `python3 -B tests/wikiDiscoveryWorkers.py` |
| AB | js/wiki/mini-a-discovery-policy.js, AA runtime, tests/wikiDiscoveryWorkerFaults.py, tests/workerSubmission.js | `python3 -B tests/wikiDiscoveryWorkerFaults.py`, `ojob tests/workerSubmission.yaml` |
| AC | js/core/mini-a-utils.js, js/memory/mini-a-dreams.js, js/wiki/mini-a-discovery.js, utils/wikiDiscoveryMaintenance.yaml, tests/wikiDiscoveryMaintenance.py | `python3 -B tests/wikiDiscoveryMaintenance.py`, `ojob tests/dreams.yaml` |
| AD | js/wiki/mini-a-discovery-maintenance.js, js/wiki/mini-a-discovery-policy.js, AC runtime, tests/wikiDiscoveryContinuity.py | `python3 -B tests/wikiDiscoveryContinuity.py` |
| AE | js/core/mini-a.js, js/wiki/mini-a-discovery.js, js/wiki/mini-a-discovery-tasks.js, tests/wikiDiscoveryTasks.js and .py | `python3 -B tests/wikiDiscoveryTasks.py` |
| AF | AE runtime, tests/wikiDiscoveryActions.js and .py | `python3 -B tests/wikiDiscoveryActions.py` |
| AG | js/wiki/mini-a-discovery-planner.js, js/wiki/mini-a-discovery-acquisition.js, js/wiki/mini-a-discovery-policy.js, tests/wikiDiscoveryRoutes.py | `python3 -B tests/wikiDiscoveryRoutes.py`, `python3 -B tests/wikiDiscoveryPlanner.py` |
| AH | js/wiki/mini-a-discovery.js, js/session/mini-a-session.js, js/session/mini-a-wikiman.js, utils/wikiDiscover.yaml, mcps/mcp-wiki-discovery-control.yaml, tests/wikiDiscoveryInterfaces.py | `python3 -B tests/wikiDiscoveryInterfaces.py` |
| AI | F runtime, tests/wikiDiscovery.py, tests/wikiDiscoveryStudio.py and .js, tests/wikiDiscoveryScope.py | `DISCOVERY_LIVE_TEST=1 python3 -B tests/wikiDiscoveryStudio.py`, `python3 -B tests/wikiDiscoveryScope.py`, `ojob tests/wikiStudio.yaml` |
| AJ | js/wiki/mini-a-discovery.js, tests/wikiDiscoveryPortable.py, utils/wikiDiscover.yaml, utils/wikiOps.yaml | `python3 -B tests/wikiDiscoveryPortable.py` with RDFLib 7.6.0 |
| AK | A, Q and AC runtime, tests/wikiDiscoveryMatrix.py | `python3 -B tests/wikiDiscoveryMatrix.py` for development. `DISCOVERY_V3_FINAL=1 python3 -B tests/wikiDiscoveryMatrix.py` replays the consumed maritime set |
| AL | AA runtime and tests/wikiDiscoveryPlacement.py | `python3 -B tests/wikiDiscoveryPlacement.py` |
| AM | A and U runtime, tests/wikiDiscoveryCumulative.py | `python3 -B tests/wikiDiscoveryCumulative.py` |
| AN | A and S runtime, tests/wikiDiscoveryOpenAF.py, tests/wikiDiscoverySession.py | `python3 -B tests/wikiDiscoveryOpenAF.py` and `python3 -B tests/wikiDiscoverySession.py` |
| AO | A runtime, tests/wikiDiscoveryEnrichment.py | `python3 -B tests/wikiDiscoveryEnrichment.py` |
| AP | A and S runtime, tests/wikiDiscoveryRetention.py | `python3 -B tests/wikiDiscoveryRetention.py` |
| AQ | A and Q runtime, tests/wikiDiscoveryUpgrade.py | `python3 -B tests/wikiDiscoveryUpgrade.py` |
| AR | A and N runtime, tests/wikiDiscoveryPaired.py and tests/wikiDiscovery.py | `python3 -B tests/wikiDiscoveryPaired.py` and `python3 -B tests/wikiDiscoveryPaired.py --cold` (cold uncertainty gate failed) |
| AS | T runtime, tests/wikiDiscoveryOllama.py | Only with a fresh live authorization and installed model, `python3 -B tests/wikiDiscoveryOllama.py --authorize-synthetic-local` |
| AT | tests/wiki.js, tests/coreFunctionality.js, tests/wikiUtilsJobs.js, tests/wikiMcpSkills.py | [Regression reruns](#regression-reruns) |
| AU | js/core/mini-a-decision.js, tests/wikiDiscoveryPriority.py and .js | `python3 -B tests/wikiDiscoveryPriority.py` for replay. Only with new authorization, `python3 -B tests/wikiDiscoveryPriority.py --authorize-synthetic-decision` for a fresh local comparison |

For a local phase-by-phase check use Q and R for 0, S and AN for 1,
U, V, AO and AP for 2, Y and Z for 3, AA and AB for 4, AC and AR for 5,
AE and AF for 6, AH and AI for 7, and AJ and AQ for 8. AS and live AU require separate
authorizations. Both original grants are exhausted. The optional RDF verifier
uses the test environment only.

## Decision ledger

Pass applies to the specific local test scope. Partial means an acceptance
requirement remains unmet. Blocked means the required capability or evidence
is absent. The key on each row links to source and rerun instructions above.
Simplified records a required path that passed and an optional addition
removed under the predeclared retention rule. It does not claim that the
removed feature ships.

| ID | Choice | Phase | Expected | Actual | Status | Evidence |
|---:|:---:|---:|---|---|---|---|
| 1 | A | 3 | Linked Markdown and cited ontology | Cited Markdown, role-specific endpoints, proof retrieval and hash-checked Graph V2 document references | Pass | A, M, Y |
| 2 | C | 1 | Arbitrary MCP discovery | Domain-independent paginated discovery on ordinary OpenAF, stateful Git and SQLite MCPs over approved loopback HTTP. Other transports need a gateway | Pass | A, S, AN |
| 3 | C | 1 | Metadata, bounded aggregates and masked samples | Pinned metadata, aggregate group boundary, source masking and row caps exercised | Pass | A, O, S |
| 4 | D | 4 | Adaptive sequential, local and remote execution | Sequential by default, bounded local, dedicated remote and mixed routes on loopback | Pass | AA, AB |
| 5 | A | 4 | Coordinator-routed agent questions | One coordinator issues unique source questions and follows a mapping with a worker type check | Pass | AA, AB, Z |
| 6 | C | 6 | Documentation, troubleshooting and future operation | Cited task references, field selection and documented failure handling. No skill generation | Pass | M, AE, AF |
| 7 | D | 2 | Zero context, goal and documentation inputs | Zero context, bounded goal and introduction, reviewed Markdown and text lines, documentation MCP | Pass | A, U |
| 8 | C | 2 | Inventory, LLM planning and gap analysis | Inventory, bounded LLM ordering and gaps verified. Removed optional Decision ordering after 6/12 versus 8/12 and three losses. No runtime Decision ranker | Simplified | T, U, W, AS, AU |
| 9 | D | 2 | Unattended, interactive and deferred questions | Terminal approval and questions, offline queue, unattended deferral and suppression across refresh | Pass | P, U, X |
| 10 | C | 3 | Promote, reject and retain reasons | Durable rejections, counterevidence, disputes and reopening on changed evidence | Pass | M, O, Y, Z |
| 11 | D | 2 | Bounded stopping and resumption | Call and deadline stops, exhaustion, pending gaps, plateau pause and capped resume with durable leases | Pass | A, D, U, V |
| 12 | B | 1 | Never invoke write tools | Write and recursive entries counted only, spoofed hints denied, server trace checked | Pass | A, S |
| 13 | C | 3 | Rival investigations and counterevidence | Approved opposing checks, direct documentation and independent target verification within the existing queue | Pass | M, Z |
| 14 | C | 3 | Type, relation and constraint induction | Rule-based extraction of reviewed types, aliases, parent types, constraints and workflow relations with bounded membership inference | Pass | M, Y |
| 15 | D | 2 | Durable Markdown, claims, observations and state | Public cited Markdown plus versioned checkpoints with structured observations, assessed claims and run state | Pass | A, U, V |
| 16 | C | 2 | Protected ownership and reviewed enrichment | No-replace journal plus target, reviewer, exact claims and revision pinned to a two-way companion. No automatic edits to human Markdown | Pass | A, U, V, AO |
| 17 | D | 5 | Offline and separately funded online Dream | Offline Dream consolidates local records. The separate onlineDream job draws from the capped online pool | Pass | AC, AD |
| 18 | C | 5 | Revisit changed and unresolved sources | Revision probes, periodic behaviour checks and unresolved evidence revisited when an approved source comes online | Pass | N, AD |
| 19 | C | 5 | Temporal history and dependent invalidation | Time-bounded generations, asOf answers and dependent withdrawal under current scope and corrections | Pass | M, N, AC, AD |
| 20 | D | 5 | Manual and opt-in background modes | Manual refresh and separately authorised scheduled, change and idle ticks via local oJob | Pass | AC, AD |
| 21 | D | 5 | Opt-in private session capture and review | Opt-in primary search hits and gaps, private deduplication and offline review with no promotion | Pass | AC |
| 22 | C | 7 | Scope, gains, disputes, questions and cost | Source scope, coverage, disputed and stale counts, provisional per-read gains, reservations and calls per fact. Prices unknown | Pass | F, D, AH |
| 23 | C | 5 | Reusable sanitised strategies | Reauthorised template references with scoped success, failure, cost and expiry tie-break equal priorities | Pass | AD |
| 24 | D | 1 | Independent operation and argument policy | ID-bound grants, explicit denies, exact schemas and fixed validated arguments | Pass | A, S |
| 25 | D | 1 | Per-connection privacy and retention | Per-source masking, release, provider restrictions and finite owner expiry. Explicit compaction. Physical erasure needs separate storage controls | Pass | A, L, S, T, AP |
| 26 | C | 3 | Shared and isolated inherited permissions | Public, isolated owner and shared wiki with an owner-only side store. Mixed evidence inherits the tighter audience throughout | Pass | L, Y |
| 27 | B | 4 | Minimal coordinator exchange | Signed scope-bound template questions, worker verification, identifier pairs and receipts | Pass | AA, AB |
| 28 | C | 6 | Cost and privacy-aware model routing | Pinned zero-charge planners ranked by capability, eligible coverage and token reservation. No live price claim | Pass | K, AG |
| 29 | B | 2 | LLM-only support without auxiliary models | Isolated gemma4:e2b applied nine plans without Decision or embeddings. Quality tied deterministic selection | Pass | T, AS |
| 30 | C | 4 | Hierarchical resource budgets | Atomic budgets and zero-cost single-use leases exercised through a local worker and Git subprocess. External billing and hard wall time outside the gateway unverified | Pass | D, K, AA, AB, AN |
| 31 | C | 4 | Adaptive rate limits and circuit breakers | Per-source hard windows, adaptive rate, timed backoff and breaker on both sides | Pass | AB |
| 32 | C | 4 | Checkpoint recovery and isolation | Partition isolation, expiry, duplicate completion, same-lease recovery and no reassignment | Pass | V, AB |
| 33 | C | 1 | Isolate untrusted data and authority | Projected identifiers, independent grants, spoofed hints, hostile responses and revocation tested | Pass | A, O, S, T |
| 34 | D | 2 | Broad or goal-led exploration | Representative domain, predicate and kind families, goal and introduction ranking | Pass | C, U |
| 35 | D | 7 | Shared service across all interfaces | 15 shared actions, dedicated CLI and job, console, JS, guided WikiMan, scoped operator STDIO and Studio | Pass | A, F, G, AH |
| 36 | C | 1 | Defaults, profiles and overrides | Saved JSON profile, optional ID catalog, lower-only CLI and JSON or SLON operation overrides | Pass | A, S |
| 37 | C | 1 | Preview, approval and auto modes | Offline inspection, preview ranges and unknown price, interactive review and automatic mode | Pass | A, F, P, S |
| 38 | C | 7 | Live Studio workspace | Live checkpoints and interruption, run overview, investigations, source, ontology, hypotheses, question and history views | Pass | F, P, X, AI |
| 39 | C | 7 | Multi-view graph exploration | Graph and Discovery show scoped directed edges, six filtered layers, dated expansion, citations and document links | Pass | F, Y, AH, AI |
| 40 | C | 6 | Natural and structured queries | Directed structured filters and bounded English questions with citations or unknown | Pass | A, M, AE |
| 41 | D | 6 | Adaptive operational retrieval | Opt-in agent steps progressively retrieve documented prerequisites, tool fields and recovery advice | Pass | AE, AF |
| 42 | C | 6 | Consultable workflows and failure states | Consultable sequence and failure states with bounded expansion and abstention | Pass | M, AF |
| 43 | C | 7 | Preserve edits and attributed corrections | Protected Markdown, conflict quarantine, revision checks and process-bound or explicitly self-reported reviewers | Pass | A, F, Y, AH |
| 44 | D | 7 | Controls, context, sources and budgets | Generation-checked interruption, interactive resume, redirect and bounded refresh with new approved sources and context | Pass | D, P, AH, AI |
| 45 | C | 8 | Six portable exports with provenance | Six equivalent outputs, independently parsed direction, integer values, cited lineage, duplicate stability and correction exclusion | Pass | A, J, Y, AJ |
| 46 | C | 3 | Evidence-based domain alignment in one wiki | Source-scoped identities and explicit mappings with independent typed target evidence in one wiki | Pass | L, M, Y |
| 47 | C | 0 | Modular reuse | WikiOps, schema adapter, writer lock and default MiniAEval factory reused | Pass | A, B, I, Q |
| 48 | C | 0 | Compatible recoverable upgrades | Pinned reader across interrupted publication, repeat upgrade and future-version refusal. Local management backlink restored after move | Pass | A, H, I, Q, AQ |
| 49 | C | 0 | Avoid unnecessary dependencies | No runtime dependency, temporary RDF parser only for tests | Pass | I, J |
| 50 | C | 0 | Independent phases and gates | Independent local commands for phases 0–8 with regression, recovery and retention gates. Live reruns remain separately authorized | Pass | A–R, AA–AT |
| 51 | C | 0 | Synthetic and real MCP ground truth | Synthetic cases, real OpenAF HTTP and STDIO, SQLite views and a fixed Git tree reader against a disposable repository | Pass | A, Q, S, AN |
| 52 | C | 0 | Knowledge, safety, impact and cost | Entity, edge, citation and abstention scores, adverse cases, bytes and latency, live tokens, zero charge and a failed downstream pair | Pass | A–E, Q, AR, AS |
| 53 | C | 0 | Meaningful benefit without regressions | Warm incremental refresh passed the 20% threshold and paired interval with equal grounded quality. Cold and live ranking gains unproven | Pass | H, Q, AR, AS, AT |
| 54 | C | 8 | Remove ineffective experiments | Removed unused format generation. Vector and Decision experiments excluded, independent negative comparisons retained | Pass | AJ, W, Z, AU |
| 55 | C | 8 | Individual and combined ablations | Paired component and combined development trials, one held-out direct, graph, Markdown and typed comparison. Scripted models only | Pass | C, K, N, W, Z, AG, AK, AL |
| 56 | C | 8 | Repeated costs and break-even | Three 100-read series with correction and refresh, separate failed calls, no time break-even observed. Monetary gate unverified | Pass | D, N, AM |
| 57 | C | 0 | Reusable evaluation scenarios | Editable cases, candidate and denied grants, citations, MiniAEval external scorer and scripted oJob smoke | Pass | B, E, Q, R, AK |
| 58 | D | 0 | Master specification and phase prompts | Master prompt and condensed phase instructions with linked register | Pass | [Specification](mini-a-wiki-discovery.md) |

## Outstanding gates

**57 local passes, one simplified decision (8), zero blocked decisions.**
The optional Decision prioritiser was implemented, tested and removed
under the retention gate. No further authorization is needed for the
local disposition. Both live budgets were exhausted by request count.
Any new live comparison needs a fresh grant.

Do not infer production readiness from a local pass. Paid or multi-host
deployment would require independently verified server limits, pricing,
privacy domains and failure handling. Keep restricted sources out of
public Markdown. Independently enforce physical expiry where required.
General manual extraction, large result traversal beyond configured caps,
multi-host upgrades and live combinations with workers, Dream and
embeddings remain unverified. These are outside the measured pilot.
