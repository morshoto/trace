import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  rmSync,
  renameSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import {
  readBriefing,
  editBriefing,
  BriefingConflict,
  writeCorrection,
  syncSessions,
  type BriefingState,
  type Key,
} from "./index.js";
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});
const a = { provider: "codex", id: "harbor", revision: 2 } as const;
const b = { ...a, id: "codex-normal", revision: 1 };
const memo = "  私的なメモ\nOMIT_MEMO  ";
const items = [2, 0].map((i) => ({
  decisionId: `d_line5_${i}`,
  topic: `Topic ${i}`,
  question: `  聞きたいこと ${i}？  `,
}));
function stamp(s: BriefingState) {
  return {
    generation: s.generation,
    scope: s.draft.scope,
    correctionRevision: s.draft.correctionRevision,
  };
}
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-notes-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-a.jsonl");
  const src = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  writeFileSync(file, src);
  writeFileSync(
    join(root, "codex-b.jsonl"),
    readFileSync(
      new URL(
        "../../../fixtures/synthetic/v1/codex-normal.jsonl",
        import.meta.url,
      ),
    ),
  );
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const read = (key: Key = a) => readBriefing(cache, root, key);
  const save = (s: BriefingState, edits = items, note = memo, key: Key = a) =>
    editBriefing(cache, root, key, {
      op: "save",
      ...stamp(s),
      items: edits,
      memo: note,
    });
  const discard = (s: BriefingState) =>
    editBriefing(cache, root, a, { op: "discard", ...stamp(s) });
  return { read, save, discard, cache, root, file, src, sync };
}

test("reopen ordered edits, preserve memo bytes and keep another session private", async () => {
  const { read, save, file, src, cache } = setup();
  const empty = await read();
  expect(empty).toMatchObject({
    generation: 0,
    saved: false,
    approvalKey: null,
    blocked: [],
    needsReview: false,
    draft: { key: a, items: [], memo: "" },
  });
  const first = await save(empty);
  expect(first.generation).toBe(1);
  expect(first.saved).toBe(true);
  expect(first.approvalKey).toMatch(/^[a-f0-9]{64}$/);
  expect(first.draft.items).toMatchObject(items);
  expect(first.draft.memo).toEqual(memo);
  expect(JSON.stringify(first.draft.items)).not.toContain("OMIT_MEMO");
  expect(first.draft.items.map((i) => i.source.item)).toEqual([2, 0]);
  const blank = await read(b);
  expect(blank.draft.memo).toBe("");
  const note = await save(blank, [], "秘密", b);
  expect(note).toMatchObject({
    saved: true,
    approvalKey: null,
    draft: { memo: "秘密", items: [] },
  });
  await expect(save(first, [], memo, b)).rejects.toBeInstanceOf(
    BriefingConflict,
  );
  expect(await read()).toEqual(first);
  expect(await read(b)).toEqual(note);
  expect(readFileSync(file, "utf8")).toEqual(src);
  for (const f of readdirSync(cache).filter((f) => f.startsWith("briefings-")))
    expect(statSync(join(cache, f)).mode & 0o777).toBe(0o600);
});

test("two editing clients, reordered content and discard cannot revive an approval", async () => {
  const { read, save, discard } = setup();
  const first = await save(await read());
  const second = await read();
  const outcomes = await Promise.allSettled([
    save(first, [...items].reverse()),
    save(second, [items[0]], "edit"),
  ]);
  expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
  expect(outcomes.find((o) => o.status === "rejected")?.reason).toBeInstanceOf(
    BriefingConflict,
  );
  const latest = await read();
  expect(latest.generation).toBe(2);
  expect(latest.approvalKey).not.toEqual(first.approvalKey);
  await expect(discard(second)).rejects.toBeInstanceOf(BriefingConflict);
  expect(await read()).toEqual(latest);
  const removed = await discard(latest);
  expect(removed).toMatchObject({
    saved: false,
    generation: 3,
    draft: { memo: "", items: [] },
    approvalKey: null,
  });
  expect(await read()).toEqual(removed);
  const restored = await save(removed);
  expect(restored.approvalKey).not.toEqual(first.approvalKey);
  expect(restored.generation).toBe(4);
});

