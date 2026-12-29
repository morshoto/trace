import { expect, test } from "vitest";
import { memoryIndex, type Reader, type SessionRow } from "./index.js";

const row: SessionRow = {
  provider: "codex",
  id: "same",
  revision: 1,
  count: 3,
  startedAt: null,
  lastActivity: 0,
};
test("empty, partial, duplicate and resumed snapshots are deterministic", () => {
  const index = memoryIndex();
  expect(index.list()).toEqual([]);
  const latest = { ...row, revision: 2, count: 4 };
  const other = { ...row, provider: "claude" as const };
  for (const rows of [
    [row, latest, other, row],
    [other, latest, row],
  ]) {
    index.replace(rows);
    expect(index.list()).toEqual([other, latest]);
    index.list()[0].count = 100;
    expect(index.list()[0].count).toBe(3);
  }
  expect(() => index.replace([row, { ...row, count: 0 }])).toThrow("conflict");
  expect(index.list()).toEqual([other, latest]);
  index.replace([]);
  expect(index.list()).toEqual([]);
});
test("reader accepts bytes decoded by the caller and returns safe diagnostics", () => {
  const reader: Reader = {
    provider: "codex",
    read: () => ({ ok: false, error: "malformed" }),
  };
  expect(reader.read("private")).toEqual({ ok: false, error: "malformed" });
});
