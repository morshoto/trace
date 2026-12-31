import {
  appendFileSync,
  chmodSync,
  renameSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { vi, expect, test } from "vitest";
import { createClient, type Key } from "../../../contracts/v2/client.mjs";
import {
  createSessionBrowser,
  syncSessions,
  claudeReader,
  codexReader,
  type SessionQuery,
} from "../../../packages/sdk/src/index.js";
import * as sync from "../../../packages/sdk/src/sync.js";
import { workerDetails, dispatch } from "./bridge.js";

const records = [claudeReader, codexReader].map((reader) => {
  const replay = reader.read(
    readFileSync(
      new URL(
        `../../../fixtures/synthetic/v1/${reader.provider}-normal.jsonl`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
  if (!replay.ok) throw Error("fixture");
  return replay;
});
const browser = {
  async search({ cursor }: SessionQuery) {
    const {
      activity: { id, provider, revision, startedAt, lastActivity },
      session,
    } = records[cursor ? 1 : 0];
    return {
      ok: true as const,
      value: {
        items: [
          {
            id,
            provider,
            revision,
            startedAt,
            lastActivity,
            count: session.events.length,
          },
        ],
        cursor: cursor ? null : "snapshot2",
        partial: false,
      },
    };
  },
  async inspect(key: Key) {
    const match = records.find(
      ({ session }) =>
        session.id === key.id && session.provider === key.provider,
    );
    if (!match) return { ok: false as const, error: "missing" as const };
    if (match.session.revision !== key.revision)
      return { ok: false as const, error: "conflict" as const };
    return { ok: true as const, value: match };
  },
};

test("read-only bridge agrees with both pages and private scopes of the v2 double", async () => {
  const client = createClient();
  for (const request of [
    { op: "list" },
    { op: "list", cursor: "snapshot2" },
  ] as const) {
    const page = await client(request);
    if (!page.ok) throw Error("double");
    expect(await dispatch(browser, request)).toEqual(page);
    const key = page.value.items[0];
    const detail = await client({ op: "detail", key });
    if (!detail.ok) throw Error("double");
    const { activity, capability } = detail.value;
    expect(await dispatch(browser, { op: "detail", key })).toMatchObject({
      ok: true,
      value: { key, activity, capability },
    });
    for (const invalid of [
      { ...key, revision: 2 },
      { ...key, id: "foreign" },
    ]) {
      expect(await dispatch(browser, { op: "detail", key: invalid })).toEqual(
        await client({ op: "detail", key: invalid }),
      );
    }
  }
});

test("reject root overrides, unexpected operations, stale results and malformed keys", async () => {
  const key = { provider: "claude", id: "claude-normal", revision: 1 };
  for (const request of [
    null,
    { op: "export" },
    { op: "list", root: "other" },
    { op: "detail", key: { ...key, root: "other" } },
    { op: "detail", key: { ...key, revision: 0 } },
    { op: "search", query: { root: "other", limit: 10 } },
  ]) {
    expect(await dispatch(browser, request)).toEqual({
      ok: false,
      error: "invalid",
    });
  }
  const wrong = {
    ...browser,
    inspect: async () => ({ ok: true as const, value: records[1] }),
  };
  expect(await dispatch(wrong, { op: "detail", key })).toEqual({
    ok: false,
    error: "conflict",
  });
});

test("review is key scoped and rejects client-supplied analysis or overlays", async () => {
  const key: Key = { provider: "codex", id: "test", revision: 1 };
  const review = async () => ({ ok: true as const, value: { key, items: [] } });
  expect(await dispatch({ ...browser, review }, { op: "review", key })).toEqual(
    await review(),
  );
  for (const request of [
    { op: "review", key, cache: "input" },
    { op: "review", key, links: [] },
    { op: "review", key: { ...key, revision: 0 } },
  ])
    expect(await dispatch({ ...browser, review }, request)).toEqual({
      ok: false,
      error: "invalid",
    });
  expect(
    await dispatch(
      { ...browser, review },
      { op: "review", key: { ...key, revision: 2 } },
    ),
  ).toMatchObject({ ok: false, error: "conflict" });
});

test("correction writes bind a decision and scope without exposing paths", async () => {
  const key = { provider: "codex", id: "example", revision: 2 } as const;
  const scope = "a".repeat(64);
  const edit = {
    decisionId: "d_line5_0",
    op: "replace",
    text: "Evening",
    expectedRevision: 0,
    scope,
  };
  let calls = 0;
  const client = {
    ...browser,
    save: async () => {
      calls++;
      return {
        ok: true as const,
        value: { key, scope, revision: 1, entries: [] },
      };
    },
  };
  for (const bad of [
    { ...edit, path: "file" },
    { ...edit, text: "  " },
    { ...edit, op: "undo" },
    { ...edit, expectedRevision: -1 },
  ])
    expect(await dispatch(client, { op: "correct", key, edit: bad })).toEqual({
      ok: false,
      error: "invalid",
    });
  expect(calls).toBe(0);
  expect(await dispatch(client, { op: "correct", key, edit })).toMatchObject({
    ok: true,
    value: { revision: 1 },
  });
  expect(calls).toBe(1);
  expect(
    await dispatch(client, {
      op: "correct",
      key: { ...key, revision: 5 },
      edit,
    }),
  ).toEqual({ ok: false, error: "conflict" });
});
test("derived command counts come from the scoped execution ledger", async () => {
  const raw = readFileSync(
    new URL(
      "../../../fixtures/synthetic/v3/codex-ledger.jsonl",
      import.meta.url,
    ),
    "utf8",
  );
  const data = codexReader.read(raw);
  if (!data.ok) throw Error("fixture");
  const key = { provider: "codex", id: "ledger", revision: 1 };
  expect(
    await dispatch(
      { ...browser, inspect: async () => ({ ok: true, value: data }) },
      { op: "detail", key },
    ),
  ).toMatchObject({
    ok: true,
    value: {
      commandCounts: ["cat", "git", "rg"].map((name) => ({
        name,
        count: 1,
        heuristic: 1,
      })),
    },
  });
});
test("match only supported confirmations before sending scoped evidence", async () => {
  const record = codexReader.read(
    readFileSync(
      new URL(
        "../../../fixtures/synthetic/v3/codex-log.jsonl",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  if (!record.ok) throw Error("fixture");
  const result = await dispatch(
    { ...browser, inspect: async () => ({ ok: true, value: record }) },
    { op: "detail", key: { provider: "codex", id: "harbor", revision: 2 } },
  );
  expect(result).toMatchObject({
    ok: true,
    value: {
      answers: [
        {
          selected: 1,
          status: "choice",
          reply: { event: "line9", item: 1, time: 6 },
        },
        { status: "ambiguous", selected: null },
        { status: "free-text", selected: null },
        { status: "pending", reply: null },
      ],
    },
  });
});

test("evaluation forwards only bound requests and refuses cross-session history", async () => {
  const key = { provider: "codex" as const, id: "codex-normal", revision: 1 };
  const input = { op: "evaluation", key, action: { type: "open" } };
  let calls = 0;
  const client = {
    ...browser,
    evaluation: async () => {
      calls++;
      return { ok: true as const, value: { key, choices: [], reports: [] } };
    },
  };
  expect((await dispatch(client, input)).ok).toBe(true);
  for (const action of [
    { type: "open", profileFile: "omitted" },
    { type: "run", slot: "team" },
    { type: "cancel", job: "wrong" },
    { type: "weights", id: "missing", weights: { x: 2 } },
  ]) {
    expect((await dispatch(client, { ...input, action })).ok).toBe(false);
  }
  expect(calls).toBe(1);
  expect(
    (await dispatch(client, { ...input, key: { ...key, revision: 2 } })).ok,
  ).toBe(false);
});

import { historyExample } from "../qa/skill-example.js";
import type { RunRecord } from "./evaluation.js";

test("the history bridge admits only citation-free projections of earlier revisions of the same session", async () => {
  const run = historyExample();
  const key = { ...run.key, revision: 3 };
  const input = { op: "evaluation", key, action: { type: "open" } };
  const check = async (row: RunRecord) =>
    (
      await dispatch(
        {
          ...browser,
          evaluation: async () => ({
            ok: true,
            value: { key, choices: [], reports: [row] },
          }),
        },
        input,
      )
    ).ok;
  const earlier = {
    ...run,
    evidenceAvailable: false,
    report: {
      ...run.report,
      metrics: run.report.metrics.map((m) => ({ ...m, evidence: [] })),
    },
  };
  expect(await check(earlier)).toBe(true);
  expect(await check(run)).toBe(false);
  expect(await check({ ...earlier, report: run.report })).toBe(false);
  expect(await check({ ...earlier, report: { ...earlier.report, key } })).toBe(
    false,
  );
  expect(
    await check({
      ...earlier,
      key: { ...run.key, id: "foreign" },
      report: null,
      scores: null,
    }),
  ).toBe(false);
  expect(
    await check({
      ...earlier,
      key: { ...run.key, revision: 4 },
      report: null,
      scores: null,
    }),
  ).toBe(false);
  const altered = structuredClone(earlier);
  if (!altered.scores) throw Error();
  altered.scores.metrics[0].evidence[0].revision = 3;
  expect(await check(altered)).toBe(false);
});

test("preview accepts a job and evaluator but never browser-supplied scope", async () => {
  const key = { provider: "codex" as const, id: "A", revision: 1 };
  const preview = {
    type: "preview",
    slot: "team",
    evaluator: "codex",
    job: crypto.randomUUID(),
  };
  const client = {
    ...browser,
    evaluation: async () => ({
      ok: true as const,
      value: { key, choices: [], reports: [] },
    }),
  };
  const send = (action: unknown) =>
    dispatch(client, { op: "evaluation", key, action });
  expect((await send(preview)).ok).toBe(true);
  for (const extra of [
    { payload: {} },
    { destination: "elsewhere" },
    { confirmation: "a".repeat(64) },
    { approvalKey: "sharing" },
    { evaluator: "other" },
  ])
    expect((await send({ ...preview, ...extra })).ok).toBe(false);
});

test("worker reuses two verified details and revokes both", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "detail-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-a.jsonl");
  const raw = readFileSync("fixtures/synthetic/v1/codex-normal.jsonl", "utf8");
  writeFileSync(file, raw);
  for (const suffix of ["second", "third"])
    writeFileSync(
      join(root, "codex-" + suffix + ".jsonl"),
      raw.replaceAll("codex-normal", suffix),
    );
  syncSessions(cache, root, () => {});
  const local = createSessionBrowser(cache, root);
  const inspect = vi.spyOn(local, "inspect");
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const memo = workerDetails(local);
  const key = { provider: "codex", id: "codex-normal", revision: 1 };
  const get = () =>
    dispatch(local, { op: "detail", key }, memo).then((r) =>
      structuredClone(r),
    );
  const first = await get();
  expect(first.ok).toBe(true);
  expect(await get()).toEqual(first);
  expect(inspect).toHaveBeenCalledTimes(1);
  expect(
    await dispatch(local, { op: "detail", key: { ...key, root } }, memo),
  ).toEqual({ ok: false, error: "invalid" });
  const other = {
    ...local,
    inspect: async () => ({ ok: false, error: "missing" }) as const,
  };
  expect(await dispatch(other, { op: "detail", key }, memo)).toEqual({
    ok: false,
    error: "missing",
  });
  const select = (id: string) =>
    dispatch(local, { op: "detail", key: { ...key, id } }, memo);
  expect((await select("second")).ok).toBe(true);
  expect(await get()).toEqual(first);
  expect(inspect).toHaveBeenCalledTimes(2);
  expect((await select("third")).ok).toBe(true);
  expect((await select("second")).ok).toBe(true);
  expect(inspect).toHaveBeenCalledTimes(4);
  memo.clear();
  inspect.mockClear();
  expect(await get()).toEqual(first);
  // Simulate a blocked worker whose eviction callback has not fired yet.
  const clock = vi
    .spyOn(performance, "now")
    .mockReturnValue(performance.now() + 30001);
  expect(await get()).toEqual(first);
  expect(inspect).toHaveBeenCalledTimes(2);
  clock.mockRestore();
  inspect.mockClear();
  vi.advanceTimersByTime(30000);
  expect(await get()).toEqual(first);
  expect(inspect).toHaveBeenCalledTimes(1);
  inspect.mockClear();
  memo.clear();
  const pending = get();
  memo.clear();
  expect(await pending).toEqual(first);
  expect(await get()).toEqual(first);
  expect(inspect).toHaveBeenCalledTimes(2);
  writeFileSync(file, raw.replace("codex-normal", "codex-other1"));
  expect(await get()).toEqual({ ok: false, error: "stale" });
  writeFileSync(file, raw);
  expect(await get()).toEqual(first);
  expect(inspect).toHaveBeenCalledTimes(3);
  writeFileSync(file, raw + "\n");
  syncSessions(cache, root, () => {});
  expect(await get()).toEqual({ ok: false, error: "stale" });
});

test("expired A/B/A reconstructs from a verified source and rejects changes", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "expiry-"));
  const root = join(dir, "source"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-a.jsonl");
  const raw = readFileSync("fixtures/synthetic/v1/codex-normal.jsonl", "utf8");
  writeFileSync(file, raw);
  writeFileSync(
    join(root, "codex-b.jsonl"),
    raw.replaceAll("codex-normal", "other"),
  );
  syncSessions(cache, root, () => {});
  const browser = createSessionBrowser(cache, root, { watchSources: true });
  const hash = vi.spyOn(sync, "hash");
  const inspect = vi.spyOn(browser, "inspect");
  vi.useFakeTimers();
  const memo = workerDetails(browser);
  onTestFinished(() => {
    memo.clear();
    browser.close();
    hash.mockRestore();
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });
  const key = { provider: "codex" as const, id: "codex-normal", revision: 1 };
  const read = (id = key.id) => memo.read({ ...key, id });
  const first = await read();
  expect(first.ok).toBe(true);
  expect((await read("other")).ok).toBe(true);
  expect(hash).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(30001);
  expect(memo.encoded(first)).toBeUndefined();
  const reopened = await read();
  expect(reopened).toEqual(first);
  expect(reopened).not.toBe(first);
  expect(inspect).toHaveBeenCalledTimes(3);
  expect(hash).toHaveBeenCalledTimes(2);
  memo.clear();
  expect(memo.encoded(reopened)).toBeUndefined();
  expect(await read()).toEqual(first);
  expect(inspect).toHaveBeenCalledTimes(4);
  const stale = { ok: false, error: "stale" };
  vi.advanceTimersByTime(30001);
  appendFileSync(file, "\n");
  expect(await read()).toEqual(stale);
  writeFileSync(file, raw);
  expect(await read()).toEqual(first);
  vi.advanceTimersByTime(30001);
  renameSync(file, join(dir, "old"));
  writeFileSync(file, raw.replaceAll("codex-normal", "codex-change"));
  expect(await read()).toEqual(stale);
  writeFileSync(file, raw);
  expect(await read()).toEqual(first);
  if (process.getuid?.() !== 0) {
    vi.advanceTimersByTime(30001);
    chmodSync(file, 0);
    try {
      expect(await read()).toEqual(stale);
    } finally {
      chmodSync(file, 0o600);
    }
  }
  expect(await read()).toEqual(first);
  vi.advanceTimersByTime(30001);
  renameSync(root, join(dir, "old-root"));
  mkdirSync(root);
  writeFileSync(file, raw.replaceAll("codex-normal", "codex-change"));
  expect(await read()).toEqual(stale);
});
