import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { claudeReader as reader } from "./index.js";

const dir = new URL("../../../fixtures/synthetic/v1/", import.meta.url);
const files = readdirSync(dir).filter(
  (f) => f.startsWith("claude-") && f.endsWith(".jsonl"),
);
test("claude matches all 12 reviewed replays", () => {
  expect(files).toHaveLength(12);
  for (const file of files) {
    const raw = readFileSync(new URL(file, dir), "utf8");
    const expected = JSON.parse(
      readFileSync(
        new URL("golden/" + file.replace(".jsonl", ".dashboard.json"), dir),
        "utf8",
      ),
    ).review.session;
    const result = reader.read(raw);
    if (!result.ok) throw Error(file);
    expect(result.session).toEqual(expected);
    expect(result.activity.events).toEqual(
      expected.events.map(({ id }: { id: string }) => ({ id, time: null })),
    );
  }
});
const [header, a, b] = readFileSync(new URL("claude-normal.jsonl", dir), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
function run(...rows: unknown[]) {
  const result = reader.read(rows.map((row) => JSON.stringify(row)).join("\n"));
  if (!result.ok) throw Error(result.error);
  return result;
}
test("resumed revision uses UTC event observations only", () => {
  const result = run(
    header,
    { ...a, timestamp: 0 },
    { ...header, revision: 2 },
    { ...b, timestamp: "2026-01-01T00:00:00Z" },
  );
  expect(result.session.revision).toBe(2);
  expect(result.activity.events.map((e) => e.time)).toEqual([0, 1767225600000]);
  expect(reader.read("private")).toEqual({ ok: false, error: "malformed" });
});
test("forks, overlap, blocks, agent reuse and missing parents", () => {
  const fork = {
    ...b,
    uuid: "fork",
    message: {
      role: "user",
      content: [
        { type: "text", text: "a" },
        { type: "tool_result", tool_use_id: "t", content: "out" },
      ],
    },
  };
  const result = run(
    header,
    a,
    b,
    b,
    fork,
    { ...b, agentId: "child" },
    { ...b, uuid: "lost", parentUuid: "absent" },
  );
  const events = result.session.events;
  expect(
    events.map((e) => (e.kind === "message" ? e.speaker : e.kind)),
  ).toEqual([
    "assistant",
    "developer",
    "developer",
    "tool",
    "context",
    "gap",
    "developer",
  ]);
  expect(events[3].source).toMatchObject({ providerId: "fork", block: 1 });
  expect(events[2].parent).toBe(events[1].parent);
  expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  expect(
    run(header, { ...b, isMeta: true, parentUuid: null }).session.events[0],
  ).toMatchObject({ speaker: "context" });
  expect(
    reader.read(
      [header, a, { ...a, message: { ...a.message, content: "changed" } }]
        .map((r) => JSON.stringify(r))
        .join("\n"),
    ),
  ).toEqual({ ok: false, error: "conflict" });
});

test.each([
  [true, false],
  [false, true],
  [true, true],
])("middle record missing parent %s empty %s", (missing, empty) => {
  const last = JSON.parse(
    readFileSync(new URL("claude-normal.jsonl", dir), "utf8")
      .trim()
      .split("\n")[3],
  );
  const rows = [
    header,
    { ...a, timestamp: 0 },
    {
      ...b,
      parentUuid: missing ? "absent" : a.uuid,
      message: empty ? { ...b.message, content: [] } : b.message,
    },
    { ...last, timestamp: 123 },
  ];
  const result = run(...rows);
  expect(run(...rows)).toEqual(result);
  expect(result.warnings).toEqual(["partial"]);
  const events = result.session.events;
  expect(events.filter((e) => e.source.line === 3 && e.kind === "gap")).toEqual(
    [
      {
        id: "line3",
        order: 1,
        kind: "gap",
        source: { segment: 1, line: 3 },
        reason: missing ? "missing-parent" : "unknown",
      },
    ],
  );
  expect(events.filter((e) => e.kind === "message").map((e) => e.id)).toEqual(
    empty ? [a.uuid, last.uuid] : [a.uuid, b.uuid, last.uuid],
  );
  for (const [i, row, line, time] of [
    [0, a, 2, 0],
    [events.length - 1, last, 4, 123],
  ] as const) {
    expect(events[i]).toMatchObject({
      order: i,
      id: row.uuid,
      kind: "message",
      text: row.message.content,
      speaker: row.type,
      source: { segment: 1, line, providerId: row.uuid },
    });
    expect(result.activity.events[i]).toEqual({ id: row.uuid, time });
  }
});

const root = { ...a, version: "2.1.231", timestamp: 12 };
const reply = { ...b, version: root.version, timestamp: 9 };

test("headerless resumes preserve first coordinates, forks and child identity", () => {
  const fork = { ...reply, uuid: "fork" };
  const child = { ...reply, agentId: "sub" };
  const rows = [root, reply, root, fork, child, root, reply, fork, child];
  const result = run(...rows);
  expect(run(...rows)).toEqual(result);
  expect(
    result.session.events.map((e) => [
      e.source.line,
      e.parent,
      e.kind === "message" && e.speaker,
    ]),
  ).toEqual([
    [1, undefined, "assistant"],
    [2, "u0", "developer"],
    [4, "u0", "developer"],
    [5, "u0", "context"],
  ]);
  expect(result.session.events[3].source).toMatchObject({
    agent: "sub",
    providerId: "u1",
  });
  expect(result.activity.events.map((e) => e.time)).toEqual([12, 9, 9, 9]);
  expect(result.warnings).toEqual([]);
});

const call = {
  type: "tool_use",
  id: "check",
  name: "verify",
  input: { ignored: true },
};
const output = {
  type: "tool_result",
  tool_use_id: "check",
  content: [
    { type: "text", text: "first" },
    { type: "text", text: "second" },
  ],
};
test("tool direction, native parents and block positions survive a broken neighbor", () => {
  const assistant = {
    ...root,
    message: {
      role: "assistant",
      content: [call, { type: "text", text: "Checking" }],
      usage: { input_tokens: 3, output_tokens: 4 },
    },
  };
  const result = run(assistant, {
    ...reply,
    message: {
      role: "user",
      content: [
        output,
        { ...output, tool_use_id: "invalid id" },
        { type: "text", text: "uncertain" },
      ],
    },
  });
  expect(result.session.events).toMatchObject([
    {
      kind: "tool",
      speaker: "tool",
      callId: "check",
      output: "verify",
      source: { block: 0 },
    },
    { kind: "message", speaker: "assistant", source: { block: 1 } },
    {
      kind: "tool",
      speaker: "tool",
      callId: "check",
      output: "first\nsecond",
      source: { block: 0 },
      parent: "u0_b1",
    },
    { kind: "gap", reason: "unknown", source: { block: 1 } },
    { kind: "message", speaker: "unknown", source: { block: 2 } },
  ]);
  expect(result).toMatchObject({
    details: expect.arrayContaining([
      {
        id: "u0",
        parentUuid: null,
        tool: { kind: "call", callId: "check" },
        usage: { scope: "message", tokens: 7 },
      },
      { id: "u1", parentUuid: "u0", tool: { kind: "result", callId: "check" } },
    ]),
  });
  expect(JSON.stringify(result)).not.toContain("ignored");
  expect(JSON.stringify(result).match(/"tokens":7/g)).toHaveLength(1);
  expect(result.warnings).toEqual(["partial"]);
});

test("unknown versions, missing ancestors and child metadata never assert developer authorship", () => {
  const result = run(
    { type: "file-history-snapshot" },
    { ...reply, parentUuid: "lost" },
    { ...reply, uuid: "side", isSidechain: true },
    { ...reply, uuid: "other", version: "future", parentUuid: null },
    { ...reply, uuid: "meta", isMeta: true },
  );
  expect(result.session.providerVersion).toBeNull();
  expect(
    result.session.events
      .filter((e) => e.kind === "message")
      .map((e) => e.speaker),
  ).toEqual(["unknown", "context", "unknown", "context"]);
  expect(result.session.events[1]).toMatchObject({
    kind: "gap",
    reason: "missing-parent",
  });
  expect(result).toMatchObject({
    details: expect.arrayContaining([{ id: "u1", parentUuid: "lost" }]),
  });
});

test("usage is observed once, including zero, and absent for incomplete counts", () => {
  const message = {
    role: "assistant",
    content: [
      { type: "text", text: "x" },
      { type: "text", text: "y" },
    ],
  };
  const result = run(
    {
      ...root,
      message: { ...message, usage: { input_tokens: 0, output_tokens: 0 } },
    },
    {
      ...root,
      uuid: "next",
      message: { ...message, usage: { output_tokens: 5 } },
    },
  );
  expect(result.session.events[0]).toMatchObject({
    usage: { scope: "message", tokens: 0 },
  });
  for (const event of result.session.events.slice(1))
    expect(event).not.toHaveProperty("usage");
});

test("headerless append advances revision, replay stays stable and foreign roots fail", () => {
  expect(run(root).session.revision).toBe(1);
  expect(run(root, reply, root, reply).session.revision).toBe(2);
  expect(
    reader.read(
      [root, { ...reply, sessionId: "foreign" }]
        .map((row) => JSON.stringify(row))
        .join("\n"),
    ),
  ).toEqual({ ok: false, error: "conflict" });
});

test("malformed flags and unsupported versions cannot silently gain a speaker", () => {
  const result = run(
    root,
    { ...reply, isSidechain: 0 },
    { ...reply, uuid: "new", version: "untested" },
  );
  expect(result.session.events.slice(1)).toMatchObject([
    { speaker: "unknown" },
    { speaker: "unknown" },
  ]);
});

test("a replayed malformed block retains valid neighbors and counts cache usage once", () => {
  const row = {
    ...root,
    message: {
      role: "assistant",
      usage: {
        input_tokens: 2,
        output_tokens: 1,
        cache_creation_input_tokens: 3,
        cache_read_input_tokens: 4,
      },
      content: [
        { type: "text", text: "first" },
        null,
        { type: "text", text: "last" },
      ],
    },
  };
  const result = run(row, row);
  expect(result.session.events).toMatchObject([
    { kind: "message", text: "first", usage: { scope: "message", tokens: 10 } },
    { kind: "gap", source: { block: 1 } },
    { kind: "message", text: "last" },
  ]);
  expect(result.session.events[2]).not.toHaveProperty("usage");
});

test("legacy null-version summary keeps the view-only matrix labels", () => {
  const { session } = run(
    ...[header, a, b].map((row) => ({ ...row, version: null })),
  );
  expect(session.providerVersion).toBeNull();
  expect(session.events).toMatchObject([
    { speaker: "assistant" },
    { speaker: "developer" },
  ]);
  expect(
    run({ ...reply, version: null, parentUuid: null }).session.events[0],
  ).toMatchObject({ speaker: "unknown" });
});
