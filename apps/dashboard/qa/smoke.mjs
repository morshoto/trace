import assert from "node:assert/strict";
import { test } from "node:test";
import { runBrowser, compare } from "./browser.mjs";

for (const width of [360, 1280]) {
  for (const theme of ["light", "dark"]) {
    test(`offline shell ${width} ${theme}`, async () => {
      await runBrowser(width, theme, async (page) => {
        await page.reload();
        const heading = page.getByRole("heading", { level: 1 });
        await heading.waitFor();
        assert.equal(await heading.innerText(), "Overview");
        await page.evaluate(() => document.fonts.ready);
        assert.ok(
          await page.evaluate(() =>
            [...document.fonts].some(
              (font) =>
                font.status === "loaded" && font.family.includes("Inter"),
            ),
          ),
        );
        await compare(page.locator("header"), `shell-${width}-${theme}`);
        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        await page.waitForURL("**/#session");
        await page.waitForFunction(
          () => document.activeElement.tagName === "H1",
        );
        assert.equal(await heading.innerText(), "Session sample");
        assert.equal(
          await heading.evaluate((e) => getComputedStyle(e).outlineStyle),
          "solid",
        );
        await page.goBack();
        await page.waitForFunction(
          () => document.activeElement.textContent === "Overview",
        );
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      });
    });
  }
}
