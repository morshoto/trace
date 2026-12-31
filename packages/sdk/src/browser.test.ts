import {
  appendFileSync,
  chmodSync,
  linkSync,
  watch,
  statSync,
  utimesSync,
  renameSync,
  symlinkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import {
  codexReader,
  createSessionBrowser,
  readIndexedSessions,
  syncSessions,
} from "./index.js";

test("pin cursors to their source and invalidate stale workers", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-query-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  function setup(label: string) {
    const root = join(dir, label),
      cache = join(dir, label + "-cache");
    mkdirSync(root);
    for (const id of ["a", "b", "c"]) {
      const data = [
        { type: "session_meta", payload: { id, cli_version: "synthetic-1" } },
        ...[0, 86400000].map((timestamp) => ({
          type: "event_msg",
          timestamp,
          payload: { type: "user_message", message: "demo" },
        })),
      ];
      writeFileSync(
        join(root, "codex-" + id + ".jsonl"),
        data.map((r) => JSON.stringify(r)).join("\n") + "\n",
      );
    }
    syncSessions(cache, root, () => {});
    return { root, cache, ...createSessionBrowser(cache, root) };
  }
  const a = setup("first"),
    b = setup("second");
  const first = await a.search({ limit: 1, keyword: "demo" });
  if (!first.ok || !first.value.cursor) throw Error();
  const next = { limit: 1, keyword: "demo", cursor: first.value.cursor };
  expect(await b.search(next)).toEqual({ ok: false, error: "stale" });
  expect(await a.search({ limit: 10, from: "1970-01-02" })).toMatchObject({
    ok: true,
    value: { items: [] },
  });
  expect(
    await a.search({ limit: 10, from: "1970-01-02", dateMode: "activity" }),
  ).toMatchObject({
    ok: true,
    value: {
      items: readIndexedSessions(a.cache, a.root).map((r) => ({
        id: r.session.id,
      })),
    },
  });
  const file = join(a.root, "codex-a.jsonl");
  appendFileSync(file, "{");
  expect(await a.search(next)).toEqual({ ok: false, error: "stale" });
  syncSessions(a.cache, a.root, () => {});
  expect(await a.inspect({ provider: "codex", id: "a", revision: 1 })).toEqual({
    ok: false,
    error: "stale",
  });
  expect(
    await createSessionBrowser(a.cache, a.root).search({ limit: 10 }),
  ).toMatchObject({ ok: true, value: { partial: true } });
});

test("inspect validates a pinned snapshot once and checks it before and after replay", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-query-"));
  onTestFinished(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "input"),
    cache = join(dir, "cache"),
    index = join(cache, "index.json");
  mkdirSync(root);
  const data =
    JSON.stringify({
      type: "session_meta",
      payload: { id: "last", cli_version: "synthetic-1" },
    }) + "\n";
  const record =
    JSON.stringify({
      type: "event_msg",
      payload: { type: "user_message", message: "invented" },
    }) + "\n";
  writeFileSync(
    join(root, "codex-a.jsonl"),
    data.replace("last", "first") + record + record,
  );
  const file = join(root, "codex-b.jsonl");
  writeFileSync(file, data + record);
  syncSessions(cache, root, () => {});
  const bytes = readFileSync(index, "utf8");
  const parse = vi.spyOn(JSON, "parse");
  const key = { provider: "codex" as const, id: "last", revision: 1 };
  const encode = vi.spyOn(JSON, "stringify");
  const browser = createSessionBrowser(cache, root);
  const snapshots = encode.mock.calls.filter(([value]) =>
    Array.isArray(value) ? value[0]?.summary : value?.files?.[0]?.summary,
  );
  encode.mockRestore();
  expect(snapshots).toHaveLength(1);
  const open = vi.mocked(openSync);
  open.mockClear();
  expect(await browser.inspect(key)).toMatchObject({ ok: true });
  expect(parse.mock.calls.filter(([s]) => s === bytes)).toHaveLength(1);
  expect(
    open.mock.calls.filter(([p]) => String(p).endsWith(".jsonl")),
  ).toHaveLength(1);
  expect(await browser.inspect({ ...key, revision: 2 })).toEqual({
    ok: false,
    error: "conflict",
  });
  const other = join(dir, "other");
  mkdirSync(other);
  expect(() => createSessionBrowser(cache, other)).toThrow("source mismatch");
  const changed = bytes.replace('"count":2', '"count":3');
  expect(changed).not.toEqual(bytes);
  writeFileSync(index, changed);
  open.mockClear();
  expect(await browser.inspect(key)).toEqual({ ok: false, error: "stale" });
  expect(open).not.toHaveBeenCalled();
  writeFileSync(index, bytes);
  const read = codexReader.read;
  vi.spyOn(codexReader, "read").mockImplementationOnce((raw) => {
    writeFileSync(index, changed);
    return read(raw);
  });
  expect(await browser.inspect(key)).toEqual({ ok: false, error: "stale" });
  writeFileSync(index, bytes);
  writeFileSync(file, data + record.replace("invented", "modified"));
  expect(await browser.inspect(key)).toEqual({ ok: false, error: "stale" });
  appendFileSync(file, "{");
  syncSessions(cache, root, () => {});
  expect(await createSessionBrowser(cache, root).inspect(key)).toMatchObject({
    ok: true,
  });
});
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    watch: vi.fn(fs.watch),
    openSync: vi.fn(fs.openSync),
    readFileSync: vi.fn(fs.readFileSync),
  };
});

