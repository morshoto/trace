import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decisionFixture } from "./decision-fixture.mjs";
import { shareWorker } from "../dist/share-worker.js";
import {
  assertApproved,
  readBriefing,
  editBriefing,
} from "../../../packages/sdk/dist/index.js";
const key = { provider: "codex", id: "harbor", revision: 2 };
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function enter(page) {
  await page
    .getByRole("button", { name: /harbor/ })
    .first()
    .click();
  await button(page, "Technical details").click();
  await button(page, "Export").press("Enter");
  await page.getByRole("checkbox").first().check();
}
test("keyboard review masks prose and returns to the expanded transcript without sharing it", async (t) => {
  const { page, file } = await decisionFixture(t);
  const original = readFileSync(file);
  const downloads = [];
  page.on("download", () => downloads.push(true));
  await enter(page);
  const topic = page.getByRole("textbox", { name: "Topic 1", exact: true });
  await topic.fill("[label](internal)");
  await button(page, "Review preview").click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.getByRole("link", { name: "label" }).count(), 0);
  await topic.fill("Bearer SYNTHETIC");
  await button(page, "Review preview").click();
  const preview = page.getByRole("region", { name: "Export preview" });
  await preview.getByText("[redacted]", { exact: true }).waitFor();
  assert.ok(await preview.evaluate((el) => document.activeElement === el));
  assert.doesNotMatch(await preview.innerText(), /harbor|OMIT|SYNTHETIC|午後/);
  await button(page, "Approve preview").click();
  await button(page, "Revoke approval").waitFor();
  await page.locator(".language select").selectOption("ja");
  assert.equal(await page.getByText("承認を取り消す").count(), 0);
  await page.locator(".language select").selectOption("en");
  await page.keyboard.press("Escape");
  assert.ok(
    await button(page, "Export").evaluate(
      (el) => el === document.activeElement,
    ),
  );
  assert.equal(
    await button(page, "Technical details").getAttribute("aria-expanded"),
    "true",
  );
  assert.deepEqual(downloads, []);
  assert.ok(original.equals(readFileSync(file)));
});
test("a revoked or stale presentation cannot leave the real worker", async (t) => {
  const { page, cache, root } = await decisionFixture(t);
  await page.evaluate(() => {
    const client = window.traceLocal,
      send = client.share;
    client.share = async (key, action) => {
      const r = await send(key, action);
      if (r.ok && r.value.type === "approve")
        window.check = () =>
          send(key, { type: "present", receipt: r.value.receipt });
      return r;
    };
  });
  await enter(page);
  await page
    .getByRole("combobox", { name: "Format", exact: true })
    .selectOption("presentation");
  await page
    .getByRole("textbox", { name: "Question 1", exact: true })
    .fill("試したことは？");
  await button(page, "Review preview").click();
  await button(page, "Approve preview").click();
  await button(page, "Revoke approval").waitFor();
  const show = () => page.evaluate(() => window.check());
  assert.deepEqual((await show()).value.projection, {
    version: 1,
    items: [{ topic: "Open proposal 1", question: "試したことは？" }],
  });
  await button(page, "Revoke approval").click();
  assert.equal((await show()).ok, false);
  await button(page, "Review preview").click();
  const { draft, generation } = await readBriefing(cache, root, key);
  await editBriefing(cache, root, key, {
    op: "save",
    generation,
    scope: draft.scope,
    correctionRevision: draft.correctionRevision,
    memo: "OMIT_MEMO",
    items: [],
  });
  await button(page, "Approve preview").click();
  await page.getByRole("alert").waitFor();
  assert.equal(await button(page, "Revoke approval").count(), 0);
});
test("the injected writer receives exactly the approved preview in all file formats", async (t) => {
  const { page, cache, root } = await decisionFixture(t);
  const { gate, share } = shareWorker(cache, root, async () => ({ ok: true }));
  let receipt;
  await page.exposeBinding("testShare", async (_, key, action) => {
    const result = await share(key, action);
    if (result.ok && result.value.type === "approve")
      receipt = result.value.receipt;
    return result;
  });
  await page.evaluate(() => {
    window.traceLocal.share = window.testShare;
  });
  await enter(page);
  for (const format of ["html", "markdown", "png", "mermaid"]) {
    await page
      .getByRole("combobox", { name: "Format", exact: true })
      .selectOption(format);
    await page
      .getByRole("textbox", { name: "Topic 1", exact: true })
      .fill("確認。");
    await button(page, "Review preview").click();
    const panel = page.getByRole("region", { name: "Export preview" });
    await panel.locator("li").waitFor();
    const visible = await panel
      .locator("li")
      .evaluateAll((items) =>
        items.map((li) => ({
          topic: li.querySelector("b").textContent,
          ...(li.querySelector("p")
            ? { question: li.querySelector("p").textContent }
            : {}),
        })),
      );
    assert.deepEqual(visible, [
      {
        topic: "確認。",
        ...(format === "mermaid"
          ? {}
          : { question: "What would help us assess this proposal?" }),
      },
    ]);
    await button(page, "Approve preview").click();
    await button(page, "Revoke approval").waitFor();
    const output = await gate.render(key, receipt, format, async (approved) => {
      await assertApproved(approved, format);
      return JSON.stringify(approved);
    });
    assert.deepEqual(JSON.parse(output), { version: 1, items: visible });
    await button(page, "Revoke approval").click();
    await assert.rejects(gate.render(key, receipt, format, () => {}));
  }
});
