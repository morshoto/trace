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

test("an empty root cannot list or overwrite another root's cache", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = join(dir, "a"),
    b = join(dir, "b"),
    cache = join(dir, "cache");
  mkdirSync(a);
  mkdirSync(b);
  const raw = readFileSync(
    new URL("../../fixtures/synthetic/v1/codex-normal.jsonl", import.meta.url),
  );
  writeFileSync(join(a, "codex-normal.jsonl"), raw);
  function invoke(cmd, root, dest = cache) {
    return spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./dist/index.js", import.meta.url)),
        cmd,
        "--root",
        root,
        "--cache",
        dest,
        "--json",
      ],
      { cwd: dir, env: { HOME: dir }, encoding: "utf8" },
    );
  }
  assert.equal(invoke("sync", a).status, 0);
  const file = join(cache, "index.json");
  const before = readFileSync(file);
  for (const cmd of ["sessions", "sync"]) {
    const result = invoke(cmd, b);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(!result.stderr.includes(dir));
    assert.doesNotMatch(result.stderr, /codex-normal/);
    assert.deepEqual(readFileSync(file), before);
  }
  assert.equal(
    JSON.parse(invoke("sessions", a + "/.").stdout)[0].id,
    "codex-normal",
  );
  const other = join(dir, "other");
  assert.equal(invoke("sync", b, other).status, 0);
  assert.deepEqual(JSON.parse(invoke("sessions", b, other).stdout), []);
  assert.deepEqual(readFileSync(join(a, "codex-normal.jsonl")), raw);
});
