import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { codexReader as reader } from "./index.js";

const dir = new URL("../../../fixtures/synthetic/v1/", import.meta.url);
const files = readdirSync(dir).filter(
  (f) => f.startsWith("codex-") && f.endsWith(".jsonl"),
);
test("codex matches all 12 reviewed replays", () => {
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
const [header, a, b] = readFileSync(new URL("codex-normal.jsonl", dir), "utf8")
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
test("transport and inherited instructions never grant developer credit", () => {
  const result = run(
    header,
    {
      type: "response_item",
      payload: { type: "message", role: "user", content: "private" },
    },
    { ...b, agentId: "agent" },
  );
  expect(
    result.session.events.map((e) =>
      e.kind === "message" ? e.speaker : e.kind,
    ),
  ).toEqual(["gap", "context"]);
  const child = run(
    {
      ...header,
      payload: {
        ...header.payload,
        source: { subagent: { thread_spawn: { parent_thread_id: "p" } } },
      },
    },
    b,
  );
  expect(child.session.events[0]).toMatchObject({ speaker: "context" });
});

test("ambiguous subagent markers suppress credit across resumes", () => {
  for (const subagent of ["", null]) {
    const meta = {
      ...header,
      payload: { ...header.payload, source: { subagent } },
    };
    for (const rows of [
      [meta, b],
      [header, meta, b],
      [meta, header, b],
    ]) {
      expect(run(...rows).session.events[0]).toMatchObject({
        speaker: "context",
      });
    }
  }
});
test("structured custom tool results retain call identity", () => {
  const payload = {
    type: "custom_tool_call_output",
    call_id: "check",
    output: [
      { type: "input_text", text: "a" },
      { type: "input_text", text: "b" },
    ],
  };
  expect(
    run(header, { type: "response_item", payload }).session.events[0],
  ).toMatchObject({
    kind: "tool",
    speaker: "tool",
    callId: "check",
    output: "a\nb",
  });
});

function version(cli_version: string) {
  return { ...header, payload: { ...header.payload, cli_version } };
}

test("exact segment replay keeps first coordinates and distinct utterances", () => {
  const start = version("0.169.1");
  const resume = { ...start, revision: 2 };
  const step = { ...b, timestamp: 3 };
  const result = run(start, b, b, resume, step, resume, step);
  expect(result.session.revision).toBe(2);
  expect(result.session.events.map((e) => e.source)).toEqual([
    { segment: 1, line: 2 },
    { segment: 1, line: 3 },
    { segment: 2, line: 5 },
  ]);
  expect(result.activity.events.map((e) => e.time)).toEqual([null, null, 3]);
  expect(run(start, a, b, start, a, b).session.events).toHaveLength(2);
  const raw = [start, a, resume, a, resume, b]
    .map((r) => JSON.stringify(r))
    .join("\n");
  expect(reader.read(raw)).toEqual({ ok: false, error: "conflict" });
});

test("stable event IDs collapse copies but reject divergence", () => {
  const first = { ...a, id: "ev1" };
  const second = { ...a, id: "ev2" };
  const events = run(header, first, header, first, second).session.events;
  expect(events.map((e) => e.source.providerId)).toEqual(["ev1", "ev2"]);
  expect(
    reader.read(
      [header, first, { ...b, id: "ev1" }]
        .map((r) => JSON.stringify(r))
        .join("\n"),
    ),
  ).toEqual({ ok: false, error: "conflict" });
});

test.each([
  "function_call",
  "custom_tool_call",
])("links %s without copying arguments", (type) => {
  const call = {
    type: "response_item",
    payload: { type, call_id: "check", name: "verify", arguments: "OMIT" },
  };
  const output = {
    type: "response_item",
    payload: {
      type: `${type}_output`,
      call_id: "check",
      output: "user_message",
    },
  };
  const result = run(version("synthetic-2"), call, header, output);
  const [request, response] = result.session.events;
  expect(request).toMatchObject({
    kind: "tool",
    speaker: "tool",
    callId: "check",
    output: "verify",
  });
  expect(response).toMatchObject({
    kind: "tool",
    speaker: "tool",
    callId: "check",
    parent: request.id,
    output: "user_message",
  });
  expect(result.details).toEqual([
    { id: request.id, tool: { kind: "call", callId: "check" } },
    { id: response.id, tool: { kind: "result", callId: "check" } },
  ]);
  expect(JSON.stringify(result)).not.toContain("OMIT");
});

test("unknown versions, compaction and ambiguous child markers stay uncredited", () => {
  expect(
    run(version("future"), a, b).session.events.map((e) => e.kind),
  ).toEqual(["gap", "gap"]);
  const result = run(
    header,
    { ...b, payload: { ...b.payload, isMeta: true } },
    { type: "compacted" },
    { ...header, payload: { ...header.payload, source: "subagent" } },
    b,
  );
  expect(result.session.events).toMatchObject([
    { speaker: "context" },
    { kind: "gap", reason: "compacted" },
    { speaker: "context" },
  ]);
  expect(result.warnings).toEqual(["partial"]);
});

test("cumulative snapshots retain observed zero", () => {
  const usage = (total_tokens: number) => ({
    type: "event_msg",
    payload: {
      type: "token_count",
      info: { total_token_usage: { total_tokens } },
    },
  });
  const result = run(header, a, usage(0), usage(0), a, usage(9));
  expect(result.session.events).toMatchObject([
    { usage: { scope: "cumulative", tokens: 0 } },
    { usage: { scope: "cumulative", tokens: 9 } },
  ]);
});

test("timestamped history repeated on resume retains only the new suffix", () => {
  const first = { ...b, timestamp: 1 };
  const second = { ...b, timestamp: 2 };
  const result = run(
    header,
    first,
    second,
    { ...header, revision: 2 },
    first,
    second,
    { ...b, timestamp: 3 },
  );
  expect(result.activity.events.map((e) => e.time)).toEqual([1, 2, 3]);
  expect(result.session.events.at(-1)?.source).toEqual({ segment: 2, line: 7 });
});

test("tool-only snapshots and ambiguous sources do not invent messages", () => {
  const output = {
    type: "response_item",
    payload: { type: "function_call_output", call_id: "task", output: "ok" },
  };
  const tokens = {
    type: "event_msg",
    payload: {
      type: "token_count",
      info: { total_token_usage: { total_tokens: 17 } },
    },
  };
  const result = run(header, output, tokens);
  expect(result.session.events).toHaveLength(1);
  expect(result.details).toEqual([
    {
      id: "line2",
      tool: { kind: "result", callId: "task" },
      usage: { scope: "cumulative", tokens: 17 },
    },
  ]);
  for (const source of [{ other: {} }, "subagent", "unknown"]) {
    expect(
      run({ ...header, payload: { ...header.payload, source } }, b).session
        .events[0],
    ).toMatchObject({ speaker: "context" });
  }
});

test("unversioned local appends invalidate the reader revision", () => {
  const start = version("0.169.1");
  const before = run(start, a);
  const after = run(start, a, b);
  expect(after.session.revision).toBeGreaterThan(before.session.revision);
  expect(run(start, a, b, start, a, b).session.revision).toBe(
    after.session.revision,
  );
  expect(run({ ...start, revision: 7 }, a, b).session.revision).toBe(7);
});

function transport(role: string, value: string) {
  return {
    type: "response_item",
    payload: {
      type: "message",
      role,
      content: [
        {
          type: role === "assistant" ? "output_text" : "input_text",
          text: value,
        },
      ],
    },
  };
}
test("transport-only streams distinguish observed and uncertain speakers", () => {
  const start = version("0.169.1");
  const result = run(
    start,
    transport("developer", "rules"),
    transport("system", "policy"),
    transport("user", "choice"),
    transport("assistant", "reply"),
  );
  expect(result.session.events).toMatchObject([
    { kind: "message", speaker: "context", text: "rules" },
    { kind: "message", speaker: "context", text: "policy" },
    { kind: "message", speaker: "unknown", text: "choice" },
    { kind: "message", speaker: "assistant", text: "reply" },
  ]);
  expect(
    run(
      {
        ...start,
        payload: { ...start.payload, source: { subagent: "child" } },
      },
      transport("user", "task"),
    ).session.events[0],
  ).toMatchObject({ speaker: "context" });
});

test("semantic messages win over transport mirrors in either order", () => {
  const result = run(
    version("0.169.1"),
    transport("user", b.payload.message),
    b,
    a,
    transport("assistant", a.payload.message),
    transport("assistant", a.payload.message),
  );
  expect(result.session.events).toMatchObject([
    { speaker: "developer", source: { line: 3 } },
    { speaker: "assistant", source: { line: 4 } },
    { speaker: "assistant", source: { line: 6 } },
  ]);
});

test("transport mirrors respect explicit identities in either order", () => {
  const start = version("0.169.1");
  const first = {
    ...transport("user", b.payload.message),
    id: "first",
    timestamp: 100,
  };
  const second = { ...b, id: "second", timestamp: 500 };
  for (const rows of [
    [first, second],
    [second, first],
  ]) {
    const result = run(start, ...rows);
    expect(result.session.events.map((e) => e.source.providerId)).toEqual(
      rows.map((r) => r.id),
    );
    expect(result.activity.events.map((e) => e.time)).toEqual(
      rows.map((r) => r.timestamp),
    );
    expect(
      run(start, ...rows.map((row) => ({ ...row, id: "same" }))).session.events,
    ).toMatchObject([{ speaker: "developer", source: { providerId: "same" } }]);
  }
});
