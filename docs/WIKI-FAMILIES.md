# Ontology families — implementation log

Baseline Mini-A wiki-discovery 407bfce6b66b412933768422f6209682fdaa3247. OpenAF fetched origin/master 4c6b9b3b76942f1bbb5e7538859397c00f0e8afb (sibling worktree t8 27b4c0580a7a0aadd12298e671e9b4e8b22a18a2, local master ebbe445b4e94f724ad85731762e5dbfc0e476eab). Source audit, installed OpenAF for tests.

| Existing implementation | Reuse decision and gap |
|---|---|
| OpenAF owrap.ch graph, mvs | neighbors/path/traverse/find/stats support directed filters. Same from/to/type/provenance/page/section replaces props including evidence. Persistent adjacency and edge channels write separately. Neither writer isolation across those writes nor evidence identity established. Keep Graph V2, no channel adoption. Keep existing H2 MVStore embedding lifecycle. |
| owrap.obj schemaCreate/schemaValidate, diff | Generated shape and pairwise diff cannot validate pinned closure or resolve three-way conflicts. Use strict domain checks, SHA256, JSON, JVM atomic IO. |
| graph/options/reconcile/upgrade/connectivity | Reuse extraction boundary before local evidence checks. Recompute reconciliation, connectivity and communities, leave upgrades local. |
| wiki ontology and discovery ontology | Keep candidate mappings, merge preview/conflicts, curation, versions, undo and advisor cache local. No approval transfer. |
| acquisition, exploration, planner, coordinator, staged, maintenance, model, policy | Preserve receipts, selected tool checks, budget reservations and negative histories. Reorder approved inventory, replay compatible wiki extraction and scoped abstentions. Adaptive actions stay live. |
| ingest, adapters, sources, knowledge, maintenance | Use prompt checkpoints before budget reservation. Preserve source reads, ownership, local writer lock, journal and publication. |
| embeddings, wiki embeddings, retrieval, Dream | Provider cache and Lucene/V2 serve local records. Mounts are read-only federation. No inherited evidence in postings. |
| WikiOps, Manager, Studio, MCP, MiniAEval | Reuse operation catalogue and test fixtures. Request data cannot grant catalog access. Live provider evaluation separate. |
| FS and S3 | Local immutable blobs first. Conditional S3 object and version publication through WikiOps, explicit offline export and independent destination authorization. |

## Frozen deterministic workload

Run oaf -f tests/wikiFamiliesBench.js. Warm JVM, eight markdown documents, independent roots with fixed section, serial distillation, 35 ms simulated adapter delay, repeated incremental run, one changed document and renamed path. Require identical local output for equivalent inputs and full source coverage. Count actual adapter invocations. Timing includes local publication. No live model inference.

## Enable a private pilot

This is an experimental checkout feature. No migration runs at startup. Existing wikis without grants retain standalone behavior. A grant authorizes **all** listed modules and transitive pins for a particular primary root. Treat catalog files, receipts, backups and the grants file as private operator data. Keep them outside all wiki, import, upload, export, model-accessible and tool-accessible paths. Use a separate OS account or equally restrictive access controls per trust domain. Do not mix tenants in one scope or reuse a root for another owner. A digest verifies bytes. The operator decides which publisher and contents to trust.

1. Create dedicated directories for the catalog, seed wiki and destination. Use the same processing contract and identical authorized model settings on both sides. Change the contract whenever provider deployment, system messages, policy, source dependencies, libraries or other context outside the request changes. No credentials belong in the contract.
2. With OAF_MODEL configured, run `oaf -f examples/wiki-family.js` from the checkout. The interactive example writes to the seed wiki, uses the selected source directory, asks for private review of each captured output and publishes only approved entries. Use a new seed destination because unchanged ledger entries bypass transformation. A class-only base can instead be proposed from an existing indexed wiki using the operations below.
3. Create a private JSON file with canonical absolute paths. Replace the placeholder digest with the printed value. Include all parents. Use an empty pin list on an initial publisher. Enable publish only for a trusted reviewer. The optional identity field partitions selection history when a root is reassigned.

```json
[
  {
    "root": "/srv/wikis/destination",
    "directory": "/srv/private/catalog",
    "scope": "docs-team",
    "identity": "destination-1",
    "contract": "manual-v1",
    "pins": ["REVIEWED_SHA256"],
    "select": true,
    "publish": false
  }
]
```

4. Pass `wikifamilies=grants.json` at startup. Relative paths resolve from the launch directory. For example, from the checkout with the private file in `/srv/private`, choose one of these commands.

