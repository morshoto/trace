import assert from "node:assert/strict";
import test from "node:test";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openDashboard } from "../dist/launcher.js";
import { decisionFixture } from "./decision-fixture.mjs";

const button = (p, name) => p.getByRole("button", { name, exact: true });
const memo = (p) =>
  p.getByRole("textbox", { name: "Private memo", exact: true });
async function select(p, id) {
  const picker = p.getByRole("combobox", { name: "Session", exact: true });
  const option = picker.getByRole("option", { name: new RegExp(id) });
  await picker.selectOption(await option.elementHandle());
  await memo(p).waitFor();
}
const open = (p) => p.getByRole("link", { name: "1on1", exact: true }).click();
test("memo-only save, locale, second session, restart and explicit deletion", async (t) => {
  const { page, root, cache, close, file } = await decisionFixture(t, (dir) =>
    copyFileSync(
      new URL(
        "../../../fixtures/synthetic/v1/codex-normal.jsonl",
        import.meta.url,
      ),
      join(dir, "codex-normal.jsonl"),
    ),
  );
  const original = readFileSync(file),
    note = "  具体的な質問  ";
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await select(page, "codex-normal");
  await memo(page).fill(note);
  await page.locator(".language select").selectOption("ja");
  assert.equal(
    await page
      .getByRole("textbox", { name: "非公開メモ", exact: true })
      .inputValue(),
    note,
  );
  await page.locator(".language select").selectOption("en");
  await button(page, "Save private memo").click();
  await page.getByText("Saved locally").waitFor();
  await select(page, "harbor");
  assert.equal(await memo(page).inputValue(), "");
  await close();
  const view = await openDashboard(cache, root, true);
  t.after(view.close);
  const app = view.page;
  app.setDefaultTimeout(6000);
  await open(app);
  await select(app, "codex-normal");
  assert.equal(await memo(app).inputValue(), note);
  await app.setViewportSize({ width: 2326, height: 1300 });
  const heading = await app
    .getByRole("heading", { name: /Private agenda/ })
    .boundingBox();
  const field = await memo(app).boundingBox();
  assert.ok(
    heading && field && Math.abs(field.x - heading.x) < 50,
    "A memo without topics follows its prompt in one column",
  );
  assert.equal(await app.getByRole("button", { name: /Share/ }).count(), 0);
  await button(app, "Delete saved draft").click();
  await button(app, "Confirm deletion").click();
  await app.getByText("Private draft", { exact: true }).waitFor();
  assert.equal(await memo(app).inputValue(), "");
  assert.deepEqual(readFileSync(file), original);
});
test("editing an ordered agenda guards Escape, saves and rejects intervening corrections", async (t) => {
  const { page } = await decisionFixture(t);
  await page
    .getByRole("button", { name: /^Plan the harbor visit/ })
    .first()
    .click();
  await button(page, "Decision Review").click();
  const checkbox = page.getByRole("checkbox");
  await checkbox.check();
  await page
    .locator(".reading-panel")
    .getByRole("button", { name: /Notes\?/ })
    .click();
  await checkbox.check();
  await button(page, "Open 1on1").click();
  const field = page.getByRole("textbox", { name: "Question 2", exact: true });
  await field.fill("Which paths did we compare?");
  page.once("dialog", (d) => d.dismiss());
  await page.keyboard.press("Escape");
  assert.equal(await field.inputValue(), "Which paths did we compare?");
  await button(page, "Move topic 2 up").click();
  await button(page, "Save private agenda").click();
  await page.getByText("Saved locally").waitFor();
  await page.keyboard.press("Escape");
  await checkbox.waitFor();
  assert.ok(await checkbox.isChecked());
  await open(page);
  await select(page, "harbor");
  assert.equal(
    await page
      .getByRole("textbox", { name: "Question 1", exact: true })
      .inputValue(),
    "Which paths did we compare?",
  );
  const key = { provider: "codex", id: "harbor", revision: 2 };
  await memo(page).fill("Unsaved");
  assert.ok(
    await page.evaluate(async (key) => {
      const c = window.traceLocal,
        r = await c.review(key);
      return (
        await c.save(key, {
          op: "exclude",
          scope: r.value.overlay.scope,
          expectedRevision: 0,
          decisionId: r.value.items[0].id,
        })
      ).ok;
    }, key),
  );
  await button(page, "Save private agenda").click();
  await page
    .getByRole("alert")
    .filter({ hasText: /changed/ })
    .waitFor();
  assert.equal(await memo(page).inputValue(), "Unsaved");
  await button(page, "Discard edits").click();
  await page.getByText(/This decision was excluded/).waitFor();
  assert.ok(await button(page, "Save private agenda").isDisabled());
  assert.equal(await memo(page).inputValue(), "");
});
