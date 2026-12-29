import { expect, test } from "vitest";
import type { PrivateBriefing } from "@trace-internal/sdk";
import { dispatch } from "./bridge.js";

test("the private briefing bridge rejects rebound, injected or reordered topics", async () => {
  const key = { provider: "codex" as const, id: "harbor", revision: 2 };
  const scope = "b".repeat(64);
  const selection = {
    scope,
    correctionRevision: 1,
    decisionIds: ["d_line5_1", "d_line5_0"],
  };
  const input = { op: "briefing", key, selection };
  const draft: PrivateBriefing = {
    version: 1,
    key,
    memo: "",
    scope,
    correctionRevision: 1,
    items: selection.decisionIds.map((decisionId, i) => ({
      decisionId,
      suggestion: "proposal",
      topic: "Proposal",
      question: "Discuss?",
      source: {
        ...key,
        version: 3,
        event: "line5",
        item: 1 - i,
        agent: null,
        start: 0,
        end: 4,
        option: null,
      },
    })),
  };
  const run = (value: PrivateBriefing, request: unknown = input) =>
    dispatch(
      {
        search: async () => {
          throw Error();
        },
        inspect: async () => {
          throw Error();
        },
        briefing: async () => ({ ok: true as const, value }),
      },
      request,
    );
  expect(await run(draft)).toEqual({ ok: true, value: draft });
  const foreign = { ...key, id: "elsewhere" };
  for (const patch of [
    { key: foreign },
    { memo: "hidden" },
    { scope: "0".repeat(64) },
    { correctionRevision: 0 },
    { items: [] },
    { items: [...draft.items].reverse() },
    {
      items: draft.items.map((item) => ({
        ...item,
        source: { ...item.source, ...foreign },
      })),
    },
  ]) {
    expect(await run({ ...draft, ...patch })).toEqual({
      ok: false,
      error: "conflict",
    });
  }
  expect(await run(draft, { op: "briefing", key })).toEqual({
    ok: false,
    error: "conflict",
  });
});
