import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPairs, consume, Dashboard, fixtureDir } from "./golden.mjs";
import { cases } from "./replay.mjs";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
for (const provider of ["codex", "claude"])
  for (const name of Object.keys(cases)) {
    const id = provider + "-" + name;
    test(id + " dashboard and share match approved snapshots", () => {
      const { dashboard, share } = consume(fixtureDir, provider, name);
      assert.deepEqual(
        dashboard,
        read(join(fixtureDir, "golden", id + ".dashboard.json")),
      );
      assert.deepEqual(
        share,
        read(join(fixtureDir, "golden", id + ".share.json")),
      );
      assert.equal(dashboard.review.session.events.length, cases[name]);
      assert.equal(
        dashboard.state,
        ["pending", "error", "empty", "insufficient"].includes(name)
          ? name
          : "normal",
      );
      assert.doesNotMatch(JSON.stringify(share), /FAKE_PRIVATE_A|FAKE_OTHER_B/);
      if (name === "sensitive")
        assert.match(JSON.stringify(dashboard), /FAKE_PRIVATE_A/);
      if (dashboard.state === "normal") assert.ok(share.items.length);
      else assert.equal(share, null);
    });
  }
test("dashboard blocks a mismatched status or revoked receipt", () => {
  const { dashboard } = consume(fixtureDir, "codex", "normal");
  assert.throws(() => Dashboard.parse({ ...dashboard, state: "error" }));
  assert.throws(() => Dashboard.parse({ ...dashboard, approval: null }));
  assert.throws(() =>
    Dashboard.parse({
      ...dashboard,
      briefing: { ...dashboard.briefing, session: "foreign" },
    }),
  );
});
test("regeneration cannot overwrite a previous pair", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const dest = join(dir, "golden");
  createPairs(fixtureDir, dest);
  const file = join(dest, "codex-normal.share.json");
  const before = readFileSync(file);
  assert.throws(() => createPairs(fixtureDir, dest), /EEXIST/);
  assert.deepEqual(readFileSync(file), before);
});
