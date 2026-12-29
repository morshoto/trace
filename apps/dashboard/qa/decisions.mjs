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
  const go = page.getByRole("button", { name: "Decision Review" });
  await go.focus();
  const top = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  const card = page.getByRole("article", { name: "When?" });
  await card.waitFor();
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "H1");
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
  await page.getByRole("button", { name: /Where\?/ }).click();
  assert.equal(await page.getByText("Selected", { exact: true }).count(), 0);
  await page.getByRole("button", { name: /Notes\?/ }).click();
  await page.getByText("午後", { exact: true }).waitFor();
  await page.locator(".language select").selectOption("ja");
  await page.getByText("午後", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  const back = page.getByRole("button", { name: "判断の振り返り" });
  await back.waitFor();
  assert.ok(await back.evaluate((el) => el === document.activeElement));
  assert.equal(await page.evaluate(() => window.scrollY), top);
  await page.keyboard.press("Enter");
  await page.getByRole("article", { name: "When?" }).waitFor();
  await page.getByRole("button", { name: /セッションに戻る/ }).click();
  await back.waitFor();
  assert.ok(await back.evaluate((el) => el === document.activeElement));
});
