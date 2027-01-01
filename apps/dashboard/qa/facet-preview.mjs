import assert from "node:assert/strict";
import { test } from "node:test";
import { facetFixture } from "./facet-fixture.mjs";
test("offline keyboard preview keeps filter state and exact revision after a jump", async (t) => {
  const page = await facetFixture(t);
  const row = page.locator("li button[aria-pressed]").first();
  const dir = page.getByLabel("Directory");
  await dir.selectOption({ label: "team" });
  await page.getByLabel("Keyword").fill("確認");
  await row.focus();
  await page.locator("li button[aria-pressed=true]").first().waitFor();
  assert.ok(
    await row.evaluate((el) =>
      [...el.querySelectorAll("span")].every(
        (s) => getComputedStyle(s).color === getComputedStyle(el).color,
      ),
    ),
  );
  assert.match(await row.innerText(), /2 executions/);
  const aside = page.getByRole("complementary");
  await aside.getByText("確認").waitFor();
  await page.setViewportSize({ width: 2326, height: 1300 });
  const frame = await page.locator("main").boundingBox();
  const panel = await aside.boundingBox();
  const list = await page.getByRole("list", { name: "Sessions" }).boundingBox();
  assert.equal(frame.width, 1820);
  const usable = panel.x + panel.width - list.x;
  assert.equal(usable, 1756);
  assert.ok(Math.abs(panel.width / usable - 0.28) < 0.01);
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /EXCLUDED|dir_[a-f0-9]{64}/,
  );
  await page.keyboard.press("ArrowRight");
  const open = aside.getByRole("button", { name: "Open session" });
  assert.ok(await open.evaluate((e) => document.activeElement === e));
  await page.keyboard.press("Enter");
  await page.getByLabel("Event number").fill("2");
  await page.getByRole("button", { name: "Jump" }).click();
  assert.equal(
    await page
      .locator("[data-event][aria-pressed=true]")
      .getAttribute("data-event"),
    "line3",
  );
  await page.keyboard.press("Escape");
  await open.waitFor();
  assert.ok(await open.evaluate((e) => document.activeElement === e));
  assert.equal(await page.getByLabel("Keyword").inputValue(), "確認");
  assert.equal(await dir.locator("option:checked").innerText(), "team");
  await page.setViewportSize({ width: 1280, height: 840 });
  const nav = page.getByRole("navigation").first();
  const overview = nav.getByRole("link", { name: "Overview" });
  await overview.click();
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  assert.equal(await overview.getAttribute("aria-current"), "page");
  await page.goBack();
  await open.waitFor();
  assert.equal(await page.getByLabel("Keyword").inputValue(), "確認");
  assert.equal(await dir.locator("option:checked").innerText(), "team");
  assert.ok(
    await page.locator("main h1").evaluate((e) => e === document.activeElement),
  );
  assert.ok(
    (await nav.boundingBox()).x + (await nav.boundingBox()).width <=
      (await page.locator("main").boundingBox()).x,
  );
  await page.goForward();
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
});
test("touch preview is independent of opening detail", async (t) => {
  const page = await facetFixture(t);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByLabel("Language").selectOption("ja");
  const directory = page.getByLabel("ディレクトリ");
  assert.equal(await directory.locator("option:checked").innerText(), "すべて");
  await directory.selectOption({ label: "team" });
  await page.getByRole("button", { name: "解除 · team ×" }).click();
  assert.equal(await directory.inputValue(), "");
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const button = page.getByRole("button", { name: "プレビューを開く 1" });
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  assert.ok(box.height >= 44);
  const title = await page.locator("li strong").first().boundingBox();
  assert.ok(title.width >= 280, "phone titles use the full row");
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.locator("aside blockquote").waitFor();
  assert.equal(await page.locator("main article").count(), 0);
  assert.equal(await page.locator("aside blockquote").innerText(), "確認");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByRole("button", { name: "セッションを開く" }).click();
  await page.getByLabel("イベント番号").waitFor();
});
test("duplicate basenames and preview focus survive cursor navigation", async (t) => {
  const page = await facetFixture(t, 27);
  const dirs = page.getByLabel("Directory");
  await page.locator("li button[aria-pressed]").first().waitFor();
  const labels = (await dirs.locator("option").allInnerTexts()).slice(1);
  assert.equal(new Set(labels).size, 2);
  assert.ok(labels.every((s) => s.startsWith("team · ")));
  await page.getByRole("button", { name: "Next page" }).click();
  await page.getByRole("button", { name: "Previous page" }).waitFor();
  await page.locator("aside blockquote").waitFor();
  assert.equal(await page.locator("li button[aria-pressed]").count(), 2);
  await dirs.selectOption({ label: labels[0] });
  await page.locator("li button[aria-pressed]").first().waitFor();
  assert.equal(await page.locator("li button[aria-pressed=true]").count(), 0);
  assert.equal(await page.locator("aside blockquote").count(), 0);
});

test("advanced filters return focus and retain removable criteria", async (t) => {
  const page = await facetFixture(t);
  const toggle = page.locator("summary").filter({ hasText: "Filters" });
  await toggle.waitFor({ timeout: 1800 });
  await toggle.press("Enter");
  await page.getByLabel("Provider").selectOption("codex");
  await page.getByLabel("From").fill("2026-11-01");
  await page.keyboard.press("Escape");
  assert.ok(await toggle.evaluate((el) => el === document.activeElement));
  assert.ok(await page.getByLabel("Provider").isHidden());
  await page.getByRole("button", { name: /Remove.*Codex/ }).click();
  assert.equal(await page.getByLabel("Provider").inputValue(), "");
  assert.equal(await page.getByLabel("From").inputValue(), "2026-11-01");
});

test("desktop Explorer keeps the first row above the fold and exposes keyboard preview", async (t) => {
  const page = await facetFixture(t);
  await page.setViewportSize({ width: 1440, height: 1070 });
  const row = page.locator("li button[aria-pressed]").first();
  await row.waitFor();
  const bounds = await row.boundingBox();
  t.diagnostic(JSON.stringify({ top: bounds.y, height: bounds.height }));
  assert.ok(bounds.y <= 240);
  assert.equal(
    await page.locator("main li button:visible").count(),
    await page.locator("li button[aria-pressed]").count(),
  );
  await row.press("ArrowRight");
  assert.ok(
    await page
      .getByRole("button", { name: "Open session" })
      .evaluate((el) => el === document.activeElement),
  );
});
