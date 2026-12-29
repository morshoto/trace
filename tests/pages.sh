#!/bin/sh
set -eu
export STORYBOOK_DISABLE_TELEMETRY=1
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
export TRACE_PAGE_RESULTS="$dir/tests.json"
node apps/dashboard/qa/pages.mjs
if ! pnpm exec vitest run apps/dashboard/src/pages --reporter=json --outputFile="$TRACE_PAGE_RESULTS" >"$dir/vitest.log" 2>&1; then
  echo "::error::Page tests failed. Run pnpm exec vitest run apps/dashboard/src/pages."
  exit 1
fi
if ! pnpm --filter @trace-internal/dashboard build-storybook >"$dir/build.log" 2>&1; then
  echo "::error::Catalog build failed. Run pnpm --filter @trace-internal/dashboard build-storybook."
  exit 1
fi
node --test tests/pages.test.mjs apps/dashboard/qa/page-body.test.mjs
node apps/dashboard/qa/page-previews.mjs "$@"
