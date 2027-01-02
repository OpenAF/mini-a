# Wiki integration verification

The measurements below describe the initial implementation. The
[answer retrieval follow-up](WIKI-ANSWER-RETRIEVAL.md) tracks the later
ranking changes, fresh transfer set, latency and regression results.

## Phase 0 — frozen baseline

Reference ab299c3999ca32e86063536dc426fb84499e2b62 on wiki-discovery.
Use a git archive and the same installed OpenAF for both runs. Unset model
and Discovery credentials. Compare failing test names as well as totals.
Do not include local wiki data or .local in the test corpus.

Freeze v1 deterministic cases before implementation. Use the same Markdown
for lexical, graph-assisted and unified reads. Require exact cited chains for
type inheritance, aliases, directed paths and mapping, an explicit unknown
for unsupported or ambiguous relations, and dispute detection for denial.
Use billing for development, inventory and support for transfer. Separate
fresh acquisition, no-op, single edit and full rebuild. Compare paired outcomes
by question, report small samples as descriptive. Existing retrieval gates
in WIKI-RETRIEVAL-CANDIDATES.md apply, including five percentage points
grounded improvement or 20% lower amortized cost, paired 95% support,
warm p95 within 20%, no evidence, access or compatibility regressions.
Keep the Discovery acquisition gates in WIKI-DISCOVERY-PROGRESS.md.
Use no live models, zero spend. Optional providers without evidence of benefit
stay out of runtime. Preserve negative results and repeat after simplification.

Commands for the baseline are ojob tests/wiki.yaml, ojob tests/wikiStudio.yaml,
ojob tests/wikiRetrievalV2.yaml and ojob tests/dreams.yaml.

## Findings on 19 December 2026

Darwin arm64, OpenAF 20261214, Java 27.0.1.0.3. All inputs were local,
with synthetic billing, inventory and support pages and frozen repository
documentation. There is no random sampling or live inference. Charges, model
tokens and application calls for the paired reader benchmark were zero.
Browser and database integration tests ran separately. The baseline above is
the checkout before the working-tree changes.

### Paired reader benchmark

Run `python3 -B tests/wikiIntegratedBenchmark.py --docs` from the checkout.
The script uses MiniAEval to rotate the three readers against the same primary
manager. Python keeps the scoring keys outside the generated Wiki and executor
input. The controls select V2 passages with expansion off or with the structural
graph available. Each route allows five citations, 32 candidates, 16 queries,
12,000 bytes of evidence, 3,000 estimated context tokens and a two-second
target. The answer envelope has a separate 16,000-byte cap. Scores below
measure supporting ranges, not the quality of generated prose.

| Corpus | Warm samples per reader | Lexical p50/p95 ms | Graph p50/p95 ms | Integrated p50/p95 ms | Mean bytes, lexical / graph / integrated |
| --- | ---: | ---: | ---: | ---: | ---: |
| Billing, development | 21 | 4.68 / 6.73 | 4.46 / 6.25 | 5.35 / 11.37 | 374 / 374 / 1,888 |
| Inventory, transfer | 21 | 4.43 / 6.36 | 4.24 / 5.66 | 4.78 / 12.64 | 362 / 362 / 1,885 |
| Support, transfer | 21 | 4.30 / 5.65 | 4.59 / 6.19 | 4.66 / 10.59 | 358 / 358 / 1,883 |
| Documentation, both splits | 42 | 59.40 / 94.91 | 60.32 / 87.98 | 60.24 / 91.51 | 4,514 / 4,505 / 7,115 |

First query times in the shared process for lexical / graph / integrated
were 52.01 / 13.67 / 15.15 ms for billing, 48.41 / 11.30 / 15.01 for
inventory, 49.41 / 10.64 / 15.47 for support and 219.20 / 139.31 / 134.45
for docs. Order and JVM warmup confound these initial observations.
Control byte totals use normalized passage records. The answer packet also
carries typed identities, provenance and uncertainty.

* All readers returned complete support on 5/5 applicable tasks in each
  synthetic domain. A single short page gives the passage controls an easy
  coverage ceiling. The new reader additionally returned the expected statuses
  on 7/7 in each domain, with exact cited lines for the two type chains,
  prerequisite, mapping and contradiction. It withheld the reverse mapping
  and a fenced example. The controls return passages and do not classify claims.
