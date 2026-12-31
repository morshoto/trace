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
