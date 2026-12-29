import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import { audit } from "./meeting-audit.mjs";

// A disposable local note. Transfer the exported bytes, not the source session.
export async function verifyNote(
  { topic, question, page, dest, capture },
  { markdown, png },
) {
  audit(markdown);
  audit(png);
  const text = markdown.toString("utf8");
  assert.equal(text, `## ${topic}\n\n${question}\n`);
  const image = `data:image/png;base64,${png.toString("base64")}`;
  const file = join(dest, "note.html");
  const escaped = text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  writeFileSync(
    file,
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:"><pre>${escaped}</pre><img alt="Discussion" src="${image}">`,
  );
  const context = await page
    .context()
    .browser()
    .newContext({ offline: true, serviceWorkers: "block" });
  const url = pathToFileURL(file).href;
  const requests = [];
  context.on("request", (r) => requests.push(r.url()));
  try {
    const local = await context.newPage();
    await local.goto(url);
    await local.reload();
    audit(await local.content());
    assert.equal(await local.locator("pre").textContent(), text);
    assert.ok(
      await local.locator("img").evaluate(async (img, source) => {
        await img.decode();
        return (
          img.src === source &&
          img.naturalWidth === 1200 &&
          img.naturalHeight > 0
        );
      }, image),
    );
    assert.ok(requests.every((r) => r === url));
    await capture(local, "note");
  } finally {
    await context.close();
  }
}
