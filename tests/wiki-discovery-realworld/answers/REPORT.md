# From ingestion to cited answers

The eight original Kubernetes retrieval targets all reached the agent as citations on both versions. Better passage selection and explicit numbering improved how the model used those citations. This focused extension uses commit `95bff17` as its control. Earlier runs measured page retrieval and cannot supply a historical generated answer score.

| Measure | Original | Revised excerpts and linked run | Also number prompt citations |
|---|---:|---:|---:|
| Expected wiki page in the packet | 8/8 | 8/8 | 8/8 |
| Expected phrase in the excerpt summary | 0/8 | 6/8 | 6/8 |
| Generated wiki answer matches the fact probe | 6/8 | 7/8 | 7/8 |
| Generated wiki answer also cites matching evidence | 2/8 | 3/8 | 7/8 |
| Malformed or out of range references across nine positive prompts | 5 | 3 | 0 |
| Public repository mapping | unknown | supported | supported |
| Absent mapping | abstained | abstained | abstained |
| Model input / output tokens | 24,726 / 537 | 27,503 / 345 | 27,779 / 307 |
| Local generation seconds | 60.1 | 47.1 | 60.6 |

The ten prompts include eight documentation questions, one repository lookup and one negative control. The original run omits the linked source. The two revised runs include it. The intermediate and numbered comparisons used the same local model settings. These are development probes with one generation per condition. A hit requires a completed reply matching a reference phrase. Citation credit requires valid bracketed numbers and at least one referenced passage containing the expected phrase. This check cannot establish support for every statement. The patterns were refined during review, including rejecting a misleading match on the words “network plugin” near “implementation”.

## Findings

1. Normalizing the eight source pages with MiniAIngest succeeded. Repeat ingestion skipped all eight. Semantic Graph V2 extraction with model help disabled produced 851 nodes and 1,844 edges. There were 104 unresolved links in this subset. The original Discovery run reported completion with **eight failed pages and zero observations**. Standalone HTML comments triggered an exclusion intended for declaration parsing.
2. Semantic discovery now samples passages outside standalone comments and reuses literal graph mentions. Multiline comments and hidden markup remain excluded from this fallback. All eight pages yielded 463 observations and 442 candidates. The saved first 100 evidence records include 60 graph records. Reconciliation produced three prose suggestions and zero formal statements. No wiki candidate was verified.
3. A public GitHub REST read supplied the language field for kubernetes/kubectl. The existing loopback HTTP MCP fixture served the pinned mapping under a reviewed rule. A combined Discovery run admitted one documented mapping. Linking that run changed the answer from unknown to `kubectl mapsTo Go [1]`. This tests the local transport and explicit mapping rule. Hosted GitHub MCP authentication and autonomous schema inference are outside this result.
4. The answer path used to quote only the first 320 characters of the first passage. The new fallback selects up to three contiguous excerpts by word overlap and keeps the original citation positions. The agent prompt now numbers its citation objects. Previously the local model sometimes used source line ranges as passage numbers.
5. The same six summary probes matched with wiki alone, graph enabled, page ontology enabled and both enabled. Median direct answer times were 31, 38.5, 88.5 and 81 ms respectively. Linking the combined run raised the median to 508.5 ms. One loaded agent run supplied only nine packets. Its retry supplied ten. No incremental wiki accuracy gain from graph expansion or page ontology was established. The linked run helped on the external mapping.

MiniAEval exercised real prompt assembly with a scripted responder that captured the evidence packet. A separate local Ollama chat request then answered each question from that packet under a fixed instruction. Provider planning and full agent tool loops were outside this comparison. The NetworkPolicy question still elicited required manifest fields instead of enforcement prerequisites. Next, measure prerequisite retrieval and reduce the cost of projecting linked runs for ordinary questions.

## Reproduce

Run from the checkout root with the dependencies in the [suite instructions](../README.md). Offline replay needs Python only.

```sh
D=tests/wiki-discovery-realworld
python3 -B "$D/answerScore.py" | diff -u "$D/answers/answerResults.json" -
```

For a fresh run, use a private empty directory. Omit the repository fixture copy to retrieve fresh public metadata. The control checkout is an archive of the original branch commit. Run the tests on an isolated local machine with Ollama gemma4:e4b available.

```sh
umask 077
export R=$(mktemp -d /private/tmp/mini-a-answers.XXXXXXXX)
export JAVA_TOOL_OPTIONS=-XX:TieredStopAtLevel=1
export PYTHONDONTWRITEBYTECODE=1
D=tests/wiki-discovery-realworld
mkdir "$R/control"
git archive 95bff17 | tar -xf - -C "$R/control"
cp "$D/answers/repository.json" "$R/"
python3 "$D/snapshots.py" k33
MINIA_DISCOVERY_DIR="$R/contracts" oaf -f "$D/answerContracts.js"
python3 "$D/answerFlow.py" ingest combine ask agent
python3 "$D/answerModel.py"
python3 "$D/answerScore.py" --capture > "$R/answerResults.json"
```

The live commands compare the original agent with the final code. The checked-in replay also includes the intermediate prompt, the first loaded attempt and the original failed Discovery summary. The model budget is 20 local requests for the paired rerun, 8,192 context tokens, 160 generated tokens and a 45-second HTTP timeout per request. The recorded experiment used 30 requests including the intermediate condition. Estimated incremental provider charges are zero. Local compute was not priced. Each Discovery run has a 32-step ceiling and 60 seconds. The external fixture permits one fixed read. Inspect `answers.json.gz` for the public inputs, model replies, trace, timing and original packet order.
