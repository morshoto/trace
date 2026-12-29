import test from "node:test";
import assert from "node:assert/strict";
import legacy from "../../fixtures/synthetic/v1/golden/codex-normal.dashboard.json" with {
  type: "json",
};
import { Dashboard as V1 } from "../v1/golden.mjs";
import {
  Dashboard,
  migrate,
  display,
  transition,
  projection,
} from "./dashboard.mjs";

test("nonempty private sessions need neither runs nor permission", () => {
  const copy = structuredClone(legacy);
  const state = migrate(copy);
  assert.deepEqual(copy, legacy);
  assert.deepEqual(projection(state), null);
  assert.equal(display(state).status, "complete");
  state.review.runs = [];
  assert.equal(V1.safeParse({ ...copy, review: state.review }).success, false);
  assert.deepEqual(display(state), {
    status: "unevaluated",
    lastSuccess: null,
  });
  assert.equal(projection(state), null);
  assert.ok(V1.parse(legacy));
});
for (const status of ["pending", "cancelled", "error", "insufficient"])
  test(status + " retains labeled prior success", () => {
    const state = migrate(legacy);
    state.review.runs.push({
      ...state.review.runs[0],
      id: "r2",
      time: 2,
      status,
      metrics: [],
    });
    assert.deepEqual(display(state), {
      status,
      lastSuccess: state.review.runs[0],
    });
  });
test("only current approval projects, including after undo", () => {
  const initial = migrate(legacy);
  assert.throws(() => transition(initial, "approve"));
  const draft = transition(initial, "edit", legacy.briefing);
  assert.equal(projection(draft), null);
  const approved = transition(draft, "approve");
  assert.equal(projection(approved).items.length, 1);
  const changed = structuredClone(approved);
  changed.sharing.briefing.items[0].question = "Changed?";
  assert.throws(() => projection(changed));
  for (const state of [
    transition(approved, "revoke"),
    transition(approved, "edit", legacy.briefing),
  ]) {
    assert.equal(projection(state), null);
    assert.throws(() =>
      Dashboard.parse({
        ...state,
        sharing: {
          ...state.sharing,
          receipt: approved.sharing.receipt,
          state: "approved",
        },
      }),
    );
  }
  assert.throws(() =>
    transition(initial, "edit", { ...legacy.briefing, session: "foreign" }),
  );
});
test("rewrapping a revoked or legacy receipt cannot restore consent", () => {
  const approved = transition(
    transition(migrate(legacy), "edit", legacy.briefing),
    "approve",
  );
  const revoked = transition(approved, "revoke");
  for (const approval of [approved.sharing.receipt.approval, legacy.approval]) {
    const sharing = {
      ...revoked.sharing,
      state: "approved",
      receipt: { generation: revoked.sharing.generation, approval },
    };
    assert.throws(() => projection({ ...revoked, sharing }));
  }
});
