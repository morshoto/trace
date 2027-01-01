import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { decisionFixture } from "./decision-fixture.mjs";

test("jump menu agrees with indexed context across both languages and resync", async (t) => {
  const raw = readFileSync(
    new URL(
      "../../../fixtures/synthetic/v3/codex-goals.jsonl",
      import.meta.url,
    ),
    "utf8",
  );
  const { page, file, run } = await decisionFixture(t, (root) =>
    writeFileSync(join(root, "codex-log.jsonl"), raw),
  );
  const key = { provider: "codex", id: "garden", revision: 1 };
  const goals = [
    "List spring flowers 🌷",
    "鉢を比較する",
    "Compare watering plans",
  ];
  const get = (op) => {
    const result = run(
      op,
      "--provider",
      key.provider,
      "--id",
      key.id,
      "--revision",
      "1",
    );
    assert.equal(result.status, 0);
    assert.doesNotMatch(
      result.stdout,
      /OMIT_|codex_internal_context|goal_objective/,
    );
    return JSON.parse(result.stdout);
  };
  const first = get("inspect");
  assert.deepEqual(
    first.log.events.map((e) => [e.role, e.text, e.source.line]),
    [
      ...goals.map((v, i) => ["context", v, i + 2]),
      ["unknown", "partial", 5],
      ["unknown", "partial", 6],
    ],
  );
  assert.deepEqual(get("decisions").decisions, []);
  const sync = run("sync");
  assert.equal(sync.status, 3);
  assert.equal(sync.stderr, "warning: partial\n");
  assert.deepEqual(get("inspect").log, first.log);
  const next = get("decisions");
  assert.deepEqual(next.decisions, []);
  assert.equal(next.cache, "hit");
  const detail = await page.evaluate(
    (key) => window.traceRequest({ op: "detail", key }),
    key,
  );
  assert.ok(detail.ok);
  assert.deepEqual(detail.value.log, first.log);
  assert.doesNotMatch(
    JSON.stringify(detail.value),
    /OMIT_|codex_internal_context|goal_objective/,
  );
  await page
    .getByRole("button", { name: /^Untitled session · .*Codex/ })
    .first()
    .click();
  for (const [locale, jump, label] of [
    ["en", "Jump to exchange", "Goal Prompt"],
    ["ja", "やりとりへ移動", "目標プロンプト"],
  ]) {
    await page.locator(".language select").selectOption(locale);
    const menu = page.getByLabel(jump, { exact: true });
    await menu.waitFor();
    assert.deepEqual(
      (await menu.locator("option").allTextContents()).slice(1),
      goals.map((text, i) => i + 1 + " · " + label + " · " + text),
    );
    for (const [i, text] of goals.entries()) {
      await menu.selectOption(String(i));
      const row = page.locator(
        '[data-event="line' + (i + 2) + '"][aria-pressed=true]',
      );
      await row.waitFor();
      assert.ok((await row.innerText()).includes(text));
      const heading = await row.locator("strong").textContent();
      assert.ok(heading.includes(label));
      const ja = locale === "ja";
      const details = page.getByRole("button", {
        name: ja ? "技術情報" : "Technical details",
      });
      const inspector = page.locator(".timeline article");
      assert.equal(await details.getAttribute("aria-expanded"), "false");
      await details.click();
      assert.equal(await inspector.locator("h3").textContent(), heading);
      assert.equal(
        await inspector.locator(".event-content").textContent(),
        text,
      );
      assert.ok(
        (await inspector.locator("p").nth(1).innerText()).startsWith(
          (ja ? "区間 1 · 行 " : "Segment 1 · Line ") + (i + 2),
        ),
      );
      await details.click();
      assert.equal(await inspector.locator(".event-content").count(), 0);
    }
  }
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.equal(readFileSync(file, "utf8"), raw);
});
