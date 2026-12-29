import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import * as sdk from "../../../packages/sdk/src/index.js";
function sample(name = "replay") {
  return JSON.parse(
    readFileSync(
      new URL(`../../../fixtures/synthetic/v3/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
}
test("display answers beside original options without moving delayed replies", () => {
  const input = sample();
  const data = sdk.readReplay(input.key, input);
  expect(
    sdk
      .matchReplies(data)
      .map(({ status, selected, reply }) => ({
        status,
        selected,
        reply: reply?.event ?? null,
      })),
  ).toEqual(sample("answers"));
  expect(data.events.map((e) => e.event)).toEqual(
    input.events.map((e: { event: string }) => e.event),
  );
});
test("wrong question, child and duplicate replies cannot select a choice", () => {
  for (const patch of [
    { question: "other" },
    { agent: "side", role: "unknown", confidence: "uncertain" },
    { callId: "other" },
  ]) {
    const input = sample();
    for (const row of input.events.slice(8, 11)) Object.assign(row, patch);
    expect(sdk.matchReplies(sdk.readReplay(input.key, input))[0].status).toBe(
      "pending",
    );
  }
  const input = sample();
  input.events.push({ ...input.events[8], event: "again", order: 8 });
  expect(sdk.matchReplies(sdk.readReplay(input.key, input))[0].status).toBe(
    "ambiguous",
  );
});
