import assert from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { audit, checkFiles, observe, prepare } from "./disclosure-audit.mjs";

const button = (p, name) => p.getByRole("button", { name, exact: true });
const topic = "比較の結果。",
  question = "What did we learn?";
async function approve(page, format) {
  await page
    .getByRole("combobox", { name: "Format", exact: true })
    .selectOption(format);
  await page.getByRole("textbox", { name: "Topic 1", exact: true }).fill(topic);
  if (format !== "mermaid")
    await page
      .getByRole("textbox", { name: "Question 1", exact: true })
      .fill(question);
  await button(page, "Review preview").click();
  const preview = page.getByRole("region", { name: "Export preview" });
  await preview.locator("li").waitFor();
  audit(await preview.innerHTML());
  assert.equal(
    await preview.locator("li").textContent(),
    topic + (format === "mermaid" ? "" : question),
  );
  await button(page, "Approve preview").click();
  await button(page, "Revoke approval").waitFor();
}

test("the scanner fails a disposable artifact with a hidden marker from either scope", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-negative-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const marker of [
    "OmitFolded",
    "OmitForeign",
    "OmitMemo",
    "秘密の画面",
  ]) {
    const file = join(dir, "sample.html");
    writeFileSync(file, "<main>Meeting</main><!--" + marker + "-->");
    assert.throws(() => audit(readFileSync(file)), /Excluded content/);
  }
});

test("four offline files contain only the selected prose, revoked writes cannot open a destination", async (t) => {
  const { page, dest, picked, control } = await prepare(t);
  await approve(page, "html");
  await page
    .getByRole("textbox", { name: "Topic 1", exact: true })
    .fill("Updated");
  assert.equal(await page.evaluate(() => window.retrySavedGrant()), false);
  assert.deepEqual(picked, []);
  for (const format of ["html", "markdown", "mermaid", "png"]) {
    await approve(page, format);
    await button(page, "Save file").click();
    await page.getByText("File saved", { exact: true }).waitFor();
    await button(page, "Revoke approval").click();
    assert.equal(await page.evaluate(() => window.retrySavedGrant()), false);
  }
  assert.deepEqual(picked, ["html", "markdown", "mermaid", "png"]);
  assert.deepEqual(readdirSync(dest).sort(), [
    "html",
    "markdown",
    "mermaid",
    "png",
  ]);
  await checkFiles(page, dest, control, topic, question);
});

test("presentation starts clean, stays isolated in Japanese and closes on edit and session switch", async (t) => {
  const { page } = await prepare(t);
  const check = await observe(page);
  await page.locator(".language select").selectOption("ja");
  const open = async () => {
    await button(page, "プレビューを確認").click();
    await button(page, "プレビューを承認").click();
    await button(page, "プレゼンテーションを開く").click();
    return check(topic, question);
  };
  await page
    .getByRole("combobox", { name: "形式", exact: true })
    .selectOption("presentation");
  const field = page.getByRole("textbox", { name: "トピック 1", exact: true });
  await field.fill(topic);
  await page
    .getByRole("textbox", { name: "質問 1", exact: true })
    .fill(question);
  const first = await open();
  let closed = first.waitForEvent("close", { timeout: 5000 });
  await field.fill("Changed");
  await closed;
  assert.equal(await page.evaluate(() => window.retryPresentation()), false);
  await field.fill(topic);
  const second = await open();
  closed = second.waitForEvent("close", { timeout: 5000 });
  await page.keyboard.press("Escape");
  await closed;
  await page.locator(".language select").selectOption("en");
  await button(page, "Back to sessions").click();
  await page
    .getByRole("button", { name: /^OmitFolder · .*Codex/ })
    .first()
    .click();
  await button(page, "Export").click();
  await page.getByRole("checkbox").first().waitFor();
  assert.equal(await button(page, "Open presentation").count(), 0);
  assert.equal(await page.evaluate(() => window.retryPresentation()), false);
  assert.equal(page.context().browser().contexts().length, 1);
});
