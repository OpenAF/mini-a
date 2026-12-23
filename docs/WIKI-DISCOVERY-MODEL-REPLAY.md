# Discovery with the configured models

23 December 2026, branch `wiki-discovery`. This follows the [local discovery trials](WIKI-DISCOVERY-LIVE.md). Their unsuccessful local extraction was specific to those trials. The configured models produced useful candidates on the same saved evidence.

## What changed

- The main model returned the five expected Wikidata hierarchy relations, but the original validator rejected “instance of” and “subclass of” as invalid identifiers. Map common ontology spellings to the graph's `type` and `subClassOf` predicates. Convert simple lowercase predicate phrases to camelCase.
- The low-cost model sometimes quoted the second excerpt index. Accept only canonical decimal strings in addition to integer indices. Both must still identify excerpts visible in that call. Preserve whole-label checks, including when a serialized newline immediately precedes a record ID. A literal backslash followed by n is different.
- Consolidation now asks for six named fields. Retain the six-element array protocol. Validate both identically, reject extra fields, and keep model output at candidate status. No unreviewed relationship is promoted.
- The two-source example had the relevant software record in excerpt 0 and its repository URL in excerpt 12, just outside the original first window. A later change lets the next batch revisit one earlier source when a goal term overlaps. The comparison counts against context limits and does not skip new excerpts. This is a retrieval heuristic, not evidence of identity.

## Matched saved-evidence comparison

Both configured models ran through the native OpenAF client, using separate recipient descriptors and the same public checkpoint excerpts. For each of ten cases, a temporary harness called the checkout's consolidation and validation functions with an empty observation set. No source was queried, no model replies were scripted and no existing profile was modified. These are **live model extractions from saved data**. They measure validated rows before graph persistence. The end-to-end trials below separately measure what a fresh ontology query returned.

The ten checkpoints in order are e0-0, c0-1, e1-0, e1-1, r2-0, e2-1, e4-0, e4-1, f02-0 and f02-1 from the local report. c0-1 includes the successful hierarchy. f02-0 contains only Wikidata because the original blank federation never sampled GitHub. Each role reviewed 18 batches per pass, up to 12 excerpts, 16,384 input and 2,048 output tokens per call. The comparison starts with the previous local fixes already applied. The named-field pass precedes the cross-batch comparison change.

| Pass | Role | Input | Output | Model seconds | Est. USD | Retained / proposed | Turns at output cap |
|---|---|---:|---:|---:|---:|---:|---:|
| Original | main | 44,037 | 28,977 | 100.915 | 0.144074 | 21/31 | 10 |
| Original | LC | 44,554 | 1,840 | 13.127 | 0.006986 | 39/66 | 0 |
| Named fields and validation fixes | main | 45,009 | 30,512 | 104.861 | 0.150206 | 34/34 | 10 |
| Named fields and validation fixes | LC | 45,544 | 3,301 | 14.245 | 0.007704 | 71/80 | 0 |

Counts of accepted proposals measure structural validity. They do not measure semantic precision. The main model frequently returned an empty parsed object at the output ceiling. Those turns contributed no proposals. A separate intermediate array-prompt experiment was stopped on a malformed LC response and is excluded from the paired comparison but charged to the ledger.

### Reference facts recovered

The original report lists the audit facts. Count each of the three NASA instruments, three GitHub owner links and three Europe PMC parameter memberships once per goal. Count five Wikidata edges in the directed hierarchy. Allow equivalent names and inverse ownership predicates. Exclude generic containment, mere URL fields, unrelated valid facts and the federation from this score. Parameter membership here does not require also identifying optionality.

| Reference subset | Main before | Main named | LC before | LC named |
|---|---:|---:|---:|---:|
| Hierarchy (5) | 0 | 5 | 0 | 1 |
| Collection instruments (6) | 0 | 2 | 1 | 4 |
| Repository owners (6) | 5 | 1 | 0 | 1 |
| Endpoint parameters (6) | 3 | 2 | 0 | 0 |
| Total (23) | 8 | 10 | 1 | 6 |

The main model's directed Wikidata extraction had 5/5 supported edges and 5/5 recall. The LC directed NASA extraction recovered all three audited instrument edges. More attributes displaced ownership and parameter relationships in some batches. The reference set is small and reused for development, so this is not a held-out benchmark.

## Autonomous runs

Each role received separate fresh public-only wiki roots and a newly approved recipient, with no taxonomy. In order, the runs used Wikidata (0), NASA Earthdata (1), GitHub (2), Europe PMC (4) and Wikidata plus GitHub (02). OpenAlex still required a token unavailable in this environment, so no OpenAlex inventory or three-source run was possible. The suffix -0 means a blank goal and -1 the corresponding directed goal from the local log. The 02 goal asks for Astropy and its repository.

