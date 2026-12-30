# vskills measurements and verification

The [client guide](VSKILLS.md) covers installation and the architecture. These are local results from 2026-12-30 on macOS, using the working tree on `wiki-discovery` based on `c49b1d6e`. The baseline includes the changes already in the working tree before this feature. Raw data is available for [before](../tests/results/native-skills/vskills-before.jsonl) and [after](../tests/results/native-skills/vskills-after.jsonl).

## Selection and discovery

All 126 standard and native exact requests returned the requested identity and expected procedure. The 126 corresponding ranked baseline requests also succeeded on these distinctive names. **Zero incorrect substitutions were observed.** The updated servers additionally rejected typos, refused to resolve the duplicated name with limit one and selected the correct qualified mount in all six configurations. Only the new exact path offers this ambiguity check. Standard and native recommendation returned the intended first result in 60/60 trials on each build and abstained on all six unrelated probes per build. These tasks used distinctive equipment identifiers. They do not measure free-form language quality.

Restricted mode has no exact search or recommend. All 63 ordinary one-shot consultations per build returned the expected section. These are excluded from explicit accuracy. The client can expose one local gateway at every size. In native mode the single published guide was replaced with vskills. The measurements below count tools and native entries separately. Optional user pins and explicit operator publications add entries.

All paired columns read **before → after**. Discovery bytes cover compact JSON for capabilities, tools and native entries. Estimated tokens use four bytes per token, rounded up. This is a proxy for exposing all that metadata, excluding fetched instructions and host framing. Transfer bytes average compact JSON for method, parameters and result over 20 warm chains. They exclude transport headers, RPC envelopes and negotiation.

| Mode | Skills | Tools / entries | Discovery bytes | Est. tokens | Calls | Mean bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| standard | 100 | 7/0 | 6072 → 6445 | 1518 → 1612 | 3 | 2420 → 2613 |
| restricted | 100 | 4/0 | 3741 | 936 | 3 | 1389 |
| native | 100 | 7/1 | 6521 → 6837 | 1631 → 1710 | 4 | 3714 → 3853 |
| standard | 1,000 | 7/0 | 6072 → 6445 | 1518 → 1612 | 3 | 2420 → 2614 |
| restricted | 1,000 | 4/0 | 3741 | 936 | 3 | 1390 |
| native | 1,000 | 7/1 | 6521 → 6837 | 1631 → 1710 | 4 | 3714 → 3854 |
| standard | 10,000 | 7/0 | 6072 → 6445 | 1518 → 1612 | 3 | 2422 → 2615 |
| restricted | 10,000 | 4/0 | 3741 | 936 | 3 | 1391 |
| native | 10,000 | 7/1 | 6521 → 6837 | 1631 → 1710 | 4 | 3716 → 3855 |

## Startup and first use

Startup runs through server discovery, excluding fixture construction. RSS in MiB shows the sample after discovery and the largest of three samples including those after serial and parallel work. This can miss the actual peak. The cold column shows first lookup / first complete chain in milliseconds. Each new server process uses a prepared index. OS caches were left intact.

| Mode | Skills | Startup ms | RSS initial / largest MiB | Cold lookup / full ms |
| --- | ---: | ---: | ---: | ---: |
| standard | 100 | 4918 → 3650 | 558/1547 → 533/1574 | 344.3/489.3 → 320.3/466.4 |
| restricted | 100 | 3919 → 2401 | 515/1622 → 510/1572 | 317.6/519.0 → 208.3/306.1 |
| native | 100 | 4510 → 2688 | 538/934 → 542/750 | 298.7/679.7 → 294.8/677.8 |
| standard | 1,000 | 7914 → 3527 | 581/1255 → 594/1585 | 1058.8/1425.4 → 312.7/460.0 |
| restricted | 1,000 | 3738 → 2449 | 570/1519 → 568/1546 | 411.5/640.1 → 218.8/318.3 |
| native | 1,000 | 4723 → 2599 | 526/821 → 564/720 | 306.7/680.8 → 306.2/701.9 |
| standard | 10,000 | 8669 → 5246 | 744/1246 → 923/1279 | 636.6/970.3 → 547.4/826.0 |
| restricted | 10,000 | 5975 → 5188 | 921/1488 → 692/1250 | 275.3/410.6 → 256.6/399.5 |
| native | 10,000 | 7447 → 3752 | 556/728 → 560/785 | 534.5/950.9 → 354.6/741.6 |

