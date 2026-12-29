import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDashboard } from "../dist/launcher.js";

const cli = fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url));
async function fixture(t, empty = false) {
  const dir = mkdtempSync(join(tmpdir(), "trace-overview-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  if (!empty)
    for (const provider of ["codex", "claude"]) {
      const name = `${provider}-normal.jsonl`;
      const rows = readFileSync(
        new URL(`../../../fixtures/synthetic/v1/${name}`, import.meta.url),
        "utf8",
      )
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s));
      rows[1].timestamp = 0;
      rows[2].timestamp = 86400000;
      if (provider === "claude")
        rows[1].message.usage = { input_tokens: 0, output_tokens: 0 };
      writeFileSync(
        join(root, name),
        rows.map((r) => JSON.stringify(r)).join("\n"),
      );
    }
  function run(command, ...args) {
    const result = spawnSync(
      process.execPath,
      [cli, command, "--root", root, "--cache", cache, "--json", ...args],
      { encoding: "utf8", env: { HOME: dir } },
    );
    assert.equal(result.status, 0);
    return JSON.parse(result.stdout);
  }
  run("sync");
  const app = await openDashboard(cache, root, true);
  t.after(() => app.close());
  app.page.setDefaultTimeout(5000);
  return { page: app.page, run, root };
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
        expected.recent.map((row) => row.id),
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
      ["codex-normal"],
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
  await recent.click();
  await page.getByRole("heading", { name: "claude-normal" }).waitFor();
  await page.getByRole("list", { name: "Event timeline" }).waitFor();
  await page.getByRole("button", { name: "Back to sessions" }).click();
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
