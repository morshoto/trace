import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  codexReader,
  claudeReader,
  readReplay,
  sessionStats,
} from "./index.js";
const fixtures = JSON.parse(
  readFileSync(
    new URL("../../../fixtures/synthetic/v3/usage.json", import.meta.url),
    "utf8",
  ),
);
function inspect(records: unknown[], provider = "codex") {
  const result = (provider === "codex" ? codexReader : claudeReader).read(
    records.map((r) => JSON.stringify(r)).join("\n"),
  );
  if (!result.ok) throw Error(result.error);
  return result;
}
for (const { name, provider, records, expected } of fixtures) {
  test("revision-scoped usage: " + name, () => {
    const result = inspect(records, provider);
    expect(readReplay(result.session, result.log).usage).toEqual(expected);
    expect(JSON.stringify(result.log)).not.toContain("EXCLUDED");
    if (name === "cumulative")
      expect(sessionStats([result]).daily).toEqual([
        { date: "1970-01-01", events: 1, tokens: 9 },
        { date: "1970-01-02", events: 1, tokens: 1 },
      ]);
  });
}
const [header, assistant] = fixtures[1].records;
const record = (output_tokens: number) => ({
  type: "event_msg",
  payload: { type: "token_usage_record", usage: { output_tokens } },
});
test("partition 41 observations by index even with identical or missing times", () => {
  const rows = Array.from({ length: 41 }, (_, i) => record(i));
  const usage = inspect([header, ...rows]).log?.usage;
  expect(usage?.samples.length).toBe(41);
  expect(usage?.bins).toHaveLength(20);
  expect(usage?.bins.at(-1)).toEqual({ start: 38, end: 41, output: 117 });
  expect(usage?.output).toBe(820);
});
test("invalid counters and unsafe or missing models are never invented", () => {
  const rows = [
    header,
    { type: "turn_context", payload: { model: "/EXCLUDED/thing" } },
    assistant,
    record(-1),
    record(Number.MAX_SAFE_INTEGER + 1),
  ];
  const result = inspect(rows);
  expect(result.log?.usage).toMatchObject({
    coverage: "unknown",
    output: null,
    models: [{ event: "line2", model: null }],
  });
  expect(JSON.stringify(result.log)).not.toContain("EXCLUDED");
});
test("unmeasured turns reduce coverage without turning into zero samples", () => {
  const result = inspect([...fixtures[1].records, assistant]);
  expect(result.log?.usage).toMatchObject({ coverage: "partial", output: 4 });
  expect(result.log?.usage?.samples).toHaveLength(2);
});

test("mirrors with the same turn and partial cumulative totals are counted once", () => {
  const record = {
    type: "token_usage_record",
    timestamp: 2,
    payload: {
      turn_id: "t1",
      model: "sample-x",
      usage: {
        input_tokens: 6,
        cached_input_tokens: 2,
        output_tokens: 4,
        total_tokens: 10,
      },
    },
  };
  const mirror = {
    type: "event_msg",
    timestamp: 1,
    payload: {
      type: "token_count",
      turn_id: "t1",
      info: { total_token_usage: { total_tokens: 10 } },
    },
  };
  const usage = inspect([header, mirror, record]).log?.usage;
  expect(usage).toMatchObject({
    input: 6,
    cachedInput: 2,
    output: 4,
    total: 10,
    models: [{ model: "sample-x" }],
  });
  expect(usage?.samples).toHaveLength(1);
});
test("invalid aggregate overflow does not destroy the legacy session", () => {
  const rows = [header, assistant, record(Number.MAX_SAFE_INTEGER), record(1)];
  const result = inspect(rows);
  expect(result.log?.usage).toMatchObject({
    coverage: "unknown",
    output: null,
    samples: [],
    bins: [],
  });
  expect(result.session.events[0].kind).toBe("message");
});
test("a child UUID cannot claim the main turn's measurement", () => {
  const main = fixtures[4].records[0];
  const child = { ...main, agentId: "child" };
  const usage = inspect([child, main], "claude").log?.usage;
  expect(usage?.samples).toEqual([{ event: "a_", time: 0, output: 4 }]);
  expect(usage?.models).toEqual([{ event: "a_", model: "model-c" }]);
});
test("adjacent mirrored last-usage rows keep one sample per observation", () => {
  const values = {
    input_tokens: 4,
    cached_input_tokens: 1,
    output_tokens: 2,
    total_tokens: 6,
  };
  const src = {
    type: "token_usage_record",
    timestamp: 2,
    payload: { usage: values },
  };
  const paired = {
    type: "event_msg",
    timestamp: 2,
    payload: { type: "token_count", info: { last_token_usage: values } },
  };
  const usage = inspect([header, assistant, src, paired, src, paired]).log
    ?.usage;
  expect(usage).toMatchObject({
    input: 8,
    cachedInput: 2,
    output: 4,
    total: 12,
  });
  expect(usage?.samples).toHaveLength(2);
});

