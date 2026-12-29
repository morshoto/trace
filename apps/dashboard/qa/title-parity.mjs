import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { decisionFixture } from "./decision-fixture.mjs";

for (const shape of ["title", "question"]) {
  test(
    shape + " keeps one indexed choice through resync and review",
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
          /questionItemId|accepted|send_user_message/,
        );
        return JSON.parse(result.stdout);
      };
      const first = command("inspect");
      assert.equal(command("sync").count, 1);
      assert.deepEqual(command("inspect").log, first.log);
      const detail = await page.evaluate(
        (key) => window.traceRequest({ op: "detail", key }),
        key,
      );
      assert.ok(detail.ok);
      assert.deepEqual(detail.value.log, first.log);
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
      await page.getByRole("button", { name: "Decision Review" }).click();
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
      assert.equal(await page.evaluate(() => navigator.onLine), false);
      assert.equal(readFileSync(file, "utf8"), raw);
    },
  );
}
