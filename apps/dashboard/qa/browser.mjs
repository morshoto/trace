import assert from "node:assert/strict";
import { mkdir, readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";

export async function runBrowser(width, theme, check, outDir = "dist/web") {
  const server = await preview({
    configFile: false,
    build: { outDir },
    preview: { host: "127.0.0.1", port: 0 },
  });
  let browser;
  try {
    const url = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch();
    assert.equal(browser.version(), "156.0.8078.4");
    const page = await browser.newPage({
      viewport: { width, height: 840 },
      deviceScaleFactor: 1,
      locale: "en-US",
      timezoneId: "UTC",
      colorScheme: theme,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(5000);
    const failures = [];
    page.on("pageerror", () => failures.push("page error"));
    page.on("console", () => failures.push("unexpected console"));
    page.on("response", (r) => {
      if (r.status() >= 400) failures.push("failed asset");
    });
    await page.routeWebSocket("**/*", (socket) => {
      failures.push("socket");
      socket.close();
    });
    await page.route("**/*", (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (
        target.origin === url &&
        request.method() === "GET" &&
        !target.search &&
        (target.pathname === "/" ||
          /^\/assets\/[\w.-]+\.(js|css|woff2)$/.test(target.pathname))
      )
        return route.continue();
      failures.push("unexpected request");
      return route.abort();
    });
    await page.goto(url);
    await check(page);
    await page.close();
    assert.deepEqual(failures, []);
  } finally {
    await browser?.close();
    await server.close();
  }
}

let candidates;
export async function compare(target, name) {
  const png = await target.screenshot({
    animations: "disabled",
    caret: "hide",
  });
  const file = `${name}.png`;
  if (process.env.TRACE_CANDIDATES === "1") {
    candidates ??= await mkdtemp(join(tmpdir(), "trace-visual-"));
    await writeFile(join(candidates, file), png, { flag: "wx" });
    console.log("Candidate only", join(candidates, file));
    return;
  }
  const linuxShell =
    process.platform === "linux" &&
    process.arch === "x64" &&
    name.startsWith("shell-");
  const directory = linuxShell ? "ubuntu-24.04-x64/" : "";
  const baseline = await readFile(
    new URL(`./baselines/${directory}${file}`, import.meta.url),
  );
  const diffs = process.env.TRACE_SHELL_DIFFS;
  if (
    diffs &&
    !png.equals(baseline) &&
    /^shell-(360|1280)-(light|dark)$/.test(name)
  ) {
    await mkdir(diffs, { recursive: true });
    await writeFile(join(diffs, file), png, { flag: "wx" });
  }
  assert.ok(png.equals(baseline), `Visual difference: ${name}`);
}
