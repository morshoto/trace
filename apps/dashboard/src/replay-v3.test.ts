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
    sdk.matchReplies(data).map(({ status, selected, reply }) => ({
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

test("retain unmatched replies without attaching them to repeated prompts", () => {
  const input = sample();
  input.events[8].question = "Another request";
  const data = sdk.readReplay(input.key, input);
  expect(sdk.unmatchedReplies(data)).toEqual([data.events[8]]);
  const duplicate = sample();
  duplicate.events.splice(6, 0, { ...duplicate.events[2], item: 4 });
  expect(sdk.matchReplies(sdk.readReplay(input.key, duplicate))[0].status).toBe(
    "ambiguous",
  );
  expect(sdk.unmatchedReplies(sdk.readReplay(input.key, duplicate))).toEqual([
    duplicate.events[9],
  ]);
});
test("uncertain prompts and empty acknowledgements cannot establish choices", () => {
  for (const field of ["confidence", "text"]) {
    const input = sample();
    if (field === "confidence") input.events[2].confidence = "uncertain";
    else input.events[8].text = "";
    expect(
      sdk.matchReplies(sdk.readReplay(input.key, input))[0].selected,
    ).toBeNull();
    expect(
      sdk.matchReplies(sdk.readReplay(input.key, input))[0].reply,
    ).toBeNull();
  }
});

import { dispatch } from "./bridge.js";
test("private worker rejects a foreign projection even with valid legacy events", async () => {
  const raw = readFileSync(
    new URL(
      "../../../fixtures/synthetic/v1/codex-normal.jsonl",
      import.meta.url,
    ),
    "utf8",
  );
  const result = sdk.codexReader.read(raw);
  if (!result.ok) throw Error("fixture");
  const { id, provider, revision } = result.session;
  const request = { op: "detail", key: { id, provider, revision } };
  const send = (log: sdk.ReplayV3) =>
    dispatch(
      {
        search: async () => ({ ok: false, error: "missing" }),
        inspect: async () => ({ ok: true, value: { ...result, log } }),
      },
      request,
    );
  expect(
    (await send(sdk.legacyReplay(result.session, result.activity))).ok,
  ).toBe(true);
  expect((await send(sample())).ok).toBe(false);
});
