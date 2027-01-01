import assert from "node:assert/strict";
import { test } from "node:test";
import { runBrowser } from "./browser.mjs";

async function setup(page, withSummary = false) {
  await page.evaluate((withSummary) => {
    window.detailProbe = async (key) => {
      const events = Array.from({ length: 10000 }, (_, order) => ({
        id: `e${order}`,
        order,
        source: { segment: 1, line: order + 1 },
        kind: "message",
        speaker: "developer",
        text: "Repeated choice",
      }));
      const details = [];
      for (const [index, kind] of [
        [3, "call"],
        [8999, "result"],
      ]) {
        events[index] = {
          id: `e${index}`,
          order: index,
          source: { segment: 2, line: index + 1, agent: "branch" },
          kind: "tool",
          speaker: "tool",
          callId: "pair",
          output: kind === "call" ? "Check" : "Success",
          parent: "e2",
        };
        details.push({ id: `e${index}`, tool: { kind, callId: "pair" } });
      }
      events[4] = {
        id: "e4",
        order: 4,
        source: { segment: 1, line: 5 },
        kind: "gap",
        reason: "missing-parent",
      };
      return {
        ok: true,
        value: {
          session: { ...key, version: 1, providerVersion: null, events },
          activity: {
            ...key,
            version: 2,
            startedAt: 0,
            lastActivity: 9999,
            events: events.map(({ id, order }) => ({
              id,
              time: order === 4 ? null : order,
            })),
          },
          details,
          // Include the summary above the timeline, as in connected Detail.
          log: withSummary
            ? {
                version: 3,
                key,
                directory: null,
                usage: null,
                executions: null,
                events: events.map((event) => ({
                  event: event.id,
                  order: event.order,
                  source: {
                    segment: event.source.segment,
                    line: event.source.line,
                    block: null,
                  },
                  item: 0,
                  time: event.order === 4 ? null : event.order,
                  agent: event.source.agent ?? null,
                  kind: event.kind,
                  role:
                    event.kind === "tool"
                      ? "tool"
                      : (event.speaker ?? "unknown"),
                  confidence: event.kind === "gap" ? "uncertain" : "observed",
                  text: event.text ?? event.reason ?? "",
                })),
              }
            : undefined,
        },
      };
    };
  }, withSummary);
  if (!withSummary)
    await page.getByRole("link", { name: "Session Explorer" }).click();
  const row = page
    .getByRole("list", { name: "Sessions" })
    .getByRole("button")
    .last();
  await row.focus();
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "10,000 events" }).waitFor();
  return { row, scroll };
}

for (const [width, theme] of [
  [360, "dark"],
  [1280, "light"],
]) {
  test(`bounded timeline, event identity, links and focus at ${width}`, async () => {
    await runBrowser(
      width,
      theme,
      async (page) => {
        const { row, scroll } = await setup(page);
        const list = page.getByRole("list", { name: "Event timeline" });
        const rows = list.getByRole("listitem");
        assert.ok((await rows.count()) <= 15);
        assert.deepEqual(
          await rows
            .locator("button")
            .evaluateAll((nodes) =>
              nodes.slice(0, 2).map((n) => n.dataset.event),
            ),
          ["e0", "e1"],
        );
        const second = page.locator('[data-event="e1"]');
        const bounds = await second.locator("span").last().boundingBox();
        await page.mouse.move(bounds.x + 2, bounds.y + 8);
        await page.mouse.down();
        await page.mouse.move(bounds.x + 55, bounds.y + 8, { steps: 8 });
        await page.mouse.up();
        assert.ok(
          await page.evaluate(
            () => window.getSelection().toString().length > 0,
          ),
        );
        assert.equal(await second.getAttribute("aria-pressed"), "false");
        await second.click();
        assert.equal(await second.getAttribute("aria-pressed"), "true");
        const jump = async (n) => {
          await page.getByLabel("Event number").fill(String(n));
          await page.keyboard.press("Enter");
          await page.waitForFunction(
            (id) => document.activeElement.dataset.event === id,
            `e${n - 1}`,
          );
        };
        await jump(5);
        await page
          .getByRole("button", { name: "Technical details", expanded: false })
          .click();
        const detail = page.getByRole("article");
        assert.match(await detail.innerText(), /missing-parent/);
        assert.match(await detail.innerText(), /Unknown date/);
        await jump(4);
        assert.match(await detail.innerText(), /branch/);
        await page.getByRole("button", { name: "Go to result" }).click();
        await page.waitForFunction(
          () => document.activeElement.dataset.event === "e8999",
        );
        assert.match(await detail.innerText(), /Success/);
        assert.doesNotMatch(
          await page
            .locator("[data-event]")
            .allInnerTexts()
            .then((rows) => rows.join(" ")),
          /T\d\d:\d\d:\d\d\.\d{3}Z/,
        );
        assert.match(await detail.innerText(), /1970-01-01T00:00:08.999Z/);
        await page.getByRole("button", { name: "Go to parent" }).click();
        await page.waitForFunction(
          () => document.activeElement.dataset.event === "e2",
        );
        await page.getByRole("button", { name: "First child" }).click();
        await page.waitForFunction(
          () => document.activeElement.dataset.event === "e3",
        );
        await page.getByRole("button", { name: "Next sibling" }).click();
        await page.waitForFunction(
          () => document.activeElement.dataset.event === "e8999",
        );
        await page.getByRole("button", { name: "Previous sibling" }).click();
        await page.waitForFunction(
          () => document.activeElement.dataset.event === "e3",
        );
        await jump(10000);
        await page.keyboard.press("ArrowUp");
        await page.waitForFunction(
          () => document.activeElement.dataset.event === "e9998",
        );
        assert.ok((await rows.count()) <= 15);
        await list.evaluate((e) => {
          e.parentElement.scrollTop = e.parentElement.scrollHeight / 2;
        });
        await page.locator('[data-event="e5000"]').waitFor();
        assert.equal(
          await page.evaluate(() => document.activeElement.dataset.event),
          "e9998",
        );
        assert.ok((await rows.count()) <= 15);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await page.keyboard.press("Escape");
        await page.waitForFunction(
          () => document.activeElement.getAttribute("aria-pressed") === "true",
        );
        assert.ok(await row.evaluate((e) => e === document.activeElement));
        assert.equal(await page.evaluate(() => scrollY), scroll);
        await setup(page, true);
        await jump(10000);
        const last = page.locator('[data-event="e9999"]');
        await last.evaluate(async (button) => {
          // Let the virtual list replace its estimated row heights.
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
          const rect = button.getBoundingClientRect();
          const viewport = button.closest(".viewport");
          const top = viewport.getBoundingClientRect().top + viewport.clientTop;
          const bottom = top + viewport.clientHeight;
          if (
            document.activeElement !== button ||
            rect.top < Math.max(0, top) ||
            rect.bottom > Math.min(innerHeight, bottom)
          )
            throw Error(
              `Final event ${rect.top}–${rect.bottom} clipped in ${top}–${bottom}, window ${innerHeight}`,
            );
        });
        // Manual scrolling takes precedence over late row measurements.
        await last.evaluate(async (button) => {
          const box = button.closest(".viewport");
          box.dispatchEvent(
            new WheelEvent("wheel", { bubbles: true, deltaY: -1000 }),
          );
          box.scrollTop -= 1000;
          button.style.minHeight = "180px";
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        });
        assert.ok(
          await last.evaluate(
            (button) =>
              button.getBoundingClientRect().top >
              button.closest(".viewport").getBoundingClientRect().bottom,
          ),
          "Row measurements must respect manual scrolling",
        );
      },
      "dist/qa",
    );
  });
}

