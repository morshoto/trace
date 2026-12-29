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
import { test, expect } from "vitest";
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
