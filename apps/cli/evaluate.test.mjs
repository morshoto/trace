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
  return { file, run, root, cache: join(dir, ".trace") };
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

test("history retains previous scores after restart, failure and supersession", async (t) => {
  const { cache, root, run } = setup(t);
  const { runEvaluation, localRubric } = await import("@trace-internal/sdk");
  const selected = { provider: "codex", id: "codex-normal", revision: 1 };
  const list = () => {
    const result = run("history", ...key, "--json");
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(
      result.stdout,
      /trace-eval-cli-|I chose|OMIT_|"prompt":/,
    );
    return JSON.parse(result.stdout).attempts;
  };
  assert.deepEqual(list(), []);
  for (const arg of ["--force", "--profile", "--evaluator"])
    assert.equal(
      run("history", ...key, arg, ...(arg === "--force" ? [] : ["other"]))
        .status,
      2,
    );
  const launch = (...flags) => {
    const result = run("evaluate", ...key, ...local, "--json", ...flags);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const first = launch();
  assert.equal(first.mode, "fresh");
  assert.equal(launch().mode, "cache");
  assert.equal(launch("--force").mode, "reuse");
  const execute = (evaluate) =>
    runEvaluation(cache, root, selected, {
      evaluator: { ...localRubric, evaluate },
      force: true,
    });
  await execute(async () => {
    throw Error("OMIT_FAILURE");
  });
  const failed = list();
  assert.deepEqual(
    failed.map((x) => x.status),
    ["failed", "complete", "complete", "complete"],
  );
  assert.deepEqual(failed.at(-1), first);
  assert.match(run("history", ...key).stdout, /failed[\s\S]+complete.*50/);
  let newer;
  const late = await execute(async (payload) => {
    newer = launch("--force");
    return localRubric.evaluate(payload);
  });
  assert.equal(late.status, "superseded");
  assert.deepEqual(list(), [newer, late, ...failed]);
});
test("eligibility preview reports coverage without creating a run", (t) => {
  const { run } = setup(t);
  const preview = run("evaluate", ...key, "--eligibility", "--json");
  assert.equal(preview.status, 0);
  const policy = JSON.parse(preview.stdout);
  assert.equal(policy.version, 1);
  assert.equal(policy.eligible, 1);
  assert.equal(policy.tier, "supported");
  assert.deepEqual(
    JSON.parse(run("history", ...key, "--json").stdout).attempts,
    [],
  );
});
test("private preview is explicit and Codex is disabled by default", (t) => {
  const { run } = setup(t);
  const result = run("evaluate", ...key, ...local, "--preview", "--json");
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).payload.evidence.length, 1);
  assert.equal(
    run("evaluate", ...key, "--evaluator", "codex", "--preview", "--json")
      .status,
    1,
  );
  assert.deepEqual(
    JSON.parse(run("history", ...key, "--json").stdout).attempts,
    [],
  );
});
