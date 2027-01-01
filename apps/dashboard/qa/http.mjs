import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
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
    .getByRole("button", { name: /^Untitled session .*Codex/ })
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

test("browser download and isolated revocable projection", async (t) => {
  const { root, cache } = await workspace(t);
  copyFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    join(root, "codex-log.jsonl"),
  );
  syncSessions(cache, root);
  const app = await serveDashboard(cache, root);
  t.after(app.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en" });
  page.setDefaultTimeout(4000);
  await page.goto(app.url);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page
    .getByRole("button", { name: /^Untitled session · .*Codex/ })
    .first()
    .click();
  await button("Export").click();
  await page.getByRole("checkbox").first().check();
  for (const format of ["presentation", "markdown", "html", "mermaid", "png"]) {
    await page
      .getByRole("combobox", { name: "Format", exact: true })
      .selectOption(format);
    await page
      .getByRole("textbox", { name: "Topic 1", exact: true })
      .fill("Synthetic topic");
    await button("Review preview").click();
    await button("Approve preview").click();
    if (format === "presentation") {
      const popup = page.context().waitForEvent("page", { timeout: 5000 });
      await button("Open presentation").click();
      const shared = await popup;
      await shared.getByText("Synthetic topic").waitFor({ timeout: 5000 });
      assert.notEqual(new URL(shared.url()).origin, new URL(app.url).origin);
      assert.equal(
        await shared.evaluate(
          () => !!(window.opener || window.traceLocal || sessionStorage.length),
        ),
        false,
      );
      assert.doesNotMatch(await shared.content(), /harbor|codex-normal|OMIT/);
      const closed = shared.waitForEvent("close", { timeout: 5000 });
      await button("Revoke approval").click();
      await closed;
    } else {
      await page.evaluate(() =>
        Object.defineProperty(window, "showSaveFilePicker", {
          configurable: true,
          value: async () => {
            throw new DOMException("", "AbortError");
          },
        }),
      );
      await button("Save file").click();
      await page.getByText("Save cancelled. You can try again.").waitFor();
      await page.evaluate(() =>
        Object.defineProperty(window, "showSaveFilePicker", {
          value: undefined,
        }),
      );
      const download = page.waitForEvent("download");
      await button("Save file").click();
      const bytes = readFileSync(await (await download).path());
      assert.ok(bytes.length);
      assert.doesNotMatch(bytes.toString(), /harbor|codex-normal|OMIT/);
      if (format !== "png") assert.ok(bytes.includes("Synthetic topic"));
      await button("Revoke approval").click();
    }
  }
});

test("private launch capabilities never survive in a shared tab", async (t) => {
  const { root, cache } = await workspace(t);
  copyFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    join(root, "codex-log.jsonl"),
  );
  syncSessions(cache, root);
  const app = await serveDashboard(cache, root);
  t.after(app.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en" });
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  await page
    .getByRole("button", { name: /^Untitled session · .*Codex/ })
    .first()
    .click();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Export").click();
  await page.getByRole("checkbox").first().check();
  await page
    .getByRole("combobox", { name: "Format", exact: true })
    .selectOption("presentation");
  await button("Review preview").click();
  await button("Approve preview").click();
  const popup = page.context().waitForEvent("page", { timeout: 5000 });
  await button("Open presentation").click();
  const shared = await popup;
  await shared.locator("article").first().waitFor({ timeout: 5000 });
  await shared.goto(new URL(app.url).origin);
  assert.equal(
    await shared.evaluate(
      () => sessionStorage.getItem("trace.launch") !== null,
    ),
    false,
  );
});
test("revocation aborts a pending write and a receipt cannot deliver twice", async (t) => {
  const { root, cache } = await workspace(t);
  copyFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    join(root, "codex-log.jsonl"),
  );
  syncSessions(cache, root);
  const app = await serveDashboard(cache, root);
  t.after(app.close);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en" });
  page.setDefaultTimeout(5000);
  await page.goto(app.url);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page
    .getByRole("button", { name: /^Untitled session · .*Codex/ })
    .first()
    .click();
  await button("Export").click();
  await page.getByRole("checkbox").first().check();
  await page.evaluate(() => {
    window.commits = 0;
    window.aborts = 0;
    window.showSaveFilePicker = async () => ({
      getFile: async () => ({ size: 0 }),
      createWritable: async () => ({
        write: () =>
          new Promise((resolve) => {
            window.finish = resolve;
          }),
        abort: async () => {
          window.aborts++;
        },
        close: async () => {
          window.commits++;
        },
      }),
    });
    const original = window.fetch;
    window.fetch = (url, options) => {
      if (options?.body && JSON.parse(options.body).op === "download")
        window.replay = async () => (await original(url, options)).json();
      return original(url, options);
    };
  });
  for (const revoke of [true, false]) {
    await button("Review preview").click();
    await button("Approve preview").click();
    await button("Save file").click();
    await page.waitForFunction(() => !!window.finish);
    if (revoke) await button("Revoke approval").click();
    await page.evaluate(() => {
      window.finish();
      delete window.finish;
    });
    if (revoke) {
      await page.waitForFunction(() => window.aborts + window.commits > 0);
      assert.equal(await page.evaluate(() => window.commits), 0);
    } else {
      await page.getByText("File saved", { exact: true }).waitFor();
      assert.equal(await button("Save file").count(), 0);
      assert.equal(
        await page.evaluate(async () => (await window.replay()).ok),
        false,
      );
      assert.equal(await page.evaluate(() => window.commits), 1);
    }
  }
});

test("encoded worker details preserve validated responses and reject stale sources", async (t) => {
  const { startWorker } = await import("../dist/launcher.js");
  const { root, cache } = await workspace(t);
  const worker = await startWorker(cache, root);
  t.after(worker.close);
  const input = {
    op: "detail",
    key: { provider: "codex", id: "codex-normal", revision: 1 },
  };
  const first = await worker.request(input);
  assert.equal(first.ok, true);
  const json = await worker.detailJSON(input);
  assert.equal(json, JSON.stringify(first));
  first.value.session.events.length = 0;
  assert.equal(await worker.detailJSON(input), json);
  assert.equal(
    (await worker.request(input)).value.session.events.length > 0,
    true,
  );
  assert.deepEqual(
    JSON.parse(await worker.detailJSON({ ...input, extra: true })),
    { ok: false, error: "invalid" },
  );
  rmSync(join(root, "codex-normal.jsonl"));
  assert.deepEqual(JSON.parse(await worker.detailJSON(input)), {
    ok: false,
    error: "stale",
  });
});
