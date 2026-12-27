#!/bin/bash
# Live runner. Run from repository root with a new private scratch directory.
set -euo pipefail
umask 077
unset OAF_MINI_A_WIKI_LEXICAL
export JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:--XX:TieredStopAtLevel=1}"
export PYTHONDONTWRITEBYTECODE=1
export R=${R:-$(mktemp -d /private/tmp/mini-a-acceptance.XXXXXXXX)}
test -d "$R" && test -z "$(ls -A "$R")" || { echo "R must be an empty directory"; exit 1; }
R=$(cd "$R" && pwd -P)
echo "Artifacts in $R"
d=tests/wiki-discovery-realworld
if [ "${FAMILY_ACCEPTANCE:-0}" = 1 ]; then
  export BASELINE=${BASELINE:-407bfce6b66b412933768422f6209682fdaa3247}
else
  export BASELINE=${BASELINE:-51b5b61cfa2b591301c88144be87e333c5549215}
fi
bash "$d/regress.sh" before

# Stop only the disposable container created by this invocation.
cleanup() {
  if test -s "$R/cid"; then
    docker stop "$(cat "$R/cid")" > /dev/null
  fi
}
trap cleanup EXIT
bash "$d/seed.sh" > "$R/seed.log"
python3 "$d/database.py" > "$R/db.log"
python3 "$d/score.py" > "$R/database.json"
python3 "$d/check.py"
python3 "$d/trial.py" lc main local
cleanup
trap - EXIT
python3 "$d/selectivity.py"

python3 "$d/public.py" | tee "$R/trio.log"
python3 "$d/snapshots.py"
if [ "${FAMILY_ACCEPTANCE:-0}" = 1 ]; then
  oaf -f tests/wikiFamiliesGuidance.js > "$R/headers.log"
  python3 tests/wikiFamiliesGuidance.py > "$R/score-headers.json"
fi
python3 "$d/wiki.py"
python3 "$d/wiki_trial.py"
python3 "$d/ontology.py" tier100 tier500 tier1000 tier1495
python3 "$d/studio.py" | tee "$R/studio3.log"
python3 "$d/recovery.py"
python3 "$d/federation.py"
python3 "$d/cross.py"
python3 "$d/ontology.py" mount-kubernetes mount-prometheus mount-opentelemetry mount-grafana
oaf -f "$d/audit.js" | sed -n 's/^AUDIT //p' > "$R/declarations.json"
test -s "$R/declarations.json"
oaf -f "$d/plans.js" | tee "$R/plans.log"
grep -q 'Pair contracts passed' "$R/plans.log"
oaf -f "$d/prose.js" | tee "$R/prose.log"
grep -q 'Prose contracts passed' "$R/prose.log"
oaf -f "$d/contracts.js" | tee "$R/contracts.log"
grep -q 'Discovery contracts passed' "$R/contracts.log"
bash "$d/regress.sh" after
python3 "$d/retry.py" || echo "One or more serial retries failed"
for t in wikiEntityResolution wikiOntologyMerge wikiDiscoveryPersistence wikiDiscoveryOntology wikiDiscoveryModels wikiIntegrated; do
  code=0
  python3 "$d/regression.py" "$t" > "$R/$t.log" 2>&1 || code=$?
  echo "$t $code" >> "$R/retry.txt"
done
REPLAY_ARCHIVE="$R/captures.json.gz" python3 "$d/replay.py" --capture > "$R/results.json"
python3 "$d/check.py"
python3 "$d/compare.py" "$R" --four > "$R/comparison.json"
