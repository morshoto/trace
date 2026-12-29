#!/bin/sh
# Run from a clean clone with the documented toolchain.
set -eu
test "$(node -v)" = "v$(cat .node-version)"
test "pnpm@$(pnpm -v)" = "$(node -p 'require("./package.json").packageManager')"
for path in docs/PRD.md docs/ROADMAP.md CONTRIBUTING.md docs/hooks.md docs/distribution.md; do
  test -f "$path"
  grep -Fq "($path)" README.md
done
grep -iq planned README.md
commands=$(sed -n '/^<!-- checks:start -->$/,/^<!-- checks:end -->$/p' README.md)
for cmd in 'install --frozen-lockfile' lint format:check typecheck test build; do
  printf '%s\n' "$commands" | grep -Fxq "pnpm $cmd"
  pnpm $cmd
done
for check in bootstrap-ci ci staged privacy templates distribution; do
  sh "tests/$check.sh"
done
test -z "$(git status --porcelain)"
