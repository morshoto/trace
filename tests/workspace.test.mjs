import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("workspace packages stay private", () => {
  for (const dir of [".", "apps/cli", "apps/dashboard", "packages/sdk"]) {
    assert.equal(
      JSON.parse(readFileSync(`${dir}/package.json`)).private,
      true,
      dir,
    );
  }
});

for (const app of ["cli", "dashboard"]) {
  test(`${app} resolves the built SDK`, async () => {
    const entry = await import(`../apps/${app}/dist/index.js`);
    assert.equal(entry.project, "Trace");
  });
}
