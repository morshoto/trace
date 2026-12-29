import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { cli, encode, digest } from "./support.mjs";

test("indexed confirmation replay agrees across CLI and worker without wrapper leaks", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-confirmation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const fixture = readFileSync(
    new URL("../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  for (const id of ["harbor", "other", "child", "broken"]) {
    const rows = structuredClone(fixture);
    for (const i of [0, 6]) rows[i].payload.id = id;
    if (id === "other") rows.splice(4, 2);
    if (id === "child") rows[8].agentId = "helper";
    if (id === "broken") rows[4].payload.arguments = "{";
    rows.push({
      type: "response_item",
      payload: {
        type: "message",
        role: "developer",
        content: [{ type: "input_text", text: "OMIT_RULES" }],
      },
    });
    writeFileSync(join(root, "codex-" + id + ".jsonl"), encode(rows));
  }
  const before = digest(root);
  function run(op, ...args) {
    const result = spawnSync(
      process.execPath,
      [cli, op, "--json", "--root", root, "--cache", cache, ...args],
      { env: { HOME: dir }, cwd: dir, encoding: "utf8", timeout: 10000 },
    );
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
    assert.ok(
      !/OMIT_|send_user_message|codex_internal|accepted/.test(result.stdout),
      "excluded data escaped",
    );
    return JSON.parse(result.stdout);
  }
  for (let i = 0; i < 2; i++) assert.equal(run("sync").count, 4);
  const worker = new Worker(
    new URL("../../apps/dashboard/dist/worker.js", import.meta.url),
    { workerData: { root, cache }, env: { HOME: dir } },
  );
  t.after(() => worker.terminate());
  await once(worker, "message");
  const { matchReplies, unmatchedReplies, readReplay } = await import(
    "../../packages/sdk/dist/index.js"
  );
  for (const id of ["harbor", "other", "child", "broken"]) {
    const key = { provider: "codex", id, revision: 2 };
    const item = run(
      "inspect",
      "--provider",
      "codex",
      "--id",
      id,
      "--revision",
      "2",
    );
    worker.postMessage({ id, input: { op: "detail", key } });
    const [{ result }] = await once(worker, "message");
    assert.ok(result.ok);
    assert.ok(
      !/OMIT_|send_user_message|codex_internal|accepted/.test(
        JSON.stringify(result.value),
      ),
    );
    assert.deepEqual(item.log, result.value.log);
    const log = readReplay(key, item.log);
    assert.equal(
      matchReplies(log).filter((a) => a.status === "choice").length,
      id === "harbor" ? 1 : 0,
    );
    assert.equal(unmatchedReplies(log).length, id === "harbor" ? 0 : 3);
  }
  assert.equal(digest(root), before);
});
