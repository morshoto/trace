import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-worker-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const args = ["--root", root, "--cache", cache];
  const source = join(root, "claude-example.jsonl");
  const raw = readFileSync(
    new URL(
      "../../../fixtures/synthetic/v1/claude-normal.jsonl",
      import.meta.url,
    ),
    "utf8",
  );
  function sync(id) {
    writeFileSync(source, raw.replaceAll("claude-normal", id));
    assert.equal(spawnSync(process.execPath, [cli, "sync", ...args]).status, 0);
  }
  sync("one");
  return { cache, root, args, source, sync };
}

test(
  "built dashboard starts offline, exits on cancellation and fails closed at startup",
  { timeout: 30000 },
  async (t) => {
    const { args, root, source } = fixture(t);
    const before = readFileSync(source);
    const child = spawn(
      process.execPath,
      [cli, "dashboard", ...args, "--headless"],
      { timeout: 15000 },
    );
    t.after(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
    });
    const done = once(child, "close");
    let errors = "";
    child.stderr.on("data", (data) => {
      errors += data;
    });
    const ready = await Promise.race([
      once(child.stdout, "data").then(([data]) => data.toString()),
      done.then(() => "early exit"),
    ]);
    assert.equal(ready, "Dashboard ready.\n");
    child.kill("SIGTERM");
    assert.deepEqual(await done, [0, null]);
    assert.equal(errors, "");
    assert.deepEqual(readFileSync(source), before);
    const bad = spawnSync(
      process.execPath,
      [cli, "dashboard", "--root", root, "--cache", root, "--headless"],
      { encoding: "utf8", timeout: 10000 },
    );
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, "");
    assert.equal(bad.stderr, "Dashboard unavailable.\n");
  },
);

test(
  "only local assets and scoped requests reach the dashboard",
  { timeout: 30000 },
  async (t) => {
    const { cache, root, sync } = fixture(t);
    const { openDashboard } = await import("../dist/launcher.js");
    const app = await openDashboard(cache, root, true);
    t.after(() => app.close());
    const { page } = app;
    await page
      .getByRole("button", { name: /^Untitled session .*Claude Code/ })
      .waitFor({ timeout: 5000 });
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /Synthetic|demo-|sample/,
    );
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    await page
      .getByRole("button", { name: /^Untitled session .*Claude Code/ })
      .click();
    const timeline = page.getByRole("list", { name: "Event timeline" });
    await timeline.waitFor({ timeout: 3000 });
    assert.equal(await timeline.getByRole("listitem").count(), 3);
    await page.getByRole("button", { name: "Back to sessions" }).click();
    await page.getByLabel("Keyword").fill("boundary");
    await page
      .getByRole("button", { name: /^Untitled session .*Claude Code/ })
      .waitFor({ timeout: 3000 });
    const key = { provider: "claude", id: "one", revision: 1 };
    const result = await page.evaluate(
      (key) => window.traceLocal.detail(key),
      key,
    );
    assert.equal(result.value.session.id, "one");
    assert.equal(result.value.session.events.length, 3);
    for (const invalid of [
      { ...key, revision: 2 },
      { ...key, root: "other" },
      { ...key, id: "other" },
    ]) {
      const response = await page.evaluate(
        (key) => window.traceLocal.detail(key),
        invalid,
      );
      assert.equal(response.ok, false);
      assert.deepEqual(Object.keys(response).sort(), ["error", "ok"]);
    }
    assert.equal(
      await page.evaluate(() =>
        fetch("https://outside.invalid/").then(
          () => true,
          () => false,
        ),
      ),
      false,
    );
    sync("changed");
    assert.deepEqual(
      await page.evaluate((key) => window.traceLocal.detail(key), key),
      { ok: false, error: "stale" },
    );
    await page.close();
    await app.closed;
  },
);

test(
  "termination invalidates in-flight work and restart binds a fresh snapshot",
  { timeout: 15000 },
  async (t) => {
    const { cache, root, sync } = fixture(t);
    const { startWorker } = await import("../dist/launcher.js");
    const worker = await startWorker(cache, root);
    t.after(() => worker.close());
    const rejected = await worker.request({
      op: "search",
      query: { limit: 0 },
    });
    assert.deepEqual(rejected, { ok: false, error: "invalid" });
    const pending = worker.request({ op: "list" });
    await worker.close();
    assert.deepEqual(await pending, { ok: false, error: "stale" });
    sync("two");
    const next = await startWorker(cache, root);
    t.after(() => next.close());
    assert.equal((await next.request({ op: "list" })).value.items[0].id, "two");
    assert.deepEqual(await worker.request({ op: "list" }), {
      ok: false,
      error: "stale",
    });
  },
);