```sh
mini-a wikiman=true wikiroot=/srv/wikis/destination wikiaccess=rw wikifamilies=/srv/private/grants.json
ojob mini-a-wiki-studio.yaml studioallowroots='["/srv/wikis"]' wikifamilies=/srv/private/grants.json
ojob utils/wikiOps.yaml operation=family.status wikiroot=/srv/wikis/destination wikifamilies=/srv/private/grants.json
```

The same startup option works with `utils/wikiDiscover.yaml` and the ordinary `mcps/mcp-wiki.yaml` server. MCP vocabulary still requires an explicit `mcp` grant. Studio workers inherit the file path. Individual operations, browser requests and `/set` cannot change it. Changes to the file take effect when the host rechecks grants.

You can also export `MINIA_FAMILY_GRANTS` once for a series of commands. If both settings are present, they must name the same file. Select **Ontology Families** in Wiki Manager or Studio admin, then inspect, preview and attach a selection. The CLI uses the same service.

```sh
export MINIA_FAMILY_GRANTS=/srv/private/grants.json
wiki=/srv/wikis/destination
pin=REVIEWED_SHA256
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=family.status
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=family.preview params="{\"pins\":[\"$pin\"],\"modules\":[\"page\",\"sections\"]}"
ojob utils/wikiOps.yaml wikiroot="$wiki" wikiaccess=rw confirm=true operation=family.attach params="{\"pins\":[\"$pin\"],\"modules\":[\"page\",\"sections\"],\"revision\":0}"
ojob utils/wikiOps.yaml wikiroot="$wiki" wikiaccess=rw confirm=true operation=ingest.run params='{"source":"/srv/manual","section":"manual","mode":"distill","dryrun":false}'
ojob utils/wikiOps.yaml wikiroot="$wiki" operation=family.search params='(query: Widget)'
```

