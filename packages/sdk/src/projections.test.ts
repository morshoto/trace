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
import { test, expect, vi } from "vitest";
import {
  syncSessions,
  readIndexedSessions,
  sessionStats,
  createSessionBrowser,
  codexReader,
  claudeReader,
} from "./index.js";

test("sync projects only changed records and warm pages never replay histories", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "project-"));
  onTestFinished(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  for (const name of ["v1/claude-normal.jsonl", "v3/codex-facets.jsonl"]) {
    writeFileSync(
      join(root, name.slice(3)),
      readFileSync(join("fixtures/synthetic", name)),
    );
  }
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const codex = vi.spyOn(codexReader, "read"),
    claude = vi.spyOn(claudeReader, "read");
  async function check() {
    const inputs = readIndexedSessions(cache, root);
    codex.mockClear();
    claude.mockClear();
    const browser = createSessionBrowser(cache, root);
    for (const filters of [
      {},
      { from: "2026-03-08" },
      { to: "2026-03-07" },
      { from: "2099-01-01" },
    ]) {
      const query = { ...filters, facets: true };
      const expected = sessionStats(inputs, query);
      const result = await browser.stats(query);
      if (!result.ok) throw Error(result.error);
      const { coverage, ...actual } = result.value;
      expect(actual).toEqual(expected);
      expect(coverage?.available).toBe(inputs.length);
    }
    const page = await browser.search({ facets: true, limit: 1 });
    if (!page.ok) throw Error();
    if (page.value.cursor)
      expect(
        await browser.search({
          facets: true,
          limit: 1,
          cursor: page.value.cursor,
        }),
      ).toMatchObject({ ok: true, value: { items: [{ provider: "codex" }] } });
    expect(
      await browser.search({ facets: true, limit: 1, hour: 5 }),
    ).toMatchObject({ ok: true });
    expect(codex).not.toHaveBeenCalled();
    expect(claude).not.toHaveBeenCalled();
  }
  await check();
  const file = join(root, "codex-facets.jsonl"),
    rotated = join(root, "codex-rotated.jsonl");
  renameSync(file, rotated);
  sync();
  expect(codex).not.toHaveBeenCalled();
  appendFileSync(
    rotated,
    '\n{"type":"event_msg","timestamp":"2026-03-10T00:00:00Z","payload":{"type":"user_message","message":"PRIVATE_SENTINEL"}}\n{',
  );
  sync();
  expect(codex).toHaveBeenCalledTimes(1);
  expect(claude).not.toHaveBeenCalled();
  await check();
  rmSync(join(root, "claude-normal.jsonl"));
  sync();
  await check();
  const path = join(cache, "index.json");
  const bytes = readFileSync(path, "utf8");
  expect(bytes).not.toMatch(/PRIVATE_SENTINEL|EXCLUDED/);
  rmSync(cache, { recursive: true });
  sync();
  expect(readFileSync(path, "utf8")).toBe(bytes);
  await check();
});

test("skip impossible keywords, verify hits and rebuild v3 checkpoints", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "summary-"));
  onTestFinished(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "input"),
    cache = join(dir, "cache"),
    index = join(cache, "index.json");
  mkdirSync(root);
  for (const id of ["a", "b", "c"])
    writeFileSync(
      join(root, "codex-" + id + ".jsonl"),
      [
        {
          type: "session_meta",
          payload: { id, cli_version: "synthetic-1", cwd: "/EXCLUDED/team" },
        },
        {
          type: "event_msg",
          timestamp: 0,
          payload: {
            type: "user_message",
            message: id === "a" ? "Café 確認 Sentinel" : "ordinary",
          },
        },
      ]
        .map((r) => JSON.stringify(r))
        .join("\n") + "\n",
    );
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const bytes = readFileSync(index, "utf8");
  const { files, binding } = JSON.parse(bytes);
  for (const file of files) delete file.summary;
  writeFileSync(index, JSON.stringify({ version: 3, binding, files }));
  expect(() => createSessionBrowser(cache, root)).toThrow();
  expect(() => readIndexedSessions(cache, root)).toThrow();
  sync();
  expect(readFileSync(index, "utf8")).toBe(bytes);
  expect(bytes).not.toMatch(/EXCLUDED|Sentinel|ordinary|Café/);
  const spy = vi.spyOn(codexReader, "read");
  const browser = createSessionBrowser(cache, root);
  const search = (keyword: string) =>
    browser.search({ keyword, limit: 25, facets: true });
  const first = await search("SENTINEL");
  expect(first).toMatchObject({ ok: true, value: { items: [{ id: "a" }] } });
  expect(spy).toHaveBeenCalledTimes(1);
  if (!first.ok) throw Error();
  first.value.directories![0].label = "MUTATED";
  expect(JSON.stringify(await search("sentinel"))).not.toContain("MUTATED");
  expect(spy).toHaveBeenCalledTimes(1);
  for (const q of ["cafe\u0301", "確認", "é"])
    expect(await search(q)).toMatchObject({
      ok: true,
      value: { items: [{ id: "a" }] },
    });
  const prior = spy.mock.calls.length;
  expect(await search("sentinel")).toMatchObject({
    ok: true,
    value: { items: [{ id: "a" }] },
  });
  expect(spy).toHaveBeenCalledTimes(prior);
  rmSync(join(root, "codex-a.jsonl"));
  expect(await search("é")).toMatchObject({ ok: true, value: { items: [] } });
  writeFileSync(index, bytes.replace('"team"', '"fake"'));
  expect(() => createSessionBrowser(cache, root)).toThrow();
  expect(() => readIndexedSessions(cache, root)).toThrow();
});

