import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDashboard } from "../dist/launcher.js";

const cli = fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url));
export async function fixture(t, empty = false, multi = false) {
  const dir = mkdtempSync(join(tmpdir(), "trace-overview-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  if (!empty)
    for (const provider of multi ? ["codex"] : ["codex", "claude"]) {
      const name = `${provider}-normal.jsonl`;
      const rows = readFileSync(
        new URL(`../../../fixtures/synthetic/v1/${name}`, import.meta.url),
        "utf8",
      )
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s));
      if (provider === "codex")
        rows[0].payload.title = "Review boundary conditions";
      rows[1].timestamp = 0;
      rows[2].timestamp = 86400000;
      if (multi) {
        rows[2].timestamp = Date.UTC(1970, 1, 1);
        for (let i = 1; i < 10000; i++)
          rows.push({
            ...rows[1],
            payload: { ...rows[1].payload, message: "Synthetic event " + i },
          });
      }
      if (provider === "claude")
        rows[1].message.usage = { input_tokens: 0, output_tokens: 0 };
      writeFileSync(
        join(root, name),
        rows.map((r) => JSON.stringify(r)).join("\n"),
      );
    }
  function run(command, ...args) {
    const result = spawnSync(
      process.execPath,
      [cli, command, "--root", root, "--cache", cache, "--json", ...args],
      { encoding: "utf8", env: { HOME: dir } },
    );
    assert.equal(result.status, 0);
    return JSON.parse(result.stdout);
  }
  run("sync");
  const app = await openDashboard(cache, root, true);
  t.after(() => app.close());
  app.page.setDefaultTimeout(5000);
  return { page: app.page, run, root, cache, close: app.close };
}
