import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  localRubric,
  readEvaluations,
  runEvaluation,
} from "../../../packages/sdk/dist/index.js";
import { enterMap, evaluationSession, normal } from "./evaluation-fixture.mjs";

test("reopen two profiles and return from the original run without scoring again", async (t) => {
  const { page, cache, root, profile } = await evaluationSession(t);
  const file = join(root, "codex-normal.jsonl");
  const bytes = readFileSync(file);
  const first = await runEvaluation(cache, root, normal, {
    evaluator: localRubric,
  });
  const second = await runEvaluation(cache, root, normal, {
    evaluator: localRubric,
    profileFile: profile,
  });
  const before = readEvaluations(cache, root, normal);
  assert.deepEqual(before, [second, first]);
  await page.setViewportSize({ width: 360, height: 800 });
  await enterMap(page);
  const history = page.getByRole("region", { name: "Evaluation history" });
  await history.getByText(/Not comparable/).waitFor();
  assert.equal(
    await page.locator("[data-applied]").getAttribute("data-applied"),
    second.id,
  );
  const earlier = history.getByRole("button").last();
  await earlier.press("Enter");
  assert.equal(
    await page.locator("[data-applied]").getAttribute("data-applied"),
    first.id,
  );
  assert.equal(await page.getByRole("meter").getAttribute("value"), "50");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "H2");
  const axis = page.getByRole("figure").getByRole("button");
  await axis.press("Enter");
  await page.locator('[data-event="line3"][aria-pressed=true]').waitFor();
  await page.locator(".language select").selectOption("ja");
  await page.keyboard.press("Escape");
  await axis.waitFor();
  assert.ok(await axis.evaluate((el) => el === document.activeElement));
  assert.equal(
    await page.locator("[data-applied]").getAttribute("data-applied"),
    first.id,
  );
  await page.getByRole("region", { name: "評価履歴" }).waitFor();
  assert.deepEqual(readEvaluations(cache, root, normal), before);
  assert.deepEqual(readFileSync(file), bytes);
});