## Warm latency in milliseconds

Each cell gives p50/p95. Lookup ends after search. The complete chain includes lookup, metadata open and section read. Native chains use open followed by skills/get and resources/read with manifest verification. Baseline lookup used ranked search with limit one. Updated standard and native lookup used exact search with revision checks on subsequent tool calls. Restricted calls use the same flow on both builds.

| Mode | Skills | Serial lookup | Serial full | Four workers lookup | Four workers full |
| --- | ---: | ---: | ---: | ---: | ---: |
| standard | 100 | 70.1/77.2 → 65.9/76.9 | 197.6/216.2 → 181.2/206.4 | 90.1/154.0 → 69.3/85.9 | 260.6/396.2 → 207.1/232.2 |
| restricted | 100 | 91.1/96.1 → 43.3/53.8 | 242.2/265.8 → 118.6/126.1 | 111.6/125.9 → 53.3/63.7 | 301.2/323.1 → 150.0/165.0 |
| native | 100 | 130.0/139.0 → 135.5/151.1 | 487.6/498.1 → 494.0/525.8 | 121.4/241.5 → 124.4/227.6 | 473.8/817.6 → 480.3/705.6 |
| standard | 1,000 | 147.4/264.6 → 63.0/79.5 | 479.0/618.5 → 178.7/195.0 | 131.2/171.6 → 82.2/101.1 | 324.6/367.7 → 223.8/283.9 |
| restricted | 1,000 | 99.2/118.1 → 43.6/53.4 | 270.5/292.4 → 114.0/128.2 | 113.6/159.7 → 52.0/72.9 | 303.6/352.8 → 141.0/170.0 |
| native | 1,000 | 131.6/139.4 → 134.6/150.3 | 492.7/501.3 → 505.6/528.3 | 131.9/362.1 → 23.9/348.4 | 483.3/831.1 → 476.4/714.2 |
| standard | 10,000 | 159.9/211.0 → 105.8/123.7 | 400.4/501.3 → 285.4/329.2 | 196.6/243.2 → 130.9/177.8 | 524.5/580.6 → 390.1/456.1 |
| restricted | 10,000 | 97.8/117.7 → 69.3/73.9 | 277.5/309.3 → 165.1/175.1 | 134.8/159.3 → 98.7/130.0 | 330.9/429.8 → 254.3/288.1 |
| native | 10,000 | 134.0/166.3 → 135.1/141.0 | 489.1/561.1 → 492.6/505.6 | 26.9/240.4 → 129.5/134.1 | 479.5/707.2 → 370.7/824.9 |

At 10,000 skills standard serial retrieval p95 dropped from 501.3 to 329.2 ms. Native four-worker retrieval p95 rose from 707.2 to 824.9 ms. Native serial p95 also rose by about 5% at 100 and 1,000. The largest sampled standard RSS at 1,000 rose from 1,255 to 1,585 MiB. The 10,000-page bulk index build took 2,793 → 3,357 ms. The optional schema and revisions increased standard and native message sizes. Restricted message sizes stayed constant.

These are single runs with ten distinct warm serial requests followed by ten distinct requests through four workers. Nearest-rank p95 is the slowest of ten. JVM warmup, garbage collection, filesystem caching and other concurrent tests can affect the results. Even unchanged restricted retrieval varied substantially. These measurements establish catalogue size and observed outcomes. More repetitions on an isolated host would be needed to rule out material latency or memory regressions.

## Reproduce

