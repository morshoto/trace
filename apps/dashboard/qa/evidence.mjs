import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { decisionFixture } from "./decision-fixture.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
async function start(page) {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.getByLabel("Keyword").fill("dates");
  await page
    .getByRole("button", { name: /^Plan the harbor visit/ })
    .first()
    .click();
  await button(page, "Decision Review").click();
  await page.locator(".reading-panel").getByRole("article").waitFor();
}
test("duplicate proposals, options and delayed replies cross virtual pages by coordinate", async (t) => {
  const { page } = await decisionFixture(t, (root) => {
    const file = join(root, "codex-log.jsonl");
    const text = readFileSync(file, "utf8");
    writeFileSync(
      join(root, "codex-other.jsonl"),
      text.replaceAll("harbor", "other"),
    );
    const rows = text
      .replaceAll("When?", "Choose")
      .replaceAll("Where?", "Choose")
      .split("\n");
    const call = JSON.parse(rows[4]);
    const args = JSON.parse(call.payload.arguments);
    args.questions[0].options = Array.from({ length: 18 }, (_, n) => ({
      label: n === 17 ? "Later" : "Choice " + n,
      description: "Synthetic 確認 detail " + n,
    }));
    call.payload.arguments = JSON.stringify(args);
    rows[4] = JSON.stringify(call);
    rows.splice(
      8,
      0,
      ...Array.from({ length: 640 }, (_, i) =>
        i === 211
          ? "{}"
          : JSON.stringify({
              type: "event_msg",
              timestamp: 3,
              payload: {
                type: "agent_message",
                phase: i % 5 ? "commentary" : "final_answer",
                message: "Progress " + i,
              },
            }),
      ),
    );
    writeFileSync(file, rows.join("\n"));
  });
  await start(page);
  const question = page.locator(
    'button[data-event="line5"][data-item="0"]:focus',
  );
  for (const label of ["Original option 18", "Original proposal"]) {
    const chip = button(page, label);
    await chip.focus();
    await page.keyboard.press("Enter");
    await question.waitFor();
    const option = label === "Original option 18";
    const source = option ? question.locator("[data-citation=true]") : question;
    if (option) assert.match(await source.innerText(), /Later/);
    const visible = await source.evaluate(async (el) => {
      await document.fonts.ready;
      await new Promise((done) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
      );
      const box = el.closest(".viewport").getBoundingClientRect(),
        row = el.getBoundingClientRect();
      const start = Math.max(0, box.top),
        end = Math.min(innerHeight, box.bottom);
      return (
        row.top >= start &&
        row.top < end &&
        (row.height > end - start || row.bottom <= end)
      );
    });
    assert.ok(visible, label);
    await page.keyboard.press("Escape");
    await chip.waitFor();
    assert.ok(await chip.evaluate((el) => el === document.activeElement));
  }

  await page
    .getByRole("list", { name: "Decisions" })
    .getByRole("button")
    .nth(1)
    .click();
  for (const [name, event, item] of [
    ["Original proposal", "line5", 1],
    ["Original option 2", "line5", 1],
    ["Original response 1", "line649", 2],
  ]) {
    const chip = button(page, name);
    await chip.focus();
    const top = await page.evaluate(() => window.scrollY);
    await page.keyboard.press("Enter");
    const row = page.locator(
      'button[data-event="' + event + '"][data-item="' + item + '"]:focus',
    );
    await row.waitFor();
    const rect = await row.boundingBox();
    assert.ok(rect && rect.y < 640 && rect.y + rect.height > 0);
    assert.ok((await page.locator("button[data-event]").count()) < 100);
    assert.equal(
      await page.locator("[data-citation=true]").count(),
      name.includes("option") ? 1 : 0,
    );
    assert.equal(page.url(), "https://trace.invalid/#explorer");
    await page.keyboard.press("Escape");
    await chip.waitFor();
    assert.ok(await chip.evaluate((e) => document.activeElement === e));
    assert.equal(await page.evaluate(() => window.scrollY), top);
  }
  await page.getByLabel("Language").selectOption("ja");
  await button(page, "元の回答 1").click();
  await page
    .locator('button[data-event="line649"][data-item="2"]:focus')
    .waitFor();
  await button(page, "判断に戻る").click();
  await page.getByLabel("言語").selectOption("en");
  await page.keyboard.press("Escape");
  assert.ok(
    await button(page, "Decision Review").evaluate(
      (e) => document.activeElement === e,
    ),
  );
  const jump = page.locator('input[name="number"]');
  await jump.fill("1");
  await jump.press("Enter");
  const launch = page
    .locator(".viewport")
    .getByRole("button", { name: /Decision Review ·/ })
    .nth(1);
  await launch.focus();
  await page.keyboard.press("Enter");
  const reply = page
    .locator(".reading-panel")
    .getByRole("button", { name: "Original response 1", exact: true });
  await reply.press("Enter");
  await page
    .locator('button[data-event="line649"][data-item="2"]:focus')
    .waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await reply.evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Escape");
  await page.locator(".reading-panel").waitFor({ state: "detached" });
  assert.ok(await launch.evaluate((el) => el === document.activeElement));
  assert.equal(
    await page
      .locator('[aria-pressed=true][data-event="line5"][data-item="1"]')
      .count(),
    1,
  );
  await button(page, "Back to sessions").click();
  assert.equal(await page.getByLabel("Keyword").inputValue(), "dates");
  await page
    .getByRole("button", { name: /^Plan the other visit/ })
    .first()
    .click();
  await button(page, "Decision Review").waitFor();
  assert.equal(await page.locator("[data-citation=true]").count(), 0);
  assert.equal(await button(page, "Back to decision").count(), 0);
});
test("a removed source offers recovery without linking to a neighboring event", async (t) => {
  let file;
  const { page } = await decisionFixture(t, (root) => {
    file = join(root, "codex-log.jsonl");
  });
  await start(page);
  unlinkSync(file);
  const chip = button(page, "Original proposal");
  await chip.click();
  assert.match(
    await page.getByRole("alert").innerText(),
    /Original evidence is unavailable/,
  );
  await button(page, "Back to decision").click();
  assert.ok(await chip.evaluate((e) => document.activeElement === e));
});
