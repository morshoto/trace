import assert from "node:assert/strict";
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
import test from "node:test";
import { fileURLToPath } from "node:url";
import { openDashboard } from "../dist/launcher.js";

const cli = fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url));

import { claude, codex, marker, timestamp } from "./resume-fixture.mjs";

for (const provider of ["codex", "claude"])
  test(
    provider + " resume agrees across source, CLI and offline timeline",
    { timeout: 30000 },
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), "trace-accept-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const root = join(dir, "input"),
        cache = join(dir, ".trace");
      mkdirSync(root);
      const sources = new Map();
      function write(name, rows) {
        const file = join(root, name + ".jsonl");
        const raw = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
        sources.set(file, raw);
        writeFileSync(file, raw);
      }
      function run(command, args = [], status = 0) {
        const result = spawnSync(
          process.execPath,
          [cli, command, "--root", root, "--cache", cache, "--json", ...args],
          { encoding: "utf8", timeout: 5000, cwd: dir, env: { HOME: dir } },
        );
        assert.equal(result.status, status);
        assert.ok(
          !result.stdout.includes(marker) && !result.stdout.includes(dir),
        );
        assert.equal(
          result.stderr,
          status === 3 ? "warning: partial\nwarning: partial\n" : "",
        );
        return JSON.parse(result.stdout);
      }
      write("codex-a", codex.slice(0, 2));
      write("claude-b", claude.slice(0, 1));
      assert.equal(run("sync").count, 2);
      write("codex-a", codex);
      write("claude-b", claude);
      const filter = [
        "--provider",
        provider,
        "--keyword",
        "review",
        "--from",
        "2026-01-02",
        "--to",
        "2026-01-02",
      ];
      const revision = provider === "codex" ? 2 : 5;
      const inspect = () =>
        run("inspect", [
          "--provider",
          provider,
          "--id",
          "shared",
          "--revision",
          String(revision),
        ]);
      assert.equal(run("sync", [], 3).count, 2);
      const before = inspect();
      assert.equal(run("sync", [], 3).count, 2);
      const detail = inspect();
      assert.deepEqual(detail, before);
      const { items } = run("sessions", filter);
      assert.deepEqual(
        items.map((r) => [r.provider, r.id, r.revision, r.count]),
        [[provider, "shared", revision, 5]],
      );
      const ids =
        provider === "codex"
          ? ["line2", "line5", "line6", "line7", "line8"]
          : ["start", "use", "result", "result_b1", "result_b2"];
      const labels = [
        "developer",
        "Tool call",
        "Tool result",
        "Gap",
        provider === "codex" ? "context" : "unknown",
      ];
      const times = ids.map((_, i) =>
        i === 3 && provider === "codex" ? null : Date.parse(timestamp),
      );
      assert.deepEqual(
        detail.activity.events,
        ids.map((id, i) => ({ id, time: times[i] })),
      );
      assert.deepEqual(
        detail.session.events.map((e) => [
          e.id,
          e.order,
          e.speaker ?? null,
          e.callId ?? null,
        ]),
        ids.map((id, i) => [
          id,
          i,
          [1, 2].includes(i) ? "tool" : i === 3 ? null : labels[i],
          [1, 2].includes(i) ? "pair" : null,
        ]),
      );
      const app = await openDashboard(cache, root, true);
      try {
        const { page } = app;
        page.setDefaultTimeout(4000);
        const traffic = [],
          logs = [];
        page.on("request", (r) => traffic.push(r.url()));
        page.on("console", (m) => logs.push(m.text()));
        assert.equal(await page.evaluate(() => navigator.onLine), false);
        await page
          .locator("main details > summary")
          .filter({ hasText: "Filters" })
          .click();
        await page.getByLabel("Provider").selectOption(provider);
        await page.getByLabel("Keyword").fill("review");
        await page.getByLabel("From (UTC)").fill("2026-01-02");
        await page.getByLabel("Through (UTC)").fill("2026-01-02");
        const result = page.locator("main li button[aria-pressed]");
        await result.first().waitFor();
        assert.equal(await result.count(), 1);
        assert.doesNotMatch(
          await result.locator("strong").innerText(),
          /shared/,
        );
        if (provider === "claude")
          assert.equal(await result.locator("strong").innerText(), "review");
        await result.click();
        const article = page.getByRole("article", { name: "Selected event" });
        const buttons = page.locator("button[data-event]");
        await buttons.first().waitFor();
        const activity = page.getByRole("button", {
          name: /Show activity.*Tool call × 1.*Tool result × 1.*Gap × 1/,
          expanded: false,
        });
        await activity.waitFor();
        assert.deepEqual(
          await buttons.evaluateAll((rows) =>
            rows.map((row) => row.dataset.event),
          ),
          [ids[0], ids[1], ids[4]],
        );
        await activity.click();
        await page
          .getByRole("button", { name: "Technical details", expanded: false })
          .click();
        assert.deepEqual(
          await buttons.evaluateAll((rows) =>
            rows.map((row) => row.dataset.event),
          ),
          ids,
        );
        for (let i = 0; i < 5; i++) {
          await buttons.nth(i).click();
          // Only the primary Codex prompt has a recorded phase in these fixtures.
          const phase = provider === "codex" && i === 0 ? " · Prompt" : "";
          const heading = i + 1 + " · " + labels[i] + phase;
          assert.equal(
            await buttons.nth(i).locator("strong").textContent(),
            heading,
          );
          assert.equal(await article.locator("h3").textContent(), heading);
          const text = await article.innerText();
          assert.ok(
            text.includes(
              (times[i] === null
                ? "Unknown date"
                : new Date(times[i]).toISOString()) +
                " · " +
                ids[i],
            ),
          );
          if (provider === "claude" && i >= 2)
            assert.ok(
              text.includes("Line 4 · Block " + (i - 2)),
              "Show the zero-based source block for each event on line 4",
            );
          else assert.ok(!text.includes(" · Block "));
          if (i === 3)
            assert.ok(text.includes(detail.session.events[i].reason));
          if (i === 1 || i === 2)
            assert.ok(
              text.includes("Call ID pair"),
              "Visible tool identity must agree with inspect",
            );
        }
        assert.deepEqual(traffic, []);
        assert.ok(
          ![...logs, await page.locator("body").innerText()].some(
            (s) => s.includes(marker) || s.includes(dir),
          ),
        );
      } finally {
        await app.close();
      }
      for (const [file, raw] of sources)
        assert.equal(readFileSync(file, "utf8"), raw);
    },
  );
