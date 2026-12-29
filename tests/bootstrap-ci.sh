#!/bin/sh
set -eu
for workflow in ci codeql security browser pj-status; do
  file=".github/workflows/$workflow.yml"
  # Board sync was removed in d119382. Validate it if reintroduced.
  case "$workflow" in browser|pj-status) [ -e "$file" ] || continue ;; esac
  test -f "$file" || { echo "Missing $file" >&2; exit 1; }
  paths=$(sed -nE "s@^[[:space:]-]*uses:[[:space:]]+['\\\"]?(\\./[^'\\\"[:space:]]+).*@\\1@p" "$file")
  for path in $paths; do
    case "$path" in
      ./.github/workflows/*.yml|./.github/workflows/*.yaml) test -f "$path" && continue ;;
      *) if [ -f "$path/action.yml" ] || [ -f "$path/action.yaml" ] || [ -f "$path/Dockerfile" ]; then continue; fi ;;
    esac
    echo "Missing dependency $path" >&2
    exit 1
  done
done
grep -q 'pnpm build' .github/workflows/ci.yml
grep -Fq 'category: /language:javascript-typescript' .github/workflows/codeql.yml
