import assert from "node:assert/strict";
import { test } from "node:test";
import { rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixture } from "./overview-fixture.mjs";
// Check both the CLI key and the label a person reads. Claude starts with
// an assistant here, so only the localized project/time fallback is valid.
async function overviewTitles(page) {
  const date = await page.evaluate(() =>
    new Intl.DateTimeFormat("en", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(0),
  );
  return {
    "claude-normal": "Untitled session · " + date,
    "codex-normal": "Review boundary conditions",
  };
}
for (const [theme, width] of [
  ["light", 1280],
  ["dark", 360],
]) {
  test(`indexed ${theme} overview matches CLI and opens activity day`, async (t) => {
    const { page, run } = await fixture(t);
    await page.setViewportSize({ width, height: 840 });
    await page.emulateMedia({ colorScheme: theme });
    await page.getByRole("link", { name: "Overview" }).click();
    const summary = page.getByRole("region", { name: "Indexed activity" });
    const titles = await overviewTitles(page);
    async function compare(...args) {
      const expected = run("stats", ...args);
      await summary.waitFor();
      assert.deepEqual(await summary.locator("dd").allInnerTexts(), [
        String(expected.sessions),
        String(expected.events),
        String(expected.unknownDates),
        String(expected.tokens ?? "Unknown"),
        `${expected.observedSessions} of ${expected.sessions}`,
      ]);
      assert.deepEqual(
        await summary
          .locator(".plot button")
          .evaluateAll((nodes) =>
            nodes.map((n) => n.getAttribute("aria-label")),
          ),
        expected.daily.map(
          (d) =>
            `${d.date} UTC, ${d.events} ${d.events === 1 ? "event" : "events"}`,
        ),
      );
      assert.deepEqual(
        await page
          .getByRole("list", { name: "Recent sessions" })
          .locator("strong")
          .allInnerTexts(),
        expected.recent.map((row) => titles[row.id]),
      );
      assert.deepEqual(
        await page
          .getByRole("list", { name: "Recent sessions" })
          .getByRole("button")
          .evaluateAll((nodes) =>
            nodes.map((n) => n.querySelector(":scope > span")?.textContent),
          ),
        expected.recent.map((row) =>
          row.provider === "codex" ? "Codex" : "Claude Code",
        ),
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    await compare();
    await page.getByLabel("Provider").selectOption("codex");
    await compare("--provider", "codex");
    await page.getByLabel("Through").fill("1970-01-02");
    await compare("--provider", "codex", "--to", "1970-01-02");
    await page.getByLabel("From").fill("1970-01-02");
    await compare(
      "--provider",
      "codex",
      "--from",
      "1970-01-02",
      "--to",
      "1970-01-02",
    );
    await page.getByRole("button", { name: "1970-01-02 UTC, 1 event" }).click();
    await page.getByRole("list", { name: "Sessions" }).waitFor();
    assert.equal(await page.getByLabel("Provider").inputValue(), "codex");
    for (const field of ["From", "Through"])
      assert.equal(await page.getByLabel(field).inputValue(), "1970-01-02");
    assert.deepEqual(
      await page
        .getByRole("list", { name: "Sessions" })
        .locator("strong")
        .allInnerTexts(),
      [titles["codex-normal"]],
    );
    assert.equal(await page.evaluate(() => navigator.onLine), false);
  });
}

test("empty index never shows demo data and invalid stats fail closed", async (t) => {
  const { page } = await fixture(t, true);
  await page.getByRole("link", { name: "Overview" }).click();
  await page.getByText("No indexed sessions.").waitFor();
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /demo-|Synthetic|sample/,
  );
  for (const filters of [
    { root: "other" },
    { provider: "invalid" },
    { from: "2026-02-31" },
  ]) {
    assert.deepEqual(
      await page.evaluate(
        (filters) => window.traceLocal.stats(filters),
        filters,
      ),
      { ok: false, error: "invalid" },
    );
  }
});

test("recent session opens its exact revision and resync invalidates totals", async (t) => {
  const { page, run, root } = await fixture(t);
  await page.getByRole("link", { name: "Overview" }).click();
  const recent = page
    .getByRole("list", { name: "Recent sessions" })
    .getByRole("button")
    .first();
  const {
    recent: [key],
  } = run("stats");
  assert.deepEqual(
    [key.provider, key.id, key.revision],
    ["claude", "claude-normal", 1],
  );
  const title = (await overviewTitles(page))[key.id];
  await recent.click();
  await page.locator(".crumbs").getByText(title, { exact: true }).waitFor();
  await page.getByRole("list", { name: "Event timeline" }).waitFor();
  await page.getByRole("button", { name: "Back to sessions" }).click();
  await recent.waitFor();
  await recent.click();
  await page.getByRole("list", { name: "Event timeline" }).waitFor();
  await page
    .getByRole("navigation")
    .first()
    .getByRole("link", { name: "Session Explorer" })
    .press("Enter");
  await page.getByRole("list", { name: "Sessions" }).waitFor();
  await page.goBack();
  await recent.waitFor();
  rmSync(join(root, "codex-normal.jsonl"));
  run("sync");
  assert.deepEqual(await page.evaluate(() => window.traceLocal.stats({})), {
    ok: false,
    error: "stale",
  });
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(await recent.count(), 0);
});

test("large daily counts and repeated days stay readable and focusable", async (t) => {
  const { page, run } = await fixture(t, false, true);
  await page.getByRole("link", { name: "Overview" }).click();
  const stats = run("stats");
  assert.deepEqual(
    stats.daily.map((d) => [d.date, d.events]),
    [
      ["1970-01-01", 10000],
      ["1970-02-01", 1],
    ],
  );
  for (const width of [360, 1280, 2326]) {
    await page.setViewportSize({ width, height: 840 });
    await page.getByRole("button", { name: "Clear filters" }).focus();
    // Traverse the primary charts and recent sessions before the secondary daily controls.
    for (let step = 0; step < 120; step++) {
      await page.keyboard.press("Tab");
      if (await page.locator(".plot button:focus").count()) break;
    }
    for (const day of stats.daily) {
      const bar = page.getByRole("button", {
        name: new RegExp("^" + day.date + " UTC"),
      });
      await bar.waitFor();
      assert.equal(await bar.locator(".value").count(), 1);
      if (day !== stats.daily[0]) await page.keyboard.press("Tab");
      assert.equal(await bar.locator(".date").innerText(), day.date);
      assert.equal(await bar.locator(".value").innerText(), String(day.events));
      assert.ok(
        (await bar.locator(".bar").boundingBox()).width >= 2,
        "nonzero bars remain visible",
      );
      assert.ok(
        await bar.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          const track = node.querySelector(".bar").getBoundingClientRect();
          return (
            node.querySelector(".date").getBoundingClientRect().right <
              track.left &&
            node.querySelector(".value").getBoundingClientRect().left >
              track.right &&
            node.matches(":focus-visible") &&
            rect.height <= 56 &&
            rect.height >= 44 &&
            [...node.querySelectorAll(".value,.date")].every((el) => {
              const box = el.getBoundingClientRect();
              return (
                box.left >= rect.left &&
                box.right <= rect.right &&
                box.height <= 24
              );
            })
          );
        }),
      );
    }
  }
  await page.keyboard.press("Enter");
  await page.getByText("Dates match any event in the session.").waitFor();
  assert.equal(await page.getByLabel("From").inputValue(), "1970-02-01");
  await page
    .getByRole("button", { name: /^Review boundary conditions.*Codex/ })
    .waitFor();
});