If the selection changes a shared ontology, `family.attach` and `family.rebase` also need the `digest` that `family.preview` returns. See [Upgrade](WIKI-ONTOLOGY-LAYERS.md#upgrade).

5. For existing ontology vocabulary, enable wikiontology and reconcile first. Run `family.propose` with `params='{"name":"widgets","version":1}'` and optionally a comma-separated claims field. Inspect the proposal and check for private names. Use `family.publish` with the same parameters plus the reviewed digest, wikiaccess=rw and confirm=true. The host must explicitly authorize the resulting pin. Directed patterns use endpoint kinds. No local instances, receipts or approvals are taken from the seed. A playbook entry such as `"playbook:describe":{"domain":"billing","predicate":"mapsTo"}` only influences order after authorization. An optional kind and requires dictionary constrain this preference to matching operation kinds and live property types. Definitions, aliases and pattern predicates guide a bounded comparison with already approved page or tool metadata. No scripts, arguments or permissions are accepted.
6. Use `family.edit` with a current revision, a definition or pattern key, and decision local (include a text value), exclude or clear. Exclusion suppresses display without asserting a negative. To rebase, preview a replacement selection. Changed entries with local edits are withheld as disputes. Use `family.rebase` with the preview parameters, revision and a resolutions map such as `{"definition:app/version":"local"}`. Choose local or incoming for each disputed correction. Conflicts between imports require different pins or narrower modules. Review the current revision before every mutation.

### Capture, compare and promote

For a writable publisher, set `capture` and `publish` to true in its private grant. Keep the approved pin list empty unless deriving a version. Run a normal writing operation such as ingest.run, graph.build, ontology.incremental or discovery.start. Each operation can replace one private draft of up to 16 MiB. The draft includes portable outputs and source labels and may contain private data. A zero-output run leaves the earlier draft intact. Inspect the result's familyDraft count before reviewing. No review or catalog publication happens implicitly. Keep access restricted and remove unneeded draft files with writers stopped.

```sh
ojob utils/wikiOps.yaml wikiroot="$seed" wikiaccess=rw operation=family.propose params='{"name":"widgets","version":1,"draft":"ingest.run","modules":["sections","page"]}'
# Copy only the digest of the complete proposal the reviewer approved.
ojob utils/wikiOps.yaml wikiroot="$seed" wikiaccess=rw operation=family.publish confirm=true params='{"name":"widgets","version":1,"draft":"ingest.run","modules":["sections","page"],"digest":"REVIEWED_DIGEST"}'
```

The service recomputes the projection and verifies the digest. For a selected folder use `documents:"docs/"` instead of draft. Up to 128 visible Markdown pages are projected through the existing chunker. The proposal includes heading boundaries, normalized content fingerprints and the names and types of top-level front matter fields. Review those names and source labels before publication. Header descriptors omit field values and page revisions. Selecting only sections excludes structural guidance. Selecting structure lets Discovery compare the header against the local V2 metadata already checked for access and freshness. A matching schema never confirms the page body. Renamed or changed headers remain candidates for local inspection. More than 4096 tasks or inherited schemas falls back to ordinary exploration with bounded vocabulary ordering. For an existing Discovery snapshot choose runId. For manual creation supply manual with a dictionary of namespaced module keys. Use parents for the ordered primary parent and additional imports. Within the library, import descriptors can select exact keys, source labels and modules independently, for example `{pin: parentPin, sources: ["docs/start.md"], modules: ["sections"]}`. Source labels are exact. Unlabelled records are omitted from source-filtered views.

To compare wikis, grant the publisher `"peers":{"second":"/srv/wikis/second"}` and give that second root a separate grant in the same scope with `"shareWith":["/srv/wikis/seed"]`. This is explicit read access to that peer's local ontology, visible pages and search results. Assign origin on both sides to identify the original source lineage. Repeated copies must use the same origin. Use peers on a proposal to intersect wiki ontology projections or selected documents. The review lists common and optional keys and disputes. With promote=true only common entries having distinct operator-declared origins and different locally documented passage hashes qualify. The bounded check excludes manual assertions, model outputs and linked runs as independent witnesses. Origin assignments need operator review. Edited copies cannot be identified reliably from text alone.

- family.suggest compares the first 16 approved pins with terms, typed inventory or current ontology roles. Without a local ontology, terms can identify relevant approved names on an empty wiki. family.impact scans up to 64 approved roots.
- family.plan accepts an inventory like `{"structure:orders":{"kind":"table","fields":[{"name":"id","type":"integer"}]}}`. It returns candidate field pairs and unresolved counts. The first 100 rows are returned. Structural and playbook ordering never authorizes tools. Fresh Discovery retains the normal checkpointed queue, conservative reservations and every fourth slot for independent exploration.
- family.review records map, reject, dispute or exception decisions separately from the graph. Use a current revision, inherited key, identifier, local Markdown path and one-based line for a mapping. The service rechecks the citation and proposal identity. Decisions never create facts. Use clear to remove a decision.
- family.graph projects directed vocabulary, hypotheses and scoped references through Graph V2. family.search and family.answer keep borrowed vocabulary separate from local evidence. family.federate groups identical entries and scoped reference citations across authorized peers. Local instances retain their own results.
- The ordinary MCP descriptor supports search with wiki=primary and familyVocabulary=true only with a separate mcp=true grant. This returns bounded definitions to the MCP client. Enable it only if every connected recipient may receive them. Restricted tools do not expose this capability.
- family.decomposePreview reports equivalent overlay values and a digest. family.decompose accepts that digest and revision only when the effective description is unchanged. With materialize=true in the host grant, family.materialize copies descriptive entries and detaches. It retains reference scope, omits computation and requires continuing materialization authority.
- On a granted root, Studio offers a family review after registration and before Import or Discovery. Wiki Manager offers a live base and module chooser for preview, attach and rebase. Family commands and results are excluded from exportable session history. A manual proposal or custom inventory still needs structured input. The optional profile lives in the operator grant file. The Studio admin cannot grant access to new digests.

### Detach, rollback and recovery

```sh
ojob utils/wikiOps.yaml wikiroot="$wiki" wikiaccess=rw confirm=true operation=family.detach params='{"revision":1}'
ojob utils/wikiOps.yaml wikiroot="$wiki" wikiaccess=rw confirm=true operation=family.rollback params='{"revision":2}'
```

These revisions assume only the initial attachment. Rollback restores the previous selection by default. Supply target to choose one of the last 32 revisions in history. A rollback is itself a new revision. Detach preserves local pages and overlay text. It cannot retract earlier independently published wiki content. Remove a pin from the operator grant to deny subsequent access. Missing or corrupt artifacts fail closed and status permits detaching an unavailable selection. Recover damaged selection files from a trusted backup with writers stopped. Remove the environment setting to disable the feature entirely. Selection files use the existing crash-safe maintenance writer under a per-selection file lock. Immutable local artifacts use synced temporary files followed by no-replace links. Format 2 reserves a name and positive version per scope. The immutable second object holds the committed digest. A retry of the same bytes repairs a missing marker. A conflicting publication cannot replace it. Legacy format 1 pins are read-only and have no name reservation. Remove orphan temporary files only with publishers stopped. Ordinary ingestion recovery remains authoritative for interrupted local page writes.

### Share a whole ontology

An `ontology` module holds classes, hierarchy, rules and chosen entries. Use `family.proposeOntology` and `family.publishOntology`, then copy approved versions into each customer's own scope with `utils/wikiOntologyRelease.yaml`. Once attached, it becomes the basis of the wiki's consolidated ontology model. See [Ontology layers](WIKI-ONTOLOGY-LAYERS.md#publish-and-release-an-ontology).

### Library contracts

Load `js/wiki/mini-a-families.js` from the package. Construct `new MiniAFamilies(directory, scope, authorize)` in a trusted host. The callback receives action, pin and scope and must check current authority, including capture and publication. Use one session per operation. Pass it as runner.family, MiniAIngest.family, a Graph V2 config family, or an embedding option family with explicit dimensions. Use `session([], contract, true)` to collect reviewable outputs, then `session.review()`. Review before calling `publish(name, version, approvedEntries, [parentPin, ...imports])`. Digest is the authoritative version identity. A name and version number alone never resolve a revision. The resolver limits depth to 16, objects to 64 and total input to 32 MiB with a 16 MiB object cap. Sharing is opt-in. The host is responsible for a context-specific contract, including injected models and dependent revisions.

The library also accepts a dedicated Mini-A S3 backend with a nonempty prefix ending in slash. Conditional write uses writeIfAbsent if supplied, otherwise the installed MinIO builder with If-None-Match. There is no unconditional fallback. Keep the backend open for the operation and close it in the host. Require a service enforcing conditional writes. Use catalog.mirror(pins, destination) with export permission on each source object and separate destination publish and read grants. It copies whole format 2 artifacts including dependencies. Never export a partial authorization. There is no automatic offline fallback. The Studio grant store, selections and private drafts remain local.

To host catalog objects on S3, retain directory for private control data and add this object to the operator grant. Use a dedicated bucket prefix supporting conditional puts. Set MINIA_FAMILY_S3_TEAM_ACCESS and MINIA_FAMILY_S3_TEAM_SECRET only in the trusted service environment. Neither belongs in a wiki, Studio request or artifact.

```json
{
  "s3": {
    "url": "https://s3.amazonaws.com",
    "bucket": "example-private-catalog",
    "prefix": "approved/docs-team/",
    "region": "us-east-1",
    "profile": "TEAM"
  }
}
```

The same WikiOps operations then use the S3 backend. The live test used an isolated MinIO service on 127.0.0.1 and covered attachment, publication and removal of a required parent grant. Each operation closes its backend. Applications using MiniAFamilies.host directly must also call close in a finally block.

For independent existing wikis, call `MiniAFamilies.fromWiki(runner, namespace, selectedClaimIds)` on each authorized runner. Pass the projections to `MiniAFamilies.compare([a,b])` for common, optional and disputed items. This is a review proposal. Commonality never counts as independent support. See `tests/wikiFamiliesCommon.js`. For federation, resolve only pins separately authorized across the intended participants. A shared dependency is visited once by digest. Federated wiki content continues through existing mounts.

## Measurements and progress checkpoint

The [per-run records](wiki-families-benchmark.json) include two initial warmed deterministic runs and a separate format 2 scaling run. The initial runs each had three additional fresh control/replay pairs after the first attachment. The second initial run measured 13.29 s and 1,063,796,736 bytes maximum RSS across the whole JVM workload. CPU times include GC and JVM compilation. Baseline before implementation recorded 1468 ms cold, 77 ms incremental and eight calls on every fresh root. For speed comparisons use the interleaved controls below to reduce warm-up bias.

| Initial format 1 benchmark | Wall ms | CPU ms | Adapter calls | Page hits | Section hits | Estimated input tokens |
|---|---:|---:|---:|---:|---:|---:|
| Cold | 1065 | 1553 | 8 | 0 | 0 | 2400 |
| Existing incremental | 58 | 243 | 0 | 0 | 0 | 0 |
| Seed capture | 1016 | 1976 | 8 | 0 | 0 | 2400 |
| Publish and first new destination | 586 | 1344 | 0 | 8 | 8 | 0 |
| Fresh controls | 1015 / 936 / 908 | 968 / 2100 / 1097 | 8 each | 0 | 0 | 2400 each |
| Fresh replays | 553 / 558 / 535 | 1428 / 1273 / 509 | 0 each | 8 | 8 | 0 |
| One document changed | 584 | 606 | 1 | 7 | 7 | 300 |
| Rename after that change | 963 | 567 | 8 | 0 | 7 | 2409 |

Median control 936 ms vs 553 ms replay gives 40.9% lower wall time. The previous run gave 964 vs 569 ms. No consistent CPU saving. The format 1 catalog object was 2372 bytes. If a separate seed must be built, seed plus three destinations cost 2713 ms compared with 2859 ms for the three controls. Two destinations did not break even. Review time is excluded. No charge for an existing seed was assumed in the marginal figures. Files still need reading to establish content and current ownership. Each output set contained exactly the eight expected port facts with the right source filenames, including the changed port. This narrow oracle provides no general answer-quality or citation guarantee. Relative filenames and sibling lists are prompt dependencies. A rename invalidated every distillation prompt even though seven boundary maps remained usable.

The graph and vector fixture exercised separate stores, one cold call each and zero replay calls. A changed graph passage rejected the old quote. A dimension change called the adapter. The local ontology fixture built two real V2 indexes and projected one common class and one directed pattern without the local instance names. The proposal left both snapshots and Markdown unchanged.

The schema fixture renames all identifiers in captured AdventureWorks and Chinook truth sets. It compares role counts (columns, incoming and outgoing foreign keys and constraints). All 68 and 11 correct tables respectively appeared in the top eight, 42 and 7 uniquely. The other database produced zero candidates in this fixture. Field mappings are unverified and require unique matching descriptors. No claim of general database equivalence follows from these examples.

Two loopback MCP runs measured cold / structure / playbook / combined respectively at 989 / 950 / 936 / 1886 ms and 2929 / 1103 / 1436 / 2482 ms. Each made both approved calls, observed both rows, and excluded denied and write tools. Every guided mode inspected the unfamiliar operation first. The times do not establish discovery acceleration. Fresh local evidence still requires acquisition. Subsequent loopback runs measured 1632 / 1556 / 1233 / 1362 ms and 3555 / 3307 / 2380 / 4382 ms under load. The local live model measurements below use a separate wiki-source fixture.

### Scaling and cost

The format 2 scaling run includes a version marker and source labels, 3792 bytes in total. The JVM used 1,057,112,064 bytes peak RSS and 31.77 seconds wall time across all cases. With 12 interleaved pairs the fresh medians were 1054.5 ms control and 548.5 ms replay, a 48.0% decrease. Median JVM CPU times were 1239 and 1070.5 ms. The full regression suite ran concurrently. Every pair read eight sources and verified eight source-bound facts. The 96 control adapter calls fell to zero. The first destination includes publication. The separately built seed cost 1357 ms.

| Additional wikis | Independent total ms | Seed plus destinations ms |
|---:|---:|---:|
| 1 | 1236 | 2286 |
| 2 | 2221 | 3044 |
| 3 | 4093 | 3585 |
| 4 | 5768 | 4130 |
| 8 | 9519 | 6418 |
| 12 | 13917 | 8974 |

Totals use the first N controls against seed plus first publication and N minus one replays. Break-even at three is specific to this workload and includes a slow third control. Human review, application startup and installation are excluded.

### Wiki-source Discovery

The five cases each used an independent V2 root and discovery journal. Measure after indexing, including seed capture, digest review and publication or destination attachment as applicable. Four synthetic pages contain three supported statements and one neutral page. One page changes Steel to Copper in the mixed case. The live adapter uses local Ollama gemma4:e2b with a JSON schema, temperature zero, seed 7, context 2048 and 256 output tokens per request. The simulated adapter uses a 75 ms delay and an explicit abstention. There is no remote model charge. The first live attempt missed a page on timeout. A stricter repeat under concurrent regression load failed the zero-failure seed check after three citations. Warming the model at the same context size allowed a complete run without changing timeouts.

| Case | Replay fixture ms | Local model ms | JVM CPU ms, local run | Calls | Prompt / response tokens |
|---|---:|---:|---:|---:|---:|
| Cold | 783 | 3169 | 1209 | 4 | 270 / 168 |
| Seed and publish | 704 | 3471 | 1327 | 4 | 270 / 168 |
| Exact | 343 | 404 | 1235 | 0 | 0 / 0 |
| Renamed | 367 | 417 | 1246 | 0 | 0 / 0 |
| Mixed | 479 | 1207 | 1250 | 1 | 68 / 42 |

The first complete live run reduced exact wall time by 87.3%. Seed plus two fresh wikis took 4292 ms against a two-cold estimate of 6338 ms. Local model CPU and memory are outside the JVM measurements. The neutral page supplied no accepted evidence. Discovery reserves its normal queue budget before a hit. It reports actual calls separately. Exact replay uses the full request, parser contract, model configuration, source settings and local text. It rechecks identifiers and offsets under the current page identity. The fixture checks page, revision, line and quote alignment, every expected endpoint and the changed fact. This measures a narrow extraction task and cannot establish general live knowledge quality.

The final strict live repeat, after the aggregate suite finished, measured **3688 / 3753 / 414 / 437 / 1401 ms** in the same row order. JVM CPU was 1435 / 1468 / 1428 / 1394 / 1801 ms and peak RSS excluding the provider was 356,368,384 bytes. Calls and tokens were unchanged. Fresh exact wall time fell 88.8%. Each wiki returned all three expected source citations with correct local revisions, exact quotes and line numbers. All expected triples were present and zero unsupported assertions were returned. The mixed wiki found its one new Copper fact. A proposed self-relation from the neutral page was rejected on both seed and replay. No inherited pattern was scored. A concurrent deterministic repeat measured 1386 / 1157 / 749 / 751 / 1059 ms with one reusable abstention. Results vary substantially under test load.

The independent advisor fixture used the existing local provider double. Seed, fresh wiki, Dream apply and changed wiki made 1, 0, 0 and 1 calls. The original advisor key stays wiki-specific. A portable batch requires proof that each page ID is the normal V2 binding of its current path. It also checks recipient, model, full messages, revisions and ranges. The normal quote validator and local checkpoint run again. Moved identities fall back to ordinary work. The separate held-out V2 retrieval fixture scored recall and MRR of 1 over five answerable prompts and correctly abstained on the sixth. It tests ordinary retrieval only.

### Verification commands

```sh
oaf -f tests/wikiFamilies.js
oaf -f tests/wikiFamiliesCommon.js
python3 -B tests/wikiFamiliesSchemas.py
python3 -B tests/wikiFamiliesDiscovery.py
python3 -B tests/wikiFamiliesStudio.py
python3 -B tests/wikiFamiliesConcurrent.py
python3 -B tests/wikiFamiliesLifecycle.py
python3 -B tests/wikiFamiliesMcp.py
python3 -B tests/wikiFamiliesAdvisor.py
python3 -B tests/wikiFamiliesDelta.py
# Opt-in local Ollama and disposable local MinIO tests
python3 -B tests/wikiFamiliesDelta.py --live
python3 -B tests/wikiFamiliesS3.py
python3 -B tests/wikiDiscoveryRefresh.py
python3 -B tests/wikiOntologyAdvisor.py
python3 -B tests/wikiDiscoveryPhase0.py --example-smoke
WIKI_EVAL_SPLIT=held-out oaf -f tests/wikiRetrievalQuality.js
(unset OAF_MODEL OAF_LC_MODEL OAF_MINI_A_WIKI_LEXICAL; FAMILY_SCALE=true /usr/bin/time -l oaf -f tests/wikiFamiliesBench.js)
oaf -f tests/run.js -- --all
oaf -f tests/run.js -- modulePaths
python3 tests/modulePaths.py
operator=$(mktemp -d)
MINIA_DISCOVERY_DIR=$(cd "$operator" && pwd -P) oaf -f tests/wiki-discovery-realworld/answerContracts.js
(unset OAF_MINI_A_WIKI_LEXICAL; ojob tests/wikiIngest.yaml)
(unset OAF_MINI_A_WIKI_LEXICAL; ojob tests/wiki.yaml)
(unset OAF_MINI_A_WIKI_LEXICAL; ojob tests/autoTestAll.yaml)
```

On this machine the aggregate baseline and matching environment rerun logged 658 PASS and 24 FAIL records with identical failure names. Removing the lexical override and retaining the configured model variables produced 680 PASS and 2 FAIL records. Both failures also occurred before changes, Skills SearchDefaultTypeFilterExcludesOrdinaryPages and History VM RewindBranch. Clearing model variables too caused three more executor failures. The separate wiki and ingestion suites logged 271 and 114 passes respectively. All 69 non-browser checks, module path checks, answer contracts, the original 35 family assertions and 55 lifecycle checks and common projection passed. Studio exercised HTTP selection, stale revisions, detach, rollback, local overrides, suppression and revocation. Chrome preview passed light 1280 and dark 390. A terminal session opened the manager and inspected family status. The pilot left the installed copy unchanged. See the release check below. The aggregate runs overlapped development. The final host S3 integration, ranking and UI polish were validated separately. The second series also checked concurrent publication, marker recovery, conditional MinIO writes, local mirroring, independent revocation, the MCP vocabulary boundary and Chrome at both sizes.

### Extended acceptance

The four historical captures reproduced their recorded scores and two-, three- and four-way comparisons. Of 36 replay checks, 31 ran and five predated the needed fixture data. Planning, prose, Discovery and answer contracts passed. The new PostgreSQL run matched catalog truth inside all six metadata and SQL grants on AdventureWorks, Pagila and Chinook.

The live acceptance run used 14 blank and directed trials, with the configured LC and main roles plus the local role on databases. GitHub returned 401 on its hosted MCP. The harness used its public REST fallback. The trials recorded 222.2 seconds in total, 43 model turns, 33 investigative calls, 63,853 input tokens and 20,353 output tokens. Estimated cost at fixture rates was $0.09203226. All 654 claims stayed candidates with zero writes and zero verification credit. Local directed database work returned invalid_decision and main directed database work returned partial_extraction. Three public multi-source trials returned no candidates. These are exploratory quality limitations. This run measures live behavior and provides no paired evidence of family speedup.

The current Kubernetes run used the pinned 1.33 snapshot. At 100, 500, 1000 and 1495 pages, Lucene found 8/8/8/7 of the eight target pages, Graph V2 found 8/8/7/8 and fusion found 8/8/8/8. All 160 excerpts matched their cited source lines. All four ontology reconciliations finished with no pending pages. The largest graph contained 13,138 nodes and 24,775 edges. Federation combined 100 Kubernetes, 30 Prometheus, 100 OpenTelemetry and 100 Grafana pages and then removed Grafana. Both Studio themes passed history and overflow checks. Recovery covered normal completion, process termination, disconnect, rate limiting and malformed input.

The filesystem stress fixture races four independent JVMs for 32 versions, alternating conflicting and identical writes. Each worker reads the winner, loses access, then competes to attach the winner at the same reviewed revision. Exactly one selection change succeeded per round. The S3 fixture passed 16 four-writer rounds on loopback MinIO with conditional writes and revocation. This covers 192 publication attempts plus 128 local selection attempts. It does not establish hosted S3 latency or endurance under continuous production load.

The live database model comparison recovered 24/24 table, 180/180 column and 18/18 foreign-key candidates on the paired subset with no extra identities. The strict public-model replay test failed. It expects hasPlatform or hasInstrument and scored zero of 38. The LC output used usesPlatform and usesInstrument. In a separate diagnostic, all eight directed ID and object pairs matched the corresponding source arrays. The scorer was left unchanged and those suggestions remain unverified.

Use `python3 -B tests/wikiFamiliesReview.py` with R pointing to the new scored run for a frozen-label comparison. All 241 prose candidates on the largest tier matched previous page, line, quote, revision and triple records exactly. Of these 218 (90.46%) had a supported judgment and 23 did not. Four previously supported suggestions were absent relative to the historical coverage archive. The run hit 13 of 16 development probes. A fresh independent build at Mini-A 407bfce6 reproduced the same 1,335 eligible pages, all 241 candidate records including exact quotes, and the same graph size and retrieval hit counts. The difference from the older archive was already present on the unchanged branch. This reuses the historical labels for evaluation only and provides no independent evidence or local approval.

The extended run passed the 69 standard JS checks, all 13 named Python fixtures and the 271 standalone wiki tests. The baseline also passed all 271 standalone tests and required a serial retry of wikiDiscoveryRecovery. The aggregate suite recorded 679 passes, the two pre-existing failures above, and a CanonicalManifestRestart timeout during memory contention. The latter passed in the separate current and baseline suites. The original baseline run hit a recovery deadline and editing its running regression shell script interrupted its final exit-code recording. The baseline wiki job was rerun in full. Chrome repeated the family preview in light and dark modes. The loopback MCP rerun took 937 / 951 / 942 / 952 ms for ordinary, structural, playbook and combined scheduling, respectively. All four executions collected both observations.

The two largest-tier browse calls hit the five-second limit on the first attempt. On reopening, reconciliation changed zero pages and the same queries succeeded in 2,948 and 2,316 ms. The acceptance check passed after retry. The separate replay suite passed eight of nine checks with the strict public-model predicate failure described above. Unified answers cited the expected page for 8/8, 8/8, 8/8 and 6/8 targets. An exact excerpt match checks citation binding, not relevance.

### Autonomous answer control

The separate autonomous harness uses the historical patched control from 95bff17. Neither checkout had a family attached. Do not attribute this comparison to inheritance. The overlapping pilot was interrupted due to high memory pressure and restarted serially. The ten questions per checkout used the configured local gemma4:e4b model and the existing step, request and time limits. No limits were increased.

| Checkout | Requests | Seconds | Input / output tokens | Questions with matching numeric support | Incomplete question indices |
|---|---:|---:|---:|---:|---|
| Historical control | 14 | 573.737 | 63854 / 1489 | 7 | 8 |
| Current | 15 | 486.383 | 76214 / 1628 | 6 | 0, 8 |

Question 1 had a malformed reference on both. The control timed out on question 8. The current agent returned no final answer on question 8 and no initial result on question 0. A separate retry of 0 reached the model and timed out at three requests. It does not replace the first score. Both negative responses reported the missing concept. Direct linked retrieval supported the external query and abstained on the negative in both checkouts. The exact timing comparison failed on the historical control's first linked StatefulSet question. It switched between excerpts and a partial unknown due to its time limit, including once in the fresh idle comparison. The current checkout had zero timing mismatches. The idle linked warm median and p95 were 361 / 1006 ms on the control and 88 / 211 ms on the current checkout. These timings do not establish equal autonomous answer quality.

### Paired structural and semantic scheduling

With the snapshot directory in R, run `oaf -f tests/wikiFamiliesGuidance.js` then `python3 -B tests/wikiFamiliesGuidance.py`. The real-world runner can also do this with `FAMILY_ACCEPTANCE=1`. The experiment builds a library fixture directly from 1,452 v1.32 documents, using front matter shapes and workload controller kinds. Building the fixture took 5,527 ms including reading the old snapshot. Its immutable objects occupied 479,286 bytes. The fixture uses the library publisher. The interactive page picker is limited to 128 pages per proposal.

All four arms start with the same v1.33 metadata inventory. The measured interval includes resolving the selected modules, matching, ordering, reading each body, checking its SHA-256 against the snapshot, and running Discovery's line review. No model or extraction cache was used. Each arm checked all 1,495 distinct documents and returned two declaration candidates. One warmup block preceded eight seeded permutations, rotating the order of the four arms. The two target times measure reaching the tenth of 19 surviving pages with changed nonempty header field counts and the second of three designated workload articles mentioning Pods. The latter uses Deployment, StatefulSet and CronJob from the existing query set. Neither measure establishes any relationship. Column medians are independent.

| Guidance | Structural reads | Structural ms | Semantic reads | Semantic ms | Planning ms | Full scan ms | Thread CPU ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| Ordinary | 680.5 | 2371 | 697 | 2115 | <1 | 4701 | 3945 |
| Header shapes | 97 | 1177 | 811.5 | 3441 | 995 | 5614 | 4805 |
| Vocabulary | 662 | 2286 | 32.5 | 326 | 159 | 4810 | 4057 |
| Both | 92 | 1290 | 310 | 1920 | 1056 | 5729 | 4796 |

Structural guidance reached the structural midpoint 2.01 times faster, and vocabulary guidance reached the semantic midpoint 6.49 times faster. Both won all eight respective pairs. Combining them won seven structural and six semantic pairs. Prioritizing structural changes delayed controller reads. Full scan overhead was 19%, 2% and 22% respectively. The benefit is earlier evidence for targeted review. No full-scan break-even was observed from ordering alone. Other JVM suites ran concurrently, so read counts are more transferable than wall time. This is a deterministic scheduler measurement, separate from the live extraction and full Discovery runs.

### Reproduce a release check

Run `python3 -B tests/wikiFamiliesPackage.py /private/tmp/unique-new-directory` from the checkout. The launcher stages the working versions of tracked package files and the new family files in a fresh directory, runs clean, genpack and pack with the workflow exclusions, checks archive membership and hashes against source bytes, then runs the catalog and lifecycle fixtures from the unpacked package. The workflow's date version applies only in staging. No install or publication takes place. The staged build verified 358 archive files and passed 37 catalog and 64 lifecycle checks, including selecting a reviewed header module in a second wiki and revoking it before reading the plan.

### Resume here

| Phase | Implemented and checked | Remaining boundary |
|---|---|---|
| 0 | Baselines, code audit, frozen fixtures and MiniAEval smoke | Larger independently scored live corpora |
| 1 | Versioned pins, overlays, scoped capture, pages, sections, vectors, graph, advisor and Discovery replay | Host must track external processing dependencies through the contract |
| 2 | Typed schemas, candidate mappings, local review, new-work ordering, exact negative replay, normal queue checkpoints | No transfer of adaptive explorer actions or cross-wiki negative claims |
| 3 | Native retrieval and graph validation, scoped traversal, separate vocabulary, Dream advisor and unrestricted MCP | No automatic use of inherited assertions as local reasoning premises |
| 4 | Shared projections, diamond resolution, selective imports, conflicts, three-way rebase, impact, history and equivalence-checked overlay decomposition | Old evidence-bearing Markdown and ontology logs stay intact |
| 5 | Playbook ordering, witnessed promotion, federated vocabulary and scoped citation grouping, MinIO and explicit mirrors | No hosted cloud or disconnected revocation service was tested |
| 6 | Shared WikiOps, CLI and manager operations, Studio tree, version and review controls | Grants remain operator-controlled. Header-bound Discovery sessions stay isolated |
| 7 | Aggregate and focused suites, 12-pair scaling, pinned corpora, bounded live trials, four-JVM races and staged oPack validation | Ordering improves target latency and adds full-scan work. Live candidates require review |
