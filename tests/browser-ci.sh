#!/bin/sh
set -eu
workflow=.github/workflows/browser.yml
for requirement in 'sh tests/browser-suite.sh png 3' 'sh tests/browser-suite.sh studio 3' 'sh tests/browser-suite.sh mentoring 3' 'sh tests/browser-suite.sh agenda 2' 'sh tests/browser-suite.sh profile-parity 2' 'sh tests/browser-suite.sh history 1' 'sh tests/browser-suite.sh evaluation 3' 'sh tests/browser-suite.sh growth 1' 'sh tests/browser-suite.sh skills 2' 'sh tests/browser-suite.sh rehearsal 3' 'sh tests/browser-suite.sh corrections 2' 'sh tests/browser-suite.sh directory-activity 7' 'sh tests/browser-suite.sh facet-preview 10' 'sh tests/browser-suite.sh locale 4' 'sh tests/browser-suite.sh acceptance 2' 'sh tests/pages.sh' 'pull_request:' 'branches: [main]' 'contents: read' 'runs-on: ubuntu-24.04' \
  'persist-credentials: false' 'pnpm install --frozen-lockfile' 'pnpm build' 'sh tests/browser-suite.sh local 4' 'sh tests/browser-suite.sh redraw 9' 'sh tests/browser-suite.sh overview 7' \
  'sh tests/browser-suite.sh disclosure 3' \
  'sh tests/browser-suite.sh presentation 4' \
  'sh tests/browser-suite.sh file-export 6' \
  'sh tests/browser-suite.sh meeting 4' \
  'sh tests/browser-suite.sh share-html 2' \
  'playwright install --with-deps chromium' 'sh tests/browser-suite.sh smoke 4' \
  'sh tests/browser-suite.sh integration 6' 'sh tests/browser-suite.sh explorer 5' 'sh tests/browser-suite.sh timeline 4' 'sh tests/browser-suite.sh goals 1' 'if: failure()' 'shell-*.png'; do
  grep -Fq "$requirement" "$workflow" || { echo "Missing $requirement"; exit 1; }
done
if grep -E 'secrets\.|continue-on-error|: write|TRACE_CANDIDATES|\|\| true' "$workflow"; then exit 1; fi

# Exercise the same job boundary without a browser or any network access.
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
cat >"$dir/pnpm" <<'STUB'
#!/bin/sh
echo synthetic-private-diagnostic
echo "# tests 6"
echo "# pass 6"
echo "# skipped $SKIPPED"
exit "$RESULT"
STUB
chmod +x "$dir/pnpm"
export PATH="$dir:$PATH"
for pair in 1:0 0:1 0:0; do
  status=0
  RESULT=${pair%:*} SKIPPED=${pair#*:} sh tests/browser-suite.sh integration 6 >"$dir/log" 2>&1 || status=$?
  if grep -q synthetic-private-diagnostic "$dir/log"; then exit 1; fi
  if [ "$pair" = 0:0 ]; then test "$status" = 0; else test "$status" != 0; fi
done
