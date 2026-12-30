import { childEnvironment } from "./child-environment.js";
import { readFile } from "node:fs/promises";
import { assertApproved, type ApprovedShare } from "@trace-internal/sdk";

// This isolated document has no dashboard entry point, storage or IPC.
export async function renderPng(
  share: ApprovedShare<"png">,
  theme: "light" | "dark" = "light",
): Promise<Uint8Array> {
  await assertApproved(share, "png");
  if (theme !== "light" && theme !== "dark") throw Error("Invalid image theme");
  const { chromium } = await import("playwright");
  const font = await readFile(
    new URL(
      import.meta.resolve(
        "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
      ),
    ),
    "base64",
  );
  const browser = await chromium
    .launch({ env: childEnvironment(), headless: true })
    .catch(() => {
      throw Error("PNG requires local Playwright Chromium");
    });
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 800 },
      offline: true,
      serviceWorkers: "block",
      acceptDownloads: false,
      colorScheme: theme,
    });
    await page.setContent(`<!doctype html>
      <meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
      <style>
        @font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,${font})}
        :root{color-scheme:light dark;font:28px/1.5 Inter,system-ui,sans-serif;color:light-dark(#191c1b,#f5f6f5)}
        body,h2,p{margin:0}
        main{background:light-dark(#fafaf9,#171818);padding:48px;display:grid;gap:24px}
        section{padding:32px 40px;background:light-dark(white,#202222);border:2px solid light-dark(#dce0de,#383e3c);border-radius:20px;overflow-wrap:anywhere;white-space:pre-wrap}
        h2{font-size:34px;line-height:46px;color:light-dark(#07644e,#78e2be);margin-bottom:12px}
      </style>
      <main></main>`);
    const sheet = page.locator("main");
    const height = await sheet.evaluate(async (main, items) => {
      for (const { topic, question } of items) {
        const card = document.createElement("section");
        const title = document.createElement("h2");
        const body = document.createElement("p");
        title.textContent = topic;
        body.textContent = question;
        card.append(title, body);
        main.append(card);
      }
      await document.fonts.load("28px Inter");
      return main.scrollWidth > main.clientWidth
        ? 0
        : main.getBoundingClientRect().height;
    }, share.items);
    // Reject oversize sheets instead of returning a truncated screenshot.
    if (!height || height > 16384) throw Error("Select fewer topics for PNG");
    await assertApproved(share, "png");
    const bytes = await sheet.screenshot({ type: "png" });
    if (bytes.readUInt32BE(16) !== 1200 || bytes.readUInt32BE(20) !== height)
      throw Error("Incomplete PNG");
    await assertApproved(share, "png");
    return bytes;
  } finally {
    await browser.close();
  }
}
