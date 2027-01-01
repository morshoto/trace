import assert from "node:assert/strict";
import test from "node:test";
import { mentoringWorkspace } from "./mentoring-fixture.mjs";

const button = (p, name) => p.getByRole("button", { name, exact: true });
const box = (p, name) => p.getByRole("textbox", { name, exact: true });
const picker = (p, name) => p.getByRole("combobox", { name, exact: true });
const language = (p, locale) =>
  p.locator(".language select").selectOption(locale);
const go = (p, name) => p.getByRole("link", { name, exact: true }).click();
const dated = [
  ["2026-01-26", 1, 50, "codex-normal"],
  ["2026-02-02", 1, 50, "claude-normal"],
];
function expected(report, profile) {
  const groups = report.series.filter((g) => g.profile.id === profile);
  return groups.map((g) =>
    g.periods.map((p) => [
      p.start,
      p.count,
      p.total,
      p.points.map((row) => row.key.id).join(","),
    ]),
  );
}
async function rows(page) {
  return page
    .locator("main table tbody tr")
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector("time").dateTime,
        Number(row.cells[1].textContent),
        Number(row.cells[2].textContent),
        row.cells[3].querySelector("button").firstChild.textContent.trim(),
      ]),
    );
}

test("CLI and keyboard Growth agree on reruns, dates, flat changes and incompatible masks", async (t) => {
  const { launch, growth } = await mentoringWorkspace(t, true);
  const report = growth("week");
  assert.deepEqual(expected(report, "trace-default"), [dated]);
  assert.equal(report.excluded.rerun, 1);
  assert.equal(report.series.length, 3);
  const month = expected(growth("month"), "trace-default");
  assert.deepEqual(month, [
    [
      ["2026-01-01", 1, 50, "codex-normal"],
      ["2026-02-01", 1, 50, "claude-normal"],
    ],
  ]);
  assert.deepEqual(expected(report, "garden").sort(), [
    [["2026-01-26", 1, 20, "codex-normal"]],
    [["2026-02-02", 1, 80, "claude-normal"]],
  ]);
  const team = report.series.filter((g) => g.profile.id === "garden");
  assert.deepEqual(
    team.map((g) => g.coverage),
    [0.5, 0.5],
  );
  assert.deepEqual(
    team
      .map((g) => g.metrics.filter((m) => m.observed).map((m) => m.id))
      .sort(),
    [["risk"], ["validation"]],
  );
  const { page } = await launch();
  await go(page, "Growth");
  await picker(page, "Profile").selectOption("trace-default");
  await page.getByText("No change", { exact: true }).waitFor();
  assert.deepEqual(await rows(page), dated);
  assert.equal(
    await page
      .getByText("Earlier runs", { exact: true })
      .locator("+ dd")
      .innerText(),
    "1",
  );
  await picker(page, "Period").selectOption("month");
  await page.locator('time[datetime="2026-01-01"]').waitFor();
  assert.deepEqual(await rows(page), month[0]);
  await picker(page, "Period").selectOption("week");
  await page.locator('time[datetime="2026-01-26"]').waitFor();
  const trigger = page
    .getByRole("table")
    .getByRole("button", { name: /codex-normal/ });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.locator(".timeline article").first().waitFor();
  await language(page, "ja");
  await button(page, "成長に戻る").press("Enter");
  assert.ok(await trigger.evaluate((el) => document.activeElement === el));
  assert.equal(
    await picker(page, "評価プロファイル").inputValue(),
    "trace-default",
  );
  await page.getByText("変化なし", { exact: true }).waitFor();
  await language(page, "en");
  await picker(page, "Profile").selectOption("garden");
  await picker(page, "Comparison group").selectOption(
    team.find((g) => g.periods[0].start === "2026-02-02").id,
  );
  await page.locator("main summary").press("Enter");
  assert.match(
    await page.locator("main details[open]").innerText(),
    /Scored metrics/,
  );
  assert.deepEqual(await rows(page), [["2026-02-02", 1, 80, "claude-normal"]]);
  assert.doesNotMatch(
    await page.getByRole("table").innerText(),
    /\+60|No change/,
  );
});

