import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createSessionBrowser, syncSessions } from "./index.js";

test.for([0, 26, 52])("page across unavailable position %i", async (missing, {
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "paging-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const ids = Array.from(
    { length: 53 },
    (_, i) => "row" + String(i).padStart(2, "0"),
  );
  const path = (id: string) => join(root, "codex-" + id + ".jsonl");
  function write(id: string) {
    writeFileSync(
      path(id),
      [
        {
          type: "session_meta",
          payload: { id, cli_version: "synthetic-1", cwd: "/demo/folder" },
        },
        {
          type: "event_msg",
          timestamp: 0,
          payload: { type: "user_message", message: "確認" },
        },
        {
          type: "response_item",
          timestamp: 3600000,
          payload: {
            type: "function_call",
            call_id: "a",
            name: "exec_command",
            arguments: '{"cmd":"git status"}',
          },
        },
        {
          type: "event_msg",
          timestamp: 3600000,
          payload: {
            type: "exec_command_end",
            call_id: "a",
            command: ["git", "status"],
            exit_code: 0,
          },
        },
      ]
        .map((row) => JSON.stringify(row))
        .join("\n") + "\n",
    );
  }
  ids.forEach(write);
  syncSessions(cache, root, () => {});
  const { search } = createSessionBrowser(cache, root);
  rmSync(path(ids[missing]));
  const base = { limit: 25, facets: true };
  const first = await search(base);
  if (!first.ok) throw Error();
  expect(first.value.cursor).toBeTruthy();
  expect(first.value).toMatchObject({
    partial: true,
    coverage: { indexed: 53, available: 52, unavailable: 1, matched: 52 },
  });
  const directory = first.value.items[0].directory!.key;
  const filtered = { ...base, directory, hour: 1, keyword: "確認" };
  for (const q of [base, filtered]) {
    const page = async (cursor?: string) => {
      const result = await search({ ...q, ...(cursor ? { cursor } : {}) });
      if (!result.ok) throw Error(result.error);
      return result.value;
    };
    const a = await page(),
      b = await page(a.cursor!),
      c = await page(b.cursor!);
    expect([a, b, c].map((x) => x.items.length)).toEqual([25, 25, 2]);
    expect(c.cursor).toBeNull();
    expect([a, b, c].flatMap((x) => x.items.map((r) => r.id))).toEqual(
      ids.filter((_, i) => i !== missing),
    );
    expect(await page(a.cursor!)).toEqual(b);
    expect(await page()).toEqual(a);
  }
  const cursor = first.value.cursor!;
  const stale = { ok: false, error: "stale" };
  expect(await search({ ...filtered, cursor })).toEqual(stale);
  write(ids[missing]);
  rmSync(path(ids[1]));
  expect(await search({ ...base, cursor })).toEqual(stale);
  for (const id of ids) rmSync(path(id), { force: true });
  expect(await search(base)).toMatchObject({
    ok: true,
    value: {
      items: [],
      cursor: null,
      coverage: { unavailable: 53, available: 0 },
    },
  });
  syncSessions(cache, root, () => {});
  expect(await search(base)).toEqual(stale);
});
