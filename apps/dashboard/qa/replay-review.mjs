import { readFileSync } from "node:fs";

const goals = process.argv.includes("--partial-goal")
  ? "partial-goal"
  : process.argv.includes("--goal-only")
    ? "goal-only"
    : null;
const exchange = goals || process.argv.includes("--exchange");
const summary = process.argv.includes("--summary");
const language = process.argv.includes("--japanese") ? "ja" : "en";

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
import { openDashboard } from "../dist/launcher.js";
import { pageProof } from "./page-review.mjs";
import { claude } from "./resume-fixture.mjs";

const sha = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const base = resolve(".trace/page-review");
await mkdir(base, { recursive: true });
const dir = await mkdtemp(
  resolve(
    base,
    sha.slice(0, 8) +
      (goals
        ? "-" + goals + "-"
        : exchange
          ? "-exchange-"
          : summary
            ? "-summary-"
            : "-replay-"),
  ),
);
const root = resolve(dir, "input"),
  cache = resolve(dir, ".trace");
await mkdir(root);
function goalHistory() {
  const output = (timestamp, output) => ({
    timestamp,
    type: "response_item",
    payload: {
      type: "function_call_output",
      name: "goal_objective",
      namespace: "agent",
      output,
    },
  });
  const rows = [
    {
      type: "session_meta",
      payload: { id: "harbor", cli_version: "0.169.1", revision: 2 },
    },
    output(1, "Plan a visit"),
  ];
  if (goals === "partial-goal")
    rows.push(output(2, "OMIT…42 tokens truncated…END"));
  return rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
}
await writeFile(
  resolve(
    root,
    exchange
      ? "codex-harbor.jsonl"
      : summary
        ? "codex-project.jsonl"
        : "claude-b.jsonl",
  ),
  goals
    ? goalHistory()
    : exchange
      ? readFileSync("../../fixtures/synthetic/v3/codex-log.jsonl", "utf8")
      : summary
        ? readFileSync("../../fixtures/synthetic/v3/codex-facets.jsonl", "utf8")
        : claude.map((r) => JSON.stringify(r)).join("\n") + "\n",
);
const sync = spawnSync(
  process.execPath,
  [
    resolve("../cli/dist/index.js"),
    "sync",
    "--root",
    root,
    "--cache",
    cache,
    "--json",
  ],
  { cwd: dir, env: { HOME: dir } },
);
assert.equal(sync.status, exchange && goals !== "partial-goal" ? 0 : 3);
assert.equal(JSON.parse(sync.stdout).count, 1);
const server = await preview({
  configFile: false,
  build: { outDir: "storybook-static" },
  preview: { host: "127.0.0.1", port: 0 },
});
const origin = "http://127.0.0.1:" + server.httpServer.address().port;
const results = [];
let app, browser;
try {
  app = await openDashboard(cache, root, true);
  browser = await chromium.launch();
  const live = app.page;
  const story = await browser.newPage({ serviceWorkers: "block" });
  const unexpected = [];
  await story.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === origin)
      return route.continue();
    unexpected.push("request");
    return route.abort();
  });
  await story.routeWebSocket("**/*", (s) => {
    unexpected.push("socket");
    s.close();
  });
  for (const page of [live, story]) page.setDefaultTimeout(8000);
  for (const [width, height] of [
    [360, 800],
    [1280, 840],
    [2326, 1300],
  ]) {
    for (const theme of ["light", "dark"]) {
      for (const page of [live, story]) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({
          colorScheme: theme,
          reducedMotion: "reduce",
        });
      }
      await live.locator(".theme select").selectOption(theme);
      await live.locator(".language select").selectOption(language);
      await live.evaluate(() => window.scrollTo(0, 0));
      for (const [route, id, event] of goals
        ? [
            ["explorer", "pages-sessionexplorer--" + goals, null],
            ["overview", "pages-overview--" + goals, null],
          ]
        : exchange
          ? [
              ["explorer", "pages-sessionexplorer--confirmations", null],
              ["overview", "pages-overview--recent-conversation", null],
            ]
          : summary
            ? [
                ["explorer", "pages-sessionexplorer--session-summary", null],
                ["overview", "pages-overview--recent-summary", null],
              ]
            : [
                ["explorer", "pages-sessionexplorer--tool-result", "result"],
                ["overview", "pages-overview--recent-replay", "result_b2"],
              ]) {
        await live.locator('nav a[href="#' + route + '"]').click();
        await live
          .getByRole("button", {
            name: exchange
              ? /^(?:Untitled session|無題のセッション) · /
              : summary
                ? /^調査/
                : /^review\b/,
          })
          .click();
        if (goals) {
          await live.locator('[data-event="line2"]').waitFor();
          if (goals === "partial-goal")
            await live.locator('[data-event="line3"]').waitFor();
        } else if (exchange) {
          await live.locator("[data-chosen=true]").waitFor();
        } else if (summary) {
          await live.getByRole("button", { name: "team" }).waitFor();
        } else {
          await live
            .getByRole("button", { name: /Technical details|技術情報/ })
            .click();
          if (route === "overview")
            await live.locator('[data-event="result_b2"]').click();
          else {
            await live.locator('[data-event="use"]').click();
            await live
              .getByRole("button", {
                name: language === "ja" ? "結果へ" : "Go to result",
              })
              .click();
          }
        }
        // Match the keyboard focus visible after the catalog play function.
        await live.mouse.move(0, 0);
        if (!summary && !exchange) await live.keyboard.press("Enter");
        else {
          await live.keyboard.press("Tab");
          await live.keyboard.press("Shift+Tab");
        }
        await story.goto(
          origin +
            "/iframe.html?id=" +
            id +
            "&viewMode=story&globals=theme:" +
            theme +
            ";locale:" +
            language,
        );
        await story.waitForFunction((id) => {
          const status =
            window.__STORYBOOK_ADDONS_CHANNEL__?.last("storyFinished")?.[0];
          return status?.storyId === id && status.status === "success";
        }, id);
        assert.equal((await pageProof(live)).language, language);
        assert.deepEqual(await pageProof(story), await pageProof(live));
        assert.equal(
          await story.locator("main").innerText(),
          await live.locator("main").innerText(),
        );
        const screenshots = [];
        for (const [label, page] of [
          ["app", live],
          ["story", story],
        ]) {
          if (!summary && !exchange)
            assert.equal(
              await page.evaluate(() => document.activeElement.dataset.event),
              event,
            );
          await page.evaluate(() => window.scrollTo(0, 0));
          screenshots.push(
            await page.screenshot({
              path: resolve(
                dir,
                [route, label, width, theme].join("-") + ".png",
              ),
              fullPage: true,
              animations: "disabled",
              caret: "hide",
            }),
          );
        }
        results.push({
          route,
          id,
          width,
          theme,
          identical: screenshots[0].equals(screenshots[1]),
        });
        if (goals) {
          for (const page of [live, story]) {
            const details = page.getByRole("button", {
              name: language === "ja" ? "技術情報" : "Technical details",
            });
            assert.equal(await details.getAttribute("aria-expanded"), "false");
            await details.click();
            assert.match(
              await page.locator(".timeline article h3").innerText(),
              language === "ja"
                ? /コンテキスト · 目標プロンプト/
                : /context · Goal Prompt/i,
            );
            await details.click();
          }
        }
        await live.keyboard.press("Escape");
        await live
          .getByRole("button", {
            name: exchange
              ? /^(?:Untitled session|無題のセッション) · /
              : summary
                ? /^調査/
                : /^review\b/,
          })
          .waitFor();
      }
    }
  }
  assert.deepEqual(unexpected, []);
  await writeFile(
    resolve(dir, "review.json"),
    JSON.stringify({ sha, results, language }, null, 2),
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
  await browser?.close();
  await app?.close();
  await server.close();
}
