import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi, onTestFinished } from "vitest";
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

test("the original v4 recorded-title digest stays readable while unsafe metadata is suppressed", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const title = "CI: verify layout";
  const raw = encode(rows("Compare flower beds", title));
  writeFileSync(join(root, "codex-v4.jsonl"), raw);
  sync();
  const item = codexReader.read(raw);
  if (!item.ok) throw Error("fixture");
  const local = localIndex(cache, root);
  const [entry] = local.checkpoints();
  // Reproduce v4 identity with its original recorded metadata rule.
  const hash = (value: string) =>
    createHash("sha256")
      .update("replay-v3.11-turn-counter-targets")
      .update("codex")
      .update(value)
      .digest("hex");
  expect(entry.fingerprint).toBe(hash(raw));
  entry.digest = hash(
    JSON.stringify([
      item.session,
      item.activity,
      item.details ?? null,
      item.log ?? null,
      title,
    ]),
  );
  entry.summary.title = title;
  delete entry.summary.opening;
  local.publish([entry]);
  const { provider, id, revision } = entry.row;
  const browser = createSessionBrowser(cache, root);
  expect((await browser.inspect({ provider, id, revision })).ok).toBe(true);
  expect(readIndexedSessions(cache, root)).toHaveLength(1);
  expect(await browser.stats({ facets: true })).toMatchObject({
    value: { recent: [{ labelSource: "id" }] },
  });
  sync();
  expect(local.checkpoints()[0].digest).toBe(entry.digest);
  expect(
    await createSessionBrowser(cache, root).stats({ facets: true }),
  ).toMatchObject({
    value: {
      recent: [{ labelSource: "derived", label: "Compare flower beds" }],
    },
  });
});

test("credential cues and raw JSON scalars cannot be previewed on either provider", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  for (const text of [
    "PIN1234",
    "OTP12345",
    "password1234",
    "My 2FA 1234",
    "MFA1234",
    "mfa  1234",
    "mfa - 1234",
    "2-FA 1111",
    "2 FA 1111",
    "TOTP123",
    "HOTP321",
    "password-123",
    "pass phrase 123",
    "pass-word444",
    "One time password123",
    "API key123",
    "token123",
    "暗証番号1234",
    "Exit code 0",
    "Command output Done",
    "Tool call completed",
    "Process exited with code 1",
    "Tool-call result",
    "Shell output Done",
    "Tool invocation finished",
    "Execution result Passed",
    "Function call complete",
    "Tool response synthetic",
    "Wall time 0 seconds",
    "終了コード 0",
    "ツール呼び出し完了",
    "コマンド出力 完了",
    "Here is my PIN 1234",
    "OTP 12345",
    "SSH passphrase orange",
    "One-time code green",
    "MFA code green",
    "暗証番号は1234",
    "ワンタイムコード 1234",
    "true",
    "null",
    "false",
    '"Compare garden layouts"',
  ]) {
    writeFileSync(join(root, "codex-title.jsonl"), encode(rows(text, text)));
    writeFileSync(join(root, "claude-title.jsonl"), encode([user(text)]));
    sync();
    const browser = createSessionBrowser(cache, root);
    const inputs = readIndexedSessions(cache, root);
    const recent = sessionStats(inputs, { facets: true }).recent;
    expect(
      recent.map((r) => r.labelSource),
      text,
    ).toEqual(["id", "id"]);
    expect(await browser.search({ facets: true, limit: 2 })).toMatchObject({
      value: { items: recent },
    });
    expect(await browser.stats({ facets: true })).toMatchObject({
      value: { recent },
    });

    expect(
      localIndex(cache, root)
        .checkpoints()
        .every((f) => f.summary.title === null && f.summary.opening === null),
    ).toBe(true);
  }
});

test.each([
  "oversize",
  "too many rows",
])("%s opening has identical direct and indexed fallback", async (variant) => {
  const { root, cache, sync } = sample(onTestFinished);
  const [meta, message] = rows("Find garden paths");
  const native = {
    ...meta,
    payload: {
      ...meta.payload,
      cli_version: "0.169.1",
      note: variant === "oversize" ? "x".repeat(33000) : "",
    },
  };
  const setup = Array.from(
    { length: variant === "oversize" ? 0 : 31 },
    (_, i) => ({
      type: "turn_context",
      payload: { turn_id: "turn" + i, model: "fictional" },
    }),
  );
  writeFileSync(
    join(root, "codex-long.jsonl"),
    encode([native, ...setup, message]),
  );
  sync();
  const direct = sessionStats(readIndexedSessions(cache, root), {
    facets: true,
  }).recent;
  expect(direct[0].labelSource).toBe("id");
  expect(
    await createSessionBrowser(cache, root).stats({ facets: true }),
  ).toMatchObject({ value: { recent: direct } });
});

