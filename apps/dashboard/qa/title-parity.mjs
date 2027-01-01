import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { codexReader, matchReplies } from "@trace-internal/sdk";
import { decisionFixture } from "./decision-fixture.mjs";

for (const [shape, source] of [
  ["title", "event_msg"],
  ["question", "event_msg"],
  ["title", "response_item"],
  ["question", "response_item"],
]) {
  test(
    shape +
      " via " +
      source +
      " keeps one indexed choice through resync and review",
    async (t) => {
      const rows = readFileSync(
        new URL(
          "../../../fixtures/synthetic/v3/codex-title.jsonl",
          import.meta.url,
        ),
        "utf8",
      )
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      rows[0].payload.title = "Study the palette";
      if (source === "response_item") {
        const authored = readFileSync(
          new URL(
            "../../../fixtures/synthetic/v3/codex-authored.jsonl",
            import.meta.url,
          ),
          "utf8",
        )
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        rows[1] = authored[1];
        rows[5] = authored[5];
      }
      const prompt = "Pick a color?";
      if (shape === "question")
        rows[2].payload.arguments = JSON.stringify({
          questions: [
            {
              question: prompt,
              options: [{ label: "Green" }, { label: "Blue" }],
            },
          ],
        });
      const raw = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
      const read = codexReader.read(raw);
      assert.ok(read.ok && read.log);
      assert.deepEqual(
        read.log.events
          .filter((e) => e.role === "developer")
          .map((e) => [
            e.kind,
            e.text,
            e.event,
            e.item,
            e.agent,
            e.time,
            e.confidence,
          ]),
        [
          ["prompt", "Choose one color.", "line2", 0, null, 11, "observed"],
          ["reply", "Blue", "line6", 0, null, 15, "observed"],
        ],
      );
      const { page, run, file } = await decisionFixture(t, (root) =>
        writeFileSync(join(root, "codex-log.jsonl"), raw),
      );
      const key = { provider: "codex", id: "palette", revision: 1 };
      const command = (op) => {
        const result = run(
          op,
          ...(op === "sync"
            ? []
            : ["--provider", "codex", "--id", key.id, "--revision", "1"]),
        );
        assert.equal(result.status, 0);
        assert.doesNotMatch(
          result.stdout,
          /questionItemId|accepted|send_user_message|content_item_(kinds|metadata)/,
        );
        return JSON.parse(result.stdout);
      };
      const first = command("inspect");
      assert.deepEqual(first.log, read.log);
      assert.equal(command("sync").count, 1);
      assert.deepEqual(command("inspect").log, first.log);
      const detail = await page.evaluate(
        (key) => window.traceRequest({ op: "detail", key }),
        key,
      );
      assert.ok(detail.ok);
      assert.deepEqual(detail.value.log, first.log);
      assert.deepEqual(detail.value.answers, matchReplies(read.log));
      const wrong = await page.evaluate(
        (key) =>
          window.traceRequest({ op: "detail", key: { ...key, revision: 2 } }),
        key,
      );
      assert.equal(wrong.ok, false);
      assert.deepEqual(
        detail.value.answers.map((a) => [
          a.question.event,
          a.question.text,
          a.question.options,
          a.reply.event,
          a.reply.text,
          a.selected,
        ]),
        [["line3", prompt, ["Green", "Blue"], "line6", "Blue", 1]],
      );
      await page
        .getByRole("button", { name: /palette/ })
        .first()
        .click();
      const choice = page.locator("[data-chosen=true]");
      await choice.waitFor();
      assert.match(await choice.innerText(), /Blue/);
      await page
        .getByRole("button", { name: "Decision Review", exact: true })
        .click();
      const card = page.getByRole("article", { name: prompt });
      await card.waitFor();
      assert.equal(await card.getByText("Blue", { exact: true }).count(), 2);
      const cli = command("decisions");
      assert.equal(cli.cache, "hit");
      assert.deepEqual(
        cli.decisions.map((d) => [
          d.proposal.event,
          d.action,
          d.responses.map((r) => [r.evidence.event, r.selected]),
        ]),
        [["line3", null, [["line6", 1]]]],
      );
      const review = await page.evaluate(
        (key) => window.traceRequest({ op: "review", key }),
        key,
      );
      assert.ok(review.ok);
      assert.deepEqual(
        review.value.items.map((d) => [
          d.status,
          d.responses.map((r) => [r.text, r.status, r.selected, r.evidence]),
        ]),
        [
          [
            "choice",
            [["Blue", "choice", 1, cli.decisions[0].responses[0].evidence]],
          ],
        ],
      );
      const chip = card.getByRole("button", { name: "Original response 1" });
      await chip.click();
      const original = page.locator(
        'button[data-event="line6"][data-item="0"]:focus',
      );
      await original.waitFor();
      assert.match(await original.innerText(), /Blue/);
      await page.keyboard.press("Escape");
      await chip.waitFor();
      assert.ok(await chip.evaluate((el) => document.activeElement === el));
      assert.equal(await page.evaluate(() => navigator.onLine), false);
      assert.equal(readFileSync(file, "utf8"), raw);
    },
  );
}
