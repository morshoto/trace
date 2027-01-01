const design = process.argv.includes("--design");
const language = design || process.argv.includes("--japanese") ? "ja" : "en";

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

const cases = [
  ["overview", "pages-overview--default", ".plot button"],
  ["explorer", "pages-sessionexplorer--default", "main li button"],
  ["session", "pages-sessionsample--default", "main article"],
  ["missing", "pages-notfound--default", "main a"],
];

export async function pageProof(page) {
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  // The four-event fixture uses estimated row heights until ResizeObserver runs.
  if (await page.locator("main .timeline .viewport ol").count())
    await page.waitForFunction(() => {
      const list = document.querySelector("main .timeline .viewport ol");
      if (!list || list.children.length !== 4) return true;
      const measured = Array.from(list.children).reduce(
        (sum, row) => sum + Math.ceil(row.getBoundingClientRect().height),
        0,
      );
      return list.offsetHeight === measured;
    });
  const proof = await page.evaluate((measure) => {
    const main = document.querySelector("main");
    const heading = main.querySelector("h1");
    const box = main.getBoundingClientRect();
    const style = getComputedStyle(heading);
    return {
      language: document.documentElement.lang,
      viewport: [
        innerWidth,
        innerHeight,
        visualViewport.scale,
        scrollY,
        devicePixelRatio,
      ],
      geometry: measure
        ? Object.fromEntries(
            Object.entries({
              rail: "header.mast",
              breadcrumb: "main .breadcrumb",
              title: "main h1",
              firstPanel: "main section section",
              firstRow: "main ul li",
              preview: "main aside",
              log: ".timeline .viewport",
              firstEvent: ".timeline .viewport li button[data-event]",
            }).map(([key, selector]) => {
              const element = document.querySelector(selector);
              if (!element) return [key, null];
              const r = element.getBoundingClientRect();
              const css = getComputedStyle(element);
              return [
                key,
                [r.x, r.y, r.width, r.height, css.fontSize, css.fontWeight],
              ];
            }),
          )
        : null,
      overviewTop:
        main.querySelector("input[type=date]")?.getBoundingClientRect().top ??
        null,
      filterTop: main.querySelector("aside blockquote")
        ? main.querySelector("input[type=search]").getBoundingClientRect().top
        : null,
      previewCount: main.querySelector("aside blockquote")
        ? (main.querySelector("output")?.innerText ?? null)
        : null,
      detail: main.querySelector(".timeline .viewport")
        ? [
            ".timeline .jump",
            ".timeline .viewport",
            ".timeline .viewport li button[data-event]",
          ].map((selector) => {
            const rect = main.querySelector(selector).getBoundingClientRect();
            return [rect.x, rect.y, rect.width, rect.height];
          })
        : null,
      heading: heading.innerText,
      frameWidth: box.width,
      left: box.left,
      font: style.fontFamily,
      size: style.fontSize,
      ink: style.color,
      background: getComputedStyle(document.documentElement).backgroundColor,
      overflow: document.documentElement.scrollWidth > innerWidth,
      inter: [...document.fonts].some(
        (f) => f.status === "loaded" && f.family.includes("Inter"),
      ),
    };
  }, design);
  assert.ok(proof.inter && proof.font.includes("Inter"));
  assert.equal(proof.overflow, false);
  return proof;
}

