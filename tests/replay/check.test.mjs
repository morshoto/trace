import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

for (const provider of ["codex", "claude"]) {
  for (const name of ["unevaluated", "unknown_date", "view_only"]) {
    test(provider + " " + name + " rejects a single speaker mismatch", (t) => {
      const dir = mkdtempSync(join(tmpdir(), "trace-check-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const run = (...args) =>
        spawnSync(
          process.execPath,
          [
            fileURLToPath(new URL("compare.mjs", import.meta.url)),
            provider,
            name,
            ...args,
          ],
          { encoding: "utf8", cwd: dir, env: { HOME: dir } },
        );
      const result = run();
      assert.equal(result.status, 0);
      assert.equal(result.stderr, "");
      assert.doesNotMatch(
        result.stdout,
        /boundary|SENTINEL|text|PRIVATE|\.jsonl/,
      );
      const row = JSON.parse(result.stdout);
      assert.equal(row.provider, provider);
      assert.deepEqual(
        row.events.map((e) => e.time),
        name === "unknown_date" ? [null, null, null] : [0, 1, 1],
      );
      assert.equal(
        row.capability.reason,
        name === "view_only" ? "version" : "reviewed",
      );
      const path = join(dir, "copy.json");
      writeFileSync(path, result.stdout);
      assert.equal(run(path).status, 0);
      row.events[0].speaker = "unknown";
      writeFileSync(path, JSON.stringify(row));
      const negative = run(path);
      assert.equal(negative.status, 1);
      assert.equal(negative.stderr, "comparison failed\n");
    });
  }
}
