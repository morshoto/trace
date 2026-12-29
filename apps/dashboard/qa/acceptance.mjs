import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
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
const timestamp = "2026-01-02T00:00:00Z";
const marker = "EXCLUDED_ARGUMENT";
const header = {
  type: "session_meta",
  payload: { id: "shared", cli_version: "0.169.1", revision: 1 },
};
const prompt = {
  type: "event_msg",
  timestamp,
  id: "prompt",
  payload: { type: "user_message", message: "review" },
};
const codex = [
  header,
  prompt,
  { ...header, revision: 2, payload: { ...header.payload, revision: 2 } },
  prompt,
  {
    type: "response_item",
    timestamp,
    payload: {
      type: "function_call",
      call_id: "pair",
      name: "check",
      arguments: marker,
    },
  },
  {
    type: "response_item",
    timestamp,
    payload: { type: "function_call_output", call_id: "pair", output: "done" },
  },
  { type: "compacted" },
  {
    type: "event_msg",
    agentId: "child",
    timestamp,
    payload: { type: "user_message", message: "review" },
  },
];
const envelope = (type, uuid, parentUuid, content) => ({
  type,
  uuid,
  parentUuid,
  timestamp,
  version: "2.1.231",
  sessionId: "shared",
  message: { role: type, content },
});
const first = envelope("user", "start", null, "review");
const claude = [
  first,
  first,
  envelope("assistant", "use", "start", [
    { type: "tool_use", id: "pair", name: "check", input: { marker } },
  ]),
  envelope("user", "result", "use", [
    { type: "tool_result", tool_use_id: "pair", content: "done" },
    null,
    { type: "text", text: "review" },
  ]),
];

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
      write("claude-b", [first]);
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
        await page.getByLabel("Provider").selectOption(provider);
        await page.getByLabel("Keyword").fill("review");
        await page.getByLabel("From (UTC)").fill("2026-01-02");
        await page.getByLabel("Through (UTC)").fill("2026-01-02");
        await page.getByRole("button", { name: /shared/ }).click();
        const article = page.getByRole("article", { name: "Selected event" });
        const buttons = page.locator("button[data-event]");
        await buttons.first().waitFor();
        assert.deepEqual(
          await buttons.evaluateAll((rows) =>
            rows.map((row) => row.dataset.event),
          ),
          ids,
        );
        for (let i = 0; i < 5; i++) {
          await buttons.nth(i).click();
          assert.equal(
            await article.locator("h3").textContent(),
            i + 1 + " · " + labels[i],
          );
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