The loopback relay checked live inventories against the reviewed schemas before each source group. It served previously saved responses for exact tool and argument matches after applying public-only and page limits, including a depth cap of two on hierarchy calls. Other reads went to the listed public MCPs. GitHub used the authorized login only with the repos toolset, read-only header and mandatory public filter. No remote writes, executable tools or automatic publication. Both roles used the original environment variables with the native model client and ceilings of seven combined steps, four model turns, 73,728 reserved tokens and 180 seconds per start. Data calls exclude MCP handshakes, inventory and ontology queries. Run time covers discovery.start. Counts are candidates, including duplicates. The stop column shows the incomplete reason when present.

| Run | Live / cached reads | Model turns | Input / output | Seconds | Est. USD | Retained / proposed | Stop |
|---|---:|---:|---:|---:|---:|---:|---|
| h0main-0 | 3 / 0 | 4 | 8007 / 3618 | 18.954 | 0.020748 | 5/5 | exhausted |
| h0main-1 | 2 / 0 | 4 | 7805 / 5962 | 24.003 | 0.028261 | 0/0 | invalid_decision |
| h0lc-0 | 3 / 0 | 4 | 8777 / 383 | 10.945 | 0.001384 | 6/6 | exhausted |
| h0lc-1 | 0 / 2 | 4 | 8029 / 380 | 3.908 | 0.001278 | 3/6 | exhausted |
| h1main-0 | 2 / 0 | 4 | 13527 / 5720 | 25.043 | 0.033757 | 0/0 | budget |
| h1main-1 | 2 / 1 | 4 | 12615 / 4634 | 22.812 | 0.029171 | 6/6 | budget |
| h1lc-0 | 1 / 1 | 4 | 13656 / 640 | 5.2 | 0.00217 | 5/6 | budget |
| h1lc-1 | 0 / 0 | 3 | 6197 / 138 | 1.889 | 0.000924 | 0/0 | invalid_arguments |
| h2main-0 | 1 / 0 | 4 | 12277 / 5237 | 22.121 | 0.030789 | 6/6 | budget |
| h2main-1 | 2 / 0 | 4 | 12071 / 5807 | 24.539 | 0.032443 | 0/0 | budget |
| h2lc-0 | 1 / 0 | 4 | 11591 / 516 | 4.707 | 0.00183 | 11/13 | exhausted |
| h2lc-1 | 0 / 0 | 3 | 2342 / 111 | 1.854 | 0.000374 | 0/0 | invalid_arguments |
| h4main-0 | 1 / 0 | 4 | 4849 / 4201 | 16.012 | 0.019199 | 2/6 | exhausted |
| h4main-1 | 1 / 1 | 4 | 6890 / 4263 | 18.757 | 0.021648 | 0/0 | missing_explanation |
| h4lc-0 | 2 / 0 | 4 | 6824 / 334 | 4.232 | 0.001092 | 4/4 | exhausted |
| h4lc-1 | 1 / 1 | 4 | 7521 / 339 | 4.508 | 0.00119 | 4/4 | exhausted |
| h02main-0 | 1 / 2 | 4 | 11524 / 4228 | 22.108 | 0.026631 | 0/0 | budget |
| h02main-1 | 2 / 0 | 4 | 12106 / 3655 | 19.638 | 0.025379 | 6/6 | budget |
| h02lc-0 | 1 / 2 | 4 | 10406 / 397 | 6.311 | 0.001617 | 2/6 | budget |
| h02lc-1 | 2 / 0 | 4 | 12209 / 442 | 6.707 | 0.001889 | 7/9 | budget |

The 20 starts used 28 live reads, 10 cache hits and 78 model turns. Main produced candidates in 5/10 runs (25 rows, 148,996 tokens, $0.268026). LC produced candidates in 8/10 (42 rows, 91,232 tokens, $0.013748). Different autonomous queries mean these are workflow outcomes, not a paired precision comparison. The ontology still answered unknown for unverified candidates.

### Manual checks and limitations

- Wikidata main blank. All five distinct hierarchy edges were supported, covering both returned trees (5/5 precision and 5/5 distinct-edge recall). The two taxa were bobcat and Felis. The shared taxon node still has separate request-scoped identities. LC blank recovered four direct hierarchy links for quantum computing and quantum computer. LC directed treated a satellite series as an individual satellite. The search description does not support that inference.
- NASA main directed. All six links matched the returned records. The first collection lists ABI, SLSTR and GOES-16. The second lists SLSTR, Sentinel-3 and 1km at nadir. Instrument recall was 2/3 on the reference set. The third record fell outside the first consolidation window. Main blank ran out of model turns without a usable result.
- GitHub main blank. All six owner, language and license claims for NVIDIA/auto-ontology and ontio/ontology were correct (6/6 precision, 2/3 owner recall). Main directed repeated the topic with a different sort and produced no final claims. An initial LC search for Python projects used a disallowed qualifier.
- Europe PMC. LC directed identified the annotation and search categories, but none of the three reference parameters. Repeated service metadata is not additional coverage. No article execution tools were used.
- Federation. Both roles read both sources in both goals. Main directed found Wikidata Q16971196 and the public astropy/astropy repository separately. These six claims did not include a cross-source edge. LC proposed two same-source matches, including astropy to public. Neither established identity. No credit for the expected cross-source software-to-repository link. Retain the distinct per-source evidence and do not merge on a name alone.

