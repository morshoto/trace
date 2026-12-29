import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, onTestFinished, expect } from "vitest";
import {
  analyzeSession,
  readCorrections,
  writeCorrection,
  syncSessions,
} from "./index.js";

const key = { provider: "codex" as const, id: "harbor", revision: 2 };
const decisionId = "d_line5_0";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "corrections-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, "cache"),
    file = join(root, "codex-harbor.jsonl");
  mkdirSync(root);
  const src = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  writeFileSync(file, src);
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const read = () => readCorrections(cache, root, key);
  return {
    cache,
    root,
    src,
    sync,
    file,
    read,
    analyze: () => analyzeSession(cache, root, key),
  };
}
test("correct, exclude and undo per decision across independent reads", async () => {
  const { read, analyze, root, cache, src, file } = fixture();
  const original = await analyze();
  const { scope } = await read();
  const edit = { scope, decisionId, expectedRevision: 0 };
  const corrected = await writeCorrection(cache, root, key, {
    ...edit,
    op: "replace",
    text: "  確認した理由 ",
  });
  expect(corrected).toEqual({
    key,
    scope,
    revision: 1,
    entries: [{ decisionId, text: "確認した理由" }],
  });
  expect(await read()).toEqual(corrected);
  const fresh = await analyze();
  expect(fresh.cache).toBe("miss");
  expect(fresh.decisions[0]).toEqual({
    ...original.decisions[0],
    correctedRationale: "確認した理由",
  });
  expect((await analyze()).cache).toBe("hit");
  await writeCorrection(cache, root, key, {
    ...edit,
    expectedRevision: 1,
    op: "exclude",
  });
  expect((await read()).entries).toEqual([
    { decisionId, text: "確認した理由", excluded: true },
  ]);
  const downstream = await analyze();
  expect(downstream.decisions).toEqual(original.decisions.slice(1));
  expect(downstream.verifications).toEqual(original.verifications.slice(1));
  expect(JSON.stringify(downstream)).not.toContain("確認した理由");
  const review = await analyzeSession(cache, root, key, {
    includeExcluded: true,
  });
  expect(review.decisions).toHaveLength(4);
  expect(review.provenance).toMatchObject({
    correctionRevision: 2,
    correctionScope: scope,
  });
  await writeCorrection(cache, root, key, {
    ...edit,
    expectedRevision: 2,
    op: "exclude",
    decisionId: "d_line5_1",
  });
  await writeCorrection(cache, root, key, {
    ...edit,
    expectedRevision: 3,
    op: "undo",
  });
  expect((await analyze()).decisions[0]).toEqual(fresh.decisions[0]);
  await writeCorrection(cache, root, key, {
    ...edit,
    expectedRevision: 4,
    op: "undo",
  });
  expect(await read()).toEqual({
    key,
    scope,
    revision: 5,
    entries: [{ decisionId: "d_line5_1", excluded: true }],
  });
  expect((await analyze()).decisions[0]).toEqual(original.decisions[0]);
  expect(readFileSync(file, "utf8")).toBe(src);
});
test("reject stale, competing and out-of-scope operations without mutating evidence", async () => {
  const { read, root, cache, file, sync, src } = fixture();
  const { scope } = await read();
  const edit = {
    scope,
    decisionId,
    expectedRevision: 0,
    op: "exclude" as const,
  };
  for (const patch of [
    { op: "undo" },
    { op: "replace", text: " " },
    { op: "replace", text: "a".repeat(4001) },
    { op: "exclude", text: "no" },
    { decisionId: "missing" },
    { expectedRevision: 1 },
    { scope: "0".repeat(64) },
  ]) {
    await expect(
      writeCorrection(cache, root, key, { ...edit, ...patch } as typeof edit),
    ).rejects.toThrow();
  }
  const results = await Promise.allSettled([
    writeCorrection(cache, root, key, edit),
    writeCorrection(cache, root, key, edit),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
  await expect(writeCorrection(cache, root, key, edit)).rejects.toThrow();
  await expect(
    readCorrections(cache, root, { ...key, revision: 1 }),
  ).rejects.toThrow();
  writeFileSync(file, src.replaceAll("Later", "Early"));
  await expect(read()).rejects.toThrow();
  sync();
  expect(await read()).toMatchObject({ revision: 0, entries: [] });
  await expect(writeCorrection(cache, root, key, edit)).rejects.toThrow();
  expect((await read()).scope).not.toBe(scope);
});
test("a damaged or linked overlay fails closed", async () => {
  const { read, cache, root, file, src, analyze } = fixture();
  const { scope } = await read();
  await writeCorrection(cache, root, key, {
    scope,
    decisionId,
    expectedRevision: 0,
    op: "exclude",
  });
  const path = join(
    cache,
    readdirSync(cache).find((n) => n.startsWith("corrections-")) ?? "missing",
  );
  writeFileSync(path, "{}");
  await expect(analyze()).rejects.toThrow();
  rmSync(path);
  symlinkSync(file, path);
  await expect(read()).rejects.toThrow();
  expect(readFileSync(file, "utf8")).toBe(src);
});

test("a source change during an edit cannot publish stale corrections", async () => {
  const { read, cache, root, file, src } = fixture();
  const { scope } = await read();
  const pending = writeCorrection(cache, root, key, {
    scope,
    decisionId,
    expectedRevision: 0,
    op: "exclude",
  });
  writeFileSync(file, src.replaceAll("Later", "Early"));
  await expect(pending).rejects.toThrow();
  writeFileSync(file, src);
  expect(await read()).toMatchObject({ revision: 0, entries: [] });
});
test("identical evidence in another workspace does not accept the edit", async () => {
  const first = fixture(),
    second = fixture();
  const { scope } = await first.read();
  expect((await second.read()).scope).not.toBe(scope);
  await expect(
    writeCorrection(second.cache, second.root, key, {
      scope,
      decisionId,
      expectedRevision: 0,
      op: "exclude",
    }),
  ).rejects.toThrow();
  expect((await second.read()).revision).toBe(0);
});

test("only explicit undo can restore an excluded decision", async () => {
  const { cache, root, read, analyze } = fixture();
  const before = await analyze();
  const { scope } = await read();
  const target = { decisionId, scope };
  const excluded = await writeCorrection(cache, root, key, {
    ...target,
    op: "exclude",
    expectedRevision: 0,
  });
  for (const change of [
    { op: "replace", text: "This is not an undo" },
    { op: "exclude" },
  ] as const) {
    await expect(
      writeCorrection(cache, root, key, {
        ...target,
        ...change,
        expectedRevision: 1,
      }),
    ).rejects.toThrow();
    expect(await read()).toEqual(excluded);
    const selected = await analyze();
    expect(selected.decisions).toEqual(before.decisions.slice(1));
    expect(selected.verifications).toEqual(before.verifications.slice(1));
  }
  await writeCorrection(cache, root, key, {
    ...target,
    op: "undo",
    expectedRevision: 1,
  });
  expect((await analyze()).decisions).toEqual(before.decisions);
});
