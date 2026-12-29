import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { dashboardExample } from "../../apps/dashboard/examples/contract.mjs";
import { sdkExample } from "../../packages/sdk/examples/contract.mjs";
for (const provider of ["codex", "claude"]) {
  test(provider + " SDK and UI processes agree independently", () => {
    const results = ["packages/sdk", "apps/dashboard"].map((dir) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [dir + "/examples/contract.mjs", provider],
          { encoding: "utf8" },
        ),
      ),
    );
    assert.deepEqual(results[0], results[1]);
    assert.deepEqual(results[0], {
      id: provider + "-normal",
      events: 3,
      total: 80,
      coverage: 0.6,
      topics: ["Review the normal choice"],
    });
  });
}
test("dashboard rejects forged share input", () => {
  const dashboard = JSON.parse(
    readFileSync("fixtures/synthetic/v1/golden/codex-normal.dashboard.json"),
  );
  assert.throws(
    () =>
      dashboardExample(dashboard, {
        version: 1,
        items: [{ topic: "Changed", question: "Why?" }],
      }),
    /projection/,
  );
});
test("SDK rejects unknown input", () => assert.throws(() => sdkExample("bad")));
test("technical design covers roadmap and links resolve", () => {
  const doc = readFileSync("docs/TRD.md", "utf8");
  for (const term of [
    "F1",
    "F2",
    "F3",
    "F4",
    "F5",
    "F6",
    "F7",
    "AC1",
    "AC2",
    "AC3",
    "AC4",
    "AC5",
    "AC6",
    "Team A",
    "Team B",
    "pnpm contracts",
    "v0.0.4",
    "ADR",
    "approval",
  ])
    assert.ok(doc.includes(term), term);
  for (const [, path] of doc.matchAll(/\]\(([^)#]+)\)/g))
    if (!path.startsWith("https:"))
      assert.ok(existsSync(resolve("docs", path)), path);
});

test("handoff identifies the frozen baseline and joint review record", () => {
  const doc = readFileSync("docs/TRD.md", "utf8");
  assert.match(doc, /baseline\.json/);
  assert.match(doc, /github\.com\/morshoto\/trace\/pull\/39/);
  for (const path of [
    "docs/TRD.md",
    "contracts/v1/session.md",
    "contracts/v1/handoff.md",
  ]) {
    assert.doesNotMatch(
      readFileSync(path, "utf8"),
      /candidate for joint review|approval remains pending|candidate pending both teams/i,
    );
  }
});
