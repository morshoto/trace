import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";

test(
  "both development commands launch a connected, hot dashboard",
  { timeout: 60000 },
  async (t) => {
    for (const dir of ["../", "../../../"]) {
      const manifest = JSON.parse(
        readFileSync(new URL(dir + "package.json", import.meta.url), "utf8"),
      );
      assert.ok(manifest.scripts.dev?.endsWith("dev.mjs"));
      assert.ok(manifest.scripts["dev:demo"]);
    }
    const child = spawn(
      process.execPath,
      ["dev.mjs", "--no-open", "--port", "0"],
      {
        cwd: new URL("../", import.meta.url),
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    const done = once(child, "exit");
    t.after(async () => {
      child.kill();
      await done;
    });
    let url;
    for await (const bytes of child.stdout) {
      url = bytes
        .toString()
        .match(/http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}/)?.[0];
      if (url) break;
    }
    assert.ok(url, "missing private link");
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    let hot = false;
    page.on("websocket", () => {
      hot = true;
    });
    await page.goto(url);
    await page
      .getByRole("button", { name: /codex-normal/ })
      .first()
      .waitFor({ timeout: 12000 });
    assert.ok(hot);
    assert.equal(await page.locator('nav a[href="#growth"]').count(), 1);
  },
);
