#!/bin/sh
set -eu
for workflow in ci codeql assign security; do
  file=".github/workflows/$workflow.yml"
  for path in $(sed -nE 's/.*uses: (\.\/[^ ]+).*/\1/p' "$file"); do
    test -e "$path" || { echo "Missing $path"; exit 1; }
  done
done
grep -q 'pnpm build' .github/workflows/ci.yml
grep -Fq 'category: /language:javascript-typescript' .github/workflows/codeql.yml
