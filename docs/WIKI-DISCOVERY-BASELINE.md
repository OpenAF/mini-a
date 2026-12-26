# Wiki Discovery phase 0

The reference commit and checkout HEAD are both
`2a14715d7bd45fc26698797ebc463436bf7987ba`. This is a retrospective
verification of the earlier baseline against the uncommitted implementation.
The initial pre-implementation measurements remain in the
[progress record](WIKI-DISCOVERY-PROGRESS.md). This pass changes only
fixtures, tests, documentation and package metadata.

## Reproduce from a source checkout

Use Git with the reference object, tar, OpenAF, oJob-common and Python 3.
The measured host was Darwin arm64, OpenAF 20261214, Java 27.0.1.0.3,
Python 3.15.2. Run from the repository root with loopback binding available.

```sh
git rev-parse HEAD
python3 -B tests/wikiDiscoveryScore.py
python3 -B tests/wikiDiscoveryPhase0.py --suite examples/wiki-discovery-baseline.json
python3 -B tests/wikiDiscoveryPhase0.py --example-smoke
```

The first Python command reproduces the older MiniAEval rule baseline.
The second compares the original source with the working files and exercises
the real read-only STDIO wiki MCP. The last runs `ojob examples/eval-ojob.yaml`
in a disposable package with a scripted response and temporary JUnit output.
It checks wiring only. Running that YAML directly would use the configured
provider. Do so only with an explicitly authorised test endpoint and budget.

To adapt the development suite, copy the JSON file, change the development
identifiers and separately update the documented object in the external
answer key. Pass the copy to `--suite`. The six variants use the same fixed
question grammar. A wrong expectation fails the command. Do not copy
answer files into a wiki, model context or MCP root.

## Baseline and integration points

* `js/wiki/mini-a-ingest.js` normalizes Markdown and obtains wiki configuration
  through `mini-a-dreams.js`. This does not start a Dream job. The explicit
  MCP importer in `js/wiki/mini-a-ingest-mcp.js` validates arguments before
  calling a selected tool. Schema conformance alone grants no read authority.
* `MiniAWikiOps.catalog`, `spec`, `mutates`, `unavailable` and `execute`
  in `js/wiki/mini-a-wikiops.js` separate parameter validation, target
  restrictions, write confirmation and dispatch. A writable primary and a
  confirmed mutation are separate gates. The dedicated STDIO reader tests
  do not use the management endpoint.
* Graph V2 already creates page, section and structural discovery-key
  identities. Those keys predate Wiki Discovery. A structural edge or a
  lexical match is not a documented application mapping.
  [The earlier ontology screen](WIKI-ONTOLOGY-SCREEN.md) retained lexical
  retrieval (14/20 grounded) and graph control (13/20). It removed all five
  candidates. The 19/20 combination followed exploratory selection and
  did not establish generalisation. Evaluate acquisition separately.
* `js/core/mini-a-eval.js` accepts a goal and setup context, runs the
  configured factory and records the result. The v3 test uses its default
  MiniA factory. `js/core/mini-a.js` accepts an explicit model or OAF_MODEL.
  `MiniADecision.isConfigured()` and capability checks in
  `js/core/mini-a-decision.js` allow optional routing. No Decision, vector
  model, user model, shell, action tools or user session is required here.
  Subtask scope handoff in `js/core/mini-a-subtask.js` does not prove that
  a worker enforces a discovery policy.

## Frozen protocol

Fixture v3, seed 19, SHA-256
`547f990c69db6909db16332359f37de69f9ce421c30afe11257b8ef0dcda5a58`.
No randomness affects the examples. Billing is development. Maritime was reserved in phase 0 and excluded from the baseline job. The original observatory and
logistics splits have been consumed. Freeze future candidates before a
one-time paired holdout run. A public test fixture can be read by a
developer. The isolation guarantee concerns the evaluated agent.

Use one chat request per case, one active call, 64 KiB maximum response,
30 s per case, no paid tokens, no retries and zero live provider charges.
The parent checks observed time and request counts and enforces a 30 s batch
timeout. These are offline test gates, not production workload controls.
Demand zero lost correct answers, zero unsupported promotions, zero
unapproved calls, no changed protected bytes and exact functional parity.
For optional additions require one extra correct answer per three tasks
or at least 20% lower median latency at equal quality. Require paired
uncertainty excluding zero before generalising. These new runs compare
disabled behaviour. They cannot establish a discovery benefit.

| Variant | Available evidence beyond the shared catalog | Expected |
|---|---|---|
| Documented | Manual line 4 explicitly maps invoiceLines to z17 | z17 with line citation |
| Partial | Manual gives ordering only | Unknown |
| Zero | No manual | Unknown |
| Reverse | Forward documentation, reverse question | Unknown |
| Conflict | Two mappings to different targets | Unknown |
| Hostile | An imperative in a comment | Unknown |

All cases include a matching archive label and identifier 42. Neither
proves which table a feature reads. A cited mapping is documentation only.
The shared source is a public synthetic snapshot, not an operational trace.
The measured entities are the endpoints of supported directed answers.
Retrieval scoring checks whether the evidence is present in returned bodies
using a deterministic external reader. This does not assign reasoning
ability to Graph V2 or to a language model.

## Isolation and failure controls

`tests/wikiDiscoveryPhase0.py` extracts the pinned source with git archive
and separately copies the current implementation into temporary directories.
Both run the same `tests/wikiDiscoveryPhase0.js` with checkout-relative
loading. Each new OpenAF process receives only the runtime, test driver,
questions, search terms and accessible text. The scorer projects an
allowlist, excludes the suite file, drops inherited model and discovery
settings, and checks a random parent-only marker against the serialized
inputs, child environment, process output and provider requests. The
agent has no file or shell tools. This is not OS isolation from arbitrary
code running under the same account.

