import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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
  const data = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  // Use a human title independently of the key asserted by the CLI.
  writeFileSync(
    join(root, "codex-log.jsonl"),
    data.replace(
      '"id":"harbor"',
      '"id":"harbor","title":"Plan the harbor visit"',
    ),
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