test("corrections block stale attempts and keep user edits recoverable until explicit review", async () => {
  const { cache, root, read, save } = setup();
  const prior = await save(await read());
  const edit = { scope: prior.draft.scope, decisionId: items[0].decisionId };
  await writeCorrection(cache, root, a, {
    ...edit,
    expectedRevision: 0,
    op: "replace",
    text: "private update",
  });
  await expect(save(prior)).rejects.toBeInstanceOf(BriefingConflict);
  const changed = await read();
  expect(changed).toMatchObject({
    needsReview: true,
    approvalKey: null,
    blocked: [],
    draft: { correctionRevision: 1, memo, items },
  });
  const reviewed = await save(changed);
  expect(reviewed.approvalKey).not.toBe(prior.approvalKey);
  await writeCorrection(cache, root, a, {
    ...edit,
    expectedRevision: 1,
    op: "exclude",
  });
  const blocked = await read();
  expect(blocked).toMatchObject({
    needsReview: true,
    approvalKey: null,
    blocked: [edit.decisionId],
    draft: { memo, items },
  });
  await expect(save(blocked)).rejects.toThrow();
  expect(await read()).toEqual(blocked);
  await writeCorrection(cache, root, a, {
    ...edit,
    expectedRevision: 2,
    op: "undo",
  });
  const undone = await read();
  expect(undone).toMatchObject({
    blocked: [],
    needsReview: true,
    approvalKey: null,
  });
  expect((await save(undone)).needsReview).toBe(false);
});

test("rename interruption and corrupt storage preserve prior bytes and reject unsafe saves", async () => {
  const { read, save, cache } = setup();
  const first = await save(await read());
  const path = join(cache, `briefings-${first.draft.scope}.json`);
  const bytes = readFileSync(path);
  vi.mocked(renameSync).mockImplementationOnce(() => {
    throw Error("OMIT_IO");
  });
  await expect(save(first, [], "different")).rejects.toThrow(
    /^Private briefing unavailable$/,
  );
  expect(readFileSync(path)).toEqual(bytes);
  expect(await read()).toEqual(first);
  expect(
    readdirSync(cache).some((f) => f.endsWith(".tmp") || f.endsWith(".lock")),
  ).toBe(false);
  writeFileSync(path, "OMIT_CORRUPT");
  await expect(read()).rejects.toThrow(/^Private briefing unavailable$/);
  await expect(save(first)).rejects.toThrow(/^Private briefing unavailable$/);
  expect(readFileSync(path, "utf8")).toBe("OMIT_CORRUPT");
});

test("a new revision or same-key source replacement never inherits notes or approval", async () => {
  const { read, save, file, src, sync } = setup();
  const first = await save(await read());
  writeFileSync(file, src.replace("When?", "Time?"));
  await expect(read()).rejects.toThrow();
  await expect(save(first)).rejects.toBeInstanceOf(BriefingConflict);
  sync();
  expect(await read()).toMatchObject({
    saved: false,
    approvalKey: null,
    draft: { items: [], memo: "" },
  });
  await expect(save(first)).rejects.toBeInstanceOf(BriefingConflict);
  writeFileSync(file, src.replace('"revision":2', '"revision":3'));
  sync();
  expect(await read({ ...a, revision: 3 })).toMatchObject({
    saved: false,
    approvalKey: null,
    draft: { memo: "" },
  });
  await expect(read()).rejects.toThrow();
  await expect(save(first)).rejects.toBeInstanceOf(BriefingConflict);
});

test("reject implicit, unselected, foreign, blank, duplicate and injected topic data", async () => {
  const { read, save } = setup();
  const empty = await read();
  for (const invalid of [
    [items[0], items[0]],
    [{ ...items[0], decisionId: "bogus" }],
    [{ ...items[0], question: " " }],
    [{ ...items[0], memo: "OMIT_PRIVATE" }],
  ]) {
    await expect(save(empty, invalid)).rejects.toThrow();
  }
  await expect(save(empty, [], "  ")).rejects.toThrow();
  expect(await read()).toEqual(empty);
});
