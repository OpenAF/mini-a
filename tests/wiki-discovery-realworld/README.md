# Wiki Discovery real-world acceptance

[Autonomous agent comparison](autonomous/REPORT.md) · [Results](autonomous/results.json) · [Linked timing](autonomous/timing.json) · [Reproduce](autonomous/README.md)

[Ingestion, graph, linked MCP and generated answer comparison](answers/REPORT.md) · [Answer metrics](answers/answerResults.json) · [Offline packets and replies](answers/answers.json.gz)

[Latest report](coverage/REPORT.md) · [Four-run comparison](coverage/comparison.json) · [Results](coverage/results.json) · [Capture](coverage/captures.json.gz)

[Third report](prose-relations/REPORT.md) · [Three-run comparison](prose-relations/comparison.json) · [Results](prose-relations/results.json) · [Capture](prose-relations/captures.json.gz)

[Follow-up report](rerun/REPORT.md) · [Paired metrics](rerun/comparison.json) · [Follow-up results](rerun/results.json)

[Initial report](REPORT.md) · [Measured results](results.json) · [Compressed replay](captures.json.gz)

Run from the repository root. Start with the offline commands. They need Python 3.10+ and no credentials, services or model calls.

```sh
D=tests/wiki-discovery-realworld
python3 -B "$D/replay.py" > /tmp/mini-a-replayed.json
diff -u "$D/results.json" /tmp/mini-a-replayed.json
python3 -B "$D/test_replay.py"
REPLAY_ARCHIVE="$D/rerun/captures.json.gz" python3 -B "$D/replay.py" | diff -u "$D/rerun/results.json" -
REPLAY_ARCHIVE="$D/rerun/captures.json.gz" python3 -B "$D/test_replay.py"
python3 -B "$D/compare.py" | diff -u "$D/rerun/comparison.json" -
A="$D/prose-relations"
REPLAY_ARCHIVE="$A/captures.json.gz" python3 -B "$D/replay.py" | diff -u "$A/results.json" -
REPLAY_ARCHIVE="$A/captures.json.gz" python3 -B "$D/test_replay.py"
python3 -B "$D/compare.py" "$A" | diff -u "$A/comparison.json" -
A="$D/coverage"
REPLAY_ARCHIVE="$A/captures.json.gz" python3 -B "$D/replay.py" | diff -u "$A/results.json" -
REPLAY_ARCHIVE="$A/captures.json.gz" python3 -B "$D/test_replay.py"
python3 -B "$D/compare.py" "$A" --four | diff -u "$A/comparison.json" -
```

The gzip payload is a JSON object mapping relative names to recorded text. Use `gzip -dc "$D/captures.json.gz" | python3 -m json.tool` to inspect it. Replay recomputes catalog and ranking scores, extracts decisions, usage and fault outcomes, and reads the saved line checks. It does not simulate fresh inference, repeat authentication, or validate a changed runtime. The live public catalogs can drift. Preserve new captures separately.

Without a directory, compare.py reproduces the historical two-run format. The three- and four-run comparisons use probes.json as a development reference. A review.json beside a results file supplies manual precision judgments only when its facts match the capture. Neither file is used by discovery.

## Live run

Use an isolated machine or disposable user account. Requires the checkout with Git history, OpenAF and oJob-common, Docker, Ruby, Python, Bash, curl, unzip, shasum, openssl, Node, Playwright and Chrome. Put the PostgreSQL JDBC 42.7.15 jar at its usual Maven cache path or export `PGJAR`. Set `NODE_PATH` to the directory containing the Playwright module if needed. The runner uses installed clients and does not install dependencies. The container digest in seed.sh was exercised on macOS arm64 with Docker Desktop.

Use the configured OpenAF Ollama roles `OAF_MODEL` (ergo:cloud) and `OAF_LC_MODEL` (gemma4:31b-cloud) and a running loopback Ollama with gemma4:e4b already installed. Check the recipients and estimated rates in trial.py before running. Only public metadata, public Markdown excerpts and generated questions should go to those recipients. Other model IDs fail closed. No client secrets belong in the captures. Use a disposable read-only GitHub token via `READONLY_GITHUB_MCP_TOKEN` only if available. Otherwise the suite probes the hosted endpoint anonymously and serves a local read-only GitHub MCP tool over public REST. It does not reuse a personal gh login.

```sh
export R=$(mktemp -d /private/tmp/mini-a-real.XXXXXXXX)
bash tests/wiki-discovery-realworld/run.sh
```

For the family comparison use `FAMILY_ACCEPTANCE=1 bash tests/wiki-discovery-realworld/run.sh` with a fresh private R. This switches the baseline to `407bfce6b66b412933768422f6209682fdaa3247` unless BASELINE is set. The after suite uses tracked working files and the family runtime. The runner also measures the four queue orders on pinned Kubernetes 1.32 and 1.33 metadata. See `$R/headers.json` for the individual runs and `$R/score-headers.json` for paired timings. Run the separate autonomous answer comparison after the suites finish to avoid memory contention.

