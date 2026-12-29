import test from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  cpSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validate } from "./validation.mjs";
import pkg from "../../package.json" with { type: "json" };
test("one validation command gates builds and CI", () => {
  assert.match(pkg.scripts.contracts, /validation.mjs/);
  assert.match(pkg.scripts.build, /^pnpm contracts &&/);
  const workflow = readFileSync(
    new URL("../../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /  contracts:\n[\s\S]*run: pnpm contracts/);
});
const base = "fixtures/synthetic/v1/";
const golden = base + "golden/codex-normal.";
function addPrivateField(s) {
  return JSON.stringify({ ...JSON.parse(s), raw: true });
}
test("private field probe targets parsed root with existing keys", () => {
  const input = '{"items":[{"topic":"{ keep }"}],"raw":false}';
  assert.deepEqual(JSON.parse(addPrivateField(input)), {
    ...JSON.parse(input),
    raw: true,
  });
});
for (const [name, file, mutate, reason] of [
  [
    "raw drift",
    base + "codex-normal.jsonl",
    (s) => s + " ",
    /codex-normal.jsonl/,
  ],
  [
    "schema drift",
    "contracts/v1/session.mjs",
    (s) => s.replace("literal(1)", "literal(2)"),
    /session.mjs/,
  ],
  [
    "foreign reference",
    golden + "dashboard.json",
    (s) => s.replace('"event": "line3"', '"event": "bad"'),
    /review.decisions.0.event/,
  ],
  ["private field", golden + "share.json", addPrivateField, /share.json.*raw/],
  [
    "changed expected topic",
    golden + "share.json",
    (s) => s.replace("Review", "Overwrite"),
    /share.json.*items.0.topic/,
  ],
  [
    "unapproved projection",
    base + "golden/codex-empty.share.json",
    () =>
      JSON.stringify({
        version: 1,
        items: [{ topic: "New", question: "Why?" }],
      }),
    /codex-empty.share.json/,
  ],
  [
    "extra output",
    base + "golden/unapproved.json",
    () => "{}",
    /unapproved.json/,
  ],
]) {
  test("reject " + name + " without repairs", (t) => {
    const root = mkdtempSync(join(tmpdir(), "contract-"));
    t.after(() => rmSync(root, { recursive: true }));
    for (const dir of ["fixtures", "contracts"])
      cpSync(dir, join(root, dir), { recursive: true });
    const path = join(root, file);
    const changed = mutate(
      name === "extra output" ? "" : readFileSync(path, "utf8"),
    );
    writeFileSync(path, changed);
    assert.throws(() => validate(root), reason);
    assert.equal(readFileSync(path, "utf8"), changed);
  });
}
