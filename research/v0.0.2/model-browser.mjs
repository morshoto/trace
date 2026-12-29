import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { rescore } from "./model.mjs";
import { usage } from "./inference.mjs";

const { chromium } = await import(pathToFileURL(process.argv[2]));
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  await page.route(/^https?:/, (route) => route.abort());
  let controller;
  await page.exposeFunction("abortRun", () => controller.abort());
  await page.exposeFunction("invoke", async () => {
    controller = new AbortController();
    try {
      const result = await rescore(async (prompt) => {
        const { stdout, stderr } = await promisify(execFile)(
          "llama-completion",
          [
            "--offline",
            "-m",
            process.argv[3],
            "-c",
            "2048",
            "--no-conversation",
            "--no-display-prompt",
            "--simple-io",
            "--perf",
            "--temp",
            "0",
            "--seed",
            "42",
            "-n",
            "100",
            "-p",
            prompt,
          ],
          { signal: controller.signal, timeout: 120000 },
        );
        console.log(usage(stderr));
        return stdout;
      });
      console.log("Prompt bytes", result.bytes);
      return { ...result, path: "offline" };
    } catch (error) {
      console.log(error.name);
      return { status: controller.signal.aborted ? "cancel" : "failure" };
    }
  });
  await page.goto(new URL("./evaluate.html", import.meta.url).href);
  await page
    .locator("select")
    .evaluate((el) => el.replaceChildren(new Option("offline")));
  const times = [];
  for (let i = 1; i <= 5; i++) {
    await page.click("#evaluate");
    await page.waitForFunction(
      (i) =>
        Number(document.querySelector("output").dataset.run) === i ||
        document.querySelector("#state").dataset.status === "failure",
      i,
      { timeout: 125000 },
    );
    const data = await page
      .locator("output")
      .evaluate((el) => ({ ...el.dataset }));
    assert.equal(Number(data.run), i);
    times.push(Number(data.ms));
    console.log(times);
  }
  times.sort((a, b) => a - b);
  console.log({ n: 5, median: times[2], p95: times[4] });
  const last = await page.locator("output").textContent();
  await page.click("#evaluate");
  await page.click("#cancel");
  await page.waitForFunction(
    () => document.querySelector("#state").dataset.status === "cancel",
  );
  assert.equal(await page.locator("output").textContent(), last);
  console.log("Cancellation preserved result");
} finally {
  await browser.close();
}
