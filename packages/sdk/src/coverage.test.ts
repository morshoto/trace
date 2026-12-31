import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createSessionBrowser, syncSessions } from "./index.js";

test("Overview excludes only unavailable inputs and recovers on sync", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "coverage-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "claude-a.jsonl");
  const repair = () =>
    writeFileSync(
      file,
      JSON.stringify({
        type: "assistant",
        sessionId: "a",
        version: "2.1.231",
        uuid: "a",
        parentUuid: null,
        timestamp: 0,
        message: {
          role: "assistant",
          usage: { input_tokens: 3, output_tokens: 2 },
          content: [{ type: "text", text: "Example" }],
        },
      }) + "\n",
    );
  repair();
  for (const id of ["a", "b"])
    writeFileSync(
      join(root, "codex-" + id + ".jsonl"),
      [
        {
          type: "session_meta",
          payload: { id, cli_version: "synthetic-1", cwd: "/example/" + id },
        },
        {
          type: "event_msg",
          timestamp: 0,
          payload: { type: "user_message", message: "demo" },
        },
        {
          type: "event_msg",
          timestamp: 86400000,
          payload: { type: "user_message", message: "resumed" },
        },
      ]
        .map((r) => JSON.stringify(r))
        .join("\n") + "\n",
    );
  const sync = () => syncSessions(cache, root, () => {});
  expect(sync().count).toBe(3);
  const browser = createSessionBrowser(cache, root);
  rmSync(file);
  const result = await browser.stats({ facets: true, from: "1970-01-02" });
  expect(result).toMatchObject({
    ok: true,
    value: {
      sessions: 2,
      events: 2,
      tokens: null,
      coverage: {
        version: 1,
        indexed: 3,
        available: 2,
        unavailable: 1,
        partial: 0,
        matched: 2,
      },
    },
  });
  if (!result.ok) throw Error();
  const directory = result.value.workspace!.directories[0].key;
  expect(
    await browser.stats({ facets: true, directory, provider: "codex" }),
  ).toMatchObject({
    ok: true,
    value: {
      sessions: 1,
      events: 2,
      coverage: { indexed: 2, unavailable: 0, matched: 1 },
      workspace: { directories: [{ key: directory }] },
    },
  });
  expect(await browser.stats({ provider: "claude" })).toMatchObject({
    ok: true,
    value: {
      sessions: 0,
      tokens: null,
      coverage: { indexed: 1, available: 0, unavailable: 1 },
    },
  });
  expect(
    await browser.stats({ provider: "codex", from: "1970-01-03" }),
  ).toMatchObject({
    ok: true,
    value: { sessions: 0, coverage: { available: 2, matched: 0 } },
  });
  repair();
  sync();
  expect(await createSessionBrowser(cache, root).stats({})).toMatchObject({
    ok: true,
    value: { sessions: 3, tokens: 5, coverage: { unavailable: 0, matched: 3 } },
  });
  rmSync(file);
  sync();
  expect(await browser.stats({})).toEqual({ ok: false, error: "stale" });
});

test("invalid pinned bytes cannot masquerade as an empty workspace", ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "invalid-pin-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  syncSessions(cache, root, () => {});
  for (const bytes of ["{", "null", '{"version":99}']) {
    writeFileSync(join(cache, "index.json"), bytes);
    expect(() => createSessionBrowser(cache, root)).toThrow("invalid cache");
  }
});
