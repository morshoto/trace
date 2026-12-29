import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { startWorker } from "../apps/dashboard/dist/launcher.js";

test("built CLI and worker return the same scoped execution summaries", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-ledger-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const fixture = (file) =>
    readFileSync(
      new URL(`../fixtures/synthetic/v3/${file}`, import.meta.url),
      "utf8",
    );
  const source = fixture("codex-ledger.jsonl");
  const file = join(root, "codex-ledger.jsonl");
  writeFileSync(file, source + source);
  const expected = JSON.parse(fixture("executions.json"));
  const run = (command, ...args) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../apps/cli/dist/index.js", import.meta.url)),
        command,
        "--root",
        root,
        "--cache",
        cache,
        "--json",
        ...args,
      ],
      { encoding: "utf8", cwd: dir, env: { HOME: dir } },
    );
  for (let n = 0; n < 2; n++) assert.equal(run("sync").status, 3);
  const inspect = run(
    "inspect",
    "--provider",
    "codex",
    "--id",
    "ledger",
    "--revision",
    "1",
  );
  assert.equal(inspect.status, 0);
  assert.doesNotMatch(
    inspect.stdout,
    /KEY_CANARY|SECRET_ARG|UNKNOWN_CANARY|\/private\/invented/,
  );
  const actual = JSON.parse(inspect.stdout).log.executions;
  assert.deepEqual(actual, expected);
  const worker = await startWorker(cache, root);
  t.after(() => worker.close());
  const key = { provider: "codex", id: "ledger", revision: 1 };
  const result = await worker.request({ op: "detail", key });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.log.executions, expected);
  assert.equal(
    (await worker.request({ op: "detail", key: { ...key, revision: 2 } })).ok,
    false,
  );
  assert.equal(readFileSync(file, "utf8"), source + source);
});