* Documentation used 31 Markdown files at
  `169b952be9e7969238a9f789fff7eb457c386b46` and the existing V2 question set.
  The conservative grammar yielded **zero** declarations. Each route covered
  every required anchor on 2/6 tuning and 4/12 held-out questions, with identical
  held-out outcomes `100000000111`. Three unanswerable prompts returned
  excerpts and no asserted fact. This is weaker than a correct natural-language
  refusal. No model was asked to judge these excerpts.
* Paired held-out difference against either control was 0 points, zero wins
  and zero losses. With 0/12 discordant pairs the two-sided exact 95% upper
  bound on the discordance probability is about 26.5% under independent
  sampling. These fixed cases cannot establish equivalence. Repeated timing
  samples do not increase the question count.
* The documentation p95 was 4% above graph. Small synthetic p95 exceeded
  the 20% margin in all three domains. The general retrieval benefit and
  cost gates **failed**. No observed break-even. Keep the requested explicit
  cited interface and typed semantics experimental and off by default.
  Do not replace search, turn on automatic agent context by default, or
  infer production savings. Peak RSS and live downstream quality remain unverified.

### Maintenance and simplification

| Corpus | Initial / unchanged ms | One edit / rebuild ms | Changed / total pages | Bytes after edit |
| --- | ---: | ---: | ---: | ---: |
| Billing | 105 / 2 | 6 / 5 | 1 / 1 | 3,989 |
| Inventory | 103 / 2 | 8 / 5 | 1 / 1 | 3,987 |
| Support | 103 / 2 | 8 / 6 | 1 / 1 | 3,985 |
| Documentation and a new test page | 487 / 5 | 10 / 259 | 1 / 32 | 4,951 |

Times exclude common reindexing. All unchanged passes wrote zero files.
The edit and full rebuild yielded identical typed edge arrays. A previous
comparison included the observation timestamp, which correctly changes on a
new acquisition. Timings are single observations. On 32 pages the incremental
pass avoided re-extracting 31 pages. Keep incremental maintenance. It still
scans membership, and reads revalidate evidence against the current page.

* **Remove** the first 512-character citation crop. It lost both previously
  covered development anchors (0/6 versus 2/6). Keeping the original bounded
  passages restored 2/6 before evaluating the held-out split.
* **Reuse** existing Graph V2 maintenance. The eight masks below exercise
  actual graph maintenance and its H2 cache with scripted vectors, structured
  relationships and Decision replies. All eight answered the explicit
  prerequisite and withheld a tentative one. Repeated maintenance and reads
  made zero additional calls. The optional model extraction produced one
  reviewable hypothesis and no new supported answer. Decision alone had
  no eligible extraction. Separate scripted Discovery prioritization also
  scored 1/2 versus deterministic 2/2 on its two cases (24 simulated tokens).
  **Omit** a second embedding index, Decision ranker and model answer path.
  No new provider flags or dependencies were introduced. These scripts test
  plumbing and rejection behavior, with no evidence of real provider quality.

| Mask | Embedding / extraction / Decision calls | Candidates | Initial / repeat ms |
| ---: | ---: | ---: | ---: |
| 0 | 0 / 0 / 0 | 0 | 191 / 16 |
| 1 | 2 / 0 / 0 | 0 | 78 / 13 |
| 2 | 0 / 2 / 0 | 1 | 32 / 13 |
| 3 | 2 / 2 / 0 | 1 | 30 / 12 |
| 4 | 0 / 0 / 0 | 0 | 20 / 10 |
| 5 | 2 / 0 / 0 | 0 | 26 / 10 |
| 6 | 0 / 2 / 2 | 1 | 24 / 10 |
| 7 | 2 / 2 / 2 | 1 | 25 / 12 |

Masks run in ascending order in one JVM. Do not rank providers by these times.

### Integration checks

Run in a disposable environment without live credentials. Browser tests require
local Playwright and Chrome. The database test uses an existing local Docker
image and driver, synthetic rows, a schema-only login and loopback HTTP.
Set `NODE_PATH` to the directory containing the local Playwright module if needed.

