import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { syncSessions } from "@trace-internal/sdk";
import { openDashboard } from "../dist/launcher.js";
test("connected partial pages retain order and reject replaced membership", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-partial-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const ids = Array.from(
    { length: 53 },
    (_, i) => "case" + String(i).padStart(2, "0"),
  );
  const file = (id) => join(root, "codex-" + id + ".jsonl");
  const write = (id) =>
    writeFileSync(
      file(id),
      JSON.stringify({
        type: "session_meta",
        payload: { id, title: "Case " + id, cli_version: "synthetic-1" },
      }) + "\n",
    );
  ids.forEach(write);
  syncSessions(cache, root, () => {});
  rmSync(file(ids[26]));
  const app = await openDashboard(cache, root, true);
  t.after(() => app.close());
  const page = app.page;
  page.setDefaultTimeout(4000);
  await page.getByRole("link", { name: "Session Explorer" }).click();
  await page.locator("summary").filter({ hasText: "Filters" }).click();
  await page.getByLabel("Provider").selectOption("codex");
  const rows = page.getByRole("list", { name: "Sessions" }).locator("strong");
  const next = page.getByRole("button", { name: "Next page" });
  const back = page.getByRole("button", { name: "Previous page" });
  const expected = ids.filter((_, i) => i !== 26).map((id) => "Case " + id);
  for (const i of [0, 1, 2]) {
    await rows
      .first()
      .filter({ hasText: expected[i * 25] })
      .waitFor();
    assert.deepEqual(
      await rows.allTextContents(),
      expected.slice(i * 25, i * 25 + 25),
    );
    await page
      .getByText(
        "Indexed 53 · Readable 52 · Matches 52 · On this page " +
          (i === 2 ? 2 : 25),
        { exact: true },
      )
      .waitFor();
    if (i === 1) {
      const row = page.locator("main li button[aria-pressed]").first();
      await row.press("ArrowRight");
      const open = page
        .getByRole("complementary")
        .getByRole("button", { name: "Open session" });
      await open.waitFor();
      assert.ok(await open.evaluate((el) => el === document.activeElement));
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Back to sessions" }).waitFor();
      await page.keyboard.press("Escape");
      await open.waitFor();
      assert.ok(await page.getByLabel("Provider").isVisible());
      assert.ok(await open.evaluate((el) => el === document.activeElement));
      const explorer = page.getByRole("link", { name: "Session Explorer" });
      for (const width of [1280, 360]) {
        await page.setViewportSize({ width, height: 720 });
        await row.focus();
        const top = await page.evaluate(() => scrollY);
        await row.press("Enter");
        await page.getByRole("button", { name: "Back to sessions" }).waitFor();
        assert.equal(new URL(page.url()).hash, "#explorer");
        if (width === 1280) await explorer.click();
        else await explorer.press("Enter");
        await row.waitFor();
        assert.ok(await row.evaluate((el) => el === document.activeElement));
        assert.equal(await page.evaluate(() => scrollY), top);
        assert.equal(await page.getByLabel("Provider").inputValue(), "codex");
        assert.equal(await rows.first().textContent(), expected[25]);
      }
      await page.getByRole("link", { name: "Overview" }).first().click();
      await page.goBack();
      await rows.first().filter({ hasText: expected[25] }).waitFor();
      await page.goForward();
      await page
        .getByRole("heading", { name: "Overview", exact: true })
        .waitFor();
      await page.goBack();
      await rows.first().filter({ hasText: expected[25] }).waitFor();
    }
    if (i === 0 && (await back.isEnabled())) throw Error("unexpected previous");
    if (i === 2) break;
    await next.press("Enter");
  }
  await back.press("Enter");
  await rows.first().filter({ hasText: expected[25] }).waitFor();
  assert.deepEqual(await rows.allTextContents(), expected.slice(25, 50));
  write(ids[26]);
  rmSync(file(ids[0]));
  await next.press("Enter");
  await page.getByRole("button", { name: /restart/i }).press("Enter");
  await rows.first().filter({ hasText: ids[1] }).waitFor();
  assert.equal(await page.getByLabel("Provider").inputValue(), "codex");
  assert.equal(await back.isEnabled(), false);
  syncSessions(cache, root, () => {});
  await next.press("Enter");
  await page.getByRole("button", { name: /restart/i }).press("Enter");
  await page.getByText(/reopen the dashboard/i).waitFor();
  assert.equal(await page.getByRole("button", { name: /restart/i }).count(), 0);
  const refreshed = await openDashboard(cache, root, true);
  t.after(() => refreshed.close());
  await refreshed.page.getByRole("link", { name: "Session Explorer" }).click();
  await refreshed.page
    .getByRole("list", { name: "Sessions" })
    .locator("strong")
    .first()
    .filter({ hasText: ids[1] })
    .waitFor();
});
