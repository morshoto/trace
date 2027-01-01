import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import {
  claudeReader,
  codexReader,
  createSessionBrowser,
  localIndex,
  readIndexedSessions,
  sessionStats,
  syncSessions,
} from "./index.js";

function rows(text: string, title?: string, id = "garden") {
  return [
    {
      type: "session_meta",
      payload: { id, cli_version: "synthetic-1", title },
    },
    { type: "event_msg", payload: { type: "user_message", message: text } },
  ];
}
function user(text: string) {
  return {
    sessionId: "garden",
    version: "2.1.231",
    uuid: "entry",
    parentUuid: null,
    type: "user",
    message: { role: "user", content: text },
  };
}
function encode(records: unknown[]) {
  return records.map((r) => JSON.stringify(r)).join("\n") + "\n";
}
function sample(done: (cleanup: () => void) => void) {
  const dir = mkdtempSync(join(tmpdir(), "labels-"));
  done(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  return { root, cache, sync: () => syncSessions(cache, root, () => {}) };
}

test("indexed and direct recent rows use the same observed opening without persisting requests", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const request = "Compare garden layouts";
  writeFileSync(join(root, "codex-a.jsonl"), encode(rows(request)));
  writeFileSync(
    join(root, "claude-b.jsonl"),
    encode([user("花壇の配置を確認して")]),
  );
  sync();
  expect(readFileSync(join(cache, "index.json"), "utf8")).not.toMatch(
    /garden layouts|花壇/,
  );
  const direct = sessionStats(readIndexedSessions(cache, root), {
    facets: true,
  });
  const expected = [
    {
      provider: "claude",
      id: "garden",
      label: "花壇の配置を確認して",
      labelSource: "derived",
    },
    { provider: "codex", id: "garden", label: request, labelSource: "derived" },
  ];
  const codex = vi.spyOn(codexReader, "read"),
    claude = vi.spyOn(claudeReader, "read");
  const browser = createSessionBrowser(cache, root, { watchSources: true });
  onTestFinished(() => browser.close());
  for (let i = 0; i < 2; i++) {
    expect(await browser.search({ limit: 25, facets: true })).toMatchObject({
      value: { items: expected },
    });
    expect(await browser.stats({ facets: true })).toMatchObject({
      value: { recent: expected },
    });
  }
  expect(direct.recent).toMatchObject(expected);
  expect(codex).not.toHaveBeenCalled();
  expect(claude).not.toHaveBeenCalled();
  writeFileSync(
    join(root, "codex-a.jsonl"),
    encode(rows("Compare garden borders")),
  );
  expect(await browser.stats({ facets: true })).toMatchObject({
    value: { sessions: 1 },
  });
  sync();
  expect(await browser.search({ facets: true, limit: 25 })).toMatchObject({
    error: "stale",
  });
  const next = createSessionBrowser(cache, root);
  expect(await next.stats({ facets: true })).toMatchObject({
    value: { recent: [{}, { label: "Compare garden borders" }] },
  });
});

test("unsafe or unattributed openings never promote later messages", () => {
  const opening = "Plan the garden";
  const [meta, request] = rows(opening);
  for (const text of [
    'Review {"team":"private"}',
    "fc911846-1738-4816-bafa-eea4a5df1ffe",
    "Open /private/example",
    "Send gardener@example.invalid the report",
    "password: fake",
    "Run git status && ls",
    "Tool output: example",
    "b".repeat(500),
    "Compare outputs\nPRIVATE",
    "Fix\u202e boundary",
    "private_key=EXCLUDED",
    "Log in with Bearer synthetic",
    "Fetch sk-faketestvalue",
    "Open .env",
    "Review 0123456789abcdef",
    "API key example",
    "API-KEY example",
    "Session abcdefghijklmn1234",
    "Trace account 100001",
    "Only the private output",
    "Synthetic output was 127.0.0.1",
  ]) {
    const item = codexReader.read(encode([...rows(text, text), request]));
    if (!item.ok) throw Error("fixture");
    expect(
      sessionStats([item], { facets: true }).recent[0].labelSource,
      text,
    ).toBe("id");
  }
  for (const item of [
    claudeReader.read(encode([{ ...user(opening), agentId: "child" }])),
    claudeReader.read(encode([{ ...user(opening), parentUuid: "lost" }])),
    claudeReader.read(encode([{ ...user(opening), isMeta: true }])),
    codexReader.read(
      encode([
        { ...meta, payload: { ...meta.payload, source: { subagent: "x" } } },
        request,
      ]),
    ),
    codexReader.read(encode([meta, { type: "compacted" }, request])),
    codexReader.read(
      encode([
        meta,
        {
          type: "event_msg",
          payload: { type: "agent_message", message: "Start here" },
        },
        request,
      ]),
    ),
  ]) {
    if (!item.ok) throw Error("fixture");
    expect(sessionStats([item], { facets: true }).recent[0].labelSource).toBe(
      "id",
    );
  }
});

