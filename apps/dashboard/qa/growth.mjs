import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  localRubric,
  readGrowth,
  runEvaluation,
} from "../../../packages/sdk/dist/index.js";
import { evaluationSession, normal } from "./evaluation-fixture.mjs";

test("the local Growth route uses persisted results and preserves the selected period on return", async (t) => {
  const { page, cache, root } = await evaluationSession(t, (root) => {
    const input = join(root, "codex-normal.jsonl");
    const source = readFileSync(input, "utf8").replaceAll(
      '{"type":"event_msg"',
      '{"timestamp":"2026-01-02T00:00:00Z","type":"event_msg"',
    );
    writeFileSync(input, source);
  });
  for (let i = 0; i < 2; i++)
    await runEvaluation(cache, root, normal, { evaluator: localRubric });
  const report = readGrowth(cache, root, { period: "month" });
  assert.equal(report.series[0].periods[0].count, 1);
  assert.equal(report.excluded.rerun, 1);

  await page.locator('nav a[href="#growth"]').click();
  await page
    .getByRole("combobox", { name: "Period", exact: true })
    .selectOption("month");
  const table = page.getByRole("table");
  await table.getByText("1", { exact: true }).waitFor();
  await page
    .getByRole("region", { name: "Excluded attempts" })
    .getByText("Earlier runs")
    .waitFor();
  assert.equal(await table.getByRole("row").count(), 2);
  await page.setViewportSize({ width: 360, height: 800 });
  for (const language of ["ja", "en"]) {
    await page.locator(".language select").selectOption(language);
    assert.equal(
      await table
        .getByRole("rowheader")
        .locator("time")
        .evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        }),
      1,
    );
  }
  const trigger = table.getByRole("button", { name: /codex-normal/ });
  await trigger.press("Enter");
  await page.locator(".timeline article").first().waitFor();
  const active = page.locator("nav button[aria-current=page]");
  await active.waitFor({ timeout: 1800 });
  await page.locator(".breadcrumb [aria-current=page]").waitFor();
  await active.press("Enter");
  assert.ok(
    await page
      .locator("main h1")
      .evaluate((el) => el === document.activeElement),
  );
  await page.locator('nav a[href="#growth"]').click();
  await trigger.waitFor();
  assert.ok(await trigger.evaluate((el) => document.activeElement === el));
  await trigger.press("Enter");
  await page.locator(".timeline article").first().waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await trigger.evaluate((el) => document.activeElement === el));
  assert.equal(
    await page
      .getByRole("combobox", { name: "Period", exact: true })
      .inputValue(),
    "month",
  );
  assert.equal(new URL(page.url()).hash, "#growth");
});
