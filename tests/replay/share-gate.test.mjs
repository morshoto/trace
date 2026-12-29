import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { startWorker } from "../../apps/dashboard/dist/launcher.js";
import { syncSessions } from "../../packages/sdk/dist/index.js";

test("only current presentation receipts cross the worker, even on restart or switch", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-approved-"));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-a.jsonl");
  copyFileSync(
    new URL("../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    file,
  );
  const original = readFileSync(file);
  syncSessions(cache, root, () => {});
  const worker = await startWorker(cache, root);
  const clean = await startWorker(cache, root);
  t.after(async () => {
    await Promise.all([worker.close(), clean.close()]);
    rmSync(dir, { recursive: true, force: true });
  });
  const key = { provider: "codex", id: "harbor", revision: 2 };
  const send = (action, w = worker, k = key) =>
    w.request({ op: "share", key: k, action });
  const ok = async (action) => {
    const r = await send(action);
    assert.equal(r.ok, true);
    assert.equal(r.value.type, action.type);
    return r.value;
  };
  const { choices } = await ok({ type: "options" });
  const item = { topic: "再検討", question: "What changed?" };
  const selection = {
    format: "presentation",
    items: [{ token: choices[0].token, ...item }],
  };
  const { preview } = await ok({ type: "preview", selection });
  assert.deepEqual(preview.projection, { version: 1, items: [item] });
  const approve = { type: "approve", preview };
  assert.equal((await send({ ...approve, memo: "OMIT" })).ok, false);
  const { receipt } = await ok(approve);
  const present = { type: "present", receipt };
  assert.deepEqual((await ok(present)).projection, preview.projection);
  assert.deepEqual((await ok(present)).projection, preview.projection);
  assert.equal((await send(present, clean)).ok, false);
  assert.equal(
    (await send(present, worker, { ...key, id: "other" })).ok,
    false,
  );
  assert.equal(
    (await send(present, worker, { ...key, revision: 3 })).ok,
    false,
  );
  assert.equal(
    (await send({ type: "revoke" }, worker, { ...key, revision: 1 })).ok,
    true,
  );
  assert.equal((await send(present)).ok, false);
  assert.equal((await send(approve)).ok, false);
  const page = await ok({
    type: "preview",
    selection: { ...selection, format: "html" },
  });
  const html = await ok({ type: "approve", preview: page.preview });
  assert.equal(
    (await send({ type: "present", receipt: html.receipt })).ok,
    false,
  );
  assert.deepEqual(readFileSync(file), original);
});