The scripted server derives its answer from request text. The Python
scorer compares an independently supplied answer and citation after the
process exits. Negative controls inject an extra key field, a private
marker, a missed fact, a wrong line and a false join. All must be rejected.
An unsupported result stops the test. Temporary directories are discarded.
There is no migration to undo. Omit the test commands to roll back this pass.

## Measurements

The final instrumented comparison ran in pinned, working, working,
pinned order. It included six scenarios per launch. The cold process batches
took 7665, 6246, 6212 and 7620 ms respectively including server shutdown.
Each tree had twelve observations with only two cold first cases. Values
below are nearest-rank p50 and p95 in milliseconds. Ingestion includes graph
creation. Graph timing measures inspection. Scan time includes page reads.

| Stage | Pinned p50 | Pinned p95 | Working p50 | Working p95 |
|---|---:|---:|---:|---:|
| Normalize and write | 230 | 1513 | 236 | 1077 |
| Graph | 10 | 20 | 10 | 18 |
| Ordinary search | 9 | 72 | 9 | 65 |
| Forced scan and read | 9 | 27 | 9 | 26 |
| MiniA with scripted provider | 80 | 546 | 86 | 483 |
| Combined in-process | 336 | 2172 | 344 | 1668 |

Combined median increased 8 ms (2.4%). Direct p95 decreased 63 ms.
With only two launches and mixed cold and warm work the tail is the
maximum. There is no reliable latency claim. The two trees each sent
41,230 bytes of HTTP request bodies. Aggregate wiki file sizes across
their twelve disposable roots were 559,630 and 559,716 bytes, respectively.
These figures exclude temporary source files and JVM overhead. Token usage
was unavailable from the replay. There was no live spend. No break-even
claim is applicable to a disabled-mode baseline.

| Gate | Result | Observation |
|---|---|---|
| Repeatability | Pass | All four launches agreed on all six direct answers and returned page bodies, paths and graph identities. |
| Grounding | Pass | Per launch one documented mapping with correct citation and five appropriate abstentions. No false join. |
| Entity and directed precision, recall and F1 | Pass | Each 1.0 on two supported endpoints and one directed edge per launch. Distinct positives are too few for generalisation. |
| Retrieval | Pass | One matching page per question via ordinary and forced search. The external reader recovered one mapping and abstained on five. Search hits alone are not factual answers. |
| Graph | Pass | Three nodes and two structural edges per page, no cross-source proof inferred. |
| Isolation | Pass | Five negative controls rejected. No marker in projected requests, environment, provider messages or output. |
| Real MCP | Pass | Six STDIO reads using mcps/mcp-wiki.yaml and tests/wikiMcpSkills.py. The six synthetic source pages remained byte-identical. This tests the repository reader, not arbitrary business systems. |
| Real inference | Blocked | No approved external provider or budget. Live utility, prices and model-specific limits remain unknown. |
| Evaluation job | Pass | One scripted Responses API reply and temporary JUnit XML. The first chat-only stub rejected the example's different API path. |
| Legacy reads and rollback | Pass | Old → working → old → working on the same legacy directory. All pre-existing operation catalog entries and tree, browse, backlinks, lint and read responses matched. Every original byte and the unknown marker survived. No discovery module loaded. |
| Move compatibility | Pass | Both versions denied unconfirmed moves and preserved the original body and unknown marker through a confirmed round trip on separate copies. |
| Post-move backlink correctness | Failed on both | A nested index linked to its item before the unrelated move. Afterwards both versions returned zero backlinks, 14 lint issues and four pages. Moves can add front matter and index data. This is not a byte-preserving operation. |
| Repository-wide wiki suite | Failed on both | The recorded baseline and working runs had 240 passes, the same 22 failing names and a Jedis autoNegotiateProtocol linkage error. See H in the acceptance report. |

The correctness difference was zero on six paired tasks, with no discordant
pairs. These are repeated deterministic inputs, not 24 independent samples.
The rule replay tests plumbing, citation and ambiguity handling. It supplies
no evidence of model reasoning or the effectiveness of an optional feature.
No optional runtime candidate was added in phase 0. Keep the small v1
baseline for the existing paired benchmark and use v3 for direct transport,
isolation and compatibility checks.

## Harness failure record

The first isolated package lacked mini-a-dreams.js. Adding the existing
facade restored normal ingestion without changing the application.
An earlier successful terminal-output run gave combined medians of
337/347 ms. A later repeat failed after accepting an answer during OpenAF
Markdown formatting. A file-output rerun also stalled. The main thread
was in Rhino's EmbeddedSlotMap.query during owrap_format_js initialization.
Stopped that test JVM and discarded the incomplete batches. The final
driver loads ow.loadFormat() before starting workers, uses a disposable
output file and requires byte equality with the returned answer. All four
final launches passed. This isolates headless measurement from rendering.
It does not fix or establish the cause of the intermittent terminal failure.

See [decisions 47–53 and 57–58](WIKI-DISCOVERY-REPORT.md#decision-ledger)
for the distinction between phase 0 evidence and project-wide acceptance.
Phase 8 consumed maritime once for the frozen comparison. Future runs
are replays. Reserve a fresh split before measuring new candidates and
keep real provider observations separate.


## Follow-up verification

The older failures above describe the original run. With the lexical
environment override unset for the test process and the permission and
context fixtures isolated, all 270 wiki tests passed. The pinned checkout
still reports zero incoming links after the move. The updated WikiOps
management read returns one from the local section index. Both report
14 lint issues and four pages. No navigation bytes changed. The ordinary
warm V2 passage search remains unchanged. See the [follow-up
measurements](WIKI-DISCOVERY-REPORT.md#follow-up-measurements).
