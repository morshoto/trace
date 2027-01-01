import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { decisionFixture } from "./decision-fixture.mjs";
import { openDashboard } from "../dist/launcher.js";

const key = { provider: "codex", id: "harbor", revision: 2 };
async function review(page) {
  await page
    .getByRole("button", { name: /harbor/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Decision Review", exact: true })
    .click();
  await page.getByRole("article", { name: "When?" }).waitFor();
}
const click = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
test("correction and exclusion persist, undo restores CLI selection and keeps input bytes", async (t) => {
  const { page, root, cache, run, file, close } = await decisionFixture(t);
  const original = readFileSync(file);
  const cli = () =>
    JSON.parse(
      run("decisions", "--provider", "codex", "--id", key.id, "--revision", "2")
        .stdout,
    );
  await page.setViewportSize({ width: 360, height: 800 });
  await review(page);
  const before = cli();
  const text = "<img src=x> 最終確認";
  await click(page, "Edit rationale");
  await page.getByLabel("Corrected rationale").fill(text);
  await click(page, "Save correction");
  await page.getByText(text, { exact: true }).waitFor();
  assert.equal(await page.locator("article img").count(), 0);
  assert.equal(cli().decisions[0].correctedRationale, text);
  await click(page, "Exclude from selection");
  await page
    .getByText("Excluded from future selection", { exact: true })
    .waitFor();
  assert.deepEqual(cli().decisions, before.decisions.slice(1));
  const blocked = await page.evaluate(async (key) => {
    const { value } = await window.traceLocal.review(key);
    return window.traceLocal.save(key, {
      scope: value.overlay.scope,
      expectedRevision: value.overlay.revision,
      decisionId: value.items[0].id,
      op: "replace",
      text: "No implicit undo",
    });
  }, key);
  assert.equal(blocked.ok, false);
  assert.deepEqual(cli().decisions, before.decisions.slice(1));
  await close();
  const view = await openDashboard(cache, root, true);
  t.after(view.close);
  const app = view.page;
  app.setDefaultTimeout(6000);
  await review(app);
  await app.getByText(text, { exact: true }).waitFor();
  await app
    .getByText("Excluded from future selection", { exact: true })
    .waitFor();
  await click(app, "Undo last change");
  await app.getByRole("button", { name: "Edit rationale" }).waitFor();
  assert.equal(cli().decisions[0].correctedRationale, text);
  await click(app, "Undo last change");
  await app.getByText(text, { exact: true }).waitFor({ state: "hidden" });
  const restored = cli();
  assert.deepEqual(restored.decisions, before.decisions);
  assert.equal(restored.provenance.correctionRevision, 4);
  assert.deepEqual(readFileSync(file), original);
  assert.equal(await app.evaluate(() => navigator.onLine), false);
});
test("stale edits require reload and never replace an intervening correction", async (t) => {
  const { page } = await decisionFixture(t);
  await review(page);
  const result = await page.evaluate(async (key) => {
    const { value } = await window.traceLocal.review(key);
    return window.traceLocal.save(key, {
      scope: value.overlay.scope,
      decisionId: value.items[0].id,
      expectedRevision: 0,
      op: "replace",
      text: "Earlier revision",
    });
  }, key);
  assert.equal(result.ok, true);
  await click(page, "Exclude from selection");
  await page.getByRole("alert").waitFor();
  await click(page, "Reload decisions");
  await page.getByText("Earlier revision", { exact: true }).waitFor();
  assert.equal(
    await page.getByText("Excluded from future selection").count(),
    0,
  );
});