test("BOM-prefixed recorded requests have identical direct and indexed byte bounds", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const raw = "\ufeff" + encode(rows("Check the greenhouse"));
  writeFileSync(join(root, "codex-bom.jsonl"), raw);
  sync();
  const rowsFound = sessionStats(readIndexedSessions(cache, root), {
    facets: true,
  }).recent;
  expect(rowsFound[0].labelSource).toBe("derived");
  expect(localIndex(cache, root).checkpoints()[0].summary.opening).toBe(
    Buffer.byteLength(raw),
  );
  expect(
    await createSessionBrowser(cache, root).stats({ facets: true }),
  ).toMatchObject({ value: { recent: rowsFound } });
});

test("truncated or shortened requests do not supply recorded or derived text", () => {
  const [, next] = rows("Follow up on the garden");
  for (const sample of [
    "Check the...",
    "Check the…",
    "Please inspect . . .",
    "My passwo---",
    "Output truncated",
    "23 characters truncated",
    "Truncated input",
    "Message omitted",
    "要約は途中で省略",
    "続きは省略しました",
  ]) {
    for (const item of [
      codexReader.read(encode([...rows(sample, sample), next])),
      claudeReader.read(encode([user(sample)])),
    ]) {
      if (!item.ok) throw Error("fixture");
      expect(
        sessionStats([item], { facets: true }).recent[0].labelSource,
        sample,
      ).toBe("id");
    }
  }
});

test("user-shaped tool and context wrappers are excluded from both preview paths", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const text = "Compare the tulips";
  const titleRow = user(text);
  const [meta, request] = rows(text);
  const source = { type: "tool_result" };
  const toolUseResult = { stdout: "Example synthetic tool answer" };
  const message = {
    ...titleRow.message,
    content: [{ type: "text", text, source }],
  };
  for (const [a, b] of [
    [
      { ...titleRow, role: "tool" },
      { ...request, payload: { ...request.payload, role: "tool" } },
    ],
    [
      { ...titleRow, message: { ...titleRow.message, tool_call_id: "event" } },
      { ...request, payload: { ...request.payload, tool_call_id: "call" } },
    ],
    [
      { ...titleRow, toolUseResult },
      { ...request, payload: { ...request.payload, toolUseResult } },
    ],
    [
      { ...titleRow, message },
      { ...request, payload: { ...request.payload, provenance: source } },
    ],
    [
      { ...titleRow, message: { ...titleRow.message, source } },
      { ...request, source_tool_namespace: "shell" },
    ],
    [
      { ...titleRow, source: { type: "context" } },
      {
        ...request,
        payload: { ...request.payload, source: { type: "context" } },
      },
    ],
    [
      { ...titleRow, tool_use_result: toolUseResult },
      { ...request, payload: { ...request.payload, tool_use_id: "ticket" } },
    ],
    [
      { ...titleRow, message: { ...titleRow.message, toolUseResult } },
      { ...request, tool_use_result: toolUseResult },
    ],
    [
      { ...titleRow, isContext: true },
      { ...request, context_injected: true },
    ],
    [
      { ...titleRow, sourceToolAssistantUUID: "agent" },
      { ...request, payload: { ...request.payload, harness_injected: true } },
    ],
  ]) {
    const rawA = encode([a]),
      rawB = encode([meta, b]);
    writeFileSync(join(root, "claude-origin.jsonl"), rawA);
    writeFileSync(join(root, "codex-origin.jsonl"), rawB);
    sync();
    const inputs = readIndexedSessions(cache, root);
    const direct = sessionStats(inputs, { facets: true }).recent;
    expect.soft(direct.map((r) => r.labelSource)).toEqual(["id", "id"]);
    const local = localIndex(cache, root);
    const files = local.checkpoints();
    expect.soft(files.map((x) => x.summary.opening)).toEqual([null, null]);
    // Even a validly checksummed hostile local projection is not authority.
    for (const row of files)
      row.summary.opening = Buffer.byteLength(
        row.row.provider === "claude" ? rawA : rawB,
      );
    local.publish(files);
    const browser = createSessionBrowser(cache, root, { watchSources: true });
    try {
      for (let i = 0; i < 2; i++) {
        const result = await browser.search({ limit: 2, facets: true });
        if (!result.ok) throw Error("fixture");
        expect
          .soft(result.value.items.map((r) => r.labelSource))
          .toEqual(["id", "id"]);
      }
    } finally {
      browser.close();
    }
  }
});

test("safely attributed Japanese questions preserve full-width punctuation", async ({
  onTestFinished,
}) => {
  const { root, cache, sync } = sample(onTestFinished);
  const question = "花壇（北側）を確認してもらえますか？";
  writeFileSync(join(root, "codex-ask.jsonl"), encode(rows(question)));
  writeFileSync(join(root, "claude-ask.jsonl"), encode([user(question)]));
  sync();
  const direct = sessionStats(readIndexedSessions(cache, root), {
    facets: true,
  }).recent;
  expect(direct.map((r) => r.label)).toEqual([question, question]);
  expect(
    await createSessionBrowser(cache, root).stats({ facets: true }),
  ).toMatchObject({ value: { recent: direct } });
});
