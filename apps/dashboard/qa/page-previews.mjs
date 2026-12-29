import { pageProof } from "./page-review.mjs";
import { chromium } from "playwright";
import { readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { hasPageBody, inventory, verifyEvidence } from "./pages.mjs";

const root = realpathSync("apps/dashboard/storybook-static");
const index = JSON.parse(readFileSync(join(root, "index.json"), "utf8"));
const results = JSON.parse(
  readFileSync(process.env.TRACE_PAGE_RESULTS, "utf8"),
);
const coverage = verifyEvidence(inventory(), results, index);
const origin = "https://catalog.invalid";
const browser = await chromium.launch();
let checks = 0;

async function preview({ route, page: name }, id, width, theme) {
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: "block",
    viewport: {
      width,
      height: width === 360 ? 800 : width === 1280 ? 840 : 1300,
    },
    reducedMotion: "reduce",
    colorScheme: theme,
  });
  let failed = false;
  try {
    await context.routeWebSocket("**/*", (socket) => {
      failed = true;
      socket.close();
    });
    await context.route("**/*", async (request) => {
      const url = new URL(request.request().url());
      if (url.origin === origin && request.request().method() === "GET") {
        try {
          const file = realpathSync(
            join(root, decodeURIComponent(url.pathname)),
          );
          if (file.startsWith(root + sep))
            return await request.fulfill({ path: file });
        } catch {}
      }
      failed = true;
      await request.abort();
    });
    const page = await context.newPage();
    page.on("pageerror", () => {
      failed = true;
    });
    page.setDefaultTimeout(10000);
    const language =
      id.endsWith("--japanese") || process.argv.includes("--japanese")
        ? "ja"
        : "en";
    const query = new URLSearchParams({
      viewMode: "story",
      id,
      globals: `theme:${theme};locale:${language}`,
    });
    await page.goto(`${origin}/iframe.html?${query}`);
    await page.locator("#storybook-root main h1").waitFor();
    await page.waitForFunction(
      (theme) => document.documentElement.dataset.theme === theme,
      theme,
    );
    // A visible shell can precede a failed asynchronous play function.
    await page.waitForFunction(
      (id) =>
        window.__STORYBOOK_ADDONS_CHANNEL__?.last("storyFinished")?.[0]
          ?.storyId === id,
      id,
    );
    const valid = await page.evaluate(() => {
      const main = document.querySelector("#storybook-root main");
      return (
        window.__STORYBOOK_ADDONS_CHANNEL__.last("storyFinished")[0].status ===
          "success" &&
        !document.querySelector(".sb-show-errordisplay,.sb-show-nopreview") &&
        !!getComputedStyle(main).getPropertyValue("--ink").trim()
      );
    });
    if ((await pageProof(page)).language !== language) throw Error();
    if (!valid || failed || !(await page.evaluate(hasPageBody, route)))
      throw Error();
    checks++;
  } catch {
    throw Error(
      `${route} · apps/dashboard/src/pages/${name}/${name}.stories.tsx · inspect ${id} ${theme} ${width}px for load, layout, theme or network failure`,
    );
  } finally {
    await context.close();
  }
}

try {
  console.log("Offline Chromium", browser.version());
  for (const row of coverage) {
    for (const id of row.stories) {
      for (const theme of ["light", "dark"]) {
        const widths =
          id === row.defaultId
            ? [360, 1280, 2326]
            : [theme === "light" ? 1280 : 360];
        for (const width of widths) await preview(row, id, width, theme);
      }
    }
    console.log(row.route, row.stories.join(", "));
  }
  console.log(coverage.length, "routes", checks, "offline preview checks");
} finally {
  await browser.close();
}
