import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compare, runBrowser } from "./browser.mjs";

const sources = ["codex", "claude"].map(
  (provider) =>
    new URL(`../../../fixtures/synthetic/v2/${provider}.json`, import.meta.url),
);
const bytes = sources.map((file) => readFileSync(file, "utf8"));

for (const width of [360, 1280])
  for (const theme of ["light", "dark"]) {
    test(`isolated private matrix ${width} ${theme}`, async () => {
      await runBrowser(width, theme, async (page) => {
        await page.locator(".bar").first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        assert.ok(
          await page
            .locator(".plot")
            .evaluate((e) => e.scrollWidth <= e.clientWidth),
        );
        await compare(page.locator("main"), `overview-${width}-${theme}`);
        await page.locator(".plot button").first().focus();
        await page.keyboard.press("Enter");
        assert.match(await page.locator("output").innerText(), /12 events/);
        await page
          .getByRole("link", { name: "Session sample", exact: true })
          .click();
        const scenario = page.getByLabel("Test scenario");
        const panel = page.locator("article");
        const consent = panel.locator("dd").last();
        for (const source of bytes) {
          const rows = JSON.parse(source);
          const provider = rows[0].dashboard.review.session.provider;
          await page.getByLabel("Provider").selectOption(provider);
          await scenario.focus();
          assert.equal(await scenario.locator("option").count(), 12);
          for (const row of rows) {
            await scenario.selectOption(row.name);
            assert.equal(
              await scenario.evaluate((e) => e === document.activeElement),
              true,
            );
            if (row.rejected) {
              assert.equal(row.name, "conflict");
              await page
                .getByText(
                  "Unsupported · Conflicting records. No session opened.",
                  { exact: true },
                )
                .waitFor();
              assert.equal(await panel.count(), 0);
              continue;
            }
            await panel.waitFor();
            const { session, runs } = row.dashboard.review;
            // The production compiler calls capability(). Keep this oracle independent.
            const restricted = row.name === "view_only";
            const eligibility = restricted
              ? ["view_only", "version"]
              : ["supported", "reviewed"];
            const fields = await panel.locator("dd").allInnerTexts();
            assert.deepEqual(
              fields.slice(2, 4),
              eligibility,
              `Unexpected eligibility for ${row.name}`,
            );
            assert.equal(
              await panel
                .getByText("View only · This sample cannot be evaluated.", {
                  exact: true,
                })
                .isVisible(),
              restricted,
            );
            assert.equal(await panel.locator("h2").innerText(), session.id);
            assert.deepEqual(fields, [
              provider,
              String(session.revision),
              ...eligibility,
              runs.at(-1)?.status ?? "unevaluated",
              runs.findLast((run) => run.status === "complete")?.id ??
                "No completed evaluation",
              row.dashboard.sharing.state,
            ]);
            assert.deepEqual(
              await panel
                .locator("li")
                .evaluateAll((items) =>
                  items.map((li) => [...li.children].map((e) => e.innerText)),
                ),
              session.events.map((event, i) => {
                const time = row.activity.events[i].time;
                return [
                  event.id,
                  event.speaker,
                  time === null ? "Unknown date" : new Date(time).toISOString(),
                ];
              }),
            );
            assert.equal(
              (await consent.innerText()) === "approved",
              Boolean(row.share),
            );
            assert.ok(!/SENTINEL|rationale|receipt/.test(await page.content()));
            assert.equal(await page.getByRole("button").count(), 0);
            assert.ok(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= innerWidth,
              ),
            );
            if (row.name === "unevaluated" && provider === "codex")
              await compare(page.locator("main"), `sample-${width}-${theme}`);
          }
        }
        await scenario.selectOption("");
        await page.getByText("Choose a synthetic sample.").waitFor();
        assert.equal(await panel.count(), 0);
      });
      assert.deepEqual(
        sources.map((file) => readFileSync(file, "utf8")),
        bytes,
      );
    });
  }

test("late approval cannot replace a revoked sample", async () => {
  await runBrowser(
    360,
    "dark",
    async (page) => {
      await page
        .getByRole("link", { name: "Session sample", exact: true })
        .click();
      const scenario = page.getByLabel("Test scenario");
      await page.locator("article").waitFor();
      await page.evaluate(() => {
        window.holdSample = true;
      });
      await scenario.selectOption("approved");
      await page.getByText("Loading sample…").waitFor();
      assert.equal(await page.locator("article").count(), 0);
      await page.waitForFunction(
        () => typeof window.releaseSample === "function",
      );
      await page.evaluate(() => {
        window.holdSample = false;
      });
      await scenario.selectOption("revoked");
      await page
        .getByText("revoked", { exact: true })
        .filter({ visible: true })
        .first()
        .waitFor();
      const panel = page.locator("article");
      const before = await panel.screenshot();
      await page.evaluate(() => window.releaseSample());
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      assert.equal(await panel.locator("dd").last().innerText(), "revoked");
      assert.ok(before.equals(await panel.screenshot()));
    },
    "dist/qa",
  );
});
