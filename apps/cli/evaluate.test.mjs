import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const key = ["--provider", "codex", "--id", "codex-normal", "--revision", "1"];
const local = ["--evaluator", "local-rubric-v1"];
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-eval-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    file = join(root, "codex-normal.jsonl");
  mkdirSync(root);
  copyFileSync(
    new URL("../../fixtures/synthetic/v1/codex-normal.jsonl", import.meta.url),
    file,
  );
  const run = (command, ...args) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./dist/index.js", import.meta.url)),
        command,
        "--root",
        root,
        "--cache",
        join(dir, ".trace"),
        ...args,
      ],
      { encoding: "utf8", cwd: dir, env: { HOME: dir }, timeout: 10000 },
    );
  assert.equal(run("sync").status, 0);
  return { file, run };
}
test("evaluate selects one session and profile offline without echoing inputs", (t) => {
  const { file, run } = setup(t);
  const before = readFileSync(file);
  const result = run("evaluate", ...key, ...local, "--json");
  assert.equal(result.status, 0, result.stderr);
  const { model, configHash, promptHash, scores } = JSON.parse(result.stdout);
  assert.equal(model, local[1]);
  for (const hash of [configHash, promptHash])
    assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(scores.total, 50);
  assert.equal(scores.observed, 1);
  assert.equal(scores.coverage, 1 / 6);
  assert.doesNotMatch(result.stdout, /I chose|trace-eval-cli-/);
  const profile = fileURLToPath(
    new URL("../../fixtures/synthetic/profiles/team.yaml", import.meta.url),
  );
  const other = run(
    "evaluate",
    ...key,
    ...local,
    "--profile",
    profile,
    "--json",
  );
  assert.equal(other.status, 0, other.stderr);
  const custom = JSON.parse(other.stdout);
  assert.equal(custom.scores.profileId, "garden");
  assert.equal(custom.scores.total, null);
  assert.notEqual(custom.promptHash, promptHash);
  assert.match(
    run("evaluate", ...key, ...local).stdout,
    /local-rubric-v1.*50.*1\/6/,
  );
  assert.deepEqual(readFileSync(file), before);
});
test("evaluate rejects ambiguous, remote and stale requests without echoing values", (t) => {
  const { run } = setup(t);
  for (const args of [
    [],
    ["--evaluator", "private-destination"],
    [...local, "--remote"],
    [...local, ...local],
    [...local, "--profile", ""],
  ]) {
    const result = run("evaluate", ...key, ...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.doesNotMatch(result.stderr, /private-destination|trace-eval-cli-/);
  }
  const stale = run("evaluate", ...key.slice(0, -1), "2", ...local);
  assert.equal(stale.status, 1);
  assert.equal(stale.stdout, "");
  assert.doesNotMatch(stale.stderr, /codex-normal|trace-eval-cli-/);
});
