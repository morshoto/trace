import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import {
  createShareGate,
  syncSessions,
} from "../../../packages/sdk/dist/index.js";
import { renderPng } from "../dist/png.js";

const key = { provider: "codex", id: "harbor", revision: 2 };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-png-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  copyFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    join(root, "codex-a.jsonl"),
  );
  syncSessions(cache, root, () => {});
  const gate = createShareGate(cache, root);
  return async (format, items, writer) => {
    const choices = await gate.options(key);
    const preview = await gate.preview(key, {
      format,
      items: items.map((item, i) => ({ token: choices[i].token, ...item })),
    });
    const receipt = await gate.approve(key, preview);
    return gate.render(key, receipt, format, writer);
  };
}

const basic = {
  topic: "Retry safety",
  question: "再試行の前に何を確認しますか？",
};

test("the image writer requires a live PNG grant", async (t) => {
  const run = fixture(t);
  await assert.rejects(renderPng({ version: 1, items: [basic] }));
  await assert.rejects(run("html", [basic], renderPng));
  let retained;
  await run("png", [basic], async (share) => {
    retained = share;
    await assert.rejects(renderPng({ ...share, memo: "OMIT_MEMO" }));
    await assert.rejects(renderPng(share, "unsupported"));
  });
  await assert.rejects(renderPng(retained));
});

function inspect(bytes) {
  const png = Buffer.from(bytes);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  let offset = 8;
  const chunks = [];
  while (offset < png.length) {
    chunks.push(png.toString("ascii", offset + 4, offset + 8));
    offset += png.readUInt32BE(offset) + 12;
  }
  assert.equal(offset, png.length);
  assert.match(chunks.join(""), /^IHDR(?:IDAT)+IEND$/);
  assert.equal(png.readUInt32BE(16), 1200);
  assert.doesNotMatch(png.toString("latin1"), /harbor|OMIT_MEMO|codex-a|line5/);
  return png.toString("base64");
}

for (const theme of ["light", "dark"]) {
  test(
    theme + " PNG preserves the last character of long topics and questions",
    async (t) => {
      const run = fixture(t);
      const browser = await chromium.launch();
      t.after(() => browser.close());
      const page = await browser.newPage({
        offline: true,
        serviceWorkers: "block",
      });
      const pictures = [];
      for (const [endTopic, endQuestion] of [
        ["A", "X"],
        ["Z", "X"],
        ["A", "Y"],
      ]) {
        const long = {
          topic: "確認".repeat(119) + endTopic,
          question: "Q".repeat(239) + endQuestion,
        };
        pictures.push(
          inspect(
            await run("png", [basic, long], (share) => renderPng(share, theme)),
          ),
        );
      }
      // Decode independently and locate the changed glyphs, even below the fold.
      const { background, height, topic, question, ink } = await page.evaluate(
        async (strings) => {
          const frames = await Promise.all(
            strings.map(async (s) => {
              const image = new Image();
              image.src = "data:image/png;base64," + s;
              await image.decode();
              const c = document.createElement("canvas");
              c.width = image.width;
              c.height = image.height;
              const ctx = c.getContext("2d");
              ctx.drawImage(image, 0, 0);
              return ctx.getImageData(0, 0, c.width, c.height);
            }),
          );
          const [a, b, c] = frames;
          if (frames.some((f) => f.height !== a.height))
            throw Error("Layout shifted");
          function changes(other) {
            const ys = [];
            for (let i = 0; i < a.data.length; i += 4) {
              if (Math.abs(a.data[i] - other.data[i]) > 40)
                ys.push(Math.floor(i / 4 / a.width));
            }
            return { first: ys[0], last: ys.at(-1), count: ys.length };
          }
          return {
            background: Array.from(a.data.slice(0, 4)),
            height: a.height,
            topic: changes(b),
            question: changes(c),
            ink: a.data.some(
              (v, i) => i % 4 === 0 && Math.abs(v - a.data[0]) > 150,
            ),
          };
        },
        pictures,
      );
      assert.deepEqual(
        background,
        theme === "light" ? [250, 250, 249, 255] : [23, 24, 24, 255],
      );
      assert.ok(ink && height > 600);
      assert.ok(topic.count > 20 && question.count > 20);
      assert.ok(topic.first > 200 && topic.last < question.first);
      assert.ok(question.last < height - 30);
    },
  );
}
