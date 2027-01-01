import assert from "node:assert/strict";
import test from "node:test";
import { decisionFixture } from "./decision-fixture.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function prepare(t) {
  const view = await decisionFixture(t, (root) => {
    const a = readFileSync(join(root, "codex-log.jsonl"), "utf8");
    writeFileSync(
      join(root, "codex-b.jsonl"),
      a.replaceAll("harbor", "lagoon"),
    );
  });
  const { page } = view;
  await page
    .getByRole("button", { name: /^Plan the harbor visit/ })
    .first()
    .click();
  await button(page, "Export").click();
  await page.getByRole("checkbox").first().check();
  await page
    .getByRole("combobox", { name: "Format", exact: true })
    .selectOption("presentation");
  await page
    .getByRole("textbox", { name: "Question 1", exact: true })
    .fill("試したことは？");
  await button(page, "Review preview").click();
  assert.equal(await button(page, "Open presentation").count(), 0);
  await button(page, "Approve preview").click();
  await button(page, "Revoke approval").waitFor();
  return view;
}
async function show(page) {
  const browser = page.context().browser();
  assert.equal(await button(page, "Open presentation").count(), 1);
  await button(page, "Open presentation").press("Enter");
  await page.waitForFunction(
    () => !document.querySelector("output")?.textContent.includes("Checking"),
  );
  const other = browser.contexts().find((c) => c !== page.context());
  assert.ok(other);
  const shared = other.pages()[0];
  shared.setDefaultTimeout(5000);
  await shared.getByText("試したことは？").waitFor();
  return shared;
}
test("a separate offline context contains only the approved prose until revoked", async (t) => {
  const { page } = await prepare(t);
  const shared = await show(page);
  await shared.setViewportSize({ width: 2326, height: 1300 });
  await shared.evaluate(() => document.fonts.ready);
  const bounds = await shared.locator("article").boundingBox();
  assert.ok(
    Math.abs(bounds.y + bounds.height / 2 - 650) < 100,
    "center a single short topic on wide screens",
  );
  assert.equal(await shared.opener(), null);
  assert.equal(await shared.goBack(), null);
  assert.equal(await shared.locator("nav,a,input,textarea,button").count(), 0);
  assert.deepEqual(await shared.locator("article").allTextContents(), [
    "Open proposal 1試したことは？",
  ]);
  assert.doesNotMatch(
    await shared.content(),
    /harbor|lagoon|codex|line5|traceRequest|traceLocal|OMIT|午後/,
  );
  assert.deepEqual(
    await shared.evaluate(() => [
      history.length,
      localStorage.length,
      sessionStorage.length,
      !!window.traceRequest,
      !!window.tracePresent,
      !!window.traceLocal,
      document.referrer,
    ]),
    [1, 0, 0, false, false, false, ""],
  );
  const closed = shared.waitForEvent("close");
  await button(page, "Revoke approval").click();
  await closed;
  assert.equal(page.isClosed(), false);
});
test("reload cannot recover the shared content and session switching closes the window", async (t) => {
  const { page } = await prepare(t);
  const shared = await show(page);
  const closed = shared.waitForEvent("close");
  await shared.reload().catch(() => {});
  await closed;
  const next = await show(page);
  const done = next.waitForEvent("close");
  await page.keyboard.press("Escape");
  await done;
  await button(page, "Back to sessions").click();
  await page
    .getByRole("button", { name: /^Plan the lagoon visit/ })
    .first()
    .click();
  assert.equal(page.context().browser().contexts().length, 1);
});
test("stale sources clear a live presentation without another private click", async (t) => {
  const { page, file } = await prepare(t);
  const shared = await show(page);
  const closed = shared.waitForEvent("close");
  writeFileSync(file, readFileSync(file, "utf8").replace("Ready", "Changed"));
  await closed;
  assert.equal(page.isClosed(), false);
});
test("a private window reload retires the worker receipt", async (t) => {
  const { page } = await prepare(t);
  let captured;
  await page.exposeBinding("recordGrant", (_, key, receipt) => {
    captured = { key, receipt };
  });
  await page.evaluate(() => {
    const open = window.tracePresent;
    window.tracePresent = async (key, receipt, ...args) => {
      await window.recordGrant(key, receipt);
      return open(key, receipt, ...args);
    };
  });
  const shared = await show(page);
  const closed = shared.waitForEvent("close");
  await page.reload();
  await closed;
  assert.ok(captured);
  const response = await page.evaluate(
    ({ key, receipt }) =>
      window.traceLocal.share(key, { type: "present", receipt }),
    captured,
  );
  assert.equal(response.ok, false);
});
