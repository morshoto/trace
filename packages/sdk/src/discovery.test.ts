import { createHash } from "node:crypto";
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { discover } from "./index.js";

test("explicit root rejects links, isolates failures and preserves source hashes", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input");
  const warnings: string[] = [];
  const run = (path: string) => [
    ...discover(path, (code) => warnings.push(code)),
  ];
  expect(run("")).toEqual([]);
  expect(run(root)).toEqual([]);
  mkdirSync(root);
  expect(run(root)).toEqual([]);
  const nested = join(root, "codex", "day");
  mkdirSync(nested, { recursive: true });
  const file = join(nested, "a.jsonl");
  const hash = () =>
    createHash("sha256").update(readFileSync(file)).digest("hex");
  writeFileSync(file, "one");
  const before = hash();
  linkSync(file, join(nested, "b.jsonl"));
  writeFileSync(join(root, "claude-x.jsonl"), "two");
  writeFileSync(join(root, "other.jsonl"), "ignored");
  writeFileSync(join(dir, "outside"), "hidden");
  symlinkSync(join(dir, "outside"), join(nested, "c.jsonl"));
  symlinkSync(dir, join(root, "escape"));
  symlinkSync(root, join(dir, "alias"));
  expect(run(join(dir, "alias", "codex"))).toEqual([]);
  const denied = join(nested, "d.jsonl");
  writeFileSync(denied, "hidden");
  chmodSync(denied, 0);
  expect(run(root)).toEqual([
    { provider: "claude", raw: "two" },
    { provider: "codex", raw: "one" },
  ]);
  expect(hash()).toBe(before);
  expect(warnings).toEqual(
    expect.arrayContaining(["missing", "unsafe", "unreadable", "malformed"]),
  );
  expect(run(file)).toEqual([]);
});
