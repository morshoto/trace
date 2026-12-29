import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { generate, validate } from "./matrix.mjs";
import { produce } from "../../packages/sdk/examples/v2.mjs";
import { read } from "../../apps/dashboard/examples/v2.mjs";

test("two empty destinations reproduce both tracked matrices", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "matrix-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["one", "two"]) {
    const out = join(dir, name);
    generate(out);
    validate(out);
    assert.deepEqual(readdirSync(out).sort(), ["claude.json", "codex.json"]);
    for (const file of readdirSync(out))
      assert.deepEqual(
        readFileSync(join(out, file)),
        readFileSync(join("fixtures/synthetic/v2", file)),
      );
  }
  validate("fixtures/synthetic/v2");
});
for (const provider of ["codex", "claude"])
  test(provider + " independent private and share outcomes", () => {
    const expected = produce(provider);
    const actual = read(provider);
    assert.deepEqual(actual, expected);
    assert.deepEqual(
      actual.map((r) => r.name),
      [
        "unevaluated",
        "private",
        "draft",
        "approved",
        "revoked",
        "cancelled",
        "failed",
        "view_only",
        "unknown_date",
        "rerun",
        "conflict",
      ],
    );
    assert.deepEqual(
      actual.map((r) => r.score),
      [null, 80, 80, 80, 80, 80, 80, null, 80, 90, null],
    );
    assert.deepEqual(
      actual.map((r) => r.status),
      [
        "unevaluated",
        "complete",
        "complete",
        "complete",
        "complete",
        "cancelled",
        "error",
        "unevaluated",
        "complete",
        "complete",
        "unsupported",
      ],
    );
    assert.deepEqual(
      actual.filter((r) => r.share).map((r) => r.name),
      ["approved"],
    );
    assert.equal(actual[7].capability.tier, "view_only");
    assert.equal(actual[8].activity.lastActivity, null);
    assert.equal(actual[10].capability.tier, "unsupported");
    assert.deepEqual(
      actual[9].points.map((p) => [p.id, p.total]),
      [
        [provider + "-normal", 90],
        [provider + "-debugging", 80],
      ],
    );
    assert.doesNotMatch(
      JSON.stringify(actual),
      /PRIVATE A SENTINEL|OTHER B SENTINEL/,
    );
  });
