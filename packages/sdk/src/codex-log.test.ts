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
      "../../../fixtures/synthetic/v3/codex-log." + suffix,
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
    "For example " + sample,
    JSON.stringify(sample),
    sample + " more",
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
