import { test, expect } from "vitest";
import type { BriefingState } from "@trace-internal/sdk";
import { dispatch } from "./bridge.js";
test("draft bridge validates session, saved generation, order and private state", async () => {
  const key = { provider: "codex", id: "harbor", revision: 2 } as const;
  const scope = "1".repeat(64);
  const edit = {
    op: "save",
    scope,
    generation: 3,
    correctionRevision: 1,
    items: [],
    memo: "private",
  };
  const state: BriefingState = {
    draft: {
      version: 1,
      key,
      scope,
      correctionRevision: 1,
      memo: "private",
      items: [],
    },
    generation: 4,
    saved: true,
    blocked: [],
    needsReview: false,
    approvalKey: null,
  };
  function run(
    value: BriefingState,
    request: unknown = { op: "edit-briefing", key, edit },
  ) {
    const result = async () => ({ ok: true as const, value });
    return dispatch(
      {
        search: async () => {
          throw Error();
        },
        inspect: async () => {
          throw Error();
        },
        readBriefing: result,
        editBriefing: result,
      },
      request,
    );
  }
  expect(await run(state)).toEqual({ ok: true, value: state });
  for (const bad of [
    { ...state, generation: 3 },
    { ...state, saved: false },
    { ...state, approvalKey: "A" },
    { ...state, draft: { ...state.draft, scope: "2".repeat(64) } },
    { ...state, draft: { ...state.draft, memo: "other" } },
  ])
    expect(await run(bad)).toEqual({ ok: false, error: "conflict" });
  const foreign = {
    ...state,
    draft: { ...state.draft, key: { ...key, id: "other" } },
  };
  expect(await run(foreign, { op: "read-briefing", key })).toEqual({
    ok: false,
    error: "conflict",
  });
  expect(
    await run(state, {
      op: "edit-briefing",
      key,
      edit: { ...edit, approvalKey: "unexpected" },
    }),
  ).toEqual({ ok: false, error: "invalid" });
});
