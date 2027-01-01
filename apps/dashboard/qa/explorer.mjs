import assert from "node:assert/strict";
import { test } from "node:test";
import { runBrowser } from "./browser.mjs";

const open = async (page) => {
  await page.getByRole("link", { name: "Session Explorer" }).click();
  await page.getByRole("heading", { name: "Session Explorer" }).waitFor();
};
const results = (page) =>
  page.getByRole("list", { name: "Sessions" }).getByRole("button");

test("combined filters and empty recovery", async () => {
  await runBrowser(360, "dark", async (page) => {
    await open(page);
    await page.getByLabel("Provider").selectOption("claude");
    await page.getByLabel("From").fill("2026-06-02");
    await page.getByLabel("Through").fill("2026-06-04");
    await page.getByLabel("Keyword").fill("DEMO-1");
    await results(page).first().waitFor();
    assert.equal(await results(page).count(), 1);
    assert.match(await results(page).first().innerText(), /demo-1\b/);
    await page.getByLabel("Keyword").fill("absent");
    await page.getByText("No matching sessions.").waitFor();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await results(page).first().waitFor();
    assert.equal(await results(page).count(), 14);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  });
});

test("tab reaches every result across 1,000 rows, then previous restores the page", async () => {
  await runBrowser(
    1280,
    "light",
    async (page) => {
      await page.evaluate(() => {
        window.searchProbe = async ({ cursor, limit }) => {
          const start = Number(cursor ?? 0);
          const items = Array.from(
            { length: Math.min(limit, 1000 - start) },
            (_, i) => ({
              provider: "codex",
              id: `example-${start + i}`,
              label: `Review group ${start + i}`,
              labelSource: "recorded",
              revision: 1,
              count: 1,
              startedAt: null,
              lastActivity: null,
            }),
          );
          return {
            ok: true,
            value: {
              items,
              cursor:
                start + items.length === 1000
                  ? null
                  : String(start + items.length),
              partial: false,
            },
          };
        };
      });
      await open(page);
      await results(page).first().waitFor();
      await page.getByLabel("Through").focus();
      // Chromium tabs through the native date segments and calendar button.
      for (
        let i = 0;
        i < 5 &&
        (await page
          .getByLabel("Through")
          .evaluate((e) => e === document.activeElement));
        i++
      )
        await page.keyboard.press("Tab");
      const next = page.getByRole("button", { name: "Next page" });
      let seen = 0;
      while (seen < 1000) {
        const size = await results(page).count();
        assert.ok(size > 0 && size <= 100);
        for (let i = 0; i < size; i++) {
          if (i) await page.keyboard.press("Tab");
          const row = results(page).nth(i);
          assert.ok(await row.evaluate((e) => e === document.activeElement));
          assert.ok((await row.innerText()).includes("Unknown date"));
          assert.equal(
            await row.locator("strong").innerText(),
            `Review group ${seen++}`,
          );
        }
        if (seen < 1000) {
          await next.focus();
          await page.keyboard.press("Enter");
          await page
            .getByText(`Review group ${seen}`, { exact: true })
            .waitFor();
        }
      }
      assert.ok(await next.isDisabled());
      await page.getByRole("button", { name: "Previous page" }).click();
      await page.getByText("Page 39", { exact: true }).waitFor();
      assert.equal(
        await results(page).first().locator("strong").innerText(),
        "Review group 950",
      );
    },
    "dist/qa",
  );
});

test("new queries clear selection and ignore late results, partial and failed reads recover", async () => {
  await runBrowser(
    360,
    "light",
    async (page) => {
      await page.evaluate(() => {
        let retries = 0;
        window.searchProbe = async ({ keyword = "initial" }) => {
          if (keyword === "hold")
            await new Promise((resolve) => {
              window.resumeSearch = resolve;
            });
          if (keyword === "fail" && retries++ === 0)
            throw Error("private diagnostic");
          return {
            ok: true,
            value: {
              items: [
                {
                  provider: "claude",
                  id: keyword,
                  label: "Inspect " + keyword + " results",
                  labelSource: "derived",
                  revision: 2,
                  count: 3,
                  startedAt: null,
                  lastActivity: null,
                },
              ],
              partial: keyword === "partial",
              cursor: null,
            },
          };
        };
      });
      await open(page);
      const row = results(page).first();
      await row.click();
      assert.equal(await row.getAttribute("aria-pressed"), "true");
      const field = page.getByLabel("Keyword");
      await field.fill("hold");
      await page.getByText("Searching…").waitFor();
      assert.equal(await row.count(), 0);
      await field.fill("partial");
      await page.getByRole("button", { name: "Refresh results" }).waitFor();
      await page.evaluate(() => window.resumeSearch());
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      assert.equal(
        await row.locator("strong").innerText(),
        "Inspect partial results",
      );
      assert.equal(await row.getAttribute("aria-pressed"), "false");
      await field.fill("fail");
      await page.getByRole("button", { name: "Retry search" }).click();
      await row.waitFor();
      assert.equal(
        await row.locator("strong").innerText(),
        "Inspect fail results",
      );
      assert.ok(!(await page.content()).includes("private diagnostic"));
    },
    "dist/qa",
  );
});

test("clear omits optional fields and stale cursors restart on page one", async () => {
  await runBrowser(
    1280,
    "dark",
    async (page) => {
      await page.evaluate(() => {
        window.queries = [];
        window.searchProbe = async (query) => {
          window.queries.push(query);
          if (query.cursor) return { ok: false, error: "stale" };
          return {
            ok: true,
            value: {
              items: [
                {
                  provider: "codex",
                  id: "resume",
                  revision: 1,
                  count: 2,
                  startedAt: 0,
                  lastActivity: 9,
                },
              ],
              partial: false,
              cursor: "next",
            },
          };
        };
      });
      await open(page);
      const keyword = page.getByLabel("Keyword");
      await keyword.fill("resume");
      await keyword.fill("");
      await page.getByRole("button", { name: "Next page" }).click();
      await page.getByRole("button", { name: "Restart search" }).click();
      await results(page).first().waitFor();
      assert.deepEqual(
        await page.evaluate(() =>
          window.queries.map((q) => Object.keys(q).sort()),
        ),
        [
          ["limit"],
          ["keyword", "limit"],
          ["limit"],
          ["cursor", "limit"],
          ["limit"],
        ],
      );
    },
    "dist/qa",
  );
});
