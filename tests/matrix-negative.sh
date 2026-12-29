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
reject() (
  cd apps/dashboard
  pnpm exec vite build --base ./ --outDir dist/web >"$dir/build.log"
  pnpm exec vite build --mode qa --base ./ --outDir dist/qa >>"$dir/build.log"
  if node --test qa/matrix.mjs >"$dir/result" 2>&1; then
    echo "Matrix missed $1"
    exit 1
  fi
  grep -Fq "$1" "$dir/result"
  echo "Matrix detected $1"
)
file=apps/dashboard/src/checkpoint.tsx
cp "$file" "$file.original"
sed '/<article className="checkpoint">/a\
      {key.provider === "claude" && sharing === "revoked" && <aside>codex-normal · approved</aside>}
' "$file.original" >"$file"
reject "Unexpected sample content"
mv "$file.original" "$file"
file=contracts/v2/eligibility.mjs
sed 's/return inspect("version");/return { tier: "supported", reason: "reviewed" };/' "$file" >"$file.copy"
mv "$file.copy" "$file"
reject "Unexpected eligibility for view_only"
