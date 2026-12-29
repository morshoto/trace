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
  expect(sdk.readWorkspace([replay.key], scope)).toEqual(scope);
  scope.hours[0].directory = "dir_02";
  expect(() => sdk.readWorkspace([replay.key], scope)).toThrow();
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
    samples: [{ event: "a", time: null, output: 0 }],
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
    (s: sdk.WorkspaceV3) => {
      s.directories[0].coverage = "unknown" as const;
    },
    (s: sdk.WorkspaceV3) => {
      s.hours[0].count = 0;
    },
  ]) {
    const workspace = sample("workspace");
    mutate(workspace);
    expect(() => sdk.readWorkspace([replay.key], workspace)).toThrow();
  }
});
test("reject stale or foreign workspaces even with internally consistent hours", () => {
  const input = sample("workspace");
  expect(() =>
    sdk.readWorkspace([{ ...replay.key, id: "other" }], input),
  ).toThrow();
  expect(() =>
    sdk.readWorkspace([{ ...replay.key, revision: 4 }], input),
  ).toThrow();
  const later = { ...replay.key, revision: 4 };
  input.directories[0].sessions.push(later);
  expect(() => sdk.readWorkspace([replay.key, later], input)).toThrow();
});
test("source positions belong to one physical event", () => {
  expect(sdk.readReplay(replay.key, replay).events[2].source.line).toBe(4);
  const input = sample();
  input.events[3].source.line++;
  expect(() => sdk.readReplay(input.key, input)).toThrow();
});
test("legacy replay does not grant new authorship or copy context and tool output", () => {
  const session = {
    ...replay.key,
    version: 1,
    providerVersion: null,
    events: [
      {
        id: "c",
        order: 0,
        kind: "message",
        speaker: "context",
        text: "INTERNAL",
        source: { segment: 1, line: 1 },
      },
      {
        id: "t",
        order: 1,
        kind: "tool",
        speaker: "tool",
        callId: "exec",
        output: "PRIVATE",
        source: { segment: 1, line: 2 },
      },
      {
        id: "u",
        order: 2,
        kind: "message",
        speaker: "unknown",
        text: "hello",
        source: { segment: 1, line: 3 },
      },
    ],
  };
  const activity = {
    ...replay.key,
    version: 2,
    startedAt: null,
    lastActivity: null,
    events: session.events.map(({ id }: { id: string }) => ({
      id,
      time: null,
    })),
  };
  const migrated = sdk.legacyReplay(session, activity);
  expect(migrated).toMatchObject({
    version: 3,
    usage: null,
    executions: null,
    directory: null,
  });
  expect(JSON.stringify(migrated)).not.toMatch(/INTERNAL|PRIVATE|developer/);
  expect(migrated.events[2].confidence).toBe("uncertain");
  expect(() =>
    sdk.legacyReplay(session, { ...activity, revision: 9 }),
  ).toThrow();
});

import { replayDigest, hash } from "./sync.js";
import { createHash } from "node:crypto";
test("projection changes invalidate same-revision cache identity", () => {
  const raw = readFileSync(
    new URL(
      "../../../fixtures/synthetic/v1/codex-normal.jsonl",
      import.meta.url,
    ),
    "utf8",
  );
  const item = sdk.codexReader.read(raw);
  if (!item.ok) throw Error("fixture");
  const log = sdk.legacyReplay(item.session, item.activity);
  expect(replayDigest({ ...item, log })).not.toBe(
    replayDigest({
      ...item,
      log: { ...log, directory: { key: "other", label: "other" } },
    }),
  );
  const old = createHash("sha256").update("codex").update(raw).digest("hex");
  expect(hash("codex", raw)).not.toBe(old);
});
test("reject timestamps outside the representable UTC range", () => {
  const input = sample();
  input.events[0].time = Number.MAX_SAFE_INTEGER;
  expect(() => sdk.readReplay(input.key, input)).toThrow();
});
test("filterable output retains measured sample times and conserves every bin", () => {
  const input = sample();
  input.usage.samples = [
    { event: "a", time: 3000, output: 2 },
    { event: "end", time: null, output: 3 },
  ];
  input.usage.bins = [
    { start: 0, end: 1, output: 2 },
    { start: 1, end: 2, output: 3 },
  ];
  expect(sdk.readReplay(input.key, input).usage?.samples).toEqual(
    input.usage.samples,
  );
  input.usage.bins = [
    { start: 0, end: 1, output: 3 },
    { start: 1, end: 2, output: 2 },
  ];
  expect(() => sdk.readReplay(input.key, input)).toThrow();
  input.usage.bins = [{ start: 0, end: 3, output: 5 }];
  expect(() => sdk.readReplay(input.key, input)).toThrow();
  input.usage.bins = [{ start: 0, end: 2, output: 5 }];
  input.usage.samples[0].event = "foreign";
  expect(() => sdk.readReplay(input.key, input)).toThrow();
});

test("model and measurement anchors advance in source order", () => {
  const input = sample();
  input.usage.models.reverse();
  expect(() => sdk.readReplay(input.key, input)).toThrow();
  input.usage.models.reverse();
  input.usage.models[1].event = "a";
  expect(() => sdk.readReplay(input.key, input)).toThrow();
  input.usage.models = [];
  input.usage.samples.push({ event: "a", time: null, output: 0 });
  input.usage.bins[0].end = 2;
  expect(() => sdk.readReplay(input.key, input)).toThrow();
});
