import assert from "node:assert/strict";
import { test } from "node:test";
import { facetFixture } from "./facet-fixture.mjs";

test("native dialogs release inert state before restoring keyboard focus", async (t) => {
  const page = await facetFixture(t);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator(".language select").selectOption("ja");
  await page.locator("main li button[aria-pressed]").first().click();
  const bin = page.getByRole("button", { name: /測定番号 1 · 出力トークン 0/ });
  await bin.hover();
  await page.getByRole("tooltip").waitFor();
  await bin.focus();
  await page.keyboard.press("Escape");
  await page.getByRole("tooltip").waitFor({ state: "detached" });
  assert.equal(await bin.getAttribute("aria-disabled"), "true");
  await bin.press("Enter");
  assert.equal(await bin.getAttribute("aria-pressed"), "false");
  for (const name of [/使用量の詳細/, /^rg 1/, /モデルとスキル参照/]) {
    const trigger = page.getByRole("button", { name });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(
      await dialog.evaluate((n) => n.scrollWidth > n.clientWidth),
      false,
    );
    if (name.source.includes("rg")) {
      assert.match(await dialog.innerText(), /06:31:00/);
      assert.match(await dialog.innerText(), /シェル/);
      assert.doesNotMatch(await dialog.innerText(), /05:31:00/);
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.ok(await trigger.evaluate((n) => document.activeElement === n));
  }
  await page.getByRole("button", { name: "team" }).click();
  await page.locator("main li button[aria-pressed]").first().waitFor();
  assert.equal(
    await page.locator("main select option:checked").first().innerText(),
    "team",
  );
});

test("desktop Detail gives the first event priority over secondary controls", async (t) => {
  const page = await facetFixture(t);
  await page.setViewportSize({ width: 1440, height: 1070 });
  const toolbarExport = page
    .locator(".jump")
    .getByRole("button", { name: "エクスポート", exact: true });
  await page.locator(".language select").selectOption("ja");
  await page.locator("main li button[aria-pressed]").first().click();
  await page.locator(".timeline .viewport li").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await toolbarExport.count(), 1);
  const geometry = await page.evaluate(() =>
    [
      "main h1",
      ".timeline h3",
      ".timeline .viewport",
      ".timeline .viewport li",
    ].map((selector) => {
      const box = document.querySelector(selector).getBoundingClientRect();
      return [box.y, box.width, box.height];
    }),
  );
  t.diagnostic(JSON.stringify(geometry));
  assert.ok(geometry[1][0] < 175);
  assert.ok(geometry[3][0] < 500);
  await page.setViewportSize({ width: 2326, height: 1070 });
  const stream = await page.locator(".viewport ol").boundingBox();
  const viewport = await page.locator(".timeline .viewport").boundingBox();
  assert.ok(stream.width <= 1060);
  assert.ok(
    Math.abs(stream.x + stream.width / 2 - viewport.x - viewport.width / 2) < 1,
  );
  assert.equal(
    await page
      .locator(".viewport li button[data-event]")
      .first()
      .evaluate((el) => getComputedStyle(el.lastElementChild).fontSize),
    "14px",
  );
});

for (const locale of ["ja", "en"])
  test(`phone Detail shows readable first log text before scrolling in ${locale}`, async (t) => {
    const page = await facetFixture(t);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.locator(".language select").selectOption(locale);
    await page.locator("main li button[aria-pressed]").first().click();
    const entry = page
      .locator(".timeline .viewport li button[data-event]")
      .first();
    await entry.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const bottom = await entry.evaluate(
      (el) => el.getBoundingClientRect().bottom,
    );
    t.diagnostic(String(bottom));
    const detail = page.locator(".detail-nav");
    await detail.press("Enter");
    assert.ok(
      await page
        .locator("main h1")
        .evaluate((el) => el === document.activeElement),
    );
    assert.ok(bottom <= 800);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
  });

test("empty Detail retains keyboard access to Export and restores focus", async (t) => {
  const page = await facetFixture(t, 1, false, false, true);
  await page.locator(".language select").selectOption("en");
  await page.locator("main li button[aria-pressed]").first().click();
  await page.getByText("No events recorded.", { exact: true }).waitFor();
  const trigger = page.getByRole("button", { name: "Export", exact: true });
  assert.equal(await trigger.count(), 1);
  await trigger.press("Enter");
  await page.getByText("No eligible decisions in this session.").waitFor();
  await page.keyboard.press("Escape");
  await trigger.waitFor();
  assert.ok(await trigger.evaluate((el) => el === document.activeElement));
});
