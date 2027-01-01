import assert from "node:assert/strict";
import { test } from "node:test";
import { runBrowser } from "./browser.mjs";
import { fixture } from "./overview-fixture.mjs";

test("keyboard reaches Language and the saved choice beats platform variants", async () => {
  await runBrowser(360, "light", async (page) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "languages", { value: ["fr", "ja-JP"] }),
    );
    await page.reload();
    await page.getByRole("heading", { name: "概要", exact: true }).waitFor();
    const picker = page.getByLabel("言語");
    await page.locator(".theme select").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    assert.ok(await picker.evaluate((el) => el === document.activeElement));
    await picker.selectOption("en");
    await page.reload();
    await page
      .getByRole("heading", { name: "Overview", exact: true })
      .waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.lang),
      "en",
    );
    assert.equal(await page.title(), "Overview · Trace");
    await page.evaluate(() =>
      localStorage.setItem("trace.locale", "untrusted"),
    );
    await page.reload();
    await page.getByLabel("言語").waitFor();
  });
});
test("offline switch preserves filters, event identity, focus and a pending jump", async (t) => {
  const { page } = await fixture(t);
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  await page
    .locator("main details > summary")
    .filter({ hasText: "Filters" })
    .click();
  await page.getByLabel("Provider").selectOption("codex");
  await page.getByLabel("Keyword").fill("codex");
  await page
    .getByRole("button", { name: /^Review boundary conditions.*Codex/ })
    .click();
  await page.locator("[data-event]").last().click();
  await page.getByLabel("Event number").fill("2");
  const selected = page.locator("[data-event][aria-pressed=true]");
  const id = await selected.getAttribute("data-event");
  await page
    .getByRole("button", { name: "Technical details", expanded: false })
    .click();
  const text = await page.locator(".event-content").innerText();
  await page.getByLabel("Language").selectOption("ja");
  assert.equal(await selected.getAttribute("data-event"), id);
  assert.equal(await page.locator(".event-content").innerText(), text);
  assert.equal(await page.getByLabel("イベント番号").inputValue(), "2");
  await page.getByRole("button", { name: "セッションに戻る" }).click();
  await page
    .getByRole("button", { name: /^Review boundary conditions.*Codex/ })
    .waitFor();
  assert.equal(await page.getByLabel("キーワード").inputValue(), "codex");
  assert.equal(await page.getByLabel("プロバイダー").inputValue(), "codex");
  assert.ok(
    await page
      .locator("main li button")
      .first()
      .evaluate((el) => el === document.activeElement),
  );
});
test("expanded controls and mixed-language input fit without executing markup", async () => {
  await runBrowser(360, "dark", async (page) => {
    await page.locator('main a[href="#explorer"]').click();
    const input = page.getByRole("searchbox");
    const text = "日本語 <img src=x onerror=alert(1)> English";
    await input.fill(text);
    await page.getByText("No matching sessions.").waitFor();
    await page.getByLabel("Language").selectOption("ja");
    assert.equal(await input.inputValue(), text);
    assert.equal(await page.locator("main img").count(), 0);
    await page.getByText("該当するセッションはありません。").waitFor();
    await page.evaluate(() => {
      for (const el of document.querySelectorAll("label,button,nav a,h1")) {
        for (const n of el.childNodes)
          if (n.nodeType === Node.TEXT_NODE && n.textContent.trim())
            n.textContent = "［" + n.textContent.repeat(3) + "］";
      }
    });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  });
});

import {
  mkdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { openDashboard } from "../dist/launcher.js";

test("the offline launcher remembers only a supported language and never follows links", async (t) => {
  const app = await fixture(t);
  const path = join(app.cache, "locale");
  await app.page.getByLabel("Language").selectOption("ja");
  await app.close();
  assert.equal(readFileSync(path, "utf8"), "ja");
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const second = await openDashboard(app.cache, app.root, true);
  t.after(() => second.close());
  await second.page.getByLabel("言語").waitFor({ timeout: 2000 });
  await second.page.evaluate(() => window.traceLanguage("forged"));
  assert.equal(readFileSync(path, "utf8"), "ja");
  await second.close();
  unlinkSync(path);
  const source = join(app.root, "codex-normal.jsonl"),
    before = readFileSync(source);
  symlinkSync(source, path);
  const next = await openDashboard(app.cache, app.root, true);
  t.after(() => next.close());
  await next.page.getByLabel("Language").selectOption("ja");
  assert.ok(readFileSync(source).equals(before));
  unlinkSync(path);
  mkdirSync(path);
  await next.page.getByLabel("言語").selectOption("en");
  await next.page.getByLabel("Language").waitFor();
  assert.ok(statSync(path).isDirectory());
});
