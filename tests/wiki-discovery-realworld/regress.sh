#!/bin/bash
set -eu
here=$(cd "$(dirname "$0")" && pwd)
label=${1:?before or after}
dest="$R/$label"
mkdir "$dest"
if [ "$label" = after ] && [ "${FAMILY_ACCEPTANCE:-0}" = 1 ]; then
  # Include new runtime modules and their callers. Keep private directories out of the copy.
  git ls-files -z | tar -cf - --null -T - | tar -xf - -C "$dest"
  cp js/wiki/mini-a-families.js "$dest/js/wiki/"
else
  git archive "${BASELINE:-HEAD}" | tar -xf - -C "$dest"
fi
if [ "$label" = after ] && [ "${FAMILY_ACCEPTANCE:-0}" != 1 ]; then
  cp mcps/mcp-db.yaml "$dest/mcps/"
  cp js/wiki/{mini-a-discovery,mini-a-discovery-exploration,mini-a-graph,mini-a-wiki-ontology,mini-a-wiki-retrieval,mini-a-wiki}.js "$dest/js/wiki/"
  cp tests/wikiDiscoveryWorkerFaults.py "$dest/tests/"
fi
cd "$dest"
for t in mcpDbDiscovery wikiDiscoveryAutonomous wikiDiscoveryMcpHeaders wikiDiscoveryApproval wikiDiscoveryWorkerFaults wikiDiscoveryRecovery wikiDiscoveryRefresh; do
  code=0
  python3 "$here/regression.py" "$t" > "$R/$label-$t.log" 2>&1 || code=$?
  echo "$t $code" >> "$R/$label.txt"
done
code=0
ojob tests/wiki.yaml > "$R/$label-wiki.log" 2>&1 || code=$?
echo "wiki $code" >> "$R/$label.txt"
