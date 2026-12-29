import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "vitest";
import {
  syncSessions,
  createSessionBrowser,
  readIndexedSessions,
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
