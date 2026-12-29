#!/bin/sh
# Run in a clean checkout. Create only our own temporary source directory.
set -eu
dir=$(mktemp -d apps/dashboard/src/probeXXXXXX)
trap 'rm -rf "$dir"' EXIT
probe() {
  pnpm run "$1"
  printf '%s\n' "$2" > "$dir/$3"
  if pnpm run "$1" > "$dir/result" 2>&1 || ! grep -F "$3" "$dir/result"; then
    cat "$dir/result"
    exit 1
  fi
  rm "$dir/$3" "$dir/result"
}
probe lint 'export const invalid = debuggerValue == null ? 1 : 0; debugger;' lint.ts
probe format:check 'export    const bad=0' format.ts
probe typecheck 'export const value: number = "wrong";' type.ts
probe test 'import { expect, test } from "vitest"; test("probe", () => expect(1).toBe(2));' probe.test.ts
