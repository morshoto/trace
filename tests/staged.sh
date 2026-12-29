#!/bin/sh
# Exercise a disposable index and working tree, even when invoked from a hook.
set -eu
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
root=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
mkdir -p apps/cli/src
cp "$root/biome.json" .
git add biome.json
ln -s "$root/node_modules" node_modules
file='apps/cli/src/with space.ts'
echo 'export const initial = 1;' > "$file"
git add "$file"
git -c user.name=Test -c user.email=test@example.invalid commit -qm initial
check() {
  git diff --cached --binary > before.index
  git diff --binary > before.work
  result=pass
  "$root/.githooks/pre-commit" || result=fail
  test "$result" = "$1"
  git diff --cached --binary | cmp before.index -
  git diff --binary | cmp before.work -
}
check pass
echo 'export const changed = 2;' > "$file"
git add "$file"
echo 'debugger;' >> "$file"
check pass
git add "$file"
echo 'export const good = 3;' > "$file"
check fail
echo 'export    const bad=1' > "$file"
git add "$file"
check fail
git rm -qf "$file"
check pass
