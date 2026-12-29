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

test("two workers restart, reject stale editors and isolate private memo-only sessions", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-private-"));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const workers = [];
  t.after(async () => {
    await Promise.all(workers.map((w) => w.close()));
    rmSync(dir, { recursive: true, force: true });
  });
  for (const [source, dest] of [
    ["v1/codex-normal", "codex-b"],
    ["v3/codex-log", "codex-a"],
  ])
    copyFileSync(
      new URL("../../fixtures/synthetic/" + source + ".jsonl", import.meta.url),
      join(root, dest + ".jsonl"),
    );
  const sources = () =>
    ["codex-a", "codex-b"].map((name) =>
      readFileSync(join(root, name + ".jsonl")),
    );
  const original = sources();
  syncSessions(cache, root, () => {});
  const connect = async () => {
    const worker = await startWorker(cache, root);
    workers.push(worker);
    return worker;
  };
  const a = { provider: "codex", id: "harbor", revision: 2 },
    b = { ...a, id: "codex-normal", revision: 1 };
  const first = await connect(),
    second = await connect();
  const read = async (w, key) => {
    const result = await w.request({ op: "read-briefing", key });
    assert.equal(result.ok, true);
    return result.value;
  };
  const save = async (w, key, s, items, memo) =>
    w.request({
      op: "edit-briefing",
      key,
      edit: {
        op: "save",
        generation: s.generation,
        scope: s.draft.scope,
        correctionRevision: s.draft.correctionRevision,
        items,
        memo,
      },
    });
  const initial = await read(first, a),
    concurrent = await read(second, a);
  const items = [
    { decisionId: "d_line5_0", topic: "話題", question: "What changed?" },
  ];
  const latest = await save(first, a, initial, items, "OMIT_A");
  assert.equal(latest.ok, true);
  assert.deepEqual(await save(second, a, concurrent, items, "older"), {
    ok: false,
    error: "conflict",
  });
  assert.deepEqual(await save(second, b, initial, [], "OMIT_A"), {
    ok: false,
    error: "conflict",
  });
  const note = await save(second, b, await read(second, b), [], "メモ B");
  assert.equal(note.ok, true);
  assert.equal(note.value.approvalKey, null);
  assert.deepEqual(note.value.draft.items, []);
  await Promise.all([first.close(), second.close()]);
  const reopened = await connect();
  assert.deepEqual(await read(reopened, a), latest.value);
  assert.deepEqual(await read(reopened, b), note.value);
  const transient = await reopened.request({ op: "briefing", key: a });
  assert.equal(transient.value.memo, "");
  assert.deepEqual(transient.value.items, []);
  const corrected = await reopened.request({
    op: "correct",
    key: a,
    edit: {
      op: "exclude",
      scope: initial.draft.scope,
      decisionId: items[0].decisionId,
      expectedRevision: 0,
    },
  });
  assert.equal(corrected.ok, true);
  const blocked = await read(reopened, a);
  assert.equal(blocked.needsReview, true);
  assert.deepEqual(blocked.blocked, [items[0].decisionId]);
  assert.equal(blocked.approvalKey, null);
  assert.equal(blocked.draft.memo, "OMIT_A");
  assert.deepEqual(await save(reopened, a, blocked, items, "old"), {
    ok: false,
    error: "conflict",
  });
  const removed = await save(reopened, a, blocked, [], "OMIT_A");
  assert.equal(removed.ok, true);
  assert.equal(removed.value.approvalKey, null);
  assert.deepEqual(await read(reopened, b), note.value);
  assert.deepEqual(sources(), original);
});
