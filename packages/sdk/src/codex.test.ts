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
