import assert from "node:assert/strict";
import test from "node:test";
import { decisionFixture } from "./decision-fixture.mjs";

test("from session to exact delayed replies and back without private URLs", async (t) => {
  const { page, run } = await decisionFixture(t);
  await page.setViewportSize({ width: 360, height: 800 });
  const key = { provider: "codex", id: "harbor", revision: 2 };
  await page
    .getByRole("button", { name: /harbor/ })
    .first()
    .click();
  const go = page.getByRole("button", { name: "Decision Review", exact: true });
  await go.waitFor();
  const detail = await page.evaluate(
    (key) => window.traceRequest({ op: "detail", key }),
    key,
  );
  assert.ok(detail.ok && detail.value.answers?.length === 4);
  const chosen = page.locator("[data-chosen=true]");
  assert.equal(await chosen.count(), 1);
  assert.match(await chosen.innerText(), /Later/);
  await go.focus();
  const top = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  const card = page.getByRole("article", { name: "When?" });
  await card.waitFor();
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.ok(await page.locator(".reading-panel h2:focus").count());
  assert.equal(await page.locator("main h1").innerText(), "Session Detail");
  assert.equal(
    await page.locator(".session-reading .viewport:visible").count(),
    1,
  );
  assert.equal(await card.getByText("Later", { exact: true }).count(), 2);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.equal(page.url(), "https://trace.invalid/#explorer");
  const actual = await page.evaluate(
    (key) => window.traceRequest({ op: "review", key }),
    key,
  );
  assert.equal(actual.ok, true);
  assert.deepEqual(
    actual.value.items.map((d) => [
      d.proposal.evidence.event,
      d.proposal.evidence.item,
      d.status,
      d.responses[0]?.selected ?? null,
      d.responses[0]?.evidence.event,
      d.responses[0]?.evidence.item,
      d.responses[0]?.text,
    ]),
    detail.value.answers.map((a) => [
      a.question.event,
      a.question.item,
      a.status,
      a.selected,
      a.reply?.event,
      a.reply?.item,
      a.reply?.text,
    ]),
  );
  const cli = JSON.parse(
    run("decisions", "--provider", "codex", "--id", key.id, "--revision", "2")
      .stdout,
  );
  assert.equal(cli.cache, "hit");
  assert.deepEqual(
    actual.value.items.map((i) => [
      i.id,
      i.status,
      i.proposal.evidence,
      i.options.map((o) => o.evidence),
      i.responses.map((r) => r.evidence),
    ]),
    cli.decisions.map((d) => [
      d.id,
      d.status,
      d.proposal,
      d.options,
      d.responses.map((r) => r.evidence),
    ]),
  );
  assert.doesNotMatch(
    JSON.stringify(actual),
    /OMIT|questionItemId|fingerprint|source|replay|Check the dates/,
  );
  await page
    .locator(".reading-panel")
    .getByRole("button", { name: /Where\?/ })
    .click();
  assert.equal(
    await page
      .locator(".reading-panel")
      .getByText("Selected", { exact: true })
      .count(),
    0,
  );
  await page
    .locator(".reading-panel")
    .getByRole("button", { name: /Notes\?/ })
    .click();
  await page
    .getByRole("article", { name: "Notes?" })
    .getByText("午後", { exact: true })
    .waitFor();
  await page.locator(".language select").selectOption("ja");
  await page
    .getByRole("article", { name: "Notes?" })
    .getByText("午後", { exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  const back = page.getByRole("button", {
    name: "判断の振り返り",
    exact: true,
  });
  await back.waitFor();
  assert.ok(await back.evaluate((el) => el === document.activeElement));
  assert.equal(await page.evaluate(() => window.scrollY), top);
  await page.keyboard.press("Enter");
  await page.getByRole("article", { name: "When?" }).waitFor();
  await page
    .locator(".reading-panel")
    .getByRole("button", { name: /セッションに戻る/ })
    .click();
  await back.waitFor();
  assert.ok(await back.evaluate((el) => el === document.activeElement));
});

test("explicit private topics preserve anchors and never cross sessions", async (t) => {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { page } = await decisionFixture(t, (root) => {
    const original = readFileSync(join(root, "codex-log.jsonl"), "utf8");
    writeFileSync(
      join(root, "codex-other.jsonl"),
      original.replaceAll("harbor", "other"),
    );
  });
  await page.setViewportSize({ width: 360, height: 800 });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const check = page.getByRole("checkbox", { name: "Discuss in 1on1" });
  async function enter(session) {
    await button(session).first().click();
    await button("Decision Review").click();
    await check.waitFor();
    assert.equal(await check.isChecked(), false);
    assert.equal(await button("Open 1on1").count(), 0);
  }
  await enter(/harbor/);
  await page
    .locator(".reading-panel")
    .getByRole("button", { name: /Notes\?/ })
    .click();
  await check.focus();
  await page.keyboard.press("Space");
  const source = button("Topic source 1");
  await source.focus();
  await page.keyboard.press("Enter");
  await page
    .locator('button[data-event="line5"][data-item="2"]:focus')
    .waitFor();
  await page.keyboard.press("Escape");
  await source.waitFor();
  assert.ok(await source.evaluate((el) => document.activeElement === el));
  assert.ok(await check.isChecked());
  const open = button("Open 1on1");
  await open.click();
  await page.getByRole("heading", { name: "1on1", exact: true }).waitFor();
  assert.equal(page.url(), "https://trace.invalid/#explorer");
  await page.keyboard.press("Escape");
  await open.waitFor();
  assert.ok(await open.evaluate((el) => document.activeElement === el));
  assert.ok(await check.isChecked());
  await page.keyboard.press("Escape");
  await button("Decision Review").waitFor();
  await page.keyboard.press("Escape");
  await enter(/other/);
});
