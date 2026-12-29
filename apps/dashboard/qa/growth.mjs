import assert from "node:assert/strict";
import test from "node:test";
import { evaluationSession, enterMap } from "./evaluation-fixture.mjs";
test("the local Growth route uses persisted results and preserves the selected period on return", async (t) => {
  const { page } = await evaluationSession(t);
  await enterMap(page);
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Evaluate", exact: true }).click();
    await page.getByRole("button", { name: "Run evaluation" }).click();
    await page.getByRole("meter").waitFor();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  }
  await page.locator('nav a[href="#growth"]').click();
  await page.getByLabel("Period", { exact: true }).selectOption("month");
  const table = page.getByRole("table");
  await table.getByText("1", { exact: true }).waitFor();
  assert.equal(await table.getByRole("row").count(), 2);
  const trigger = table.getByRole("button", { name: /codex-normal/ });
  await trigger.press("Enter");
  await page.locator(".timeline article").first().waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await trigger.evaluate((el) => document.activeElement === el));
  assert.equal(
    await page.getByLabel("Period", { exact: true }).inputValue(),
    "month",
  );
  assert.equal(new URL(page.url()).hash, "#growth");
});
