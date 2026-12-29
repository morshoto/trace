#!/bin/sh
set -eu
workflow=.github/workflows/ci.yml
for entry in 'pull_request:' 'branches: [main]' 'contents: read' 'cache: pnpm' \
  'pnpm install --frozen-lockfile' 'pnpm lint' 'pnpm format:check' 'pnpm typecheck' 'pnpm test' 'pnpm build'; do
  grep -Fq "$entry" "$workflow" || { echo "Missing $entry"; exit 1; }
done
if grep -E 'secrets\.|continue-on-error|: write' "$workflow"; then exit 1; fi