test("extended years remain undated without blocking other sessions", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "years-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  for (const [id, timestamp] of [
    ["valid", 0],
    ["extended", 1730000000000000],
    ["negative", -1730000000000000],
  ] as const) {
    writeFileSync(
      join(root, "codex-" + id + ".jsonl"),
      [
        { type: "session_meta", payload: { id, cli_version: "synthetic-1" } },
        {
          type: "event_msg",
          timestamp,
          payload: { type: "user_message", message: "hello" },
        },
        {
          type: "response_item",
          timestamp,
          payload: {
            type: "function_call",
            name: "exec_command",
            call_id: "a",
            arguments: JSON.stringify({ cmd: "git status" }),
          },
        },
      ]
        .map((x) => JSON.stringify(x))
        .join("\n") + "\n",
    );
  }
  expect(syncSessions(cache, root, () => {}).count).toBe(3);
  const browser = createSessionBrowser(cache, root);
  expect(await browser.stats({ facets: true })).toMatchObject({
    ok: true,
    value: { sessions: 3, unknownDates: 4, events: 6 },
  });
  expect(
    await browser.stats({ facets: true, from: "1970-01-01", to: "1970-01-01" }),
  ).toMatchObject({
    ok: true,
    value: { sessions: 1, unknownDates: 0, events: 2 },
  });
  const all = await browser.search({ limit: 25 });
  if (!all.ok) throw Error(all.error);
  for (const row of all.value.items) {
    const time = row.id === "valid" ? 0 : null;
    expect(row).toMatchObject({ startedAt: time, lastActivity: time });
  }
  const overview = await browser.stats({});
  if (!overview.ok) throw Error(overview.error);
  expect(overview.value.recent[0].id).toBe("valid");
  for (const dateMode of [undefined, "activity"] as const) {
    const result = await browser.search({
      limit: 25,
      to: "1970-01-01",
      dateMode,
    });
    if (!result.ok) throw Error(result.error);
    expect(result.value.items.map((row) => row.id)).toEqual(["valid"]);
  }
});

test("large facet reads overlap verification without mixing concurrent filters", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "large-"));
  onTestFinished(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = (id: string) => join(root, `codex-${id}.jsonl`);
  const ids = [..."abcdefghijklmnopqrstuvwxyz"];
  for (const id of ids) {
    writeFileSync(
      file(id),
      JSON.stringify({
        type: "session_meta",
        payload: {
          id,
          cli_version: "synthetic-1",
          padding: "x".repeat(300000),
        },
      }) +
        "\n" +
        JSON.stringify({
          type: "event_msg",
          payload: {
            type: "user_message",
            message: id === "a" ? "first" : "second",
          },
        }) +
        "\n",
    );
  }
  syncSessions(cache, root, () => {});
  const browser = createSessionBrowser(cache, root);
  const filters: { provider: "codex" | "claude" } = { provider: "codex" };
  const page: { limit: number; facets: boolean; hour?: number } = {
    limit: 25,
    facets: true,
  };
  const originalStats = browser.stats(filters),
    originalPage = browser.search(page);
  filters.provider = "claude";
  page.hour = 1;
  const nextStats = browser.stats(filters),
    nextPage = browser.search(page);
  expect(await originalStats).toMatchObject({
    ok: true,
    value: { sessions: 26 },
  });
  expect(await originalPage).toMatchObject({
    ok: true,
    value: { coverage: { matched: 26 } },
  });
  expect(await nextStats).toMatchObject({ ok: true, value: { sessions: 0 } });
  expect(await nextPage).toMatchObject({
    ok: true,
    value: { coverage: { matched: 0 } },
  });
  const digest = vi.spyOn(crypto.subtle, "digest");
  const query = (keyword: string) =>
    browser.search({ facets: true, limit: 25, keyword });
  const a = query("first");
  expect(digest.mock.calls.length).toBeGreaterThan(1);
  expect(digest.mock.calls.length).toBeLessThanOrEqual(24);
  const [one, two] = await Promise.all([a, query("second")]);
  expect(one).toMatchObject({ ok: true, value: { items: [{ id: "a" }] } });
  expect(two).toMatchObject({
    ok: true,
    value: { items: ids.slice(1).map((id) => ({ id })) },
  });
  writeFileSync(
    file("a"),
    readFileSync(file("a"), "utf8").replace("first", "third"),
  );
  expect(await query("first")).toMatchObject({
    ok: true,
    value: { items: [], coverage: { unavailable: 1 } },
  });
  const pending = browser.stats({ facets: true });
  syncSessions(cache, root, () => {});
  expect(await pending).toEqual({ ok: false, error: "stale" });
});
