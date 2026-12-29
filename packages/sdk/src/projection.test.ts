import { expect, test } from "vitest";
import { codexReader, claudeReader, readReplay } from "./index.js";

test("the SDK retains omitted measurement anchors without changing v1 counts", () => {
  const result = codexReader.read(
    [
      {
        type: "session_meta",
        payload: { id: "usage", cli_version: "0.169.1" },
      },
      {
        type: "event_msg",
        timestamp: 0,
        payload: { type: "agent_message", message: "ready" },
      },
      {
        type: "event_msg",
        timestamp: 1,
        payload: {
          type: "token_count",
          info: { total_token_usage: { total_tokens: 7 } },
          excluded: "HIDDEN",
        },
      },
      {
        type: "event_msg",
        timestamp: 2,
        payload: { type: "user_message", message: "next" },
      },
    ]
      .map((r) => JSON.stringify(r))
      .join("\n"),
  );
  if (!result.ok) throw Error("fixture");
  expect(result.session.events.map((e) => e.id)).toEqual(["line2", "line4"]);
  const log = readReplay(result.session, result.log);
  expect(log.events.map((e) => [e.event, e.kind, e.time, e.order])).toEqual([
    ["line2", "message", 0, 0],
    ["line3", "gap", 1, 1],
    ["line4", "message", 2, 2],
  ]);
  expect(JSON.stringify(result)).not.toContain("HIDDEN");
});
test("Claude projection preserves the deduplicated multiblock source", () => {
  const line = JSON.stringify({
    sessionId: "multi",
    version: "2.1.231",
    uuid: "a",
    type: "assistant",
    parentUuid: null,
    message: {
      role: "assistant",
      content: [
        { type: "text", text: "ready" },
        { type: "text", text: "again" },
      ],
    },
  });
  const result = claudeReader.read(line + "\n" + line);
  if (!result.ok) throw Error("fixture");
  expect(
    readReplay(result.session, result.log).events.map((e) => [
      e.event,
      e.source.block,
    ]),
  ).toEqual([
    ["a", 0],
    ["a_b1", 1],
  ]);
});
