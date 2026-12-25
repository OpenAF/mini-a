# Reproduce the autonomous answer comparison

Use the [suite dependencies](../README.md), a POSIX host, OpenAF, Python 3 and local Ollama with gemma4:e4b. Run from the repository root. The prior answer experiment was a working tree based on 95bff17. The compressed control patch restores just its four changed runtime files on that commit. It contains no question keys.

## Offline scoring

```sh
D=tests/wiki-discovery-realworld
python3 -B "$D/autonomousScore.py" | diff -u "$D/autonomous/results.json" -
python3 -B "$D/answerScore.py" | diff -u "$D/answers/answerResults.json" -
```

## Fresh measurement

Use a private empty directory. Keep the two checkouts on the same host. Run one stage at a time. The frozen public repository response is replayed through a loopback HTTP MCP server. The wiki is created only once to keep paths, revisions, observation IDs and the linked run constant.

```sh
umask 077
export R=$(mktemp -d)
export PYTHONDONTWRITEBYTECODE=1
export JAVA_TOOL_OPTIONS=-XX:TieredStopAtLevel=1
unset OAF_MINI_A_WIKI_LEXICAL
D="$PWD/tests/wiki-discovery-realworld"
mkdir "$R/control" "$R/old"
git archive 95bff17 | tar -xf - -C "$R/control"
gzip -dc "$D/autonomous/control.patch.gz" | (cd "$R/control" && git apply -)
cp "$D/answers/repository.json" "$R/"
python3 "$D/snapshots.py" k33
(cd "$R/control" && python3 "$D/answerFlow.py" ingest combine ask)
cp "$R"/*Answers.json "$R/old/"
python3 "$D/answerFlow.py" ask
python3 "$D/answerTiming.py"
MINIA_DISCOVERY_DIR="$R/contracts" oaf -f "$D/answerContracts.js"
ojob tests/wiki.yaml
python3 tests/wikiIntegrated.py
export OLLAMA_BATCH=3
python3 "$D/autonomous.py" before 6 0 1 2 3 4 5 7 9 8
python3 "$D/autonomous.py" after 6 0 1 2 3 4 5 7 9 8
python3 "$D/autonomousScore.py" --capture > "$R/results.json"
```

The capture command writes `$R/replay.json.gz` in the private directory. Inspect `$R/results.json` and `$R/timing.json` before publishing. The timings include every query. A comparison fails if a repeated result differs from the original output for that checkout. Each batch begins with the same question, so the first-request measurement is specific to that question. The warm p95 uses nearest rank.

The harness starts a real Mini-A session per goal with read-only Wiki access, shell and general utilities disabled and no scripted provider. The loopback relay admits only the local model on the chat endpoint. It limits each goal to four Mini-A steps, five provider requests, a requested context of 16,384 tokens, 384 generated tokens per call, 85 seconds per HTTP request and 180 seconds per goal. Actual backend context may be smaller. The 20 standard sessions allow at most 100 requests. The local provider charge is zero. Energy and hardware cost were not measured. The optional batch size asks Ollama to unload at batch boundaries, which can add reload time. Use a dedicated test instance. Discovery allows 32 steps and 60 seconds per run. Only one fixed read is authorized on the MCP fixture.

Only public packets, action names, final answers, model counts and timings are needed for offline scoring. System prompts and internal reasoning are excluded. Indices in the results are zero-based, matching [questions.json](../questions.json). Citation ranks start at one. A missing packet, missing final answer or timeout must be investigated separately. The scorer describes results and does not assert that every model answer passes.
