#!/bin/sh
set -eu
suite=$1
expected=$2
unset TRACE_CANDIDATES
log=$(mktemp)
trap 'rm -f "$log"' EXIT
if ! pnpm --filter @trace-internal/dashboard "$suite" >"$log" 2>&1; then
  echo "::error::Dashboard $suite failed. Reproduce locally with the pinned browser."
  # Print only numeric TAP test indices, never captured page or assertion data.
  awk '/^not ok [0-9]+ / { print "Failed case", $3 }' "$log"
  exit 1
fi
for summary in "tests $expected" "pass $expected" "skipped 0"; do
  grep -Fxq "# $summary" "$log" || {
    echo "::error::Dashboard $suite did not report $summary"
    exit 1
  }
done
echo "Dashboard $suite passed ($expected tests, zero skips)"