async function review() {
  const sha = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  const dir = resolve(".trace/page-review");
  await mkdir(dir, { recursive: true });
  const output = await mkdtemp(resolve(dir, sha.slice(0, 8) + "-"));
  const servers = [];
  const cleanups = [];
  let browser;
  try {
    async function start(outDir) {
      const server = await preview({
        configFile: false,
        build: { outDir },
        preview: { host: "127.0.0.1", port: 0 },
      });
      servers.push(server);
      return `http://127.0.0.1:${server.httpServer.address().port}`;
    }
    const app = await start("dist/web"),
      catalog = await start("storybook-static");
    browser = await chromium.launch();
    const report = [];
    const indexed = design || process.argv.includes("--indexed");
    const workspaces = [];
    if (process.argv.includes("--presentation")) {
      const { decisionFixture } = await import("./decision-fixture.mjs");
      const { page } = await decisionFixture({
        after: (fn) => cleanups.unshift(fn),
      });
      for (const variant of ["default", "long"])
        workspaces.push({ state: "presentation", page, variant });
    }
    let fileOutcome;
    if (process.argv.includes("--studio")) {
      const { decisionFixture } = await import("./decision-fixture.mjs");
      const { page } = await decisionFixture(
        {
          after: (fn) => cleanups.unshift(fn),
        },
        undefined,
        async () => {
          if (fileOutcome === "cancelled") return null;
          if (fileOutcome === "save-failed") return output;
          return resolve(output, "example-" + report.length + ".html");
        },
      );
      for (const variant of [
        "saved",
        "cancelled",
        "save-failed",
        "default",
        "redacted",
        "approved",
        "mermaid",
        "overview",
        "explorer",
        "growth",
      ])
        workspaces.push({ state: "studio", page, variant });
    }
    if (process.argv.includes("--growth")) {
      const { evaluationSession } = await import("./evaluation-fixture.mjs");
      const { page } = await evaluationSession({
        after: (fn) => cleanups.unshift(fn),
      });
      for (const variant of [
        "default",
        "single",
        "undated",
        "empty",
        "failed",
        "monthly",
        "unscored",
        "flat",
        "incompatible",
        "coverage-mask",
      ]) {
        workspaces.push({ state: "growth", page, variant });
      }
    }
    if (process.argv.includes("--skills")) {
      const { decisionFixture } = await import("./decision-fixture.mjs");
      for (const variant of [
        "default",
        "partial",
        "zero",
        "insufficient",
        "long-label",
        "history",
        "changed-policy",
        "stale-history",
        "empty-history",
      ]) {
        const { page } = await decisionFixture({
          after: (fn) => cleanups.unshift(fn),
        });
        workspaces.push({ state: "skills", page, variant });
      }
    }
    if (process.argv.includes("--decisions")) {
      const { decisionFixture } = await import("./decision-fixture.mjs");
      for (const variant of [
        "default",
        "corrected",
        "excluded",
        "selected-topics",
        "choose-session",
        "memo-only",
        "saved-memo",
        "agenda",
      ]) {
        const { page } = await decisionFixture({
          after: (fn) => cleanups.unshift(fn),
        });
        if (variant === "corrected" || variant === "excluded") {
          const ok = await page.evaluate(async (excluded) => {
            const key = { provider: "codex", id: "harbor", revision: 2 };
            const { value } = await window.traceLocal.review(key);
            const target = {
              scope: value.overlay.scope,
              decisionId: value.items[0].id,
            };
            const first = await window.traceLocal.save(key, {
              ...target,
              expectedRevision: 0,
              op: "replace",
              text: "Keep the afternoon free. 午後の予定を確認",
            });
            return (
              first.ok &&
              (!excluded ||
                (
                  await window.traceLocal.save(key, {
                    ...target,
                    expectedRevision: 1,
                    op: "exclude",
                  })
                ).ok)
            );
          }, variant === "excluded");
          assert.ok(ok);
        }
        if (variant === "saved-memo") {
          const saved = await page.evaluate(async () => {
            const key = { provider: "codex", id: "harbor", revision: 2 };
            const { value } = await window.traceLocal.readBriefing(key);
            return (
              await window.traceLocal.editBriefing(key, {
                op: "save",
                scope: value.draft.scope,
                correctionRevision: 0,
                generation: 0,
                memo: "Review the rollout plan. 次回の確認事項",
                items: [],
              })
            ).ok;
          });
          assert.ok(saved);
        }
        workspaces.push({ state: "review", page, variant });
      }
    }
    if (indexed) {
      const { fixture } = await import("./overview-fixture.mjs");
      const scope = { after: (fn) => cleanups.unshift(fn) };
      const { facetFixture } = await import("./facet-fixture.mjs");
      workspaces.push({
        state: "directory-preview",
        page: await facetFixture(scope),
      });
      workspaces.push({
        state: "directory-activity",
        page: await facetFixture(scope, 3, true),
      });
      for (const state of ["indexed", "multi-month", "indexed-empty"]) {
        const { page } = await fixture(
          scope,
          state === "indexed-empty",
          state === "multi-month",
        );
        workspaces.push({ state, page });
      }
    }
    const sizes = design
      ? [[1440, 1070]]
      : [
          [360, 800],
          [1280, 840],
          [2326, 1300],
        ];
    for (const [width, height] of sizes)
      for (const theme of design ? ["light"] : ["light", "dark"]) {
        const context = await browser.newContext({
          viewport: { width, height },
          colorScheme: theme,
          timezoneId: "UTC",
          locale: design ? "ja-JP" : "en-US",
          serviceWorkers: "block",
          reducedMotion: "reduce",
        });
        const unexpected = [];
        await context.route("**/*", (route) => {
          if ([app, catalog].includes(new URL(route.request().url()).origin))
            return route.continue();
          unexpected.push("external request");
          return route.abort();
        });
        await context.routeWebSocket("**/*", (socket) => {
          unexpected.push("socket");
          socket.close();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(6000);
        const storyUrl = (id) =>
          `${catalog}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme};locale:${language}`;
        async function capture(url, name, ready) {
          await page.goto(url);
          await page.locator(ready).first().waitFor();
          if (url.startsWith(app)) {
            await page.locator(".theme select").selectOption(theme);
            await page.locator(".language select").selectOption(language);
            await page.evaluate(() => window.scrollTo(0, 0));
          }
          if (
            name === "pages-sessionexplorer--session-summary-story" ||
            name.startsWith("pages-growth--") ||
            name.startsWith("pages-exportstudio--") ||
            name.includes("--export-entry-")
          ) {
            await page.waitForFunction(
              (id) =>
                window.__STORYBOOK_ADDONS_CHANNEL__?.last("storyFinished")?.[0]
                  ?.storyId === id,
              name.slice(0, -6),
            );
            await page.evaluate(() => {
              document.activeElement.blur();
              window.scrollTo(0, 0);
            });
          }
          const proof = await pageProof(page);
          assert.equal(proof.language, language);
          if (width === 2326)
            assert.ok(
              proof.frameWidth > width * 0.55,
              "wide dashboard content",
            );

          if (width === 360 && name.includes("long-labels")) {
            const label = page.locator("main li strong").first();
            assert.ok(
              await label.evaluate(
                (el) => el.clientWidth > el.parentElement.clientWidth * 0.8,
              ),
              "mobile identifier uses full row",
            );
          }
          const png = await page.screenshot({
            path: resolve(output, `${name}-${width}-${theme}.png`),
            fullPage: true,
            animations: "disabled",
            caret: "hide",
          });
          if (!name.startsWith("pages-")) {
            await page
              .locator(".theme select")
              .evaluate((select) => select.blur());
            await page.keyboard.press("Tab");
            assert.equal(
              await page.evaluate(
                () => getComputedStyle(document.activeElement).outlineStyle,
              ),
              "solid",
            );
          }
          return { proof, png };
        }
        for (const { state, page: live, variant } of workspaces) {
          if (design && state !== "directory-preview" && state !== "indexed")
            continue;
          await live.setViewportSize({ width, height });
          await live.emulateMedia({
            colorScheme: theme,
            reducedMotion: "reduce",
          });
          await live.goto(
            state === "directory-preview"
              ? "https://trace.invalid/#explorer"
              : "https://trace.invalid/#overview",
          );
          await live.reload();
          await live.locator(".theme select").selectOption(theme);
          await live.locator(".language select").selectOption(language);
          await live.evaluate(() => window.scrollTo(0, 0));
          async function pair(route, id, ready, target = live) {
            await target.locator(ready).first().waitFor();
            await target.mouse.move(0, 0);
            await target.evaluate(() => document.activeElement.blur());
            const proof = await pageProof(target);
            const png = await target.screenshot({
              path: resolve(
                output,
                id + "-app-" + width + "-" + theme + ".png",
              ),
              fullPage: true,
              animations: "disabled",
              caret: "hide",
            });
            const story = await capture(storyUrl(id), id + "-story", ready);
            if (design) {
              assert.deepEqual(proof.viewport, [1440, 1070, 1, 0, 1]);
              assert.equal(proof.language, "ja");
              const { geometry, ...connected } = proof;
              const { geometry: storyGeometry, ...isolated } = story.proof;
              assert.deepEqual(isolated, connected);
              assert.deepEqual(storyGeometry, geometry);
            } else assert.deepEqual(story.proof, proof);
            report.push({
              route,
              id,
              width,
              theme,
              identical: png.equals(story.png),
              ...proof,
            });
          }
          if (state === "presentation") {
            await live.locator('nav a[href="#explorer"]').click();
            await live
              .getByRole("button", { name: /harbor/ })
              .first()
              .click();
            const button = (name) => live.getByRole("button", { name });
            await button(/^Export$|^エクスポート$/).click();
            await live.getByRole("checkbox").first().check();
            await live
              .getByRole("combobox", { name: /^Format$|^形式$/ })
              .selectOption("presentation");
            if (variant === "long") {
              await live.getByRole("checkbox").nth(1).check();
              const fields = live.getByRole("textbox");
              const values = [
                "判断の根拠を確認する。".repeat(16),
                "What evidence would strengthen this check? ".repeat(5).trim(),
                "次の実験",
                "どの仮説を先に試しますか？",
              ];
              for (const [i, value] of values.entries())
                await fields.nth(i).fill(value);
            }
            await button(/^Review preview$|^プレビューを確認$/).click();
            await button(/^Approve preview$|^プレビューを承認$/).click();
            const open = button(
              /^Open presentation$|^プレゼンテーションを開く$/,
            );
            await open.waitFor();
            if (variant === "default") {
              await live.evaluate(() => window.scrollTo(0, 0));
              await pair(
                "studio",
                "pages-exportstudio--presentation-ready",
                "main output",
              );
              assert.equal(
                await page.locator("main").innerText(),
                await live.locator("main").innerText(),
              );
            }
            await open.press("Enter");
            await live.waitForFunction(
              () => !document.querySelector("main button:disabled"),
              undefined,
              { timeout: 6000 },
            );
            const shared = live
              .context()
              .browser()
              .contexts()
              .find((c) => c !== live.context())
              ?.pages()[0];
            assert.ok(shared);
            await shared.setViewportSize({ width, height });
            await pair(
              "presentation",
              "pages-presentation--" + variant,
              "main article",
              shared,
            );
            assert.equal(
              await page.locator("main").innerText(),
              await shared.locator("main").innerText(),
            );
            const closed = shared.waitForEvent("close", { timeout: 5000 });
            await button(/Revoke approval|承認を取り消す/).click();
            await closed;
            continue;
          }
          if (state === "studio") {
            const owner = ["overview", "explorer", "growth"].includes(variant);
            if (owner) {
              const { replayExample } = await import("./replay-example.ts");
              const { example } = await import("./growth-example.ts");
              const search = await replayExample.search({ limit: 1 });
              const stats = await replayExample.stats({});
              const detail = await replayExample.detail({
                provider: "claude",
                id: "shared",
                revision: 5,
              });
              await live.evaluate(
                (data) => {
                  const local = window.traceLocal;
                  for (const [key, value] of Object.entries(data))
                    local[key] = async () => value;
                },
                {
                  search,
                  stats,
                  detail,
                  growth: { ok: true, value: example({ period: "week" }) },
                },
              );
              if (variant === "overview")
                await live.locator('nav a[href="#explorer"]').click();
              await live.locator('nav a[href="#' + variant + '"]').click();
              await live
                .getByRole("button", { name: /shared/ })
                .first()
                .click();
            } else {
              await live.locator('nav a[href="#explorer"]').click();
              await live
                .getByRole("button", { name: /harbor/ })
                .first()
                .click();
            }
            const trigger = live.getByRole("button", {
              name: /^Export$|^エクスポート$/,
            });
            await trigger.waitFor();
            if (!owner) {
              await trigger.click();
              const first = live.getByRole("checkbox").first();
              await first.waitFor();
              if (variant !== "default") {
                await first.check();
                if (variant === "redacted")
                  await live
                    .getByRole("textbox")
                    .first()
                    .fill("Bearer SYNTHETIC");
                if (variant === "mermaid")
                  await live
                    .getByRole("combobox", { name: /^Format$|^形式$/ })
                    .selectOption("mermaid");
                await live
                  .getByRole("button", {
                    name: /^Review preview$|^プレビューを確認$/,
                  })
                  .click();
                const approve = live.getByRole("button", {
                  name: /^Approve preview$|^プレビューを承認$/,
                });
                await approve.waitFor();
                const save = ["saved", "cancelled", "save-failed"].includes(
                  variant,
                );
                if (variant === "approved" || save) {
                  await approve.click();
                  await live
                    .getByRole("button", {
                      name: /Revoke approval|承認を取り消す/,
                    })
                    .waitFor();
                  if (save) {
                    fileOutcome = variant;
                    await live
                      .getByRole("button", {
                        name: /^Save file$|^ファイルを保存$/,
                      })
                      .click();
                    if (variant === "save-failed")
                      await live.getByRole("alert").waitFor();
                    else
                      await live
                        .getByText(
                          variant === "saved"
                            ? /^File saved$|^ファイルを保存しました$/
                            : /Save cancelled|保存をキャンセル/,
                        )
                        .waitFor();
                  }
                }
              }
            }
            await live.evaluate(() => window.scrollTo(0, 0));
            const id = owner
              ? "pages-" +
                (variant === "explorer" ? "sessionexplorer" : variant) +
                "--export-entry"
              : "pages-exportstudio--" + variant;
            await pair(
              owner ? variant : "studio",
              id,
              owner ? "main .timeline article" : 'main input[type="checkbox"]',
            );
            assert.equal(
              await page.locator("main").innerText(),
              await live.locator("main").innerText(),
              id,
            );
            continue;
          }
          if (state === "growth") {
            const { example, emptyExample, separated, flat } = await import(
              "./growth-example.ts"
            );
            const value =
              variant === "empty"
                ? emptyExample()
                : variant === "flat"
                  ? flat()
                  : variant === "incompatible"
                    ? separated()
                    : variant === "coverage-mask"
                      ? separated(["coverage"])
                      : example({
                          period: variant === "monthly" ? "month" : "week",
                        });
            if (variant === "single") value.series[0].periods.length = 1;
            if (variant === "undated") value.series[0].periods.length = 0;
            await live.evaluate(
              (result) => {
                window.traceLocal.growth = async () => result;
              },
              variant === "failed"
                ? { ok: false, error: "stale" }
                : { ok: true, value },
            );
            await live.locator('nav a[href="#growth"]').click();
            if (variant === "monthly")
              await live.locator("main select").first().selectOption("month");
            if (variant === "incompatible")
              await live.locator("main table summary").click();
            if (variant === "unscored")
              await live
                .locator("main select:has(option[value=review])")
                .selectOption("review");
            await live.evaluate(() => window.scrollTo(0, 0));
            const ready =
              variant === "empty"
                ? "main output"
                : variant === "failed"
                  ? "main [role=alert]"
                  : "main section h2";
            await pair("growth", "pages-growth--" + variant, ready);
            assert.equal(
              await page.locator("main").innerText(),
              await live.locator("main").innerText(),
            );
            continue;
          }
          if (state === "skills") {
            await live.goto("https://trace.invalid/#explorer");
            await live
              .getByRole("button", { name: /harbor/ })
              .first()
              .click();
            if (variant.includes("history") || variant === "changed-policy") {
              const { historyView } = await import("./skill-example.ts");
              await live.evaluate((value) => {
                window.traceLocal.evaluation = async (_key, action) => {
                  if (action.type !== "open") throw Error("Read-only history");
                  return { ok: true, value };
                };
              }, historyView(variant));
            } else if (variant !== "default") {
              const { skillsExample } = await import("./skill-example.ts");
              const mode =
                variant === "long-label"
                  ? "long"
                  : variant === "insufficient"
                    ? "missing"
                    : variant;
              await live.evaluate((report) => {
                window.traceLocal.skills = async () => ({
                  ok: true,
                  value: report,
                });
              }, skillsExample(mode));
            }
            await live
              .getByRole("button", {
                name: language === "ja" ? "スキルマップ" : "Skill Map",
                exact: true,
              })
              .click();
            await pair(
              "skills",
              "pages-skillmap--" + variant,
              "main table:visible caption",
            );
            assert.equal(
              await page.locator("main").innerText(),
              await live.locator("main").innerText(),
            );
            continue;
          }
          if (state === "review") {
            if (
              ["choose-session", "memo-only", "saved-memo"].includes(variant)
            ) {
              await live.locator('nav a[href="#oneOnOne"]').click();
              await live
                .getByRole("heading", { level: 1, name: "1on1", exact: true })
                .waitFor();
              const picker = live.locator("main select");
              await picker
                .locator("option")
                .nth(1)
                .waitFor({ state: "attached" });
              const choosing = variant === "choose-session";
              if (!choosing) await picker.selectOption({ index: 1 });
              await pair(
                "oneOnOne",
                "pages-oneonone--" + variant,
                choosing
                  ? "main select:has(option:nth-child(2))"
                  : "main textarea:visible",
              );
              continue;
            }
            await live.goto("https://trace.invalid/#explorer");
            await live
              .getByRole("button", { name: /harbor/ })
              .first()
              .click();
            await live
              .getByRole("button", {
                name: language === "ja" ? "判断の振り返り" : "Decision Review",
              })
              .click();
            if (variant === "selected-topics" || variant === "agenda") {
              await live.getByRole("checkbox").check();
              if (variant === "agenda") {
                await live
                  .getByRole("button", { name: /Open 1on1|1on1を開く/ })
                  .click();
                await pair(
                  "oneOnOne",
                  "pages-oneonone--default",
                  "main textarea:visible",
                );
              } else
                await pair(
                  "review",
                  "pages-decisionreview--selected-topics",
                  "main strong:visible:text-is('Open proposal 1')",
                );
              continue;
            }
            await pair(
              "review",
              "pages-decisionreview--" + variant,
              "main article:visible h2:text-is('When?')",
            );
            continue;
          }
          if (state === "directory-preview") {
            await live.locator("main li button[aria-pressed]").first().hover();
            await pair(
              "explorer",
              "pages-sessionexplorer--directory-preview",
              "main aside blockquote",
            );
            await live.locator("main li button[aria-pressed]").first().click();
            await pair(
              "detail",
              "pages-sessionexplorer--session-summary",
              "main .timeline .viewport li button[data-event]",
            );
            continue;
          }
          await pair(
            "overview",
            "pages-overview--" + state,
            state === "indexed-empty"
              ? language === "ja"
                ? "main output:text-is('登録済みのセッションはありません。')"
                : "main output:text-is('No indexed sessions.')"
              : "main li button",
          );
          if (!design && state === "indexed") {
            await live
              .getByLabel(language === "ja" ? "プロバイダー" : "Provider")
              .selectOption("codex");
            await live
              .getByRole("button", {
                name:
                  language === "ja"
                    ? "1970/01/02 UTC, 1 件"
                    : "1970-01-02 UTC, 1 event",
              })
              .click();
            await pair(
              "explorer",
              "pages-sessionexplorer--activity-day",
              "main li button",
            );
          }
        }
        if (design) {
          await context.close();
          assert.deepEqual(unexpected, []);
          continue;
        }
        for (const [route, id, ready] of cases) {
          const live = await capture(`${app}/#${route}`, route + "-app", ready);
          const story = await capture(storyUrl(id), route + "-story", ready);
          assert.deepEqual(
            story.proof,
            live.proof,
            `${route} ${width} ${theme} shell`,
          );
          report.push({
            route,
            id,
            width,
            theme,
            identical: live.png.equals(story.png),
            ...live.proof,
          });
        }
        for (const [id, ready] of [
          ...(indexed
            ? [
                ["pages-overview--japanese-recent", "main li strong"],
                ["pages-overview--many-directories", "main li strong"],
                [
                  "pages-sessionexplorer--incoming-hour",
                  "main aside blockquote",
                ],
                ["pages-sessionexplorer--missing-preview", "main aside h2"],
              ]
            : []),
          ["pages-notfound--long-label", "main a"],
          ["pages-sessionexplorer--long-labels", "main li strong"],
          ["pages-sessionexplorer--long-timeline", "main article"],
        ]) {
          await capture(storyUrl(id), id, ready);
          assert.match(
            await page.locator("main").innerText(),
            /[ぁ-んァ-ヶ一-龠]/,
          );
        }
        if (indexed) {
          const id = "pages-overview--extended-range";
          await capture(storyUrl(id), id, "main .plot button:last-child:focus");
        }
        await context.close();
        assert.deepEqual(unexpected, []);
      }
    if (design)
      assert.deepEqual(report.map((r) => r.route).sort(), [
        "detail",
        "explorer",
        "overview",
      ]);
    await writeFile(
      resolve(output, "review.json"),
      JSON.stringify({ sha, browser: browser.version(), report }, null, 2),
    );
    console.log(
      "Review candidates only",
      output,
      report.length,
      "pairs",
      report.filter((r) => r.identical).length,
      "identical",
    );
  } finally {
    for (const cleanup of cleanups) await cleanup();
    await browser?.close();
    for (const server of servers) await server.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await review();