test("single detail verifies its source first among equal-sized siblings and survives rotation", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "equal-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  const folder = join(root, "codex", "day");
  mkdirSync(folder, { recursive: true });
  const file = (id: string) => join(folder, id + ".jsonl");
  const data = (id: string) =>
    JSON.stringify({
      type: "session_meta",
      payload: { id, cli_version: "synthetic-1" },
    }) + "\n";
  for (const id of ["a", "b", "c"]) writeFileSync(file(id), data(id));
  syncSessions(cache, root, () => {});
  const browser = createSessionBrowser(cache, root);
  const key = { provider: "codex" as const, id: "c", revision: 1 };
  const open = vi.mocked(openSync);
  open.mockClear();
  expect(await browser.inspect(key)).toMatchObject({ ok: true });
  expect(
    open.mock.calls.filter(([p]) => String(p).endsWith(".jsonl")),
  ).toHaveLength(1);
  writeFileSync(file("c"), data("z"));
  expect(await browser.inspect(key)).toEqual({ ok: false, error: "stale" });
  writeFileSync(file("0"), data("c"));
  expect(await browser.inspect(key)).toMatchObject({ ok: true });
});

test("warm worker projections validate watched inputs without rereading unchanged bodies", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "watched-"));
  const root = join(dir, "source"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const path = join(root, "codex-a.jsonl"),
    other = join(root, "codex-b.jsonl");
  const record = (id: string) =>
    JSON.stringify({
      type: "session_meta",
      payload: { id, cli_version: "synthetic-1" },
    }) + "\n";
  writeFileSync(path, record("a"));
  writeFileSync(other, record("b"));
  syncSessions(cache, root, () => {});
  writeFileSync(join(root, "codex-0-unrelated.jsonl"), " ".repeat(4096));
  const browser = createSessionBrowser(cache, root, { watchSources: true });
  onTestFinished(() => {
    browser.close?.();
    rmSync(dir, { recursive: true, force: true });
  });
  const reads = vi.mocked(readFileSync);
  const bodies = () =>
    reads.mock.calls.filter(([file]) => typeof file === "number").length;
  reads.mockClear();
  expect(await browser.stats({ facets: true })).toMatchObject({
    ok: true,
    value: { sessions: 2 },
  });
  expect(bodies()).toBe(2);
  reads.mockClear();
  const search = () => browser.search({ facets: true, limit: 25 });
  expect(await search()).toMatchObject({
    ok: true,
    value: { coverage: { available: 2 } },
  });
  expect(bodies()).toBe(0);
  expect(
    browser.verifySource({ provider: "codex", id: "a", revision: 1 }),
  ).toBe(true);
  expect(bodies()).toBe(0);
  const original = statSync(path);
  writeFileSync(path, record("x"));
  utimesSync(path, original.atime, original.mtime);
  expect(await search()).toMatchObject({
    ok: true,
    value: { coverage: { available: 1, unavailable: 1 } },
  });
  writeFileSync(path, record("a"));
  expect(await search()).toMatchObject({
    ok: true,
    value: { coverage: { available: 2 } },
  });
  renameSync(other, join(root, "codex-renamed.jsonl"));
  expect(await search()).toMatchObject({
    ok: true,
    value: { coverage: { available: 2 } },
  });
  rmSync(path);
  symlinkSync(join(root, "codex-renamed.jsonl"), path);
  expect(await search()).toMatchObject({
    ok: true,
    value: { coverage: { available: 1 } },
  });
});

test("ambiguous hard links and unavailable watches always rehash", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "watch-fallback-"));
  const root = join(dir, "root"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-a.jsonl");
  writeFileSync(
    file,
    JSON.stringify({
      type: "session_meta",
      payload: { id: "a", cli_version: "synthetic-1" },
    }) + "\n",
  );
  const alias = join(dir, "alias");
  linkSync(file, alias);
  syncSessions(cache, root, () => {});
  const browser = createSessionBrowser(cache, root, { watchSources: true });
  onTestFinished(() => {
    browser.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const check = async () => {
    vi.mocked(readFileSync).mockClear();
    expect(await browser.stats({})).toMatchObject({
      ok: true,
      value: { sessions: 1 },
    });
    expect(
      vi
        .mocked(readFileSync)
        .mock.calls.filter(([path]) => typeof path === "number"),
    ).toHaveLength(1);
  };
  await check();
  await check();
  rmSync(alias);
  vi.mocked(watch).mockImplementationOnce(() => {
    throw Error("watch unavailable");
  });
  await check();
  await check();
  const watcher = vi.mocked(watch).mock.results.at(-1)?.value;
  watcher.emit("error", Error("watch lost"));
  await check();
});

test("warm details require listable directories through the source root", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "watch-permission-"));
  const root = join(dir, "root"),
    cache = join(dir, "cache"),
    parent = join(root, "nested"),
    leaf = join(parent, "child");
  mkdirSync(leaf, { recursive: true });
  writeFileSync(
    join(leaf, "codex-a.jsonl"),
    JSON.stringify({
      type: "session_meta",
      payload: { id: "a", cli_version: "synthetic-1" },
    }) + "\n",
  );
  syncSessions(cache, root, () => {});
  const browser = createSessionBrowser(cache, root, { watchSources: true });
  onTestFinished(() => {
    browser.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const key = { provider: "codex", id: "a", revision: 1 } as const;
  const check = async (count: number) => {
    expect(await browser.stats({})).toMatchObject({
      ok: true,
      value: { sessions: count },
    });
    expect(browser.verifySource(key)).toBe(count === 1);
  };
  await check(1);
  for (const directory of [leaf, parent, root]) {
    const mode = statSync(directory).mode;
    try {
      chmodSync(directory, 0o111);
      if (process.getuid?.() === 0) continue;
      expect(browser.verifySource(key)).toBe(false);
      await check(0);
    } finally {
      chmodSync(directory, mode);
    }
    await check(1);
  }
});
