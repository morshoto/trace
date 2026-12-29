import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("a visible shell cannot disguise a misrouted or empty story", async (t) => {
  const { hasPageBody } = await import("./pages.mjs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  await page.setContent(
    '<div id="storybook-root"><main><h1>Overview</h1><div></div></main></div>',
  );
  await page.evaluate(() => {
    document.documentElement.dataset.route = "overview";
  });
  assert.equal(await page.evaluate(hasPageBody, "overview"), false);
  await page.locator("main div").evaluate((el) => {
    el.textContent = "Chart";
    el.hidden = true;
  });
  assert.equal(await page.evaluate(hasPageBody, "overview"), false);
  await page.locator("main div").evaluate((el) => {
    el.hidden = false;
  });
  assert.equal(await page.evaluate(hasPageBody, "session"), false);
  assert.equal(await page.evaluate(hasPageBody, "overview"), true);
});
