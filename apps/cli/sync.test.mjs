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

test("two providers survive partial input, repeated sync and process restart", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "private-source");
  const cache = join(dir, ".trace");
  mkdirSync(root);
  function run(cmd, status = 0, json = true) {
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./dist/index.js", import.meta.url)),
        cmd,
        "--root",
        root,
        "--cache",
        cache,
        ...(json ? ["--json"] : []),
      ],
      { cwd: dir, env: { HOME: dir }, encoding: "utf8" },
    );
    assert.equal(result.status, status);
    assert.ok(!result.stdout.includes(dir) && !result.stderr.includes(dir));
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /private-source|boundary|secret|stack/,
    );
    if (status === 0) assert.equal(result.stderr, "");
    return json ? JSON.parse(result.stdout) : result.stdout;
  }
  assert.deepEqual(run("sync"), { count: 0, warnings: 0 });
  assert.deepEqual(run("sessions"), []);
  for (const provider of ["codex", "claude"]) {
    const file = provider + "-normal.jsonl";
    const raw = readFileSync(
      new URL("../../fixtures/synthetic/v1/" + file, import.meta.url),
      "utf8",
    );
    writeFileSync(join(root, file), raw);
    writeFileSync(join(root, provider + "-duplicate.jsonl"), raw);
  }
  for (let i = 0; i < 2; i++)
    assert.deepEqual(run("sync"), { count: 2, warnings: 0 });
  const rows = run("sessions");
  assert.deepEqual(
    rows.map((r) => [r.provider, r.id, r.revision, r.count]),
    [
      ["claude", "claude-normal", 1, 3],
      ["codex", "codex-normal", 1, 3],
    ],
  );
  assert.match(run("sessions", 0, false), /claude-normal[\s\S]*codex-normal/);
  writeFileSync(join(root, "codex-bad.jsonl"), "secret");
  assert.deepEqual(run("sync", 3), { count: 2, warnings: 1 });
  assert.deepEqual(run("sessions"), rows);
  rmSync(root, { recursive: true });
  mkdirSync(root);
  writeFileSync(join(root, "codex-bad.jsonl"), "secret");
  assert.deepEqual(run("sync", 3), { count: 0, warnings: 1 });
  assert.deepEqual(run("sessions"), rows);
});