test("recorded titles win and a forged index cannot point to tool output", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const raw = encode([
    ...rows("Write release notes", "Review plan"),
    {
      type: "event_msg",
      payload: { type: "agent_message", message: "Hidden synthetic reply" },
    },
  ]);
  writeFileSync(join(root, "codex-a.jsonl"), raw);
  sync();
  const local = localIndex(cache, root);
  const [file] = local.checkpoints();
  expect(
    await createSessionBrowser(cache, root).stats({ facets: true }),
  ).toMatchObject({
    value: { recent: [{ label: "Review plan", labelSource: "recorded" }] },
  });
  file.summary.title = null;
  file.summary.opening = Buffer.byteLength(raw);
  local.publish([file]);
  expect(
    await createSessionBrowser(cache, root).stats({ facets: true }),
  ).toMatchObject({
    value: { recent: [{ labelSource: "id" }] },
  });
});

test("old v4 projections require resync, warm bounds stay small and revision replacements do not retain text", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const path = join(root, "codex-tool.jsonl");
  const opening = "Review the greenhouse";
  const initial = encode(rows(opening));
  const tool = {
    type: "response_item",
    payload: {
      type: "function_call_output",
      call_id: "join",
      output: "Synthetic hidden tool output",
    },
  };
  writeFileSync(path, initial + encode([tool]));
  sync();
  const local = localIndex(cache, root);
  const [entry] = local.checkpoints();
  expect(entry.summary.opening).toBe(Buffer.byteLength(initial));
  delete entry.summary.opening;
  local.publish([entry]);
  const old = createSessionBrowser(cache, root);
  expect(await old.search({ limit: 5, facets: true })).toMatchObject({
    value: { items: [{ labelSource: "id" }] },
  });
  sync();
  expect(await old.stats({ facets: true })).toMatchObject({ error: "stale" });
  const browser = createSessionBrowser(cache, root, { watchSources: true });
  onTestFinished(() => browser.close());
  expect(await browser.stats({ facets: true })).toMatchObject({
    value: { recent: [{ label: opening }] },
  });
  writeFileSync(path, encode(rows("Update the greenhouse")));
  expect(await browser.stats({ facets: true })).toMatchObject({
    value: { sessions: 0 },
  });
  sync();
  expect(await browser.search({ limit: 5, facets: true })).toMatchObject({
    error: "stale",
  });
});

test("real-shaped Codex evidence accepts only the root author's complete text", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const first = {
    type: "session_meta",
    payload: { id: "orchard", cli_version: "0.169.1" },
  };
  const second = {
    type: "response_item",
    payload: {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text: "Check the pears" }],
      internal_chat_message_metadata_passthrough: {
        content_item_kinds: ["user.text"],
        content_item_metadata: [{ provenance: { type: "user" } }],
      },
    },
  };
  const file = join(root, "codex-orchard.jsonl");
  writeFileSync(file, encode([first, second]));
  sync();
  const stats = () => createSessionBrowser(cache, root).stats({ facets: true });
  expect(await stats()).toMatchObject({
    value: { recent: [{ label: "Check the pears", labelSource: "derived" }] },
  });
  delete (
    second.payload as { internal_chat_message_metadata_passthrough?: unknown }
  ).internal_chat_message_metadata_passthrough;
  writeFileSync(file, encode([first, second]));
  sync();
  expect(await stats()).toMatchObject({
    value: { recent: [{ labelSource: "id" }] },
  });
});

test("the first request can follow observed task setup, never later conversational content", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const [header, request] = rows("点検の手順を提案して");
  const records = [
    { ...header, payload: { ...header.payload, cli_version: "0.169.1" } },
    { type: "event_msg", payload: { type: "task_started", turn_id: "start" } },
    { type: "turn_context", payload: { turn_id: "start", model: "fictional" } },
    request,
  ];
  writeFileSync(join(root, "codex-start.jsonl"), encode(records));
  sync();
  expect(
    await createSessionBrowser(cache, root).stats({ facets: true }),
  ).toMatchObject({
    value: {
      recent: [{ label: "点検の手順を提案して", labelSource: "derived" }],
    },
  });
});

test("a derived preview cannot come from a multi-block user wrapper", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  writeFileSync(
    join(root, "claude-wrapper.jsonl"),
    encode([
      {
        ...user(""),
        message: {
          role: "user",
          content: [
            { type: "text", text: "Fake headline" },
            {
              type: "tool_result",
              tool_use_id: "tool",
              content: "Private synthetic output",
            },
          ],
        },
      },
    ]),
  );
  sync();
  expect(
    await createSessionBrowser(cache, root).stats({ facets: true }),
  ).toMatchObject({ value: { recent: [{ labelSource: "id" }] } });
});
