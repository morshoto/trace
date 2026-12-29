#!/bin/sh
set -eu
grep -q 'MIT License' LICENSE
grep -q '2026-12-29' docs/distribution.md
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const dir of [".", "apps/cli", "apps/dashboard", "packages/sdk"]) {
  const pkg = JSON.parse(readFileSync(dir + "/package.json"));
  assert.equal(pkg.private, true);
  assert.equal(pkg.bin, undefined);
  assert.ok(!pkg.license || pkg.license === "MIT");
}
JS
grep -Fq 'issuecomment-8181509105' docs/distribution.md
grep -Fq 'Retain MIT' docs/distribution.md
grep -Fq 'Use `trace-mentor` for the npm package and CLI executable' docs/distribution.md
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pkg=JSON.parse(readFileSync("apps/cli/package.json"));
assert.equal(pkg.license, "MIT");
assert.equal(pkg.name, "trace-mentor");
JS
