import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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

test("dashboard bundles local browser assets", () => {
  const base = "apps/dashboard/dist/web/";
  const html = readFileSync(base + "index.html", "utf8");
  assert.match(html, /id="root"/);
  assert.doesNotMatch(html, /https?:|\/\//);
  const script = html.match(/src="(\.\/assets\/[^"]+\.js)"/);
  assert.ok(script);
  const bundle = readFileSync(base + script[1], "utf8");
  assert.match(bundle, /Synthetic/);
  assert.doesNotMatch(bundle, /node:fs|__vite-browser-external|\.jsonl/);
});

test("the shipped dashboard omits catalog and test modules", () => {
  const root = "apps/dashboard/dist/";
  for (const file of readdirSync(root, { recursive: true })) {
    if (file.startsWith("qa/")) continue;
    assert.doesNotMatch(file, /\.(?:stories|test)\.|storybook/i);
    if (!file.endsWith(".js")) continue;
    const source = readFileSync(root + file, "utf8");
    assert.doesNotMatch(
      source,
      /@storybook\/|storybook\/test|@testing-library\/|Pages\/NotFound|Long recovery label/,
    );
  }
});