### Targeted repairs

Two diagnostic LC reruns reproduced the directed failures with no tool dispatch. One used embedded quotation marks around search text. The other added a colon qualifier. The retry now presents only the granted text fields when they cover every required argument. Original schema pins and dispatch checks still apply. The model also cannot use possibleMatch for two MCP references from the same source.

| Directed LC retry | Live / cached reads | Model turns | Tokens | Seconds | Est. USD | Candidates |
|---|---:|---:|---:|---:|---:|---:|
| NASA | 0 / 1 | 4 | 9936 | 3.519 | 0.001497 | 6 |
| GitHub | 0 / 1 | 4 | 9361 | 3.440 | 0.001440 | 6 |
| Federation | 0 / 2 | 4 | 12587 | 3.474 | 0.001864 | 5 |

All six NASA instrument and six GitHub metadata edges in the targeted retries were supported. The two-source retry produced no false match and no cross-source edge. The live retry did not resubmit the exact same malformed matches. The explicit same-source denial is covered by a fixture.

## Recovery from saved excerpts

I tested LC consolidation separately on six public checkpoints with an empty observation set and its own authorized recipient. This used 14 live model calls, 41,410 input and 2,873 output tokens, 11.656 model seconds and an estimated $0.006952. No new MCP calls or graph writes were needed. The replay retained 57/69 proposals, including the following counts.

| Checkpoint | Retained | Evidence |
|---|---:|---|
| h0main-1 | 6 | Satellite descriptions and hierarchy |
| h1main-0 | 11 | Collection metadata |
| h2main-1 | 19 | Public repositories |
| h4main-1 | 5 | Service catalog |
| h02main-1 | 10 | Separate software and repository results |
| f02-1 | 6 | Older two-source search |

For h0main-1 the main run returned no rows. LC recovered all three explicit edges. Soil Moisture Active Passive is an instance of Earth observation satellite. Earth observation satellite is an instance of spacecraft type and a subclass of artificial satellite of Earth. Two more instance claims were supported. The sixth incorrectly treated the SPOT series (Q750900) as an individual satellite, giving 5/6 precision on this sample.

For f02-1 the comparison brought excerpts 0 and 12 together, but LC cited GitHub for both endpoints. A mention in the PyFITS description remains a lead. Require separate provenance for the software and the canonical repository before counting a cross-source relationship.

## Decisions and accounting

Keep the named fields and validation changes. A further prompt emphasizing ownership and constraints pushed 15/18 main turns to the output ceiling, up from 10/18. Main retained only three proposals and lost five reference hits. LC retained 62 proposals instead of 71. I removed that variant. For these short budgets, try LC first and reserve main for focused hierarchy questions. There is no automatic switch of model or transfer of consent. Review entity granularity and direction before promotion.