This starts a PostgreSQL container with a loopback-only random port and random temporary credentials. Setup creates roles and databases and runs hash-checked upstream SQL inside that container. The generic query path sends only the fixed catalog SELECT. The model path only receives metadata tools. Never repoint the seeder at an existing database. The job uses a private copy of the MCP descriptor to isolate its PID file. The runner stops the container after the database phase. Keep the work directory private. It contains temporary credentials, job logs and local state. A fresh directory is required for a new run.

For focused offline checks use `oaf -f "$D/plans.js"` and `oaf -f "$D/prose.js"`. Look for “Pair contracts passed” and “Prose contracts passed”. The regression.py wrapper runs fixtures in isolated process groups. retry.py keeps the original exit codes and records serial retries separately.

The fourth run adds a supplemental planning control. After the database trials, `python3 -B "$D/selectivity.py"` sends each recorded local inventory prompt to loopback Ollama with two unrelated tools inserted before the metadata tools. It runs two model-only requests with temperature zero, 8,192 context tokens, at most 1,024 generated tokens, a 90-second HTTP timeout per request and zero estimated provider charges. It dispatches no tools. The matched database trials still use the full Discovery workflow. The new control and any pilot attempts are outside the 14-trial totals. Run four includes a six-trial database pilot under the same per-trial limits.

The latest run used staged commands and cached pinned inputs. For earlier partial graph measurements with existing tier JSON files and resumable graph state, use `python3 -B "$D/resume.py" tier1000 tier1495` with the original R exported. This saves the initial scores under firstBuild and repeats retrieval after incremental reconciliation. Fresh measurements now allow four minutes for reconciliation and reject incomplete builds.

The scripts are also individually runnable with the same exported R. Follow run.sh in order. The baseline uses git archive at 51b5b61cfa2b591301c88144be87e333c5549215. The comparison overlays the six wiki modules listed in regress.sh, mcps/mcp-db.yaml and tests/wikiDiscoveryWorkerFaults.py. The runner removes OAF_MINI_A_WIKI_LEXICAL in its subprocess and defaults JAVA_TOOL_OPTIONS to -XX:TieredStopAtLevel=1 for consistent JVM startup. Run `oaf -f tests/wiki-discovery-realworld/contracts.js` separately to test scheduling, graph links and evidence validation. Check for the final “Discovery contracts passed” marker. Run `python3 -B tests/wiki-discovery-realworld/compare.py "$R" --four` after capture to compare against the original measurements. Pipeline success is not acceptance. Inspect results.json, especially assertion failures, coverage and incomplete states. For a failed live stage, preserve its outputs before retrying. Never run Python with -O because the transport fixtures use assertions.

## Limits and interpretation

* Each model trial allows six combined Discovery steps, 90 seconds of Discovery, a 140-second process timeout, 36,864 reserved tokens, 8,192 input and 1,024 output per turn, at most four full turns and USD 0.05 estimated. Fourteen planned trials give a USD 0.70 ceiling. Extra historical reruns in the checked-in captures are listed separately. Estimated rates per million input/output are 1.10/3.30 main, 0.14/0.40 LC and zero incremental local cost. Billing, compute and missing usage are unknown.
* The relay caps upstream investigative attempts at 20 per invocation, including controls. Metadata uses three calls per group of four tables, SQL one per database. MCP RPCs use the repository harness deadline of 25 seconds. Archive downloads have 420-second limits, index and graph jobs 600 seconds per tier, ontology 420 seconds, federation 240 seconds. The recovery tests use the repository's isolated HTTP MCP fixture with release-derived rows.
* Database truth uses unique schema-qualified table, column, directed FK endpoint and named constraint sets. Parallel FKs to the same table collapse for relationship scoring. Constraint identity is separate from semantic equivalence of constraint expressions. Empty precision is null. The metadata contract cannot enumerate named constraints. Its scope excludes cross-batch and cross-schema targets.
* snapshots.py pins upstream Git commits. wiki.py preserves folders, maps Hugo _index.md to index.md, extracts titles and samples by stable path hashes after including all eight query targets. These are representative retrieval probes with a single expected path, not a held-out benchmark. Matching citations check exact excerpt containment in inclusive source line ranges. The follow-up graph run records both the default structural Graph V2 query and pagesOnly mode. Fusion uses the latter. The second graph query can benefit from warm caches. Reconciliation stops when complete, after 20 batches, on error or when no progress occurs. Fusion uses reciprocal ranks with constant 60. metrics.py additionally ranks real candidate evidence by label overlap for all seven combinations at 100 pages. It measures a diagnostic outside native retrieval. Native ontology and unified fallback results remain separate.
* The public gateway uses random loopback capability paths and separate client scopes. Scope checks precede upstream dispatch. Control probes and model decisions are distinct. Treat raw live directories as sensitive. The compressed fixture excludes credentials and operator profiles. The public data remains subject to each source's original terms. No publication or deployment step is included.
