import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("search and inspect stay scoped across provider collisions and cache changes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-query-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  function run(command, args = [], status = 0) {
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("dist/index.js", import.meta.url)),
        command,
        "--root",
        root,
        "--cache",
        cache,
        ...args,
      ],
      { encoding: "utf8", cwd: dir, env: { HOME: dir } },
    );
    assert.equal(result.status, status);
    assert.ok(!result.stderr.includes(dir));
    if (status) assert.equal(result.stdout, "");
    return result.stdout;
  }
  for (const provider of ["codex", "claude"]) {
    const name = provider + "-normal.jsonl";
    const rows = readFileSync(
      new URL("../../fixtures/synthetic/v1/" + name, import.meta.url),
      "utf8",
    )
      .replaceAll(provider + "-normal", "same")
      .replace("boundary", "Café")
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
    rows[1].timestamp = "2026-01-01T00:00:00Z";
    writeFileSync(
      join(root, name),
      rows.map((r) => JSON.stringify(r)).join("\n"),
    );
  }
  const extra = join(root, "codex-extra.jsonl");
  const save = (text) =>
    writeFileSync(
      extra,
      JSON.stringify({
        type: "session_meta",
        payload: { id: "unknown", cli_version: "synthetic-1" },
      }) +
        "\n" +
        JSON.stringify({
          type: "event_msg",
          payload: { type: "agent_message", message: text },
        }),
    );
  save("hidden");
  run("sync");
  const filters = [
    "--keyword",
    "CAFE\u0301",
    "--from",
    "2026-01-01",
    "--to",
    "2026-01-01",
  ];
  for (const p of ["codex", "claude"]) {
    const args = [...filters, "--provider", p];
    const page = JSON.parse(run("sessions", [...args, "--json"]));
    assert.deepEqual(
      page.items.map((r) => [r.provider, r.id]),
      [[p, "same"]],
    );
    assert.match(run("sessions", args), new RegExp(p + "\\tsame\\t"));
    const key = ["--provider", p, "--id", "same", "--revision"];
    const result = JSON.parse(run("inspect", [...key, "1", "--json"]));
    assert.equal(result.session.provider, p);
    assert.deepEqual(
      result.session.events.map((e) => e.order),
      [0, 1, 2],
    );
    assert.equal(result.activity.events[0].time, Date.UTC(2026, 0, 1));
    assert.ok(!JSON.stringify(result).includes("hidden"));
    run("inspect", [...key, "2", "--json"], 1);
  }
  assert.match(run("sessions"), /unknown date/i);
  const first = ["--limit", "1", "--json"];
  const { cursor } = JSON.parse(run("sessions", first));
  assert.ok(cursor);
  const next = [...first, "--cursor", cursor];
  assert.equal(JSON.parse(run("sessions", next)).items[0].provider, "codex");
  run("sessions", [...next, "--provider", "codex"], 1);
  save("edited");
  run(
    "inspect",
    ["--provider", "codex", "--id", "unknown", "--revision", "1", "--json"],
    1,
  );
  run("sync");
  run("sessions", next, 1);
  run("sessions", ["--from", "2026-02-30"], 2);
  run("sessions", ["--limit", "0"], 2);
  run("inspect", ["--id", "same"], 2);
});