Use two source directories, a clean fixture directory per build, the same OpenAF, Lucene and oJob-common versions and a resolver-capable oJob launcher for both runs. The installed OpenAF t8 build 20261229 lacked the issuing tool context. The native measurements and authenticated tests used a separate local t8 build with both hooks from the [native test setup](NATIVE-SKILLS-BENCHMARK.md). No credentials or external inference are needed. The OAuth fixture runs locally.

From the updated tree, set BASE to a disposable pre-change source copy and RESOLVER_OJOB to the absolute launcher path. Copy only the matching bulk fixture harness into the baseline. It detects the available index writer in each tree.

```sh
work=$(mktemp -d)
cp tests/nativeSkillsIndex.js "$BASE/tests/nativeSkillsIndex.js"
export WIKI_MCP_OJOB="$RESOLVER_OJOB"
SKILLS_BASELINE="$BASE" python3 tests/vskillsBenchmark.py "$work/before" > "$work/before.jsonl"
unset SKILLS_BASELINE
python3 tests/vskillsBenchmark.py "$work/after" > "$work/after.jsonl"
```

[The benchmark](../tests/vskillsBenchmark.py) reuses the native fixture and loopback HTTP client. Each primary library has the stated number of pages, plus two one-page mounts named ops and dev sharing a duplicate name. Requests sample 21 distinct evenly distributed keys. All servers use modern MCP. Standard and restricted runs disable native publication. Restricted search returns at most one result with a 60-read budget and the normal cooldown. Native mode enables authenticated direct grants. For a quick standard run use `SIZES=100 python3 tests/vskillsBenchmark.py "$work/small" standard`.

## Regression runs

The original environment set OAF_EMBED_MODEL and OAF_MINI_A_WIKI_LEXICAL. Before implementation, skills passed 28/29 with SearchDefaultTypeFilterExcludesOrdinaryPages failing, and wiki passed 252/274. Phase 1 reproduced the same skills failure. With both overrides unset the baseline passed 29/29 and 274/274. Subsequent comparisons used those fixture defaults. No original assertion was relaxed. The ambient configuration failures remain unresolved.

The 22 pre-existing wiki failures grouped by suite were as follows.

- **MiniA Wiki Export**  `BundleMode`, `FolderMode`
- **MiniA Wiki V2**  `AutomaticPublicationMaintenance`, `ReadOnlyAnalysisAdoption`, `ReadOnlyAnalysisValidation`, `RetrievalV2DefaultCompatibility`, `AutomaticLegacyFallback`, `BoundedGraphExpansion`, `ExplicitSupersession`, `BoundedContextPostings`, `StructuralContext`, `ProcessCrashPublicationRecovery`, `TargetedTelemetryRetention`, `ServingBundlesAndRemoteEvidence`, `SharedBlockStore`, `PublicationScopedValidation`, `ImmutableIncrementalGenerations`, `RetrievalAndPublication`, `FederationAndBudgets`
- **MiniA Wiki Federation Parity**  `DerivedConnections`
- **MiniA Wiki Tests**  `McpWikiRestrictedV2GraphHints`, `LexicalConfigDefaultsAndValidation`

| Checkpoint | Checks run successfully unless noted |
| --- | --- |
| Baseline and gateway | Existing skill runtime 29/29, bundled skills package, legacy and modern nativeSkills.py on both transports. Ambient skills failure as above |
| Exact resolution | Skills 29/29, runtime 29/29, wiki 274/274, agent plugins 8/8, plugin targets, native MCP. Focused legacy and V2 checks disable ranked search and primary page listing |
| Clients | Skills, runtime, native MCP, agent plugins, plugin targets, vskills.js and deployment lifecycle for all three clients, including preservation of edits, unmanaged files and symlink targets |
| Favourites | Skills, runtime, native MCP, plugin targets, deployment, exact lookup, capability detection and unauthenticated fallback |
| Native and integrated | Skills, runtime, agent plugins, plugin targets, MiniAUtils 59/59, both module path checks, native MCP, grants, publication, domains, isolation, options and compatibility. vskillsMcp.py passed on STDIO and HTTP, including concurrent HTTP pin writes, sync refusal after removal, ambiguity, incompatibility and renames, body edits, stale revisions, safe cooldowns and replay rejection |

