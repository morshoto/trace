import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compare, runBrowser } from "./browser.mjs";

const sources = ["codex", "claude"].map(
  (provider) =>
    new URL(`../../../fixtures/synthetic/v2/${provider}.json`, import.meta.url),
);
const bytes = sources.map((file) => readFileSync(file, "utf8"));

// Include hidden text and unexpected siblings, excluding only the selector options.
async function checkContent(page, result) {
  const text = await page.locator("main").evaluate((main) => {
    const copy = main.cloneNode(true);
    for (const option of copy.querySelectorAll(
      '[aria-label="Synthetic sample"] select option',
    ))
      option.remove();
    return copy.textContent;
  });
  const expected = [
    "Synthetic workspace · Private",
    "Session sample",
    "Provider",
    "Test scenario",
    "Synthetic data only. Nothing is shared.",
    ...result,
  ].join("");
  assert.ok(text === expected, "Unexpected sample content");
  assert.ok(!/SENTINEL|rationale|receipt/.test(await page.content()));
}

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
              await checkContent(page, [
                "Unsupported · Conflicting records. No session opened.",
              ]);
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
            const events = session.events.map((event, i) => {
              const time = row.activity.events[i].time;
              return [
                event.id,
                event.speaker,
                time === null ? "Unknown date" : new Date(time).toISOString(),
              ];
            });
            assert.deepEqual(
              await panel
                .locator("li")
                .evaluateAll((items) =>
                  items.map((li) => [...li.children].map((e) => e.innerText)),
                ),
              events,
            );
            await checkContent(page, [
              session.id,
              "Provider",
              fields[0],
              "Revision",
              fields[1],
              "Eligibility",
              fields[2],
              "Reason",
              fields[3],
              "Latest attempt",
              fields[4],
              "Last success",
              fields[5],
              "Sample consent",
              fields[6],
              restricted ? "View only · This sample cannot be evaluated." : "",
              "Event order · UTC",
              ...events.flat(),
            ]);
            assert.equal(
              (await consent.innerText()) === "approved",
              Boolean(row.share),
            );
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
        await checkContent(page, ["Choose a synthetic sample."]);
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
      await checkContent(page, ["Loading sample…"]);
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
      const previous = await page.locator("main").textContent();
      await page.evaluate(() => window.releaseSample());
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      assert.equal(await panel.locator("dd").last().innerText(), "revoked");
      assert.ok(
        previous === (await page.locator("main").textContent()),
        "Unexpected sample content",
      );
      assert.ok(before.equals(await panel.screenshot()));
    },
    "dist/qa",
  );
});
