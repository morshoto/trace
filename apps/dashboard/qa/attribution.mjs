import assert from "node:assert/strict";
import test from "node:test";
import { decisionFixture } from "./decision-fixture.mjs";

// Independent labels for codex-log.jsonl, including the raw acknowledgement.
// Each tuple gives the source line, number of items and both expected labels.
const entries = [
  [2, 1, "context · Goal Prompt", "コンテキスト · 目標プロンプト"],
  [3, 1, "developer · Prompt", "開発者 · プロンプト"],
  [5, 4, "assistant · Question", "アシスタント · 確認"],
  [6, 1, "Tool result", "ツール結果"],
  [8, 1, "assistant · Progress", "アシスタント · 進捗"],
  [9, 3, "developer · Reply", "開発者 · 回答"],
  [10, 1, "assistant · Final answer", "アシスタント · 最終回答"],
];

test("every delayed exchange item retains its actor, phase and source", async (t) => {
  const { page } = await decisionFixture(t);
  const language = page.locator(".language select");
  const inspector = page.locator(".timeline article");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const mismatches = [];
  let checked = 0;
  for (const locale of ["en", "ja"]) {
    const ja = locale === "ja";
    for (const route of ["overview", "explorer"]) {
      await language.selectOption(locale);
      const link = `nav a[href="#${route}"]`;
      await page.locator(link).click();
      await page.locator(`${link}[aria-current=page]`).waitFor();
      const session = page
        .getByRole("button", { name: /^Plan the harbor visit/ })
        .first();
      await session.click();
      await button(ja ? "判断の振り返り" : "Decision Review").click();
      await page
        .locator(".reading-panel")
        .getByRole("button", { name: /Notes\?/ })
        .click();
      await button(ja ? "元の回答 1" : "Original response 1").click();
      await page.locator('[data-event="line9"][aria-pressed=true]').waitFor();
      await language.selectOption(ja ? "en" : "ja");
      await language.selectOption(locale);
      await button(ja ? "判断に戻る" : "Back to decision").click();
      await button(ja ? "← セッションに戻る" : "← Back to session").click();
      for (const [
        index,
        [line, count, enLabel, jaLabel],
      ] of entries.entries()) {
        const expected = `${index + 1} · ${ja ? jaLabel : enLabel}`;
        for (let item = 0; item < count; item++) {
          const key = `[data-event="line${line}"][data-item="${item}"]`;
          await page.locator(key).click();
          const selected = page.locator(`${key}[aria-pressed=true]`);
          await selected.waitFor();
          const toggle = button(ja ? "技術情報" : "Technical details");
          assert.equal(await toggle.getAttribute("aria-expanded"), "false");
          assert.equal(
            await inspector.locator("h3,.event-content,p").count(),
            0,
          );
          assert.equal(
            await selected.locator("strong").textContent(),
            expected,
          );
          const offset = () =>
            page.locator(".timeline .viewport").evaluate((el) => el.scrollTop);
          const top = await offset();
          await toggle.click();
          assert.equal(await toggle.getAttribute("aria-expanded"), "true");
          assert.equal(await offset(), top);
          if (
            (await selected.locator("strong").textContent()) !== expected ||
            (await inspector.locator("h3").textContent()) !== expected
          )
            mismatches.push([locale, route, line, item]);
          checked++;
          const coordinates = await inspector.locator("p").nth(1).textContent();
          assert.ok(
            coordinates.startsWith(
              (ja ? "区間 " : "Segment ") +
                (line < 7 ? 1 : 2) +
                (ja ? " · 行 " : " · Line ") +
                line,
            ),
          );
          if (line === 5 || line === 6) assert.match(coordinates, /ask_9$/);
          await toggle.click();
          assert.equal(await offset(), top);
          assert.equal(await selected.getAttribute("aria-pressed"), "true");
        }
      }
      await page.locator('[data-event="line5"][data-item="3"]').click();
      await button(ja ? "技術情報" : "Technical details").click();
      await button(ja ? "結果へ" : "Go to result").click();
      await page.locator('[data-event="line6"][aria-pressed=true]').waitFor();
      await button(ja ? "呼び出しへ" : "Go to call").click();
      await page.locator('[data-event="line5"][aria-pressed=true]').waitFor();
      await page.keyboard.press("Escape");
      await session.waitFor();
    }
  }
  assert.equal(checked, 48);
  assert.equal(mismatches.length, 0, JSON.stringify(mismatches));
});