test("an unchanged snapshot preserves a pending mirror in any channel order", () => {
  const values = {
    input_tokens: 4,
    cached_input_tokens: 1,
    output_tokens: 2,
    total_tokens: 6,
  };
  const snapshot = {
    type: "event_msg",
    timestamp: 1,
    payload: {
      type: "token_count",
      turn_id: "t",
      info: { total_token_usage: values },
    },
  };
  const delta = {
    type: "token_usage_record",
    timestamp: 1,
    payload: { turn_id: "t", usage: values },
  };
  for (const rows of [
    [snapshot, snapshot, delta],
    [snapshot, delta, snapshot],
    [delta, snapshot, snapshot],
  ]) {
    const usage = inspect([header, ...rows]).log?.usage;
    expect(usage).toMatchObject({
      input: 4,
      cachedInput: 1,
      output: 2,
      total: 6,
    });
    expect(usage?.samples).toHaveLength(1);
  }
  const next = { ...delta, payload: { ...delta.payload, turn_id: "other" } };
  expect(inspect([header, snapshot, snapshot, next]).log?.usage?.output).toBe(
    4,
  );
});

test("reject foreign, future and cross-segment token destinations", () => {
  const result = inspect(fixtures[1].records);
  const log = result.log!;
  for (const target of ["foreign", "line5", "line3"]) {
    const copy = structuredClone(log);
    Object.assign(copy.usage!.samples[0], { target });
    expect(() => readReplay(result.session, copy)).toThrow();
  }
  const copy = structuredClone(log);
  copy.events[0].source.segment++;
  expect(() => readReplay(result.session, copy)).toThrow();
  expect(() => readReplay({ ...result.session, revision: 2 }, log)).toThrow();
});

test("omitted assistant content leaves usage readable without a jump", () => {
  const [meta, , measurement] = fixtures[1].records;
  const hidden = {
    type: "response_item",
    payload: {
      type: "message",
      role: "assistant",
      phase: "analysis",
      content: [{ type: "output_text", text: "EXCLUDED" }],
    },
  };
  const result = inspect([meta, hidden, measurement]);
  expect(result.log?.usage?.samples).toEqual([
    { event: "line3", time: 1, output: 4 },
  ]);
  expect(JSON.stringify(result.log)).not.toContain("EXCLUDED");
});

test("a tool question cannot receive an adjacent usage counter", () => {
  const [meta, , measurement] = fixtures[1].records;
  const tool = {
    type: "response_item",
    payload: {
      type: "function_call",
      name: "request_user_input_async",
      call_id: "ask",
      arguments: JSON.stringify({ questions: [{ title: "Pick a color?" }] }),
    },
  };
  const result = inspect([meta, tool, measurement]);
  const log = result.log!;
  expect(log.events[0].kind).toBe("question");
  expect(log.usage!.samples[0].target).toBeUndefined();
  log.usage!.samples[0].target = "line2";
  expect(() => readReplay(result.session, log)).toThrow();
});

const native = readFileSync(
  new URL(
    "../../../fixtures/synthetic/v3/codex-turn-usage.jsonl",
    import.meta.url,
  ),
  "utf8",
)
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));

test("native turn evidence survives serialization without reusing a destination", () => {
  const result = inspect(native);
  const log = readReplay(
    result.session,
    JSON.parse(JSON.stringify(result.log)),
  );
  expect(log.usage).toMatchObject({
    output: 4,
    total: 12,
    samples: [
      { event: "line5", target: "line4", output: 4, time: null },
      { event: "line6", output: 0, time: null },
    ],
    bins: [
      { start: 0, end: 1, output: 4 },
      { start: 1, end: 2, output: 0 },
    ],
  });
  expect(log.usage!.samples[1].target).toBeUndefined();
});

test("unproven native turn evidence keeps counts without a destination", () => {
  for (const change of [
    (r: typeof native) => delete r[3].payload.id,
    (r: typeof native) => delete r[2].payload.item.id,
    (r: typeof native) => delete r[4].payload.turn_id,
    (r: typeof native) => {
      r[2].payload.turn_id = "another";
    },
    (r: typeof native) => {
      r[1].payload.turn_id = "another";
    },
    (r: typeof native) => {
      r[2].payload.item.content[0].text = "Different";
    },
    (r: typeof native) => {
      r[2].payload.item.id = "another";
    },
    (r: typeof native) => {
      r[3].payload.phase = "analysis";
    },
    (r: typeof native) => {
      r[2].agentId = "child";
    },
    (r: typeof native) => r.push(r[2]),
    (r: typeof native) =>
      r.splice(3, 0, {
        type: "event_msg",
        payload: { type: "task_complete", turn_id: "turn-a" },
      }),
  ]) {
    const rows = structuredClone(native);
    change(rows);
    const usage = inspect(rows).log!.usage!;
    expect(usage.output).toBe(4);
    expect(usage.samples.every((s) => !s.target)).toBe(true);
  }
});

test("a malformed row before native telemetry does not discard the session", () => {
  const raw = native.map((row) => JSON.stringify(row));
  raw[2] = "{";
  expect(codexReader.read(raw.join("\n"))).toMatchObject({
    ok: true,
    log: { usage: { output: 4 } },
  });
});

test.each([
  "cumulative",
  "last",
])("native targets cannot transfer to a competing %s counter", (channel) => {
  const rows = structuredClone(native.slice(0, 5));
  const payload = rows[4].payload;
  const competing = { output_tokens: 850, total_tokens: 850 };
  if (channel === "cumulative") {
    payload.info = { total_token_usage: competing };
  } else {
    delete payload.usage.output_tokens;
    payload.last_token_usage = competing;
  }
  const usage = inspect(rows).log?.usage;
  expect(usage?.output).toBe(850);
  expect(usage?.samples).toEqual([{ event: "line5", output: 850, time: null }]);
});
