import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

const dashboard = fileURLToPath(new URL("../", import.meta.url));
const repo = fileURLToPath(new URL("../../../", import.meta.url));
const engines =
  process.env.TRACE_MATRIX === "all" ? [chromium, firefox, webkit] : [chromium];
async function exercise(engine, url) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      locale: "en",
      viewport: { width: 1440, height: 1070 },
    });
    page.setDefaultTimeout(9000);
    const unexpected = [];
    page.on("request", (request) => {
      if (new URL(request.url()).origin !== new URL(url).origin)
        unexpected.push("request");
    });
    page.on("pageerror", () => unexpected.push("error"));
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.goto(url);
    await page.locator('nav a[href="#growth"]').waitFor();
    await page.reload();
    await page
      .getByText("Offline · Local only", { exact: true })
      .waitFor({ timeout: 1800 });
    await page.locator(".workspace-group").waitFor({ timeout: 1800 });
    assert.equal(
      await page
        .locator(".workspace-shell .mast")
        .evaluate((rail) => rail.offsetWidth),
      218,
    );
    await page
      .getByRole("button", { name: /harbor/ })
      .first()
      .click();
    await page.locator(".timeline article").first().waitFor();
    await page
      .locator(".breadcrumb [aria-current=page]")
      .waitFor({ timeout: 1800 });
    assert.equal(
      await page.locator(".breadcrumb").evaluate((bar) => bar.offsetHeight),
      48,
    );
    const activeDetail = page.locator("nav button[aria-current=page]");
    await activeDetail.waitFor({ timeout: 1800 });
    await activeDetail.focus();
    await page.keyboard.press("Enter");
    assert.ok(
      await page
        .locator("main h1")
        .evaluate((e) => e === document.activeElement),
    );
    await button("Skill Map").click();
    await button("Evaluate").click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await button("Evaluate").click();
    await button("Run evaluation").click();
    await page.locator("[data-applied]").waitFor();
    await page.keyboard.press("Escape");
    await button("Decision Review").click();
    await page.getByRole("checkbox").first().check();
    await button("Open 1on1").click();
    await page.getByRole("textbox", { name: "Private memo" }).fill("OMIT_ME");
    await button("Save private agenda").click();
    await page.getByText("Saved locally", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await button("Open 1on1").waitFor();
    await page.keyboard.press("Escape");
    await button("Export").click();
    await page.getByRole("checkbox").first().check();
    await button("Review preview").click();
    await button("Approve preview").click();
    await button("Revoke approval").click();
    await page.keyboard.press("Escape");
    await page.locator('nav a[href="#overview"]').click();
    const overview = page.locator('nav a[href="#overview"]');
    const recent = page.getByRole("button", { name: /harbor/ }).first();
    await recent.click();
    await activeDetail.waitFor();
    await overview.press("Enter");
    await activeDetail.waitFor({ state: "hidden", timeout: 1800 });
    assert.ok(await recent.evaluate((el) => el === document.activeElement));
    await page.locator('nav a[href="#growth"]').click();
    await page.getByRole("combobox", { name: "Period" }).waitFor();
    const point = page.getByRole("button", { name: /harbor/ }).first();
    await point.click();
    await page.locator(".timeline article").first().waitFor();
    await activeDetail.waitFor({ timeout: 1800 });
    await page.locator(".breadcrumb [aria-current=page]").waitFor();
    await activeDetail.press("Enter");
    assert.ok(await page.locator("main h1").evaluate((el) => el === document.activeElement));
    await page.locator('nav a[href="#growth"]').click();
    await point.waitFor();
    assert.ok(await point.evaluate((el) => el === document.activeElement));
    assert.equal(await page.locator(".crumbs bdi").count(), 0);
    await page.goBack();
    await page.locator('nav a[href="#overview"][aria-current]').waitFor();
    await page.goForward();
    await page.locator('nav a[href="#growth"][aria-current]').waitFor();
    await page.locator('nav a[href="#overview"]').click();
    await page.locator("main").waitFor();
    for (const locale of ["ja", "en"]) {
      await page.locator(".language select").selectOption(locale);
      for (const colorScheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme });
        for (const width of [360, 1280, 2326]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
          );
        }
      }
    }
    assert.deepEqual(unexpected, []);
  } finally {
    await browser.close();
  }
}
for (const mode of ["installed", "development"]) {
  test("regular browser parity · " + mode, { timeout: 160000 }, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "trace-parity-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const env = {
      HOME: dir,
      PATH: process.env.PATH,
      npm_config_cache: join(dir, "npm-cache"),
      npm_config_offline: "true",
    };
    const run = (cmd, args) =>
      execFileSync(cmd, args, { env, cwd: dir, stdio: "pipe" });
    const root = join(dir, "input"),
      cache = join(dir, ".trace");
    const flags = ["--root", root, "--cache", cache];
    const cli = join(dir, "node_modules/.bin/trace-mentor");
    if (mode === "installed") {
      run(process.execPath, [join(repo, "scripts/package.mjs"), dir]);
      const archive = readdirSync(dir).find((x) => x.endsWith(".tgz"));
      run("npm", [
        "install",
        "--offline",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "./" + archive,
      ]);
    }
    mkdirSync(root);
    const source = join(root, "codex-log.jsonl");
    copyFileSync(join(repo, "fixtures/synthetic/v3/codex-log.jsonl"), source);
    const before = readFileSync(source);
    if (mode === "installed") run(cli, ["sync", ...flags]);
    const child =
      mode === "installed"
        ? spawn(cli, ["dashboard", ...flags, "--port", "0", "--no-open"], {
            cwd: dir,
            env,
          })
        : spawn(
            process.execPath,
            ["dev.mjs", ...flags, "--port", "0", "--no-open"],
            { cwd: dashboard, env },
          );
    const done = once(child, "exit");
    try {
      let url;
      for await (const line of createInterface({ input: child.stdout })) {
        url = line.match(/http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}/)?.[0];
        if (url) break;
      }
      assert.ok(url, "missing launch link");
      for (const engine of engines)
        await t.test(engine.name(), () => exercise(engine, url));
    } finally {
      child.kill();
      const [code] = await done;
      assert.equal(code, 0);
    }
    assert.deepEqual(readFileSync(source), before);
    if (mode === "installed")
      run("npm", [
        "uninstall",
        "--offline",
        "--ignore-scripts",
        "trace-mentor",
      ]);
  });
}
