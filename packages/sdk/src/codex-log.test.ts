import { readFileSync } from "node:fs";
import { test, expect } from "vitest";
import {
  codexReader,
  readReplay,
  matchReplies,
  unmatchedReplies,
} from "./index.js";
const fixture = (suffix: string) =>
  readFileSync(
    new URL(
      `../../../fixtures/synthetic/v3/codex-log.${suffix}`,
      import.meta.url,
    ),
    "utf8",
  );
const golden = JSON.parse(fixture("golden.json"));
const rows = () =>
  fixture("jsonl")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
function log(input: unknown[]) {
  const result = codexReader.read(
    input.map((row) => JSON.stringify(row)).join("\n"),
  );
  if (!result.ok) throw Error(result.error);
  return readReplay(result.session, result.log);
}
test("ordered confirmations retain separate times, options, progress and source positions", () => {
  const data = log(rows());
  expect(data.key).toEqual(golden.key);
  expect(
    data.events
      .filter((e) => e.kind !== "gap")
      .map((e) => [e.kind, e.role, e.text, e.source.line, e.item, e.time]),
  ).toEqual(golden.entries);
  expect(
    matchReplies(data).map((a) => [
      a.status,
      a.selected,
      a.reply?.item ?? null,
    ]),
  ).toEqual(golden.answers);
  expect(matchReplies(data)[0].question).toMatchObject({
    event: "line5",
    header: "Time",
    index: 0,
    options: ["Soon", "Later"],
    descriptions: ["Detail 0", "Detail 1"],
  });
  expect(matchReplies(data)[0].reply).toMatchObject({
    event: "line9",
    index: 0,
    source: { segment: 2, line: 9, block: null },
  });
  expect(JSON.stringify(data)).not.toMatch(
    /OMIT_|accepted|send_user_message|codex_internal/,
  );
  expect(log([...rows(), ...rows()])).toEqual(data);
});
test("acknowledgements, malformed calls, missing history and mismatched echoes stay neutral", () => {
  const input = rows();
  expect(
    matchReplies(log(input.slice(0, 6))).every((a) => a.status === "pending"),
  ).toBe(true);
  input[8].payload.message = input[8].payload.message.replace("When?", "when?");
  const mismatch = log(input);
  expect(matchReplies(mismatch)[0].status).toBe("pending");
  expect(unmatchedReplies(mismatch).map((e) => e.index)).toEqual([0]);
  input[4].payload.arguments = "{";
  const data = log(input);
  expect(data.events.find((e) => e.event === "line5")?.kind).toBe("gap");
  expect(unmatchedReplies(data)).toHaveLength(3);
});
test("quoted, malformed and unsupported wrappers cannot create authored evidence", () => {
  const sample = rows()[8].payload.message;
  for (const message of [
    `For example ${sample}`,
    JSON.stringify(sample),
    `${sample} more`,
    sample.replaceAll("request_user_input_async", "unknown"),
    sample.replace("When?", ""),
    sample.replace("[{", "{"),
    "<codex_internal_context>OMIT_THIS</codex_internal_context>",
  ]) {
    const input = rows();
    input[8].payload.message = message;
    const events = log(input).events.filter((e) => e.event === "line9");
    expect(
      events.some(
        (e) => e.role === "developer" && (e.kind !== "reply" || e.index === 0),
      ),
    ).toBe(false);
    expect(JSON.stringify(events)).not.toContain("OMIT_");
  }
});
test("unknown and child responses never claim main actor evidence", () => {
  const input = rows();
  input[8].agentId = "child";
  const data = log(input);
  expect(unmatchedReplies(data)).toHaveLength(3);
  expect(matchReplies(data).every((a) => a.status === "pending")).toBe(true);
  expect(
    unmatchedReplies(data).every(
      (e) => e.agent === "child" && e.role === "unknown",
    ),
  ).toBe(true);
  const second = rows();
  second[8].payload = {
    type: "message",
    role: "user",
    content: [{ type: "input_text", text: second[8].payload.message }],
  };
  second[8].type = "response_item";
  expect(matchReplies(log(second)).every((a) => a.status === "pending")).toBe(
    true,
  );
});

test("partial questions and malformed replies retain neighboring indices", () => {
  const input = rows();
  const args = JSON.parse(input[4].payload.arguments);
  args.questions[1].options = [{ label: "" }];
  input[4].payload.arguments = JSON.stringify(args);
  input[8].payload.message = input[8].payload.message.replace("Where?", "");
  const data = log(input);
  expect(matchReplies(data).map((a) => [a.question.index, a.status])).toEqual([
    [0, "choice"],
    [2, "free-text"],
    [3, "pending"],
  ]);
  expect(
    data.events
      .filter((e) => e.kind === "gap" && e.text === "partial")
      .map((e) => [e.event, e.item]),
  ).toEqual([
    ["line5", 1],
    ["line9", 2],
  ]);
});
test("hidden phases and malformed internal envelopes are omissions", () => {
  const input = rows();
  input[7].payload.phase = "analysis";
  input[7].payload.message = "OMIT_REASONING";
  input[2].payload.message =
    "<environment_context>OMIT_ENV</environment_context>";
  input.push({
    type: "response_item",
    payload: {
      type: "message",
      role: "assistant",
      phase: "analysis",
      content: [{ type: "output_text", text: "OMIT_HIDDEN" }],
    },
  });
  input.push({
    type: "response_item",
    payload: { type: "reasoning", summary: [{ text: "OMIT_SUMMARY" }] },
  });
  expect(JSON.stringify(log(input))).not.toMatch(/OMIT_/);
});
test("distinct prompts and unlinked answers survive mirrored history", () => {
  const input = rows();
  input.push({ ...input[2], timestamp: 12 }, { ...input[8], timestamp: 13 });
  const data = log(input);
  expect(data.events.filter((e) => e.kind === "prompt")).toHaveLength(2);
  expect(
    matchReplies(data)
      .slice(0, 3)
      .map((a) => a.status),
  ).toEqual(["ambiguous", "ambiguous", "ambiguous"]);
  expect(unmatchedReplies(data)).toHaveLength(6);
});

test("goal metadata stays context even with surrounding instructions", () => {
  const input = rows();
  input[1].payload.message =
    '<codex_internal_context source="goal">OMIT_BEFORE\n<goal_objective>Review 候補</goal_objective>\nOMIT_AFTER</codex_internal_context>';
  const goal = log(input).events[0];
  expect(goal).toMatchObject({
    kind: "goal",
    role: "context",
    text: "Review 候補",
  });
  input[1].payload.message = input[1].payload.message.replace(
    "OMIT_AFTER",
    "<goal_objective>Other</goal_objective>",
  );
  expect(log(input).events[0].kind).toBe("gap");
});

test("question text, status and times remain scoped across intermittent records", () => {
  const input = rows();
  input[4].timestamp = "unavailable";
  input[8].payload.message = input[8].payload.message.replace(
    "Later",
    "Later ",
  );
  const data = log(input);
  expect(matchReplies(data)[0]).toMatchObject({
    status: "free-text",
    selected: null,
    question: { time: null },
    reply: { time: 6, text: "Later " },
  });
  const hidden = rows();
  hidden[7].payload.phase = "reasoning";
  hidden[7].payload.message = "OMIT_PRIVATE";
  expect(log(hidden).events.find((e) => e.event === "line8")).toMatchObject({
    role: "unknown",
    text: "omitted",
  });
});
