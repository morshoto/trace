import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import {
  codexReader,
  createSessionBrowser,
  localIndex,
  syncSessions,
} from "./index.js";

const header = (id: number) =>
  JSON.stringify({
    type: "session_meta",
    payload: { id: "demo" + id, cli_version: "synthetic-1" },
  }) + "\n";
const line = JSON.stringify({
  type: "event_msg",
  payload: { type: "user_message", message: "synthetic 🐦" },
});

test("one append reparses one of 1000 files across restarts", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  const spy = vi.spyOn(codexReader, "read");
  onTestFinished(() => {
    spy.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const file = (i: number) => join(root, "codex-" + i + ".jsonl");
  for (let i = 0; i < 1000; i++)
    writeFileSync(file(i), header(i) + line + "\n");
  const run = (dest = cache) => syncSessions(dest, root, () => {});
  const cold = performance.now();
  expect(run()).toEqual({ count: 1000, warnings: 0 });
  const elapsed = performance.now() - cold;
  expect(spy).toHaveBeenCalledTimes(1000);
  spy.mockClear();
  appendFileSync(file(2), line + "\n");
  const warm = performance.now();
  expect(run()).toEqual({ count: 1000, warnings: 0 });
  console.info(
    "1000 files cold/warm ms",
    Math.round(elapsed),
    Math.round(performance.now() - warm),
  );
  expect(spy).toHaveBeenCalledTimes(1);
  expect(
    localIndex(cache, root)
      .list()
      .find((r) => r.id === "demo2")?.count,
  ).toBe(2);
  const saved = readFileSync(join(cache, "index.json"), "utf8");
  expect(saved).not.toContain("synthetic");
  expect(saved).not.toContain(root);
  renameSync(file(2), file(1001));
  writeFileSync(file(3), header(3));
  rmSync(file(4));
  writeFileSync(file(5), header(5005) + line);
  run();
  const clean = join(dir, "clean");
  run(clean);
  expect(localIndex(cache, root).list()).toEqual(
    localIndex(clean, root).list(),
  );
});

test("incomplete tails resume and failed scans preserve the bound snapshot", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace"),
    other = join(dir, "other");
  mkdirSync(root);
  mkdirSync(other);
  const file = join(root, "codex-one.jsonl");
  writeFileSync(file, header(1) + line + "\n");
  const run = () => syncSessions(cache, root, () => {});
  run();
  const rows = () => localIndex(cache, root).list();
  const before = rows();
  appendFileSync(file, line.slice(0, -3));
  expect(run().warnings).toBe(1);
  expect(rows()).toEqual(before);
  appendFileSync(file, line.slice(-3));
  expect(run().warnings).toBe(0);
  expect(rows()[0].count).toBe(2);
  const bytes = () => readFileSync(join(cache, "index.json"));
  const saved = bytes();
  expect(() => syncSessions(cache, other, () => {})).toThrow();
  writeFileSync(join(root, "codex-conflict.jsonl"), header(1) + line);
  expect(() => run()).toThrow();
  expect(bytes()).toEqual(saved);
});

test("multiple incomplete UTF-8 writes reuse the last complete offset", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  const spy = vi.spyOn(codexReader, "read");
  onTestFinished(() => {
    spy.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const file = join(root, "codex-example.jsonl");
  writeFileSync(file, header(1) + line + "\n");
  const run = () => syncSessions(cache, root, () => {});
  run();
  const bytes = Buffer.from(line);
  const split = bytes.indexOf("🐦") + 1;
  appendFileSync(file, bytes.subarray(0, split));
  expect(run().warnings).toBe(1);
  appendFileSync(file, bytes.subarray(split, split + 1));
  expect(run().warnings).toBe(1);
  expect(spy).toHaveBeenCalledTimes(1);
  appendFileSync(file, bytes.subarray(split + 1));
  expect(run().warnings).toBe(0);
  expect(spy).toHaveBeenCalledTimes(2);
  expect(localIndex(cache, root).list()[0].count).toBe(2);
});

test("an in-file identity conflict cannot evict a previously usable session", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const run = () => syncSessions(cache, root, () => {});
  for (const provider of ["codex", "claude"]) {
    const name = provider + "-normal.jsonl";
    writeFileSync(
      join(root, name),
      readFileSync(join("fixtures/synthetic/v1", name)),
    );
  }
  expect(run().count).toBe(2);
  const bytes = () => readFileSync(join(cache, "index.json"));
  const saved = bytes();
  appendFileSync(
    join(root, "claude-normal.jsonl"),
    '\n{"type":"summary","sessionId":"foreign","version":"synthetic-1"}\n',
  );
  expect(() => run()).toThrow("conflict");
  expect(bytes()).toEqual(saved);
});

