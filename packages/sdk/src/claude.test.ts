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
