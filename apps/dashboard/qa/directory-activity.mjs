import assert from "node:assert/strict";
import { test } from "node:test";
import { facetFixture } from "./facet-fixture.mjs";

for (const width of [360, 1280, 2326]) {
  test(`offline hourly and directory controls match the workspace at ${width}px`, async (t) => {
    const page = await facetFixture(t, 3, true);
    await page.setViewportSize({ width, height: 800 });
    await page.getByRole("link", { name: "Overview" }).click();
    await page.getByRole("region", { name: "Indexed activity" }).waitFor();
    const day = "2026-11-01";
    await page.getByLabel("Provider").selectOption("codex");
    await page.getByLabel("From").fill(day);
    await page.getByLabel("Through").fill(day);
    const filters = { provider: "codex", from: day, to: day, facets: true };
    const { workspace, recent } = await page.evaluate(
      async (filters) => (await window.traceLocal.stats(filters)).value,
      filters,
    );
    const first = page.getByRole("button", { name: /00:00 UTC, 3 executions/ });
    const last = page.getByRole("button", { name: /23:00 UTC, 3 executions/ });
    await first.waitFor();
    const output = page.getByRole("region", {
      name: "Output tokens by directory",
    });
    assert.match(await output.innerText(), /720 · Partial/);
    const color = (el) => getComputedStyle(el).backgroundColor;
    for (const [index, d] of workspace.directories.entries()) {
      const button = output.getByRole("button").nth(index);
      assert.ok((await button.innerText()).includes(d.label));
      assert.ok((await button.innerText()).includes(String(d.output)));
      const percent = (d.output / 720) * 100;
      assert.ok((await button.innerText()).includes(percent.toFixed(1) + "%"));
      const arc = output.locator("circle").nth(index);
      assert.ok(
        Math.abs(
          Number((await arc.getAttribute("stroke-dasharray")).split(" ")[0]) -
            percent,
        ) < 0.001,
      );
      assert.equal(
        await button.locator("i").evaluate(color),
        await first.locator("i").nth(index).evaluate(color),
      );
      assert.equal(
        await button.locator("i").evaluate(color),
        await output
          .getByRole("img", { name: "Share of recorded output" })
          .locator("circle")
          .nth(index)
          .evaluate((el) => getComputedStyle(el).stroke),
      );
    }
    assert.deepEqual(
      await page.locator("main li strong").allInnerTexts(),
      recent.map((r) => r.label),
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await last.focus();
    await page.keyboard.press("Shift+Tab");
    assert.ok(
      await first.evaluate(
        (e) =>
          e === document.activeElement &&
          getComputedStyle(e).outlineStyle === "solid",
      ),
    );
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /Remove.*00:00 UTC/ }).waitFor();
    assert.equal(await page.getByLabel("From").inputValue(), day);
    assert.equal(await page.getByLabel("Through").inputValue(), day);
    assert.equal(await page.getByLabel("Provider").inputValue(), "codex");
    await page.getByRole("list", { name: "Sessions" }).waitFor();
    assert.equal(await page.locator("main li").count(), 3);
    await page.getByRole("link", { name: "Overview" }).click();
    await output.getByRole("button").first().click();
    await page.getByRole("list", { name: "Sessions" }).waitFor();
    assert.equal(
      await page.getByLabel("Directory").inputValue(),
      workspace.directories[0].key,
    );
    assert.equal(await page.locator("main li").count(), 1);
  });
}

test("directory selection updates the connected charts and recent list together", async (t) => {
  const page = await facetFixture(t, 3, true);
  await page.getByRole("link", { name: "Overview" }).click();
  await page.getByRole("region", { name: "Indexed activity" }).waitFor();
  const select = page.getByRole("combobox", { name: "Directory" });
  await select.locator("option").nth(2).waitFor({ state: "attached" });
  const directory = await select.selectOption({ index: 1 });
  const expected = await page.evaluate(
    async (directory) =>
      (await window.traceLocal.stats({ facets: true, directory })).value,
    directory[0],
  );
  await page.waitForFunction(
    (count) => document.querySelectorAll("main li strong").length === count,
    expected.sessions,
  );
  const recent = page.locator("main li strong");
  await recent.first().waitFor();
  assert.deepEqual(
    await recent.allInnerTexts(),
    expected.recent.map((r) => r.label),
  );
  assert.equal(
    await page.locator(".totals dd").first().innerText(),
    String(expected.sessions),
  );
  assert.equal(
    await page
      .getByRole("region", { name: "Output tokens by directory" })
      .getByRole("button")
      .count(),
    1,
  );
  await page.getByRole("button", { name: /^Clear/ }).click();
  await recent.nth(2).waitFor();
  assert.equal(await select.inputValue(), "");
});