test("unknown dates stay outside the only dated sample in both CLI and Growth", async (t) => {
  const { launch, growth } = await mentoringWorkspace(t, false);
  const report = growth("week");
  assert.deepEqual(expected(report, "trace-default"), [[dated[0]]]);
  assert.deepEqual(
    report.series[0].undated.map((p) => p.key.id),
    ["claude-normal"],
  );
  assert.equal(report.excluded.undated, 1);
  const { page } = await launch();
  await go(page, "Growth");
  await page.getByText("One period only. No trend yet.").waitFor();
  assert.deepEqual(await rows(page), [dated[0]]);
  assert.equal(await page.locator("figure line").count(), 0);
  assert.equal(
    await page
      .getByRole("table")
      .getByRole("button", { name: /claude-normal/ })
      .count(),
    0,
  );
  await page.getByRole("button", { name: /claude-normal/ }).waitFor();
});

async function select(p, id) {
  const sessions = picker(p, "Session");
  const option = sessions.getByRole("option", { name: new RegExp(id) });
  await sessions.selectOption(await option.elementHandle());
  await box(p, "Private memo").waitFor();
}

test("an offline restart preserves only selected topic edits and isolates a no-decision memo", async (t) => {
  const { launch, read, review, growth } = await mentoringWorkspace(t, false);
  const note = "  OMIT_MEMO 個人メモ  ";
  const question = "What did the boundary check tell us?";
  const { page, close } = await launch();
  const noDecision = { provider: "codex", id: "codex-normal", revision: 1 };
  const harbor = { provider: "codex", id: "harbor", revision: 2 };
  assert.equal((await review(noDecision)).length, 0);
  await go(page, "1on1");
  await select(page, "codex-normal");
  assert.equal(await page.getByRole("textbox").count(), 1);
  await box(page, "Private memo").fill(note);
  await button(page, "Save private memo").click();
  await page.getByText("Saved locally").waitFor();
  await select(page, "harbor");
  assert.equal(await box(page, "Private memo").inputValue(), "");
  await page.locator('nav [href="#explorer"]').click();
  await page
    .getByRole("button", { name: /^Untitled session · .*1970.*Codex/ })
    .click();
  await button(page, "Decision Review").click();
  const toggle = page.getByRole("checkbox", { name: "Discuss in 1on1" });
  assert.equal(await toggle.isChecked(), false);
  await toggle.press("Space");
  await page
    .locator(".reading-panel")
    .getByRole("button", { name: /Notes\?/ })
    .click();
  await toggle.press("Space");
  await button(page, "Open 1on1").click();
  await box(page, "Question 2").fill(question);
  await box(page, "Topic 2").fill("Boundary check");
  await button(page, "Move topic 2 up").click();
  await language(page, "ja");
  assert.equal(await box(page, "質問 1").inputValue(), question);
  await language(page, "en");
  await button(page, "Save private agenda").click();
  await page.getByText("Saved locally").waitFor();
  const before = await read(harbor);
  assert.equal(before.draft.memo, "");
  assert.deepEqual(
    before.draft.items.map((i) => i.decisionId),
    ["d_line5_2", "d_line5_0"],
  );
  assert.equal(before.draft.items[0].question, question);
  assert.equal(before.draft.items[0].topic, "Boundary check");
  assert.doesNotMatch(JSON.stringify(before.draft.items), /OMIT_|午後/);
  await close();
  const { page: again } = await launch();
  await go(again, "1on1");
  await select(again, "harbor");
  assert.equal(await box(again, "Question 1").inputValue(), question);
  assert.equal(await box(again, "Private memo").inputValue(), "");
  await select(again, "codex-normal");
  assert.equal(await box(again, "Private memo").inputValue(), note);
  assert.equal(await again.getByRole("textbox").count(), 1);
  assert.equal((await read(noDecision)).approvalKey, null);
  assert.equal(
    await again.getByRole("button", { name: /share|export/i }).count(),
    0,
  );
  growth("month");
  await button(again, "Delete saved draft").click();
  await button(again, "Confirm deletion").click();
  await again.getByText("Private draft", { exact: true }).waitFor();
  assert.equal((await read(noDecision)).saved, false);
  assert.deepEqual(await read(harbor), before);
});