test("native dated Codex rollouts reach the session browser without renaming", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "sessions"),
    cache = join(dir, "cache");
  const day = join(root, "2026", "12", "30");
  mkdirSync(day, { recursive: true });
  const path = join(
    day,
    "rollout-2026-12-30T09-00-00-00000000-0000-4000-8000-000000000001.jsonl",
  );
  const raw = header(91) + line + "\n";
  writeFileSync(path, raw);
  writeFileSync(join(day, "unrelated.jsonl"), header(92) + line);
  writeFileSync(join(day, "rollout-not-a-session.jsonl"), header(93) + line);
  const run = () => syncSessions(cache, root, () => {});
  expect(run()).toEqual({ count: 1, warnings: 0 });
  expect(run()).toEqual({ count: 1, warnings: 0 });
  const browser = createSessionBrowser(cache, root);
  const page = await browser.search({ limit: 10 });
  if (!page.ok) throw Error("Search failed");
  expect(page.value.items.map((row) => row.id)).toEqual(["demo91"]);
  const { provider, id, revision } = page.value.items[0]!;
  const detail = await browser.inspect({ provider, id, revision });
  expect(detail.ok && detail.value.session.events.length).toBeGreaterThan(0);
  expect(readFileSync(path, "utf8")).toBe(raw);
});

test("an explicitly forked Codex child with embedded parent is isolated, not merged", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const child = {
    type: "session_meta",
    payload: {
      id: "leaf",
      cli_version: "0.169.1",
      source: { subagent: {} },
      forked_from_id: "demo1",
    },
  };
  const parent = header(1).replace("synthetic-1", "0.169.1");
  writeFileSync(join(root, "codex-parent.jsonl"), parent + line);
  const file = join(root, "codex-leaf.jsonl");
  const write = () =>
    writeFileSync(file, JSON.stringify(child) + "\n" + parent + line);
  write();
  expect(syncSessions(cache, root, () => {})).toEqual({
    count: 1,
    warnings: 1,
  });
  expect(
    localIndex(cache, root)
      .list()
      .map((r) => r.id),
  ).toEqual(["demo1"]);
  child.payload.forked_from_id = "other";
  write();
  expect(() => syncSessions(cache, root, () => {})).toThrow("conflict");
});

test("large Codex replays decode by line across revisions and torn writes", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-large.jsonl");
  const tool = (type: string, fields: object) =>
    JSON.stringify({
      type: "response_item",
      payload: { type, call_id: "call", ...fields },
    });
  const lines = [
    header(1).trim(),
    line,
    "invalid",
    "\uFEFF" + line,
    tool("function_call", { name: "echo", arguments: "{}" }),
    tool("function_call_output", { output: "a".repeat(600000) + "🐦" }),
    tool("custom_tool_call", { name: "echo", input: "input" }),
    tool("custom_tool_call_output", { output: "b".repeat(600000) }),
  ];
  const raw = "\uFEFF" + lines.join("\r\n") + "\r\n";
  const next = Buffer.from(
    line +
      "\n" +
      JSON.stringify({
        type: "session_meta",
        payload: { id: "demo1", revision: 2, cli_version: "synthetic-1" },
      }) +
      "\n" +
      line,
  );
  const split = next.indexOf("🐦") + 1;
  writeFileSync(file, raw);
  appendFileSync(file, next.subarray(0, split));
  const decode = vi.spyOn(TextDecoder.prototype, "decode");
  onTestFinished(() => {
    decode.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  });
  for (const complete of [false, true]) {
    if (complete) appendFileSync(file, next.subarray(split));
    syncSessions(cache, root, () => {});
    const browser = createSessionBrowser(cache, root);
    const key = {
      provider: "codex" as const,
      id: "demo1",
      revision: complete ? 2 : 1,
    };
    const expected = codexReader.read(
      raw.slice(1) + next.subarray(0, complete ? next.length : 0).toString(),
    );
    if (!expected.ok) throw Error(expected.error);
    for (let i = 0; i < 2; i++) {
      const result = await browser.inspect(key);
      if (!result.ok) throw Error(result.error);
      expect(result.value.log).toEqual(expected.log);
      expect(result.value.session.events).toEqual(expected.session.events);
      expect(result.value.warnings).toEqual(expected.warnings);
    }
    browser.close();
  }
  expect(
    Math.max(...decode.mock.calls.map(([input]) => input?.byteLength ?? 0)),
  ).toBeLessThan(610000);
});

test("large replay validates UTF-8 and compares complete repeated segments", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-segments.jsonl");
  const segment = header(1) + line + " ".repeat(550000) + "\n";
  const raw = segment + segment + header(1) + line.replace("🐦", "🐟") + "\n";
  writeFileSync(file, raw);
  const run = () => syncSessions(cache, root, () => {});
  expect(run()).toEqual({ count: 1, warnings: 0 });
  const browser = createSessionBrowser(cache, root);
  const key = { provider: "codex" as const, id: "demo1", revision: 2 };
  const replay = await browser.inspect(key);
  expect(replay.ok && replay.value.session.events).toHaveLength(2);
  appendFileSync(file, Buffer.from([0xff, 10]));
  expect(run().warnings).toBe(1);
  expect(await browser.inspect(key)).toEqual({ ok: false, error: "stale" });
  browser.close();
});

test("trailing blank lines do not allocate one view per newline", async () => {
  const { readSource } = await import("./sync.js");
  const raw = header(1) + line;
  const bytes = Buffer.from(raw + "\n\u3000\r\n".repeat(180000));
  let views = 0;
  function track(buffer: Buffer): Buffer {
    const slice = buffer.subarray.bind(buffer);
    buffer.subarray = (start, end) => {
      if (++views >= 1000) throw Error("too many views");
      return track(slice(start, end));
    };
    return buffer;
  }
  expect(readSource("codex", track(bytes))).toEqual(codexReader.read(raw));
  expect(views).toBeLessThan(1000);
});
