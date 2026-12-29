import assert from "node:assert/strict";
import test from "node:test";
import {
  localRubric,
  reweightScores,
  runEvaluation,
} from "../../packages/sdk/dist/index.js";
import { withTrial, delayedCancellation } from "./evaluation-paths.mjs";

test("the four benchmark actions reach distinct, verified paths", async () => {
  for (const path of ["fresh", "cache", "reuse", "weights"]) {
    await withTrial(
      path,
      async ({ cache, root, key, profileFile, before, verify }) => {
        let calls = 0;
        const evaluator = {
          ...localRubric,
          evaluate(payload) {
            calls++;
            return localRubric.evaluate(payload);
          },
        };
        if (path === "weights") {
          const changed = reweightScores(before[0].scores, {
            choice: 40,
            detail: 40,
          });
          assert.equal(changed.total, 50);
        } else {
          await runEvaluation(cache, root, key, { profileFile, evaluator });
        }
        assert.equal(calls, Number(path === "reuse" || path === "fresh"));
        assert.equal(verify(), path);
      },
    );
  }
});

test("unchanged stale charts cannot count as a completed evaluation", async () => {
  await withTrial("cache", ({ verify }) => assert.throws(verify));
});

test(
  "late replies after cancellation preserve the prior chart",
  { timeout: 5000 },
  async () => {
    const result = await delayedCancellation(20);
    assert.equal(result.status, "cancelled");
    assert.ok(result.delayMs >= 19);
    assert.equal(result.priorSuccess, true);
    assert.equal(result.lateIgnored, true);
  },
);
