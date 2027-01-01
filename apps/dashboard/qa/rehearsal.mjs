import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { decisionFixture } from "./decision-fixture.mjs";

// Retain the original delayed exchange, but leave only the goal before it.
// Separate the question and its answer by a folded, repeated progress group.
function prepare(root) {
  const file = join(root, "codex-log.jsonl");
  const rows = readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
  const [meta, goal, , , ask, accepted, next, progress, reply, end] = rows;
  const execution = {
    type: "event_msg",
    timestamp: 8,
    payload: {
      type: "exec_command_end",
      call_id: "exec",
      command: ["git"],
      exit_code: 0,
    },
  };
  const records = [
    meta,
    goal,
    ask,
    accepted,
    next,
    ...Array.from({ length: 120 }, (_, i) => ({
      ...progress,
      payload: { ...progress.payload, message: "Step " + i },
    })),
    reply,
    end,
    execution,
  ];
  writeFileSync(file, records.map((r) => JSON.stringify(r)).join("\n") + "\n");
}
for (const touch of [false, true]) {
  test(`offline exchange and filter return by ${touch ? "touch" : "keyboard"}`, async (t) => {
    const { page, run, file } = await decisionFixture(t, prepare);
    const source = readFileSync(file);
    let unexpectedTraffic = false;
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (
        url.origin !== "https://trace.invalid" ||
        url.search ||
        request.method() !== "GET" ||
        !/^\/assets\/[\w.-]+\.(js|css|woff2)$/.test(url.pathname)
      )
        unexpectedTraffic = true;
    });
    page.on("download", () => {
      unexpectedTraffic = true;
    });
    page.on("websocket", () => {
      unexpectedTraffic = true;
    });
    const client = await page.context().newCDPSession(page);
    await page.setViewportSize({ width: touch ? 360 : 1280, height: 800 });
    if (touch) {
      await client.send("Emulation.setTouchEmulationEnabled", {
        enabled: true,
      });
      await page.locator(".language select").selectOption("ja");
    }
    const activate = async (el) => {
      await el.waitFor();
      if (!touch) {
        await el.focus();
        await page.keyboard.press("Enter");
        return;
      }
      await el.scrollIntoViewIfNeeded();
      const box = await el.boundingBox();
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    };
    const button = (name) => page.getByRole("button", { name, exact: true });
    await activate(
      page.getByRole("link", { name: touch ? "概要" : "Overview" }),
    );
    await activate(button(/00:00 UTC, (1 execution|実行 1 回)/));
    const filter = button(/(Remove|解除).*00:00 UTC/);
    await filter.waitFor();
    const row = page.locator("main li button[aria-pressed]");
    assert.equal(
      await row.locator("strong").innerText(),
      "Plan the harbor visit",
    );
    await activate(row);
    const review = button(touch ? "判断の振り返り" : "Decision Review");
    await review.waitFor();
    assert.match(await page.locator("main").innerText(), /Plan a visit/);
    const disclosures = await page
      .locator(".viewport button[aria-expanded=false]")
      .allInnerTexts();
    const repeated = disclosures.filter((text) => /120/.test(text));
    assert.equal(repeated.length, 1);
    assert.match(
      repeated[0],
      touch ? /進捗 (?:×|·) 120/ : /Progress (?:×|·) 120/i,
    );
    assert.doesNotMatch(
      await page.locator(".viewport").innerText(),
      /Step \d+/,
    );
    await activate(review);
    await activate(
      page.locator(".reading-panel").getByRole("button", { name: /Notes\?/ }),
    );
    const card = page.getByRole("article", { name: "Notes?" });
    await card.getByText("午後", { exact: true }).waitFor();
    const result = run(
      "decisions",
      "--provider",
      "codex",
      "--id",
      "harbor",
      "--revision",
      "2",
    );
    assert.equal(result.status, 0);
    const { decisions, verifications } = JSON.parse(result.stdout);
    assert.deepEqual(
      decisions.map((d) => d.status),
      ["choice", "ambiguous", "free-text", "pending"],
    );
    assert.deepEqual(
      verifications.map((v) => v.checks),
      [[], [], [], []],
    );
    for (const decision of decisions) {
      assert.equal(decision.state, "proposal");
      assert.equal(decision.action, null);
    }
    const d = decisions[2];
    assert.equal(d.proposal.item, 2);
    assert.equal(d.responses[0].evidence.item, 0);
    // Pin both sources independently of the worker and CLI projections.
    assert.equal(d.proposal.event, "line3");
    assert.equal(d.responses[0].evidence.event, "line126");
    assert.deepEqual(
      decisions.map((item) => item.responses.map((r) => r.selected)),
      [[1], [null], [null], []],
    );
    assert.equal(await page.locator("a[download]").count(), 0);
    assert.doesNotMatch(
      JSON.stringify({ decisions, verifications }),
      /OMIT|questionItemId|Step 119/,
    );
    for (const [name, target, text] of [
      [touch ? "元の提案" : "Original proposal", d.proposal, "Notes?"],
      [
        touch ? "元の回答 1" : "Original response 1",
        d.responses[0].evidence,
        "午後",
      ],
    ]) {
      const chip = button(name);
      await activate(chip);
      const selected = page.locator(
        `button[data-event="${target.event}"][data-item="${target.item}"][aria-pressed=true]`,
      );
      await selected.waitFor();
      assert.ok((await selected.innerText()).includes(text));
      const label = await selected.locator("strong").innerText();
      assert.match(
        label,
        target === d.proposal
          ? /Assistant · Question|アシスタント · 確認/i
          : /Developer · Reply|開発者 · 回答/i,
      );

      assert.doesNotMatch(
        await page.locator("main").innerText(),
        /OMIT|questionItemId/,
      );
      const visible = await selected.evaluate(async (el) => {
        // Keep focus and the cited row together through font and row measurements.
        await document.fonts.ready;
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const viewport = el.closest(".viewport").getBoundingClientRect();
        const row = el.getBoundingClientRect();
        return (
          el === document.activeElement &&
          row.height > 0 &&
          row.left >= Math.max(0, viewport.left) &&
          row.right <= Math.min(innerWidth, viewport.right) &&
          row.top >= Math.max(0, viewport.top) &&
          row.bottom <= Math.min(innerHeight, viewport.bottom)
        );
      });
      assert.ok(
        visible,
        "focused evidence stays inside the timeline and screen",
      );
      const toggle = button(touch ? "技術情報" : "Technical details");
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      await activate(toggle);
      await page.locator(".timeline article h3").waitFor();
      assert.equal(
        await page.locator(".timeline article h3").innerText(),
        label,
      );
      await activate(toggle);
      await page.locator(".timeline article h3").waitFor({ state: "detached" });
      assert.equal(await selected.getAttribute("aria-pressed"), "true");
      await activate(button(touch ? "判断に戻る" : "Back to decision"));
      await chip.waitFor();
      assert.ok(await chip.evaluate((e) => e === document.activeElement));
    }
    await activate(button(touch ? "← セッションに戻る" : "← Back to session"));
    await review.waitFor();
    assert.ok(await review.evaluate((e) => e === document.activeElement));
    await activate(button(touch ? "セッションに戻る" : "Back to sessions"));
    await filter.waitFor();
    await row.waitFor();
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    assert.equal(page.url(), "https://trace.invalid/#explorer");
    assert.equal(unexpectedTraffic, false);
    assert.ok(readFileSync(file).equals(source));
  });
}
