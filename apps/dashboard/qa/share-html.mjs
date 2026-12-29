import assert from "node:assert/strict";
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
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import * as sdk from "../../../packages/sdk/dist/index.js";

const key = { provider: "codex", id: "harbor", revision: 2 };
const fields = [
  { topic: "What’s next?", question: "Which  test should we run?" },
  { topic: "チームの提案。", question: "What's the smallest useful change?" },
  { topic: "A".repeat(240), question: "How does this affect keyboard users?" },
];

async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-document-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const root = join(dir, "inputs"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const a = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  ).replace("Ready", "OMIT_PRIVATE_SOURCE");
  const b = a
    .replaceAll("harbor", "lagoon")
    .replace("OMIT_PRIVATE_SOURCE", "OMIT_SECOND_SESSION");
  const files = [join(root, "codex-a.jsonl"), join(root, "codex-b.jsonl")];
  writeFileSync(files[0], a);
  writeFileSync(files[1], b);
  sdk.syncSessions(cache, root, () => {});
  const { draft, generation } = await sdk.readBriefing(cache, root, key);
  await sdk.editBriefing(cache, root, key, {
    op: "save",
    generation,
    scope: draft.scope,
    correctionRevision: 0,
    memo: "OMIT_MEMO",
    items: [
      {
        decisionId: "d_line5_1",
        topic: "Other private topic",
        question: "Other private question?",
      },
    ],
  });
  const gate = sdk.createShareGate(cache, root);
  const choices = await gate.options(key);
  const preview = await gate.preview(key, {
    format: "html",
    items: [2, 0, 3].map((n, i) => ({ token: choices[n].token, ...fields[i] })),
  });
  assert.deepEqual(preview.projection, { version: 1, items: fields });
  const receipt = await gate.approve(key, preview);
  const verify = () => {
    assert.ok(readFileSync(files[0], "utf8") === a);
    assert.ok(readFileSync(files[1], "utf8") === b);
  };
  return {
    gate,
    receipt,
    choices,
    preview,
    verify,
    file: join(dir, "discussion.html"),
  };
}

test("the standalone writer needs a live HTML approval even for a valid preview", async (t) => {
  const { gate, receipt, preview, verify } = await setup(t);
  await assert.rejects(sdk.renderHtml(preview.projection));
  let retained;
  await gate.render(key, receipt, "html", async (share) => {
    retained = share;
    await assert.rejects(sdk.renderHtml(structuredClone(share)));
  });
  await assert.rejects(sdk.renderHtml(retained));
  const [{ token }] = await gate.options(key);
  const png = await gate.preview(key, { format: "png", items: [{ token }] });
  const other = await gate.approve(key, png);
  await assert.rejects(gate.render(key, other, "png", sdk.renderHtml));
  gate.revoke();
  await assert.rejects(gate.render(key, receipt, "html", sdk.renderHtml));
  verify();
});

test("approved UTF-8 prose opens from disk with no active content or secondary requests", async (t) => {
  const { gate, receipt, choices, preview, file, verify } = await setup(t);
  const bytes = await gate.render(key, receipt, "html", sdk.renderHtml);
  assert.ok(bytes instanceof Uint8Array);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  assert.match(text, /^<!doctype html>/i);
  assert.ok(
    !/OMIT_|Other private|harbor|lagoon|line5|ask_9|Check the dates|午後|accepted|<script|<link|<iframe|<img|<form|<a\s|https?:|file:|url\(/i.test(
      text,
    ),
  );
  for (const marker of [receipt.id, preview.id, ...choices.map((c) => c.token)])
    assert.ok(!text.includes(marker));
  assert.ok(!text.includes("What's") && text.includes("What&#39;s"));
  writeFileSync(file, bytes);
  const url = pathToFileURL(file).href;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: "block",
  });
  const requests = [],
    errors = [];
  context.on("request", (r) => requests.push(r.url()));
  const page = await context.newPage();
  for (const event of [
    "console",
    "pageerror",
    "websocket",
    "download",
    "popup",
  ])
    page.on(event, () => errors.push(event));
  await page.goto(url);
  assert.deepEqual(
    await page
      .locator("li")
      .evaluateAll((nodes) =>
        nodes.map((li) => ({
          topic: li.querySelector("h2").textContent,
          question: li.querySelector("p").textContent,
        })),
      ),
    fields,
  );
  assert.equal(
    await page
      .locator("script,[src],[href],[id],[data-state],template")
      .count(),
    0,
  );
  assert.match(
    await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute("content"),
    /default-src 'none'/,
  );
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    for (const width of [360, 1280, 2326]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll("h2,p")].every(
              (el) =>
                el.getBoundingClientRect().height > 0 &&
                el.scrollWidth <= el.clientWidth,
            ),
        ),
      );
    }
  }
  await page.reload();
  assert.equal(await page.locator("li").count(), fields.length);
  assert.ok(requests.every((request) => request === url));
  assert.deepEqual(errors, []);
  verify();
});
