import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  copyFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { verifyExchange } from "./validation.mjs";
import baseline from "./baseline.json" with { type: "json" };
import { migrate, projection } from "./dashboard.mjs";
import { activity } from "./activity.mjs";
import { cases } from "../v1/replay.mjs";
for (const provider of ["codex", "claude"]) {
  test(
    provider +
      " migrates every legacy dashboard without consent or invented dates",
    () => {
      for (const name of Object.keys(cases)) {
        const path =
          "fixtures/synthetic/v1/golden/" +
          provider +
          "-" +
          name +
          ".dashboard.json";
        const bytes = readFileSync(path, "utf8");
        const input = JSON.parse(bytes);
        const copy = migrate(input);
        assert.deepEqual(copy.review, input.review);
        assert.equal(projection(copy), null);
        assert.equal(activity(copy.review.session).lastActivity, null);
        assert.equal(readFileSync(path, "utf8"), bytes);
      }
    },
  );
  test(
    provider + " independent processes agree without excluded fields",
    () => {
      for (const file of ["contract", "v2"]) {
        const run = (dir) =>
          execFileSync(
            process.execPath,
            [dir + "/examples/" + file + ".mjs", provider],
            { encoding: "utf8" },
          );
        const expected = run("packages/sdk");
        assert.equal(run("apps/dashboard"), expected);
        assert.doesNotMatch(
          expected,
          /PRIVATE A SENTINEL|OTHER B SENTINEL|FAKE_PRIVATE_A|FAKE_OTHER_B|Recorded step/,
        );
      }
    },
  );
}
const fixture = "fixtures/synthetic/v2/codex.json";
for (const [name, mutate] of [
  ["schema drift", null],
  [
    "foreign selection",
    (rows) => {
      rows[3].dashboard.sharing.briefing.session = "codex-debugging";
    },
  ],
  [
    "stale consent",
    (rows) => {
      rows[4].dashboard.sharing.receipt = rows[3].dashboard.sharing.receipt;
      rows[4].dashboard.sharing.state = "approved";
    },
  ],
  [
    "excluded decision",
    (rows) => {
      rows[3].share.items[0].topic =
        rows[3].dashboard.review.decisions[1].rationale;
    },
  ],
  [
    "other session",
    (rows) => {
      rows[3].share.items[0].topic =
        rows[3].second.review.decisions[0].rationale;
    },
  ],
  ["missing output", (rows) => rows.pop()],
])
  test(name + " fails without repair", (t) => {
    const root = mkdtempSync(join(tmpdir(), "exchange-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const file of Object.keys(baseline)) {
      mkdirSync(join(root, dirname(file)), { recursive: true });
      copyFileSync(file, join(root, file));
    }
    verifyExchange(root);
    const path = join(root, mutate ? fixture : "contracts/v2/dashboard.mjs");
    const original = readFileSync(path, "utf8");
    if (mutate) {
      const rows = JSON.parse(original);
      mutate(rows);
      writeFileSync(path, JSON.stringify(rows, null, 2) + "\n");
    } else writeFileSync(path, original.replace("literal(2)", "literal(3)"));
    const changed = readFileSync(path, "utf8");
    assert.notEqual(original, changed);
    assert.throws(() => verifyExchange(root), mutate ? /matrix/ : /schema/);
    assert.equal(readFileSync(path, "utf8"), changed);
  });
test("handoff identifies the synthetic split and integration checkpoint", () => {
  for (const file of ["docs/TRD.md", "contracts/v2/handoff.md"]) {
    const doc = readFileSync(file, "utf8");
    for (const term of [
      "#47",
      "v0.0.4",
      "Team A",
      "Team B",
      "speaker",
      "eligibility",
      "rollback",
    ])
      assert.ok(doc.includes(term), term);
  }
});
