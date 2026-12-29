import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import * as sdk from "./index.js";

function sample(name = "replay") {
  return JSON.parse(
    readFileSync(
      new URL(`../../../fixtures/synthetic/v3/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
}
const replay = sample();
const ref = {
  version: 3,
  ...replay.key,
  event: "p",
  agent: null,
  item: 0,
  start: 2,
  end: 4,
  option: null,
};
test("resolve exact UTF-16 excerpts including indexed options", () => {
  expect(sdk.resolveExcerpt(replay, ref)).toMatchObject({
    text: "🌱",
    role: "developer",
    confidence: "observed",
  });
  expect(
    sdk.resolveExcerpt(replay, {
      ...ref,
      event: "q",
      item: 1,
      option: 1,
      start: 0,
    }),
  ).toMatchObject({ text: "Wait", role: "assistant" });
  for (const patch of [
    { version: 2 },
    { id: "foreign" },
    { provider: "claude" },
    { revision: 1 },
    { event: "gone" },
    { agent: "side" },
    { item: 1 },
    { start: 3 },
    { end: 3 },
    { end: 2 },
    { end: 99 },
    { option: 0 },
  ]) {
    expect(() => sdk.resolveExcerpt(replay, { ...ref, ...patch })).toThrow();
  }
});
test("no actor promotion or ambiguous source coordinates", () => {
  const input = sample();
  input.events.push(input.events[0]);
  expect(() => sdk.readReplay(input.key, input)).toThrow();
  for (const index of [0, 7, 11]) {
    const copy = sample();
    copy.events[index].role = "developer";
    expect(() => sdk.readReplay(copy.key, copy)).toThrow();
  }
  expect(() =>
    sdk.readReplay({ ...replay.key, revision: 4 }, replay),
  ).toThrow();
});
test("analytics validate bounds, coverage and disclosure", () => {
  expect(sdk.readReplay(replay.key, replay)).toEqual(replay);
  const scope = sample("workspace");
  expect(sdk.readWorkspace(scope)).toEqual(scope);
  scope.hours[0].directory = "dir_02";
  expect(() => sdk.readWorkspace(scope)).toThrow();
  for (const patch of [
    { usage: { ...replay.usage, output: 6 } },
    { usage: { ...replay.usage, total: 18 } },
    { directory: { key: "/home/data", label: "data" } },
    { executions: [{ ...replay.executions[0], arguments: "excluded" }] },
    { executions: [{ ...replay.executions[0], names: ["git --help"] }] },
  ]) {
    expect(() => sdk.readReplay(replay.key, { ...replay, ...patch })).toThrow();
  }
});

test("unknown summaries remain unavailable and known zero stays measured", () => {
  const input = sample();
  input.usage = null;
  input.executions = null;
  input.directory = null;
  expect(sdk.readReplay(input.key, input)).toEqual(input);
  const measured = sample();
  measured.usage = {
    input: 0,
    cachedInput: 0,
    output: 0,
    total: 0,
    coverage: "complete",
    bins: [{ start: 0, end: 1, output: 0 }],
    models: [],
  };
  expect(sdk.readReplay(input.key, measured).usage?.output).toBe(0);
});
test("directory drill-down keys are unique and scoped to a revision", () => {
  for (const mutate of [
    (s: sdk.WorkspaceV3) => s.hours.push(s.hours[0]),
    (s: sdk.WorkspaceV3) => s.hours[0].sessions[0].revision++,
    (s: sdk.WorkspaceV3) =>
      s.directories[0].sessions.push(s.directories[0].sessions[0]),
    (s: sdk.WorkspaceV3) => (s.directories[0].coverage = "unknown" as const),
    (s: sdk.WorkspaceV3) => (s.hours[0].count = 0),
  ]) {
    const workspace = sample("workspace");
    mutate(workspace);
    expect(() => sdk.readWorkspace(workspace)).toThrow();
  }
});
