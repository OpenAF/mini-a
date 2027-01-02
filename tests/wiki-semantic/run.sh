#!/bin/bash
# Run from the checkout. D must point at prepared public fixtures.
set -eu
: "${D:?set D to the absolute path of the prepared fixture directory}"
name="$D/$1"
export ROOT="$name/wiki" CORPUS=$2 MINIA_DISCOVERY_DIR="$name/state" INPUT="$D/$2"
export ROLE="${3-}" CALLS=${4-6} ALL=${5-no} REFRESHES=${6-0}
case "$CORPUS" in
  air) INPUT="$D/air-split" ;;
  text|pet|snapshot|kube|python|blind) ;;
  *) exit 2 ;;
esac
case "$ROLE" in
  main|lc) test "$CORPUS" = snapshot ;;
  "") ;;
  *) exit 2 ;;
esac
if [ "${REOPEN-no}" != yes ]; then
  mkdir "$name" "$ROOT"
  case "$CORPUS" in
    text|air|pet) ;;
    *) cp "$INPUT"/*.md "$ROOT/" ;;
  esac
fi
if [ "$(uname)" = Darwin ]; then
  /usr/bin/time -l oaf -f tests/wiki-semantic/run.js >>"$name/log" 2>&1
else
  oaf -f tests/wiki-semantic/run.js >>"$name/log" 2>&1
fi
grep '^RESULT' "$name/log" | cut -c1-390
