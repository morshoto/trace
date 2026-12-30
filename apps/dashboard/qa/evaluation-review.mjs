import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
import { pageProof } from "./page-review.mjs";
import {
  readEvaluations,
  previewEvaluation,
  localRubric,
} from "../../../packages/sdk/dist/index.js";
import { normal, evaluationSession, enterMap } from "./evaluation-fixture.mjs";
const sha = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const base = resolve(".trace/page-review");
await mkdir(base, { recursive: true });
const dir = await mkdtemp(resolve(base, sha.slice(0, 8) + "-evaluation-"));
const language = process.argv.includes("--japanese") ? "ja" : "en";
const cleanup = [];
const scope = { after: (f) => cleanup.unshift(f) };
const server = await preview({
  configFile: false,
  build: { outDir: "storybook-static" },
  preview: { host: "127.0.0.1", port: 0 },
});
const origin = server.resolvedUrls.local[0];
const results = [];
const browser = await chromium.launch();
const button = (page, name) => page.getByRole("button", { name });
try {
  const freshSession = await evaluationSession(scope);
  const { page: fresh } = freshSession;
  const { payload } = await previewEvaluation(
    freshSession.cache,
    freshSession.root,
    normal,
    { profileFile: freshSession.profile, evaluator: localRubric },
  );
  const { page: scored, cache, root } = await evaluationSession(scope);
  await enterMap(scored);
  await button(scored, /^Evaluate$/).click();
  await button(scored, /^Run evaluation$/).click();
  await scored.locator("[data-applied]").waitFor();
  const [saved] = readEvaluations(cache, root, normal);
  assert.equal(
    saved.id,
    await scored.locator("[data-applied]").getAttribute("data-applied"),
  );
  const formatter = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "UTC",
  });
  const actualTime = formatter.format(saved.startedAt) + " UTC";
  const exampleTime = formatter.format(Date.UTC(2026, 4, 10, 12)) + " UTC";
  const story = await browser.newPage({ serviceWorkers: "block" });
  const outside = [];
  await story.route("**/*", (route) => {
    if (route.request().url().startsWith(origin)) return route.continue();
    outside.push("request");
    return route.abort();
  });
  await story.routeWebSocket("**/*", (s) => {
    outside.push("socket");
    s.close();
  });
  story.setDefaultTimeout(8000);
  for (const [width, height] of [
    [360, 800],
    [1280, 840],
    [2326, 1300],
  ])
    for (const theme of ["light", "dark"]) {
      for (const page of [fresh, scored, story]) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({
          colorScheme: theme,
          reducedMotion: "reduce",
        });
      }
      async function open(page, mode) {
        await page.reload();
        await page.locator(".theme select").selectOption(theme);
        await page.locator(".language select").selectOption(language);
        if (mode)
          await page.evaluate((mode) => {
            const local = window.traceLocal,
              send = local.evaluation;
            local.evaluation = async (key, action) => {
              if (action.type === "run")
                return mode === "failed"
                  ? { ok: false, error: "failed" }
                  : new Promise(() => {});
              if (action.type === "progress")
                return {
                  ok: true,
                  value: { key, choices: [], reports: [], stage: "running" },
                };
              return send(key, action);
            };
          }, mode);
        await enterMap(page);
      }
      async function pair(live, variant) {
        const id = "pages-skillmap--" + variant;
        await story.goto(
          origin +
            "iframe.html?id=" +
            id +
            "&viewMode=story&globals=theme:" +
            theme +
            ";locale:" +
            language,
        );
        await story.waitForFunction((id) => {
          const s =
            window.__STORYBOOK_ADDONS_CHANNEL__?.last("storyFinished")?.[0];
          return s?.storyId === id && s.status === "success";
        }, id);
        if (variant === "in-progress")
          for (const page of [story, live])
            await page
              .getByText(/Evaluating this session|このセッションを評価中/)
              .waitFor();
        assert.deepEqual(await pageProof(live), await pageProof(story));
        // Verify the two real timestamps independently. Keep all pixels intact.
        const observed = await live.locator("main").innerText();
        const expected = await story.locator("main").innerText();
        if (live === scored) {
          assert.equal(observed.split(actualTime).length, 3);
          assert.equal(expected.split(exampleTime).length, 3);
          assert.equal(observed, expected.replaceAll(exampleTime, actualTime));
        } else if (variant === "confirm-evaluation") {
          // Each disposable root has its own evidence identity. Verify the
          // entire live input before comparing against the fixed story ID.
          const liveText = await live.locator("dialog textarea").inputValue();
          const storyText = await story.locator("dialog textarea").inputValue();
          assert.deepEqual(JSON.parse(liveText), payload);
          const fixture = JSON.parse(storyText);
          assert.equal(fixture.evidence.length, 1);
          const id = fixture.evidence[0].id;
          assert.match(id, /^[a-f0-9]{64}$/);
          assert.equal(observed, expected.replace(id, payload.evidence[0].id));
        } else assert.equal(observed, expected);
        const images = [];
        for (const [label, page] of [
          ["app", live],
          ["story", story],
        ]) {
          await page.mouse.move(0, 0);
          await page.evaluate(() => {
            document.activeElement.blur();
            window.scrollTo(0, 0);
          });
          if (variant === "confirm-evaluation") {
            await page.getByRole("dialog").getByRole("button").first().focus();
            await page.keyboard.press("Tab");
            await page.keyboard.press("Shift+Tab");
            assert.ok(
              await page
                .getByRole("dialog")
                .getByRole("button")
                .first()
                .evaluate(
                  (el) =>
                    el === document.activeElement &&
                    getComputedStyle(el).outlineStyle === "solid",
                ),
            );
            assert.ok(
              await page
                .getByRole("dialog")
                .evaluate(
                  (el) =>
                    el.contains(document.activeElement) &&
                    el.scrollWidth <= el.clientWidth,
                ),
            );
          }
          images.push(
            await page.screenshot({
              path: resolve(dir, [id, label, width, theme].join("-") + ".png"),
              fullPage: true,
              animations: "disabled",
              caret: "hide",
            }),
          );
        }
        results.push({
          route: "skills",
          id,
          width,
          theme,
          identical: images[0].equals(images[1]),
        });
      }
      await open(fresh);
      await pair(fresh, "profile-selection");
      await fresh
        .getByRole("combobox", { name: /^Profile$|^評価プロファイル$/ })
        .selectOption("team");
      await button(fresh, /^Evaluate$|^評価する$/).click();
      await pair(fresh, "confirm-evaluation");
      await fresh.keyboard.press("Escape");
      await open(scored);
      await pair(scored, "applied-profile");
      await scored
        .getByRole("spinbutton", { name: /Decision-making/ })
        .fill("5");
      await button(scored, /Apply weights|重みを適用/).click();
      await scored.locator("dd").filter({ hasText: "50%" }).waitFor();
      await pair(scored, "reweighted");
      for (const mode of ["failed", "pending"]) {
        await open(scored, mode);
        await button(scored, /^Evaluate$|^評価する$/).click();
        await button(scored, /Run evaluation|評価を実行/).click();
        await pair(scored, mode === "failed" ? "failed-rerun" : "in-progress");
      }
    }
  assert.deepEqual(outside, []);
  await writeFile(
    resolve(dir, "review.json"),
    JSON.stringify({ sha, language, results }, null, 2),
  );
  console.log(
    "Review candidates only",
    dir,
    results.length,
    "pairs",
    results.filter((r) => r.identical).length,
    "identical",
  );
} finally {
  for (const f of cleanup) await f();
  await browser.close();
  await server.close();
}
