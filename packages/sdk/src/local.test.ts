import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, vi } from "vitest";
import { localIndex } from "./index.js";

test("minimal snapshots survive restart, interruption and deletion", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const cache = join(dir, ".trace");
  const root = join(dir, "source");
  mkdirSync(root);
  writeFileSync(join(root, "input"), "untouched");
  const first = {
    provider: "codex" as const,
    id: "a",
    revision: 1,
    count: 1,
    startedAt: null,
    lastActivity: null,
  };
  const other = { ...first, provider: "claude" as const };
  const updated = { ...first, revision: 2, count: 2 };
  const index = localIndex(cache, root);
  expect(index.list()).toEqual([]);
  for (let i = 0; i < 2; i++)
    index.replace([{ ...first, ...{ text: "private" } }, other, first]);
  expect(localIndex(cache, root).list()).toEqual([other, first]);
  const file = join(cache, "index.json");
  expect(readFileSync(file, "utf8")).not.toContain("private");
  expect(() =>
    localIndex(cache, root, () => {
      throw Error("interrupt");
    }).replace([updated]),
  ).toThrow();
  expect(index.list()).toEqual([other, first]);
  expect(readdirSync(cache)).toEqual(["index.json"]);
  index.replace([updated, first]);
  expect(index.list()).toEqual([updated]);
  writeFileSync(file, "invalid");
  expect(() => index.list()).toThrow();
  index.replace([first]);
  expect(index.list()).toEqual([first]);
  rmSync(cache, { recursive: true });
  expect(index.list()).toEqual([]);
  expect(() => localIndex(join(root, "cache"), root).replace([])).toThrow();
  symlinkSync(root, cache);
  expect(() => index.replace([])).toThrow();
  expect(readdirSync(root)).toEqual(["input"]);
  expect(readFileSync(join(root, "input"), "utf8")).toBe("untouched");
});

test("canonical roots own both reads and replacements", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const a = join(dir, "a"),
    b = join(dir, "b"),
    cache = join(dir, "cache");
  mkdirSync(a);
  mkdirSync(b);
  const row = {
    provider: "codex" as const,
    id: "onlyA",
    revision: 1,
    count: 1,
    startedAt: null,
    lastActivity: null,
  };
  const index = localIndex(cache, a);
  const stale = localIndex(cache, b);
  index.replace([row]);
  const file = join(cache, "index.json");
  const bytes = readFileSync(file);
  expect(bytes.toString()).not.toContain(a);
  expect(localIndex(cache, a + "/../a/.").list()).toEqual([row]);
  expect(() => localIndex(cache, b).list()).toThrow("source mismatch");
  expect(() => stale.replace([])).toThrow("source mismatch");
  expect(readFileSync(file)).toEqual(bytes);
  const other = localIndex(join(dir, "other"), b);
  other.replace([]);
  expect(other.list()).toEqual([]);
  const alias = join(dir, "alias");
  symlinkSync(a, alias);
  expect(() => localIndex(cache, alias).list()).toThrow();
  writeFileSync(file, JSON.stringify({ version: 1, rows: [row] }));
  expect(() => index.list()).toThrow();
  index.replace([row]);
  expect(localIndex(cache, a).list()).toEqual([row]);
});

test("SDK filesystem failures never return paths", ({ onTestFinished }) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  expect(() => localIndex(cache, root)).toThrow(/^index unavailable$/);
  mkdirSync(root);
  const index = localIndex(cache, root, () => {
    throw Error(dir);
  });
  expect(() => index.replace([])).toThrow(/^index unavailable$/);
  expect(index.list()).toEqual([]);
});
test("filesystem roots cannot be disjoint from their descendants", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  expect(() => localIndex(join(dir, "cache"), "/")).toThrow("unsafe");
  expect(() => localIndex("/", dir)).toThrow("unsafe");
});

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, renameSync: vi.fn(fs.renameSync) };
});
test("first publication also uses one interruptible rename", async ({
  onTestFinished,
}) => {
  const { renameSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const index = localIndex(cache, root);
  vi.mocked(renameSync).mockImplementationOnce(() => {
    throw Error("interrupt");
  });
  expect(() => index.replace([])).toThrow();
  expect(readdirSync(cache)).toEqual([]);
  index.replace([]);
  expect(localIndex(cache, root).list()).toEqual([]);
});
