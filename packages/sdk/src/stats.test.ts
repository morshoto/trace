import { expect, test } from "vitest";
import {
  codexReader,
  claudeReader,
  sessionStats,
  type Reader,
} from "./index.js";

function replay(reader: Reader, rows: unknown[]) {
  const result = reader.read(rows.map((row) => JSON.stringify(row)).join("\n"));
  if (!result.ok) throw Error(result.error);
  return result;
}

function codex(
  id: string,
  revision: number,
  observations: [number | null, number | null][],
) {
  return replay(codexReader, [
    {
      type: "session_meta",
      payload: { id, revision, cli_version: "synthetic-1" },
    },
    ...observations.flatMap(([timestamp, total_tokens]) => [
      {
        type: "event_msg",
        timestamp,
        payload: { type: "agent_message", message: "Example" },
      },
      ...(total_tokens === null
        ? []
        : [
            {
              type: "event_msg",
              payload: {
                type: "token_count",
                info: { total_token_usage: { total_tokens } },
              },
            },
          ]),
    ]),
  ]);
}
const day = 86400000;
const stream = codex("same", 2, [
  [day - 1, 10],
  [day, 10],
  [day + 1, 15],
  [day + 2, 3],
  [null, 8],
]);
const tool = replay(claudeReader, [
  {
    type: "assistant",
    sessionId: "same",
    version: "2.1.231",
    uuid: "a",
    parentUuid: null,
    timestamp: day,
    message: {
      role: "assistant",
      usage: { input_tokens: 3, output_tokens: 2 },
      content: [
        { type: "tool_use", id: "t", name: "check" },
        { type: "text", text: "Example" },
      ],
    },
  },
]);

test("cumulative replays, resets, message deltas and unknown dates", () => {
  expect(sessionStats([stream, tool, stream])).toMatchObject({
    sessions: 2,
    observedSessions: 2,
    events: 7,
    unknownDates: 1,
    tokens: 28,
    daily: [
      { date: "1970-01-01", events: 1, tokens: 10 },
      { date: "1970-01-02", events: 5, tokens: 13 },
    ],
    recent: [
      { provider: "codex", id: "same", revision: 2, count: 5 },
      { provider: "claude", id: "same", count: 2 },
    ],
  });
  expect(
    sessionStats([stream, tool], {
      provider: "codex",
      from: "1970-01-02",
      to: "1970-01-02",
    }),
  ).toMatchObject({
    sessions: 1,
    events: 3,
    tokens: 8,
    unknownDates: 0,
    daily: [{ date: "1970-01-02", events: 3, tokens: 8 }],
  });
});

test("unknown and zero usage have different coverage", () => {
  const missing = codex("missing", 1, [[0, null]]);
  const zero = codex("zero", 1, [[0, 0]]);
  expect(sessionStats([missing])).toMatchObject({
    tokens: null,
    observedSessions: 0,
    daily: [{ tokens: null }],
  });
  expect(sessionStats([missing, zero])).toMatchObject({
    tokens: 0,
    observedSessions: 1,
    sessions: 2,
    daily: [{ tokens: 0 }],
  });
  expect(sessionStats([])).toEqual({
    sessions: 0,
    observedSessions: 0,
    events: 0,
    unknownDates: 0,
    tokens: null,
    daily: [],
    recent: [],
  });
});

test("latest revision wins before filtering, including an empty replacement", () => {
  const prior = codex("same", 1, [[0, 999]]);
  const empty = codex("same", 3, []);
  for (const input of [
    [stream, prior],
    [prior, stream],
  ]) {
    expect(sessionStats(input)).toEqual(sessionStats([stream]));
    expect(sessionStats([...input, empty])).toMatchObject({
      sessions: 1,
      events: 0,
      tokens: null,
      recent: [{ revision: 3 }],
    });
    expect(
      sessionStats([...input, empty], { from: "1970-01-01" }).sessions,
    ).toBe(0);
  }
  expect(() => sessionStats([prior, codex("same", 1, [[0, 5]])])).toThrow(
    "conflict",
  );
});

test("reject invalid dates, ranges, providers and unsafe totals", () => {
  for (const filters of [
    { from: "2026-02-30" },
    { to: "today" },
    { from: "2026-02-03", to: "2026-02-02" },
    { provider: "other" as "codex" },
  ])
    expect(() => sessionStats([], filters)).toThrow();
  expect(() =>
    sessionStats([tool, codex("large", 1, [[0, Number.MAX_SAFE_INTEGER]])]),
  ).toThrow();
});