Additional direct tests passed with the resolver launcher for STDIO identity, mount separation, non-enumeration, grant expiry, authenticated HTTP sessions, tenants, filtered tools, revocation, package edits, symlinks and unpublished V2 drift. The installed runtime exercised fallback. Pre-Skills oJob-common compatibility passed on standard and safe servers over both transports, including a separate OpenAF 20261216 run. The selected suites varied by phase. Full CI, hosted endpoints and interactive menus were outside these runs.

```sh
unset OAF_EMBED_MODEL OAF_MINI_A_WIKI_LEXICAL
oaf -f tests/vskills.js
oaf -f tests/vskillsManager.js
python3 tests/vskillsMcp.py
python3 tests/bundledSkillsPackage.py
ojob tests/skills.yaml
ojob tests/skillRuntime.yaml
ojob tests/wiki.yaml
ojob tests/agentPlugins.yaml
ojob tests/miniAUtils.yaml
oaf -f tests/pluginTargets.js
oaf -f tests/run.js -- modulePaths
python3 tests/modulePaths.py
python3 tests/nativeSkills.py
python3 tests/nativeSkillsIsolation.py
WIKI_MCP_INCLUDES="$PRE_SKILLS_OJOB_COMMON" python3 tests/nativeSkillsCompatibility.py
WIKI_MCP_OJOB="$RESOLVER_OJOB" python3 tests/nativeSkillsDirect.py --require-direct
```

## Invocation transcripts

[The CLI test](../tests/vskillsClients.py) installed standalone files in disposable projects and used the actual client binaries. A local stub captured the outgoing prompt and deliberately rejected inference. The following abbreviated transcripts show the input and harness result. Each prompt included the configured gateway, selector, Unicode and literal shell expression. No sentinel file was created. These are prompt expansion checks. They do not establish how a live model will follow instructions or choose MCP calls.

```text
Codex 0.180.0
> $vskills use ops/review "São Paulo" --check !`printf literal > executed.txt`
PASS codex use ops/review "São Paulo" --check !`printf literal > executed.txt` expanded gateway and arguments

Claude Code 2.1.358
> /vskills use ops/review "São Paulo" --check !`printf literal > executed.txt`
PASS claude use ops/review "São Paulo" --check !`printf literal > executed.txt` expanded gateway and arguments

OpenCode 1.18.32
> opencode run --model fixture/local --command vskills -- use ops/review "São Paulo" --check '!`printf' literal '>' 'executed.txt`'
PASS opencode use ops/review "São Paulo" --check !`printf literal > executed.txt` expanded gateway and arguments
```

Codex also installed and removed the generated plugin via a disposable local marketplace. Claude Code validated the plugin and reported vskills:vskills, with a directory listing warning about the optional icon. No marketplace submission was made. Run `OPENCODE_TEST_MODULES=/path/to/cached/node_modules python3 tests/vskillsClients.py` with the matching OpenCode plugin cache and zstd available. Missing binaries or an absent OpenCode cache are reported as skips.

Separately, [the protocol test](../tests/vskillsMcp.py) drove actual servers with a Python client on both transports. This abbreviated sequence shows the verified outcomes with identifiers shortened.

```text
kb-search(query="inspect", match="exact")     → inspect-device, ref R, revision V
kb-open(ref=R, revision=V)                   → inspect-device
kb-read(ref=R, revision=V, section=Procedure) → expected fixture content
kb-search(query="inspect-devic", match="exact") → []
[rename source]
kb-open(ref=R, revision=V)                   → error
kb-read(ref=R, revision=V)                   → error
[safe server]
kb-search(query="inspect", match="exact")    → denied
kb-search(query="quartz")                    → one-shot A
kb-open(ref=A)                               → fresh B
kb-read(ref=A)                               → invalid-or-expired-reference
kb-read(ref=B, section=Procedure)             → expected bounded content
```
