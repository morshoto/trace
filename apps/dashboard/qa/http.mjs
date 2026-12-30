import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { syncSessions } from "@trace-internal/sdk";
import { serveDashboard } from "../dist/server.js";

export async function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-web-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  for (const provider of ["codex", "claude"]) {
    const name = provider + "-normal.jsonl";
    copyFileSync(
      new URL("../../../fixtures/synthetic/v1/" + name, import.meta.url),
      join(root, name),
    );
  }
  syncSessions(cache, root);
  return { root, cache };
}
test("a busy port fails cleanly and permits retry", async (t) => {
  const { root, cache } = await workspace(t);
  const first = await serveDashboard(cache, root);
  t.after(first.close);
  const port = Number(new URL(first.url).port);
  await assert.rejects(serveDashboard(cache, root, undefined, port), {
    code: "EADDRINUSE",
  });
  await first.close();
  const retry = await serveDashboard(cache, root, undefined, port);
  await retry.close();
});

test("loopback accepts only authenticated same-origin worker requests", async (t) => {
  const { root, cache } = await workspace(t);
  const app = await serveDashboard(cache, root);
  t.after(app.close);
  const { origin, hash } = new URL(app.url);
  const headers = {
    origin,
    authorization: "Bearer " + hash.slice(1),
    "content-type": "application/json",
  };
  const post = (
    h = {},
    body = JSON.stringify({ op: "search", query: { limit: 10 } }),
  ) =>
    fetch(origin + "/api", {
      method: "POST",
      headers: { ...headers, ...h },
      body,
    });
  for (const h of [
    { origin: "https://example.com" },
    { authorization: "" },
    { origin: "null" },
    { "content-type": "text/plain" },
  ])
    assert.equal((await post(h)).status, 403);
  assert.equal((await post({}, "{")).status, 400);
  assert.equal((await post({}, "x".repeat(2100000))).status, 413);
  assert.equal((await fetch(origin + "/worker.js")).status, 404);
  assert.equal((await fetch(origin + "/api")).status, 403);
  const response = await post();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await response.json()).value.items.length, 2);
  assert.equal(
    (await (await post({}, '{"op":"file","destination":"bad"}')).json()).ok,
    false,
  );
  await app.close();
  await assert.rejects(post());
});

import { chromium } from "playwright";

test("ordinary browser connects, refreshes and fails closed", async (t) => {
  const { root, cache } = await workspace(t);
  const app = await serveDashboard(cache, root);
  t.after(app.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en" });
  page.setDefaultTimeout(3500);
  await page.goto(app.url);
  await page.locator('nav a[href="#growth"]').waitFor();
  assert.equal(new URL(page.url()).hash, "#explorer");
  await page.reload();
  await page
    .getByRole("button", { name: /codex-normal/ })
    .first()
    .click();
  await page.locator(".timeline article").first().waitFor();
  const second = await browser.newPage();
  await second.goto(new URL(app.url).origin);
  await second.getByRole("alert").waitFor({ timeout: 3000 });
  await second.goto(app.url);
  await second.locator('nav a[href="#growth"]').waitFor({ timeout: 2000 });
  assert.equal(new URL(second.url()).hash, "#explorer");
  await app.close();
  await page.evaluate(() => window.traceLocal.search({ limit: 2 }));
  await page.getByRole("alert").waitFor();
});
