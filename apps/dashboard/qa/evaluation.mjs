import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { evaluationSession, enterMap, normal } from "./evaluation-fixture.mjs";
import {
  readEvaluations,
  createSessionBrowser,
} from "../../../packages/sdk/dist/index.js";
import { evaluationWorker } from "../dist/evaluation-worker.js";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const run = async (page) => {
  await button(page, "Evaluate").click();
  await button(page, "Run evaluation").click();
};
test("profile, evidence and confirmation apply only to one exact session", async (t) => {
  const { page, root, cache, dir } = await evaluationSession(t);
  const file = join(root, "codex-normal.jsonl");
  const bytes = readFileSync(file);
  const history = () => readEvaluations(cache, root, normal);
  await enterMap(page);
  const select = page.getByRole("combobox", { name: "Profile", exact: true });
  assert.equal(
    await page
      .getByRole("combobox", { name: "Evaluator", exact: true })
      .count(),
    0,
  );
  assert.equal(
    await page.getByRole("option", { name: "Codex", exact: true }).count(),
    0,
  );
  await page.getByText(/Local rubric only/).waitFor();
  await select.selectOption("team");
  await button(page, "Evaluate").press("Enter");
  const dialog = page.getByRole("dialog");
  const summary =
    (await dialog.innerText()) +
    (await dialog.getByRole("textbox").inputValue());
  assert.match(summary, /I chose to test the boundary/);
  assert.doesNotMatch(summary, /We could test|Recorded step 2|claude-normal/);
  for (const s of ["codex-normal", "1.2.0", "local-rubric-v1", "庭のレビュー"])
    assert.ok(summary.includes(s));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(
    await button(page, "Evaluate").evaluate(
      (el) => el === document.activeElement,
    ),
  );
  await page.locator(".language select").selectOption("ja");
  await page.getByText(/端末内の評価基準のみ/).waitFor();
  await page.locator(".language select").selectOption("en");
  assert.equal(history().length, 0);
  await select.selectOption("default");
  await run(page);
  await page.getByRole("meter").waitFor();
  assert.equal(history()[0].mode, "fresh");
  assert.equal(history()[0].scores.total, 50);
  const id = history()[0].id;
  const axis = page.getByRole("figure").getByRole("button");
  await axis.press("Enter");
  await page.locator('[data-event="line3"][aria-pressed=true]').waitFor();
  await button(page, "Back to Skill Map").click();
  assert.ok(await axis.evaluate((el) => el === document.activeElement));
  await page.getByLabel("Weight · Decision-making").fill("5");
  await button(page, "Apply weights").click();
  await page.getByText("50%", { exact: true }).first().waitFor();
  assert.equal(history().length, 1);
  assert.equal(history()[0].id, id);
  await select.selectOption("team");
  appendFileSync(join(dir, "rubric.md"), "\nChanged input\n");
  await button(page, "Evaluate").click();
  await page.getByRole("alert").waitFor();
  assert.equal(history().length, 1);
  assert.equal(
    await page.locator("[data-applied]").getAttribute("data-applied"),
    id,
  );
  await button(page, "Refresh profiles").click();
  await page.waitForFunction(
    () =>
      document.querySelector("main select:has(option[value=default])")
        ?.value === "default",
  );
  await select.selectOption("team");
  await run(page);
  await page
    .locator('[data-applied]:not([data-applied="' + id + '"])')
    .waitFor();
  assert.equal(history()[0].mode, "reuse");
  assert.equal(history()[0].status, "insufficient");
  assert.deepEqual(readFileSync(file), bytes);
  assert.equal(
    readEvaluations(cache, root, {
      provider: "claude",
      id: "claude-normal",
      revision: 1,
    }).length,
    0,
  );
});
test("progress, language changes and cancel stay available past five seconds", async (t) => {
  const { page, cache, root } = await evaluationSession(t);
  await enterMap(page);
  await run(page);
  await page.getByRole("meter").waitFor();
  const initial = readEvaluations(cache, root, normal)[0].id;
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const local = window.traceLocal,
      send = local.evaluation;
    let release;
    local.evaluation = async (key, action) => {
      if (action.type === "run")
        return new Promise((resolve) => {
          release = resolve;
        });
      if (action.type === "cancel") {
        const { value } = await send(key, { type: "open" });
        const cancelled = {
          ...value.reports[0],
          id: action.job,
          status: "cancelled",
          error: "cancelled",
          scores: null,
          report: null,
          evidenceAvailable: false,
        };
        release({
          ok: true,
          value: {
            ...value,
            reports: [cancelled, ...value.reports],
            resultId: action.job,
          },
        });
      }
      if (["cancel", "progress"].includes(action.type))
        return {
          ok: true,
          value: { key, choices: [], reports: [], stage: "running" },
        };
      return send(key, action);
    };
  });
  await button(page, "Skill Map").click();
  await run(page);
  await wait(5100);
  await page.getByText("Evaluating this session…").waitFor();
  await page.locator(".language select").selectOption("ja");
  await button(page, "実行中の評価をキャンセル").click();
  await page.getByText("評価をキャンセルしました。").waitFor();
  assert.equal(
    await page.locator("[data-applied]").getAttribute("data-applied"),
    initial,
  );
  assert.equal(readEvaluations(cache, root, normal).length, 1);
});
test("worker rejects foreign cancellation and discards a late evaluator response", async (t) => {
  const { root, cache } = await evaluationSession(t);
  let begin, release;
  const invoked = new Promise((resolve) => {
    begin = resolve;
  });
  const evaluator = {
    mode: "local",
    model: "slow",
    evaluate: async () => {
      begin();
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  };
  const client = evaluationWorker(
    cache,
    root,
    createSessionBrowser(cache, root).inspect,
    undefined,
    evaluator,
  );
  const opened = await client(normal, { type: "open" });
  const job = randomUUID();
  const scope = { slot: "default", job, evaluator: "local" };
  const preview = await client(normal, { type: "preview", ...scope });
  assert.equal(preview.ok, true);
  const running = client(normal, {
    evaluator: "local",
    type: "run",
    slot: "default",
    job,
    expected: opened.value.choices[0].expected,
  });
  await invoked;
  assert.equal(
    (await client({ ...normal, revision: 2 }, { type: "cancel", job })).ok,
    false,
  );
  assert.equal(
    (await client(normal, { type: "progress", job })).value.stage,
    "running",
  );
  await client(normal, { type: "cancel", job });
  const result = await running;
  assert.equal(result.value.reports[0].status, "cancelled");
  release([]);
  await wait(10);
  assert.equal(readEvaluations(cache, root, normal)[0].scores, null);
});
