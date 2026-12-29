import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("stats exposes only indexed aggregates and recent metadata", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-stats-"));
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
      { cwd: dir, env: { HOME: dir }, encoding: "utf8" },
    );
    assert.equal(result.status, status);
    assert.ok(!(result.stdout + result.stderr).includes(dir));
    assert.doesNotMatch(result.stdout + result.stderr, /EXCLUDED|\.jsonl/);
    if (status) assert.equal(result.stdout, "");
    else assert.equal(result.stderr, "");
    return result.stdout;
  }
  const file = join(root, "codex-example.jsonl");
  const rows = [
    {
      type: "session_meta",
      payload: { id: "sample", cli_version: "synthetic-1" },
    },
    {
      type: "event_msg",
      timestamp: 0,
      payload: { type: "agent_message", message: "EXCLUDED" },
    },
    {
      type: "event_msg",
      payload: {
        type: "token_count",
        info: { total_token_usage: { total_tokens: 0 } },
      },
    },
  ];
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n"));
  run("sync");
  const args = [
    "--provider",
    "codex",
    "--from",
    "1970-01-01",
    "--to",
    "1970-01-01",
  ];
  assert.deepEqual(JSON.parse(run("stats", [...args, "--json"])), {
    sessions: 1,
    observedSessions: 1,
    events: 1,
    unknownDates: 0,
    tokens: 0,
    daily: [{ date: "1970-01-01", events: 1, tokens: 0 }],
    recent: [
      {
        provider: "codex",
        id: "sample",
        revision: 1,
        count: 1,
        startedAt: 0,
        lastActivity: 0,
      },
    ],
  });
  assert.match(run("stats", args), /1970-01-01\t1\t0/);
  assert.match(run("stats", ["--provider", "claude"]), /Tokens: unknown/);
  for (const invalid of [
    ["--keyword", "EXCLUDED"],
    ["--provider", "bad"],
    ["--from", "2026-02-31"],
  ])
    run("stats", invalid, 2);
  writeFileSync(file, "changed");
  run("stats", ["--json"], 1);
});
