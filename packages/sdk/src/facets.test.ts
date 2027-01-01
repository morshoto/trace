import { expect, test } from "vitest";
import { codexReader } from "./index.js";
function read(cwd?: string, title?: string) {
  const result = codexReader.read(
    [
      {
        type: "session_meta",
        payload: { id: "demo", cli_version: "synthetic-1", cwd, title },
      },
      {
        type: "event_msg",
        timestamp: 0,
        payload: { type: "user_message", message: "入力" },
      },
    ]
      .map((r) => JSON.stringify(r))
      .join("\n") + "\n",
  );
  if (!result.ok) throw Error("fixture");
  return result;
}
test("project opaque stable directory keys and only recorded safe titles", () => {
  const a = read("/fiction/ancestor-a/資料", "予定");
  const b = read("/fiction/ancestor-b/資料", "/private/UNSAFE");
  expect(a.log?.directory?.label).toBe("資料");
  expect(a.log?.directory?.key).toMatch(/^dir_[0-9a-f]{64}$/);
  expect(read("/fiction/ancestor-a/資料/").log?.directory).toEqual(
    a.log?.directory,
  );
  expect(a.log?.directory?.key).not.toBe(b.log?.directory?.key);
  expect(a).toMatchObject({ title: "予定" });
  expect(JSON.stringify([a, b])).not.toMatch(/ancestor|UNSAFE/);
  for (const cwd of [undefined, "/", "../relative", "/bad\u202eabc", "/a/.."])
    expect(read(cwd).log?.directory).toBeNull();
});

import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  appendFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  createSessionBrowser,
  syncSessions,
  sessionStats,
  readIndexedSessions,
} from "./index.js";
test("compose UTC execution hour and permitted search before paging", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "facet-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const path = (id: string) => join(root, "codex-" + id + ".jsonl");
  for (const id of ["a", "b", "c"]) {
    const rows = [
      {
        type: "session_meta",
        payload: {
          id,
          cli_version: "synthetic-1",
          cwd: id === "c" ? undefined : "/ancestor-" + id + "/same",
          title: id === "a" ? "記録" : undefined,
        },
      },
      {
        type: "event_msg",
        timestamp: "2026-03-07T23:59:00Z",
        payload: { type: "user_message", message: "Café" },
      },
      {
        type: "response_item",
        payload: {
          type: "message",
          role: "developer",
          content: [{ type: "input_text", text: "EXCLUDED" }],
        },
      },
      {
        type: "response_item",
        payload: {
          type: "function_call",
          name: "request_user_input_async",
          call_id: "q",
          arguments: JSON.stringify({
            questions: [{ question: "確認", options: [{ label: "実行" }] }],
          }),
        },
      },
      {
        type: "event_msg",
        payload: {
          type: "user_message",
          message:
            '<send_user_message_question_reply>[{"questionItemId":["request_user_input_async","q",0],"question":"確認","answer":"保留"}]</send_user_message_question_reply>',
        },
      },
      {
        type: "event_msg",
        timestamp: "2026-03-08T00:01:00Z",
        payload: {
          type: "exec_command_end",
          call_id: "finished",
          command: ["git"],
        },
      },
      {
        type: "event_msg",
        timestamp: "2026-03-08T00:02:00Z",
        payload: {
          type: "token_count",
          info: { total_token_usage: { output_tokens: 2 } },
        },
      },
    ];
    writeFileSync(
      path(id),
      rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
    );
  }
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const { search } = createSessionBrowser(cache, root);
  const filter = {
    limit: 1,
    hour: 0,
    from: "2026-03-08",
    to: "2026-03-08",
    provider: "codex" as const,
  };
  const page = await search(filter);
  if (!page.ok) throw Error(page.error);
  expect(page.value.cursor).toBeTruthy();
  const dirs = page.value.directories;
  if (!dirs || !page.value.cursor) throw Error("Expected facets and cursor");
  expect(new Set(dirs.map((d) => d.label)).size).toBe(3);
  expect(JSON.stringify(page)).not.toMatch(/ancestor|EXCLUDED/);
  for (const keyword of ["cafe\u0301", "確認", "実行", "保留"])
    expect(
      await search({ ...filter, keyword, directory: "unknown" }),
    ).toMatchObject({
      value: {
        items: [
          { id: "c", label: "Café", labelSource: "derived", executionCount: 1 },
        ],
      },
    });
  for (const keyword of ["EXCLUDED", "questionItemId", "[omitted]"])
    expect(await search({ limit: 2, keyword })).toMatchObject({
      value: { items: [], cursor: null },
    });
  expect(await search({ ...filter, hour: 1 })).toMatchObject({
    value: { items: [] },
  });
  expect(await search({ ...filter, hour: 24 })).toMatchObject({
    error: "invalid",
  });
  expect(
    await search({ ...filter, hour: 1, cursor: page.value.cursor }),
  ).toMatchObject({ error: "stale" });
  const inputs = readIndexedSessions(cache, root);
  const stats = sessionStats([...inputs, ...inputs], {
    facets: true,
    from: filter.from,
    to: filter.to,
  });
  expect(stats.workspace?.hours.map((b) => [b.hour, b.count])).toEqual([
    [0, 1],
    [0, 1],
    [0, 1],
  ]);
  expect(
    stats.workspace?.directories.map((d) => [d.output, d.coverage]),
  ).toEqual(Array(3).fill([2, "partial"]));
  expect(stats.recent.find((r) => r.id === "a")).toMatchObject({
    label: "記録",
    labelSource: "recorded",
  });
  if (!stats.workspace) throw Error("Expected workspace");
  for (const bucket of stats.workspace.hours) {
    const match = await search({ ...filter, directory: bucket.directory });
    expect(match).toMatchObject({
      value: { items: bucket.sessions, cursor: null },
    });
  }
  appendFileSync(
    path("b"),
    '{"type":"session_meta","payload":{"id":"b","cli_version":"synthetic-1","revision":2}}\n',
  );
  sync();
  expect(await search(filter)).toMatchObject({ error: "stale" });
});
import { timestamp } from "./replay.js";
test("normalize explicit offsets without guessing ambiguous wall clocks", () => {
  expect(timestamp("2026-11-01T01:31:00-04:00")).toBe(
    Date.UTC(2026, 10, 1, 5, 31),
  );
  expect(timestamp("2026-11-01T01:31:00.123+09:00")).toBe(
    Date.UTC(2026, 9, 31, 16, 31, 0, 123),
  );
  for (const t of [
    "2026-02-30T01:00:00+01:00",
    "2026-11-01T01:31:00",
    "2026-03-01T24:00:00+02:00",
    "2026-03-01T01:00:00+01:60",
    "2026-03-01T01:00:00+24:00",
  ])
    expect(timestamp(t)).toBeNull();
});