The combined $1 limit covered both roles. The serial harness reserved the worst case before each call and rounded estimates up to microdollars per call. [Ollama pricing](https://ollama.com/pricing) in USD per million input/output tokens was 1.10/3.30 for OAF_MODEL (ergo:cloud) and 0.14/0.40 for OAF_LC_MODEL (gemma4:31b-cloud). Estimates ignore cache discounts and do not establish the billed amount.

| Phase | Turns | Estimated USD |
|---|---:|---:|
| Cloud probes | 2 | 0.006710 |
| Original paired replay | 36 | 0.151060 |
| Intermediate array trial | 10 | 0.038552 |
| Named paired replay | 36 | 0.157910 |
| Autonomous starts h | 78 | 0.281774 |
| Invalid argument diagnostics i | 6 | 0.001301 |
| Targeted retries j | 12 | 0.004801 |
| Discarded emphasis experiment | 36 | 0.166509 |
| Recovery replay | 14 | 0.006952 |
| Total | 230 | 0.815569 |

Total reported usage was 571,028 input and 166,478 output tokens over 615.176 model seconds. Across h, i and j there were 28 upstream tool reads and 14 cached reads, excluding 12 inventory calls and protocol traffic. These totals exclude the earlier local-model study.

## Validation and resume point

- The six focused checks in `oaf -f tests/wikiDiscoverySearch.js` passed on the restored version. The autonomous Python fixtures (including --native), discovery models, policy and limits tests also passed. These use controlled inputs.
- `ojob tests/wiki.yaml` with model variables unset produced 248 passes and the same 22 failing test names as the clean b3f9f51 baseline. This broader run preceded the final argument retry and same-source refinements. The 20 starts also preceded those refinements. Only the targeted retries exercised them live.
- Temporary checkpoints and harness files are under `/private/tmp/mini-live.Azvw23` on the test machine and can expire. Preserve the public evidence and ledger before cleanup. Use the checkpoint order above for paired consolidation, preserving the original per-recipient restrictions. Collect a new held-out sample before changing defaults.
- Resume with OpenAlex only when OPENALEX_MCP_TOKEN and free quota are available. Recheck inventory and read-only grants, run blank then directed, and repeat the three-source comparison with direct repository evidence and publication identifiers. Keep name collisions and related repositories as negative controls. Cross-source precision remains undefined with zero accepted matches.

## Follow-up on ownership, parameters and federation

This section supersedes the earlier candidate counts for the selected checkpoints. The follow-up made **zero MCP calls**. It used the same live cloud models and public excerpts, the same $1 ledger and empty observation sets. These are consolidation and validation results before persistence. No graph changes, automatic merges or fresh authorization of sources occurred.

### Paired results

The baseline is the named-field pass above. Both roles reran r2-0, e2-1, e4-0, e4-1, f02-1 and h02main-1 in that order. The first four cases cover six distinct repository owners and the same three parameters under two goals. The qualified name or an unambiguous exact short name counts. Flags were reviewed separately.

| Audit | Main prior | Main now | LC prior | LC now |
|---|---:|---:|---:|---:|
| Owner links | 1/6 | 6/6 | 1/6 | 5/6 |
| Parameter membership | 2/6 | 6/6 | 0/6 | 6/6 |
| Combined | 3/12 | 12/12 | 1/12 | 11/12 |

All returned ownership and parameter claims in this comparison were supported, giving sample precision of 12/12 main and 11/11 LC. Each role distinguished required articleIds from optional type and section twice. The narrow prompts displaced other metadata, including languages and licenses. These six cases produced only 14 main and 13 LC candidates including federation. These results measure targeted recovery on development data, not general ontology precision.

### Diagnosis and implementation

- Long nested accounts put login before the parent name, sometimes in another slice. Models used the account ID as a citation, reversed direction or cited both labels from one slice. The new prompt shows the relationship direction and supplies an optional index of literal names with excerpt numbers in the untrusted user message. The index is dropped if it would exceed the original input limit.
- An intermediate run accepted lowercase `case` at the end of excerpt 7. The next excerpt began with `work/CASE`. Validation now checks the surrounding character across contiguous slices of the same request, revision and block. Main used the complete short name CASE. LC missed that link. The validator still requires each entire endpoint in one cited excerpt.
- Method, category and service metadata crowded out child records. When lists of inputs and boolean required flags are visible, the example asks for parent-to-child edges with explicit optionality. No endpoint names or source IDs enter the rules.
- Earlier models cited GitHub for both sides, confused an account URL with a project or returned separate facts. Mixed MCP batches with URLs now demonstrate an entity-to-resource association with distinct citations. Identity and resource association remain separate. The host still checks literal labels and visibility. Semantic corroboration requires review.

### Cross-source evidence

Both roles proposed the same single distinct candidate in both saved searches, from Wikidata Q16971196 via `hasResource` to [the Astropy repository](https://github.com/astropy/astropy). The direct record describes the astronomy and astrophysics core library, lists Python and links the project homepage. The other checkpoint contains an explicit name and URL in a deprecation notice. They support a review candidate. The Wikidata excerpt alone lacks an authoritative repository identifier.

| Checkpoint | Wikidata excerpt, revision prefix, label offset | GitHub excerpt, revision prefix, URL offset | Evidence |
|---|---|---|---|
| f02-1 | 0, 899acfe632de, 11 | 12, 19040df4bf50, 6456 | Indirect PyFITS mention |
| h02main-1 | 0, cd277e87cd44, 11 | 5, c60bca9bad63, 1340 | Direct repository record |

Offsets are zero-based in block 0. Both models cited the indicated excerpts. There were no false links in six live model controls constructed from saved subsets. Each role saw the four Wikidata excerpts with only the data repository (f02-1 indices 4–9), tutorials (h02main-1 indices 11–17) or related package (18–24). These are selected negative controls. They cannot establish a population false-match rate. No three-source test or identity verification was possible.

### Regression checks and remaining cost

Rerunning c0-1 and both NASA goals preserved the main hierarchy and instrument scores of 5/5 and 2/6 and LC scores of 1/5 and 4/6. Main hit the output limit three times. On the original 23 reference facts the combined scores are now 19/23 main and 16/23 LC. LC also repeated the blank Wikidata and blank federation cases. The latter still contained only one source. On h2main-1 LC recovered 6/6 owner occurrences across two searches, five distinct links. On h4main-1 all six parameter claims were correct but only 6/11 were recovered. The six-claim ceiling left one parameter and an entire third endpoint out.

| Phase | Model turns | Input / output | Model seconds | Est. USD |
|---|---:|---:|---:|---:|
| Five development variants | 52 | 147509 / 5737 | 36.053 | 0.022969 |
| Paired main | 12 | 32793 / 7243 | 41.473 | 0.059978 |
| Paired LC | 12 | 33280 / 686 | 7.215 | 0.004939 |
| Negative controls | 6 | 19731 / 2684 | 14.278 | 0.020694 |
| LC regression and additional searches | 14 | 38812 / 2325 | 10.558 | 0.006369 |
| Main regression | 5 | 14260 / 8749 | 32.149 | 0.044560 |
| Follow-up | 101 | 286385 / 27424 | 141.726 | 0.159509 |

Cumulative estimated usage is $0.975078 across 331 calls, leaving $0.024922. No additional runs are scheduled. This is the same conservative estimate as above. The temporary directory contains paired.json, negative.json, controls.json, checklc.json, checkmain.json and usage.json. Next assess broader coverage with fresh examples, distinguish account roles other than ownership and test persisted two-source citations before promotion. OpenAlex remains pending.

The nine focused checks in `oaf -f tests/wikiDiscoverySearch.js` passed, including split identifiers, witness provenance, parameter flags and prompt fallback under a tight input limit. Both autonomous fixture modes and the models, policy and limits Python suites passed. The final `ojob tests/wiki.yaml` run with cloud models unset had 248 passes and the same 22 failing test names as the clean baseline. The fixtures are separate from the live model measurements.

## Adaptive claim budget and persistence follow-up

### Live model replay

There was a mismatch between the prompt's six facts and the existing validator ceiling of 16. The prompt now budgets about 128 output tokens per proposal, with a minimum of one and maximum of 16. This preserves the configured transport and screening limits. A sparse account batch asks for at most six unless more account fields are visible. This targets coverage without asking for extra calls.

The configured LC model processed saved public evidence. There were no upstream MCP reads. The main model was left out to preserve the remaining budget for paired cases and negative controls. The following comparison uses the same nine excerpts for h4main-1.

| Catalog measurement | Previous LC | Adaptive LC |
|---|---:|---:|
| Supported parameter memberships | 6/11 | 11/11 |
| Correct required or optional flags among returned claims | 6/6 | 11/11 |
| Endpoints represented | 2/3 | 3/3 |
| Model calls | 1 | 1 |
| Input / output tokens | 2494 / 192 | 2496 / 346 |
| Model seconds | 0.737 | 1.026 |
| Estimated USD | 0.000426 | 0.000488 |

The extra claims covered format on /grants/search and all four parameters on /grants/publications. Both three-parameter annotation cases still scored 3/3. On r2-0 and e2-1, a blanket increase to 16 replaced one owner predicate with full_name. A discarded wording trial produced account types as predicates. Sizing the account example to the visible records restored 5/6 audited owners, with the same split-name miss. LC recovered all six owner occurrences on h2main-1 plus one short-name attribute. Both Astropy cases again produced the same hasResource candidate, and the three LC negative subsets returned no links.

### Persisted graph verification

The storage checks ran offline in disposable wikis with no selected live runs. The new synthetic test is `python3 -B tests/wikiDiscoveryPersistence.py`. The two additional local replays used the actual h02main-1 and f02-1 MCP results, their saved checkpoint samples and the exact six-field proposals from adaptive.log, identical to the ones in wider.log. Model decisions and transport were replayed. The Discovery validator, checkpoint writes, ontology merge, reconciliation and reads were real.

The relay had normalized search arguments. Reconstructing the direct GitHub request from the relay log produced a different request signature even though the response revision matched. For both replays the harness checked source, tool, block, offset, text and revision of every re-extracted sample against the saved checkpoint before loading the original samples in full. This tests preservation of the original request signatures from consolidation onward. It does not establish that the normalized relay log reproduces the original request.

Each case passed the following checks.

1. Discovery returned one cross-source candidate and an unknown factual answer. The documented graph export contained zero edges and zero observations.
2. Default merge preview excluded the claim. Explicit tentative preview and apply added exactly one candidate to the wiki ontology.
3. A separate OpenAF process reopened the same wiki and reconciled its ontology. Claim ID, direction, typed endpoints, labels, predicate, state, merge ID and detail matched the first process.
4. The merged detail resolved the Discovery observation and its nested witness. Both source IDs, tool names, request signatures, revisions, block numbers, character offsets and literal excerpts matched the saved records. This is a run-backed citation. The merge does not create an independent archive of the original evidence.

Both checkpoints support the same association. Only h02main-1 contains the direct repository record. The indirect mention remains weaker and neither result establishes identity. No production wiki was edited.

### Ledger and resume point

| Phase | LC calls | Input / output | Model seconds | Est. USD |
|---|---:|---:|---:|---:|
| wider | 12 | 34753 / 964 | 7.715 | 0.005255 |
| roleswide, discarded | 8 | 28218 / 446 | 6.444 | 0.004133 |
| adaptive | 17 | 50342 / 1311 | 10.239 | 0.007581 |
| capneg | 3 | 9922 / 122 | 2.032 | 0.001439 |
| Follow-up | 40 | 123235 / 2843 | 26.430 | 0.018408 |

Cumulative estimated spend is $0.993486 for 371 model turns, leaving $0.006514 of the original $1. No more cloud calls are scheduled. The temporary directory above holds the phase logs, usage.json, persist.py and persist-final.log. The synthetic regression is independent of those files. Batches with more than 16 relationships still need a separate coverage strategy. OpenAlex, federation with three sources, and the main model on the adaptive prompt remain untested.

All ten checks in `oaf -f tests/wikiDiscoverySearch.js` passed, including dense and sparse batches, small output budgets and rejection of the seventeenth proposal. Both modes of wikiDiscoveryAutonomous.py, wikiDiscoveryPersistence.py and wikiOntologyMerge.py passed. The full `ojob tests/wiki.yaml` run had 248 passes and the same 22 failing test names as the clean baseline.

## Bounded continuation beyond 16 proposals

The validator still examines at most 16 proposals in any one reply. A full window with new accepted claims can now use another normally metered turn, up to four pages per window. The host retains the excerpt numbers and accepted observation IDs, reconstructs the recent triples from the checkpoint and advances the cursor only when that window closes. A continuation has no tools. The public consolidation status reports the pending page number and any partial windows. See [the operating guide](WIKI-DISCOVERY.md) for the stop and resume rules.

### Live low-cost model on saved evidence

I assembled one eight-excerpt window from the saved Europe PMC responses. It contains h4main-1 excerpts 0–1 and 3–6 plus h4lc-1 excerpts 3–4. These include the parameter definitions for the annotation endpoint, two grants endpoints and search. I compared the results with all 17 distinct path, required/optional predicate and parameter-name triples parsed independently from the complete saved definitions. The goal asked for search capabilities and all required and optional parameters. This is a constructed replay of genuine public data, with live LC completions and zero MCP calls.

| Stage | Proposals | Newly retained | Cumulative recovery | Input / output | Model seconds | Est. USD |
|---|---:|---:|---:|---:|---:|---:|
| First reply | 17 | 16 | 16/17 | 2100 / 511 | 2.868 | 0.000499 |
| After checkpoint reload | 1 | 1 | 17/17 | 2336 / 32 | 0.482 | 0.000340 |

The first response exceeded the screening limit by one. The second call recovered the omitted triple from the same excerpts after a JSON file round trip. All 17 retained triples matched, with no extras. The first row shows the single-page cutoff on this reply, not an independent old-version model run. This small result does not establish accuracy on unseen sources.

### Regression coverage and limits

- All 14 focused checks in `oaf -f tests/wikiDiscoverySearch.js` passed. Cases cover a 17th proposal, duplicate-only and empty follow-ups, explicit completion, insufficient context, a four-page stop that still reaches the next window, older saturated checkpoints and cross-source witnesses.
- `python3 -B tests/wikiDiscoveryPersistence.py` exercised a separate scripted 33-claim case in a disposable wiki. A reduced call limit stopped at 16. A fresh JVM resumed to 32. One authorized reprocess turn reached 33. The test blocked all source calls after the first process. Both recorded Astropy persistence cases also passed again.
- Both autonomous fixture modes, the limits tests, and standard and managed Studio checks passed. The full wiki suite again had 248 passes and the same 22 failing test names as the starting baseline. The optional DB write scenario was not run.
- A window can yield at most 64 newly screened proposals over four pages. Tight context can limit the repeat-avoidance list. Repeated, invalid or saturated pages can leave partial coverage. A model can also stop short without signaling more. Neither continuation nor reprocessing guarantees exhaustive discovery.

The two calls used 4,436 input and 543 output tokens over 3.350 model seconds. Added estimated cost was $0.000839. Cumulative estimated cost is $0.994325 over 373 calls, leaving $0.005675. The main model was not called. The temporary directory contains dense17.js, dense17.json, gold17.json, dense17-state.json, dense17.log, page-final.log and usage.json. No cloud calls are pending.

## Beyond 64 claims and early completion

The earlier four-page stop now yields to other evidence. Each window can receive up to four rounds of four pages, with normal reservations and the existing run limits. Another round requires at least 16 newly accepted rows in the previous round or visible missing children, plus progress on the last page. Discovery keeps the waiting windows and their accepted observation IDs across budget stops. Reprocessing also restores a pending revisit when the first-pass cursor has reached the end. See [the operating guide](WIKI-DISCOVERY.md) for status fields.

### Early-stop experiment on saved public evidence

The early stop was induced. I took the first six validated proposals from dense17-state.json, set `more: false`, and reused the same eight excerpts and 17 reference facts. Only the recovery turns were live, using the configured LC model. No upstream tools were called. The same saved inputs were used in both variants.

| Recovery strategy | Live calls | Retained including seed | Input / output | Model seconds | Est. USD |
|---|---:|---:|---:|---:|---:|
| Simulated stop with no recovery | 0 | 6/17 | 0 / 0 | 0 | 0 |
| Missing parent and child labels | 2 | 13/17 | 4680 / 440 | 2.313 | 0.000832 |
| Labels and record-specific excerpt numbers | 1 | 17/17 | 2372 / 323 | 1.167 | 0.000462 |

The first variant failed the literal citation check on four proposals twice. It stopped with no progress. The second recovered all 11 missing relationships with no extras. All 17 matched the independent reference set, including required and optional flags. A final offline replay checked each hint against the accepted endpoint citations. This tests recovery under a controlled omission, not how often a model stops early in the wild.

The detector examines named children in complete visible JSON objects. It recognizes explicit input definitions and repeated relationships involving two distinct siblings. It checks contiguous ranges within one source, request, revision and block. A short reply at the effective model output ceiling is also a warning. A hint is never accepted directly. Existing screen, citation and duplicate checks still apply. The model receives at most 16 hints and the newest accepted triples that fit in its input budget.

### Offline coverage and persistence

- A scripted 81-claim case stopped at 16, resumed in a fresh JVM to 64 and finished in two reprocess calls with 81 distinct graph edges and their observations. The same fixture retained its 33-claim case. No source was read again after restart.
- Scripted 97-claim extraction returned to the original window after reviewing later evidence. A separate always-full fixture stopped at 256 accepted rows with partial status. The tests also exercise false completion, empty replies, unrelated metadata, output ceilings and split-record boundaries.
- The two previously recorded Astropy cases still passed tentative merge, reload and reconciliation. These are storage tests with replayed evidence, not fresh network measurements.

The live work used 7,052 input and 763 output tokens over 3.480 model seconds, adding an estimated $0.001294. The ledger now totals $0.995619 across 376 calls, leaving $0.004381. The main model was not called. Temporary files include early.js, located.js, their logs and state files, verify-hints.js, gold17.json, beyond-final.log and usage.json.

No live source with over 64 audited relationships was sampled. Larger-window measurements above use deterministic fixtures. Unknown structures, ambiguous names, incorrect predicates or omissions in free text can still escape detection. A provider output ceiling can also coincide with a complete answer. The absolute limit, a tight context, repeated answers or an exhausted run budget can still leave partial coverage.

All 19 checks in `oaf -f tests/wikiDiscoverySearch.js` passed. The persistence, autonomous (both modes), limits and models Python fixtures passed. The broader wiki suite had 248 passes and the same 22 failing test names as the clean baseline. The focused search and persistence checks were repeated after the final output-ceiling and prompt-sizing changes.

## 23 December follow-up — dense search results and narrative evidence

The combined estimated budget increased to $2. The starting balance was
$1.004381. These runs used the configured cloud models live at temperature
zero with 16,384 input and 2,048 output tokens allowed per turn. They
called the consolidation path with no tools and reloaded JSON state after
each decision. **No new upstream MCP calls** or account credits were needed.
The texts came from public MCP responses already saved by the earlier trials.
The goals and selection of evidence were controlled for these measurements.
This tests extraction from a fixed window, not autonomous tool selection.

### More than 64 accepted claims from one window

For each label task I compared the predicted identifier and whole display
name with a separate parse of the original lines. The type task asked for
the descriptive class phrase, with no supplied taxonomy. Its score measures
a literal phrase in the correct description. It does not measure formal
instance-of correctness or entailment. Timings sum model calls only.

| Saved Wikidata searches | Role | Before | After | Calls | Tokens in / out | Seconds | Estimated USD |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| Cats + software, 9 excerpts | LC | 98/100 | 98/100 | 8 | 23,127 / 4,377 | 11.602 | 0.004992 |
| Satellites + quantum, 11 excerpts | LC | invalid response at cap | 100/100 | 7 | 21,695 / 3,659 | 12.816 | 0.004504 |
| Same 11 excerpts | Main | unmeasured | 100/100 | 7 | 21,695 / 8,677 | 28.406 | 0.052501 |
| Cats + satellites, 10 excerpts, types | LC | invalid response at cap | 90/100 | 9 | 27,098 / 4,661 | 13.455 | 0.005662 |

The first baseline took seven turns, 24,242 / 4,856 tokens, 11.808 s and
$0.005339. The two invalid baselines each consumed one turn with 2,048
output tokens, respectively 2,845 and 2,762 input tokens, 3.674 and 4.148 s,
$0.001218 and $0.001206. No partial JSON was accepted. An intermediate
attempt with identifier hints accepted a label fragment and a neighboring
satellite's description. The final field check binds each subject to its own
line and cited ranges. Both label sets had 100% exact precision. Two names
crossed slice boundaries and remained unresolved. The extra call on that
set exposed the omissions without increasing recall. Of 97 nonempty
descriptions, 90 retained a literal type phrase (92.8%). Some are overly
broad or descriptive, such as “cats”, and require review.

An offline transport replay restored both original satellite and quantum
responses and supplied the LC model's accepted claims by their actual
record IDs. The public discovery query returned all 100 expected pairs and
100 evidence records on write and again in a fresh JVM. This is a separate
storage test, with no inference calls and no promotion to documented facts.

### Premature completion in NASA Earthdata abstracts

I isolated literal passages from the saved responses, retaining source,
request, block, revision and original character offsets. These runs used
ordinary relationship goals. A short answer could omit a sentence despite
room for additional facts. Even on review, both citation indices sometimes
pointed to the event sentence while its subject appeared one slice earlier.

| Passage | Role | Before → after candidates | Calls after | Tokens in / out | Seconds | Estimated USD |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Himawari-9 | LC | 4 → 7 | 2 | 1,316 / 501 | 2.463 | 0.000386 |
| OSTIA and Sentinel | LC | 12 → 16 | 2 | 1,860 / 697 | 2.057 | 0.000540 |
| Soil moisture | LC | 22 → 25 live → 24 replay | 3 | 2,900 / 1,045 | 3.535 | 0.000826 |
| Himawari-9 | Main | 0 → 1 | 2 | 1,019 / 2,402 | 9.565 | 0.009048 |
| OSTIA and Sentinel | Main | 0 → 1 | 2 | 1,472 / 2,980 | 10.734 | 0.011454 |
| Soil moisture | Main | 0 → 1 | 2 | 1,486 / 3,340 | 13.392 | 0.012657 |

The LC baselines in table order took 1, 1 and 2 calls, 520/402, 755/513
and 1,759/911 tokens, 1.098, 1.675 and 2.895 seconds and $0.000234,
$0.000311 and $0.000612. Main baselines here are the earlier multi-fact
review strategy. Both turns used the entire 2,048-token output allowance
for each case with no claims. Asking for one fact on the single retry
recovered a supported candidate in each case. All three remain partial.

- The LC mission review added launch date, operational date and replacement of Himawari-8. All seven retained links are supported. Of nine manually checked relationships it recovered seven, up from four. The checklist included the dataset's contents, producer and instrument, the instrument's platform, satellite type, two dates, orbital position and predecessor. The new run missed the producer and position. The operator's name spans excerpts and was excluded from this checklist. Separate live calls vary even at temperature zero.
- The second LC abstract review recovered both input streams, the use of OSTIA-NRT in numerical weather prediction and the under-three-hour availability of Sentinel-3 NRT products. The four repaired subject citations across both cases remain hypotheses with separate evidence for both endpoints. A series membership rendered as a type still deserves human review.
- Both soil runs retained all 18 audited instrument links. Review added two project associations and an unsupported claim that the agency created the project. Its possessive name alone did not support that predicate. Prompt advice failed to prevent the error. A narrow validator now rejects this pattern for common action predicates. An offline replay of all seven recorded LC responses removed only this candidate and preserved all 47 other observation IDs. That is a regression check, not an independent precision estimate.

One bounded review cannot establish exhaustive coverage. The English cue
list misses paraphrases and other languages. A phrase match can conceal
a missing relationship with another subject. Ambiguous pronouns, dates,
negation and inferred direction still need review. A complete label list
does not establish coverage of subclasses, constraints or cross-source links.

### Budget, verification and resume

The 158 additional model calls include tuning, failed and comparison turns.
They used 328,534 input and 107,339 output tokens over 319.806 summed model
seconds. Main used 25 calls ($0.177257), LC 133 ($0.067270). The increment
was $0.244527, bringing 534 calls to **$1.240146 estimated, $0.759854
remaining**. These are estimates under the earlier rate assumptions with
worst-case per-turn reservations, not an invoice.

The 25 final search checks passed. The Python autonomous fixtures in both
modes, limits, model and persistence checks passed during development, as
did the two saved Astropy storage replays. The broader wiki run returned
248 passes with the same 22 failing test names as the baseline. The broader
suite preceded the final citation, backoff and agency changes. The final
focused checks and recorded-response replay exercised the last validator.

Resume from the local trial directory `/private/tmp/mini-live.Azvw23`
while retained. Keep `usage.json` and serialize any further metered calls.
`bench.py` built the search sets from h0main-0, f02-1, c0-1 and h02lc-0,
and the OSTIA passages from e1-1. `prose.py` used h1main-1 and h1lc-0.
`bench.js` saves state after every turn but starts a fresh comparison on
invocation. Inspect `linked-*-lc.json`, `inspect-catalog2-main.json`,
`direction-*-lc.json` and `backoff-*-main.json` with `score.py`.
`verify100.py` and `recheck.js` are offline checks. Next, evaluate held-out
narratives with ambiguous subjects and compare supported predicates,
including misses, before widening the review policy.