test("connected Overview keeps readable sessions and recovers", async (t) => {
  const { page, root, run } = await fixture(t);
  const path = join(root, "claude-normal.jsonl");
  const bytes = readFileSync(path);
  const stats = () =>
    page.evaluate(() => window.traceLocal.stats({ facets: true }));

  const before = await stats();
  for (const change of [
    null,
    Buffer.concat([bytes, Buffer.from("\n{}")]),
    bytes.subarray(0, 20),
    Buffer.from("invalid"),
  ]) {
    if (change === null) rmSync(path);
    else writeFileSync(path, change);
    const value = await stats();
    assert.equal(value.ok, true);
    assert.equal(value.value.sessions, 1);
    assert.equal(value.value.coverage.unavailable, 1);
    assert.equal(value.value.recent[0].provider, "codex");
    const scoped = await page.evaluate(() =>
      window.traceLocal.stats({ provider: "codex" }),
    );
    assert.equal(scoped.value.coverage.unavailable, 0);
    writeFileSync(path, bytes);
    run("sync");
    assert.deepEqual(await stats(), before);
  }
});

test("Overview refresh suppresses unavailable totals and restores repaired inputs", async (t) => {
  const { page, root } = await fixture(t);
  await page.getByRole("link", { name: "Overview" }).click();
  const refresh = page.getByRole("button", { name: "Refresh results" });
  const totals = page.locator(".totals dd").first();
  await totals.waitFor();
  const paths = ["claude", "codex"].map((p) => join(root, p + "-normal.jsonl"));
  const bytes = paths.map((p) => readFileSync(p));
  for (const [i, path] of paths.entries()) {
    rmSync(path);
    await refresh.click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Unavailable: " + (i + 1) })
      .waitFor();
    if (i === 0) assert.equal(await totals.innerText(), "1");
    else assert.equal(await totals.count(), 0);
  }
  for (const [i, path] of paths.entries()) writeFileSync(path, bytes[i]);
  await refresh.click();
  await totals.waitFor();
  assert.equal(await totals.innerText(), "2");
  assert.equal(await page.getByRole("alert").count(), 0);
});
