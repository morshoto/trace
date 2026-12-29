import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { openDashboard } from "../dist/launcher.js";
export async function decisionFixture(t, prepare, picker) {
  const dir = mkdtempSync(join(tmpdir(), "trace-review-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  copyFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    join(root, "codex-log.jsonl"),
  );
  prepare?.(root);
  const run = (command, ...args) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url)),
        command,
        "--cache",
        cache,
        "--root",
        root,
        "--json",
        ...args,
      ],
      { cwd: dir, encoding: "utf8", env: { HOME: dir } },
    );
  assert.ok([0, 3].includes(run("sync").status));
  const { page, close } = await openDashboard(
    cache,
    root,
    true,
    undefined,
    picker,
  );
  page.setDefaultTimeout(6000);
  t.after(close);
  return { page, run, root, cache, close, file: join(root, "codex-log.jsonl") };
}
