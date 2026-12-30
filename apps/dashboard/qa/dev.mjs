import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";

test(
  "both development commands launch a connected, hot dashboard",
  { timeout: 120000 },
  async (t) => {
    for (const dir of ["../", "../../../"]) {
      const manifest = JSON.parse(
        readFileSync(new URL(dir + "package.json", import.meta.url), "utf8"),
      );
      assert.ok(manifest.scripts.dev?.endsWith("dev.mjs"));
      assert.ok(manifest.scripts["dev:demo"]);
    }
    const home = mkdtempSync(join(tmpdir(), "trace-development-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const day = join(home, "sessions", "2026", "12", "30");
    mkdirSync(day, { recursive: true });
    const source = join(
      day,
      "rollout-2026-12-30T09-00-00-00000000-0000-4000-8000-000000000001.jsonl",
    );
    const input = readFileSync(
      new URL(
        "../../../fixtures/synthetic/v3/codex-log.jsonl",
        import.meta.url,
      ),
      "utf8",
    ).replaceAll("harbor", "native-test");
    writeFileSync(source, input);
    const browser = await chromium.launch();
    t.after(() => browser.close());
    for (const native of [false, true]) {
      const child = spawn(
        process.execPath,
        [
          "dev.mjs",
          ...(native ? ["--codex", "--cache", join(home, "cache")] : []),
          "--no-open",
          "--port",
          "0",
        ],
        {
          env: { ...process.env, CODEX_HOME: home },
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

      const page = await browser.newPage();
      let hot = false;
      page.on("websocket", () => {
        hot = true;
      });
      await page.goto(url);
      await page
        .getByRole("button", { name: native ? /native-test/ : /codex-normal/ })
        .first()
        .waitFor({ timeout: 12000 });
      assert.ok(hot);
      if (native) {
        assert.match(
          await page.locator(".context").innerText(),
          /Local workspace/,
        );
        assert.equal(
          await page
            .getByRole("button", { name: /codex-normal|claude-normal|harbor/ })
            .count(),
          0,
        );
        await page
          .getByRole("button", { name: /native-test/ })
          .first()
          .click();
        await page
          .getByRole("button", { name: "Skill Map" })
          .waitFor({ timeout: 5000 });
        assert.equal(readFileSync(source, "utf8"), input);
      } else {
        assert.match(
          await page.locator(".context").innerText(),
          /Synthetic workspace/,
        );
      }
      assert.equal(await page.locator('nav a[href="#growth"]').count(), 1);
      await page.close();
    }
    const missing = spawn(
      process.execPath,
      [
        "dev.mjs",
        "--codex",
        "--cache",
        join(home, "missing-cache"),
        "--no-open",
        "--port",
        "0",
      ],
      {
        env: { ...process.env, CODEX_HOME: join(home, "missing") },
        cwd: new URL("../", import.meta.url),
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stderr = "";
    missing.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    const [code] = await once(missing, "exit");
    assert.notEqual(code, 0);
    assert.match(stderr, /No usable session index/);
    assert.match(stderr, /No samples loaded/);
  },
);