test("foreign revisions never expose detail", async () => {
  await runBrowser(
    1280,
    "light",
    async (page) => {
      await page.evaluate(() => {
        window.detailProbe = async (key) => ({
          ok: true,
          value: {
            session: {
              ...key,
              revision: key.revision + 1,
              events: [{ text: "synthetic-excluded" }],
            },
            activity: { ...key, events: [] },
          },
        });
      });
      await page.getByRole("link", { name: "Session Explorer" }).click();
      await page
        .getByRole("list", { name: "Sessions" })
        .getByRole("button")
        .first()
        .click();
      await page.getByRole("alert").waitFor();
      assert.ok(!(await page.content()).includes("synthetic-excluded"));
      await page.getByRole("button", { name: "Back to sessions" }).click();
      await page.getByLabel("Keyword").waitFor();
    },
    "dist/qa",
  );
});

import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDashboard } from "../dist/launcher.js";
import { fixture } from "./overview-fixture.mjs";

test("keyboard returns through delayed replies without skipping a sibling", async (t) => {
  const { root, cache, close } = await fixture(t, true);
  await close();
  copyFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    join(root, "codex-harbor.jsonl"),
  );
  execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url)),
      "sync",
      "--root",
      root,
      "--cache",
      cache,
      "--json",
    ],
    { env: { HOME: cache } },
  );
  const view = await openDashboard(cache, root, true);
  t.after(() => view.close());
  const { page } = view;
  page.setDefaultTimeout(5000);
  await page.setViewportSize({ width: 360, height: 800 });
  await page
    .getByRole("button", { name: /^Untitled session · .*Codex/ })
    .click();
  await page
    .getByRole("combobox", { name: "Jump to exchange" })
    .selectOption("9");
  const active = page.locator("[data-event]:focus");
  assert.match(await active.innerText(), /Ready/);
  assert.ok(
    await page
      .locator(".viewport")
      .evaluate((n) => n.clientHeight >= innerHeight * 0.6),
  );
  await page.waitForFunction(
    () => document.querySelector(".viewport").scrollTop > 0,
  );
  assert.equal(await page.locator("[data-position]").count(), 6);
  const activity = page.locator('[data-event="line6"]');
  assert.equal(await activity.getAttribute("aria-expanded"), "false");
  assert.match(await activity.innerText(), /Gap × 1 · Progress × 1/);
  assert.equal(await page.locator('[data-event="line8"]').count(), 0);
  await page.keyboard.press("ArrowUp");
  assert.match(await active.innerText(), /Desk/);
  await page.keyboard.press("ArrowUp");
  assert.match(await active.innerText(), /Later/);
  await active
    .locator("..")
    .getByRole("button", { name: "Original question" })
    .click();
  assert.match(await active.innerText(), /When\?/);
  assert.equal(await page.locator("[data-chosen=true]").count(), 1);
  assert.match(
    await page.locator("[data-chosen=true]").innerText(),
    /✓ Matched choice/,
  );
  assert.match(await active.innerText(), /\b\d{2}:\d{2}\b/);
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
  assert.equal(await active.getAttribute("data-event"), "line6");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("[data-position]").count(), 7);
  assert.match(await active.innerText(), /Gap/);
  await page.keyboard.press("ArrowDown");
  assert.equal(await active.getAttribute("data-event"), "line8");
  assert.match(await active.innerText(), /Checking/);
  assert.doesNotMatch(
    await page.locator("main").innerText(),
    /OMIT_|accepted|send_user_message/,
  );
});