```sh
unset OAF_MODEL OAF_LC_MODEL OAF_DECIDE_MODEL OAF_EMBED_MODEL
unset MINIA_DISCOVERY_PROFILE MINIA_WIKI_INTEGRATION MINIA_DISCOVERY_CAPTURE
python3 -B tests/wikiIntegrated.py
INTEGRATION_ROOT="$(mktemp -d)" oaf -f tests/wikiIntegratedModels.js
python3 -B tests/wikiIntegratedBenchmark.py --docs
POSTGRES_JDBC_JAR="$HOME/.m2/repository/org/postgresql/postgresql/42.7.15/postgresql-42.7.15.jar" python3 -B tests/wikiIntegratedPostgres.py
mkdir -p /private/tmp/wiki-integration-shots
DISCOVERY_SHOTS=/private/tmp/wiki-integration-shots WIKI_INTEGRATED_TEST=1 python3 -B tests/wikiDiscoveryStudio.py
DISCOVERY_ONTOLOGY_TEST=1 python3 -B tests/wikiDiscoveryStudio.py
for suite in wikiDiscovery wikiDiscoveryOntology wikiDiscoveryMaintenance wikiDiscoveryRefresh wikiDiscoveryMatrix wikiDiscoveryDecision wikiDiscoveryTasks wikiDiscoveryActions wikiDiscoveryUpgrade mcpDbDiscovery
do
  python3 -B "tests/$suite.py"
done
```

| Check | Result |
| --- | --- |
| Real ingest, repeated ingest and preserve Dream | Passed. Eight rows on one page, no repeat write, stale proof withheld after an edit, fresh prerequisite after Dream and protected Markdown unchanged. |
| Identity and rollback | Passed. Forged row withheld, future version left intact, disabled refresh refused, original restored. Equal names were ambiguous, move and deletion retired the old sources. |
| Agent and trusted MCP | Passed the scripted transport with one guided executor call, 5,412 prompt bytes in the last replay and a four-step proof. Real STDIO verified trusted opt-in, disabled and restricted inventories. |
| Investigation control | Loopback fixture passed review, unattended, duplicate decision rejection, single dispatch per tick budget, unlinked-run exclusion, competing linked runs and revocation without copying the linked value. |
| PostgreSQL and mcps/mcp-db.yaml | Passed native HTTP metadata-only Discovery on postgres:16-alpine. After MCP shutdown the view had nine database claims plus one local claim. The foreign key had a run citation, reverse was unknown and row canary absent. |
| Studio and terminal | Passed light desktop, dark desktop and 390px Chrome. Ask → inspector, defer, source picker and navigation. Prior single-run browser replay covered 15,000 nodes, revocation, protected bytes and no MCP requests. Interactive console returned the alias, instance and two subclass lines and three filtered INV12 assertions. |
| Other Discovery suites above | All ten exited successfully. These include synthetic gateways and replays. |
| Permissions and availability | No unauthorized dispatch or protected page edit observed in these fixtures. No production service, live model, cloud billing or external application was exercised. |

### Regression comparison

Run the following on an archive of the reference SHA and the working tree with
the same installed OpenAF. Count individual PASS and FAIL records even when
oJob returns success.

```sh
ojob tests/wiki.yaml
ojob tests/wikiStudio.yaml
ojob tests/wikiRetrievalV2.yaml
ojob tests/dreams.yaml
ojob tests/miniAUtils.yaml
oaf -f tests/run.js -- modulePaths
python3 -B tests/modulePaths.py
```

| Suite | Clean pass / fail | Working pass / fail |
| --- | ---: | ---: |
| Wiki | 248 / 22 | 248 / 22 |
| Studio | 34 / 1 | 34 / 1 |
| Retrieval V2 | 53 / 17 | 53 / 17 |
| Dreams | 76 / 0 | 76 / 0 |
| Utilities | Unpaired | 58 / 0 |

Failing test name multisets matched for all paired suites. The broader
suites are still red, including V2 publication, lexical configuration,
archive hydration, graph hints and Studio lexical reindexing. Some tests
are shared across jobs. Both module-path checks passed on the working tree.
The live evaluation example was excluded because there was no unused model
grant. No deployment, release package regeneration or push was performed.
