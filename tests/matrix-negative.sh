#!/bin/sh
# Run from a clean, installed checkout after committing the matrix under test.
set -eu
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
git archive HEAD >"$dir/source.tar"
tar -xf "$dir/source.tar" -C "$dir"
ln -s "$PWD/node_modules" "$dir/node_modules"
ln -s "$PWD/apps/dashboard/node_modules" "$dir/apps/dashboard/node_modules"
cd "$dir"
file=contracts/v2/eligibility.mjs
sed 's/return inspect("version");/return { tier: "supported", reason: "reviewed" };/' "$file" >"$file.copy"
cmp -s "$file" "$file.copy" && exit 1
mv "$file.copy" "$file"
cd apps/dashboard
pnpm exec vite build --base ./ --outDir dist/web >"$dir/build.log"
pnpm exec vite build --mode qa --base ./ --outDir dist/qa >>"$dir/build.log"
if node --test qa/matrix.mjs >"$dir/result" 2>&1; then
  echo "Matrix accepted an eligible view-only sample"
  exit 1
fi
grep -Fq 'Unexpected eligibility for view_only' "$dir/result"
echo "Matrix rejected the altered view-only policy"
