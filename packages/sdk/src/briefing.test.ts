import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import {
  createBriefing,
  readCorrections,
  syncSessions,
  writeCorrection,
} from "./index.js";

const key = { provider: "codex", id: "harbor", revision: 2 } as const;
const other = { ...key, id: "second" };
const decisionIds = ["d_line5_3", "d_line5_0"];
async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-briefing-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-harbor.jsonl");
  const source = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  writeFileSync(file, source);
  writeFileSync(
    join(root, "codex-second.jsonl"),
    source.replaceAll("harbor", "second").replace("When?", "OMIT_SECOND"),
  );
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const { scope, revision } = await readCorrections(cache, root, key);
  const selection = {
    scope,
    correctionRevision: revision,
    decisionIds: [...decisionIds],
  };
  return { root, cache, file, source, selection, sync };
}
test("manual private suggestions keep caller order and exact private proposal anchors without inference", async () => {
  const { cache, root, selection, file, source } = await setup();
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(Error("offline"));
  onTestFinished(() => {
    network.mockRestore();
  });
  const draft = await createBriefing(cache, root, key, selection);
  expect(network).not.toHaveBeenCalled();
  expect(draft).toMatchObject({
    version: 1,
    key,
    memo: "",
    scope: selection.scope,
    correctionRevision: 0,
  });
  expect(draft.items.map((item) => item.decisionId)).toEqual(decisionIds);
  expect(draft.items.map((item) => item.source)).toEqual(
    [3, 0].map((item) =>
      expect.objectContaining({
        ...key,
        event: "line5",
        item,
        agent: null,
        option: null,
      }),
    ),
  );
  for (const item of draft.items) {
    expect(item.suggestion).toBe("proposal");
    expect(item.question).toMatch(/\?$/);
    expect(item.topic).toBeTruthy();
  }
  expect(JSON.stringify(draft)).not.toMatch(
    /When|Later|OMIT|Desktop|午後|Check the dates|goal_objective|second|accepted/,
  );
  expect(readFileSync(file, "utf8")).toEqual(source);
});
test("no implicit topics, including a session with eligible decisions", async () => {
  const { cache, root, selection } = await setup();
  const blank = await createBriefing(cache, root, key);
  expect(blank).toEqual({
    version: 1,
    key,
    memo: "",
    scope: selection.scope,
    correctionRevision: 0,
    items: [],
  });
  expect(
    await createBriefing(cache, root, key, { ...selection, decisionIds: [] }),
  ).toEqual(blank);
});
test("a matching decision ID in another session cannot rebind a selection", async () => {
  const { cache, root, selection } = await setup();
  await expect(createBriefing(cache, root, other, selection)).rejects.toThrow();
  await expect(
    createBriefing(cache, root, { ...key, revision: 1 }, selection),
  ).rejects.toThrow();
  await expect(
    createBriefing(cache, root, { ...key, provider: "claude" }, selection),
  ).rejects.toThrow();
  const b = await readCorrections(cache, root, other);
  const scoped = await createBriefing(cache, root, other, {
    ...selection,
    scope: b.scope,
  });
  expect(scoped.items.map((item) => item.source.id)).toEqual([
    "second",
    "second",
  ]);
});
test("duplicate, mixed missing, injected, and excluded decisions fail atomically", async () => {
  const { cache, root, selection } = await setup();
  for (const change of [
    { decisionIds: [...decisionIds, decisionIds[0]] },
    { decisionIds: [...decisionIds, "missing"] },
    { memo: "OMIT_MEMO" },
    { correctionRevision: 1 },
  ]) {
    await expect(
      createBriefing(cache, root, key, { ...selection, ...change }),
    ).rejects.toThrow();
  }
  const edit = { scope: selection.scope, decisionId: decisionIds[1] };
  await writeCorrection(cache, root, key, {
    ...edit,
    expectedRevision: 0,
    op: "replace",
    text: "OMIT_REASON",
  });
  await expect(createBriefing(cache, root, key, selection)).rejects.toThrow();
  const fresh = await createBriefing(cache, root, key, {
    ...selection,
    correctionRevision: 1,
  });
  expect(JSON.stringify(fresh)).not.toContain("OMIT_REASON");
  await writeCorrection(cache, root, key, {
    ...edit,
    expectedRevision: 1,
    op: "exclude",
  });
  await expect(
    createBriefing(cache, root, key, { ...selection, correctionRevision: 2 }),
  ).rejects.toThrow();
});
test("same-key resync invalidates a prior selection even at the same size", async () => {
  const { cache, root, file, source, selection, sync } = await setup();
  writeFileSync(file, source.replace("When?", "Time?"));
  await expect(createBriefing(cache, root, key, selection)).rejects.toThrow();
  sync();
  await expect(createBriefing(cache, root, key, selection)).rejects.toThrow();
});

test("observed actions produce distinct questions without repeating developer statements", async () => {
  const { cache, root, file, source, sync } = await setup();
  const actions = [
    "I accept this proposal.",
    "Instead, use a second queue.",
    "Defer this.",
    "I ran the suite and saw it pass.",
  ];
  const extra = actions.flatMap((message, i) => [
    {
      type: "event_msg",
      timestamp: 20 + i * 2,
      payload: {
        type: "agent_message",
        message: `I propose option OMIT_${i}.`,
      },
    },
    {
      type: "event_msg",
      timestamp: 21 + i * 2,
      payload: { type: "user_message", message },
    },
  ]);
  writeFileSync(
    file,
    source.trimEnd() +
      "\n" +
      extra.map((r) => JSON.stringify(r)).join("\n") +
      "\n",
  );
  sync();
  const { scope } = await readCorrections(cache, root, key);
  const draft = await createBriefing(cache, root, key, {
    scope,
    correctionRevision: 0,
    decisionIds: [11, 13, 15, 17].map((n) => `d_line${n}_0`),
  });
  expect(draft.items.map((i) => i.suggestion)).toEqual([
    "adoption",
    "revision",
    "deferral",
    "verification",
  ]);
  expect(new Set(draft.items.map((i) => i.question)).size).toBe(4);
  for (const text of [...actions, "OMIT_"])
    expect(JSON.stringify(draft)).not.toContain(text);
});
