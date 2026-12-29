import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runBrowser } from "./browser.mjs";
import { capture } from "./capture.mjs";

const replay = fileURLToPath(
  new URL("../../../tests/replay/compare.mjs", import.meta.url),
);
for (const provider of ["codex", "claude"]) {
  for (const scenario of ["unevaluated", "unknown_date", "view_only"]) {
    test(`${provider} / ${scenario} agrees and detects one changed speaker`, async () => {
      await runBrowser(1280, "light", async (page) => {
        const value = await capture(page, provider, scenario);
        const dir = mkdtempSync(join(tmpdir(), "trace-compare-"));
        try {
          const path = join(dir, "rendered.json");
          const compare = () =>
            spawnSync(process.execPath, [replay, provider, scenario, path], {
              encoding: "utf8",
              cwd: dir,
              env: { HOME: dir },
              timeout: 30000,
            });
          writeFileSync(path, JSON.stringify(value));
          const match = compare();
          assert.equal(
            match.status,
            0,
            "CLI or SDK disagrees with the browser",
          );
          assert.equal(match.stderr, "");
          assert.deepEqual(JSON.parse(match.stdout), value);
          const copy = structuredClone(value);
          copy.events[0].speaker =
            copy.events[0].speaker === "assistant" ? "developer" : "assistant";
          writeFileSync(path, JSON.stringify(copy));
          const mismatch = compare();
          assert.equal(mismatch.status, 1);
          assert.equal(mismatch.stderr, "comparison failed\n");
          assert.equal(mismatch.stdout, "");
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      });
    });
  }
}
