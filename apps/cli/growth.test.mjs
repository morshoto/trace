import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as sdk from "@trace-internal/sdk";
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-growth-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  for (const provider of ["codex", "claude"]) {
    const name = provider + "-normal.jsonl";
    const rows = readFileSync(
      new URL("../../fixtures/synthetic/v1/" + name, import.meta.url),
      "utf8",
    )
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    if (provider === "codex") rows[2].timestamp = Date.UTC(2026, 0, 1);
    writeFileSync(
      join(root, name),
      rows.map((r) => JSON.stringify(r)).join("\n"),
    );
  }
  sdk.syncSessions(cache, root, () => {});
  const run = (args, code = 0) => {
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./dist/index.js", import.meta.url)),
        "growth",
        "--root",
        root,
        "--cache",
        cache,
        ...args,
      ],
      { cwd: dir, env: { HOME: dir }, encoding: "utf8", timeout: 10000 },
    );
    assert.equal(result.status, code);
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /I chose|We could|OMIT_|trace-growth-|\.jsonl|explanation|evidence|correctionScope|promptFile/,
    );
    assert.equal(code ? result.stdout : result.stderr, "");
    return result.stdout;
  };
  const evaluate = (provider, extra = {}) =>
    sdk.runEvaluation(
      cache,
      root,
      { provider, id: provider + "-normal", revision: 1 },
      { evaluator: sdk.localRubric, ...extra },
    );
  return { root, cache, run, evaluate };
}
test("CLI and SDK group persisted attempts, expose undated separately and never write on read", async (t) => {
  const { root, cache, run, evaluate } = setup(t);
  const a = await evaluate("codex"),
    b = await evaluate("claude"),
    newer = await evaluate("codex");
  await evaluate("codex", {
    profileFile: fileURLToPath(
      new URL("../../fixtures/synthetic/profiles/team.yaml", import.meta.url),
    ),
  });
  await evaluate("codex", {
    force: true,
    evaluator: {
      ...sdk.localRubric,
      evaluate() {
        throw Error("OMIT_ERROR");
      },
    },
  });
  const files = () =>
    [root, cache].flatMap((base) =>
      readdirSync(base)
        .sort()
        .map((name) => [name, readFileSync(join(base, name))]),
    );
  const before = files();
  const report = JSON.parse(run(["--period", "week", "--json"]));
  assert.deepEqual(report, sdk.readGrowth(cache, root, { period: "week" }));
  assert.equal(report.series.length, 1);
  const [{ periods, undated }] = report.series;
  assert.deepEqual(
    periods.map((p) => [p.start, p.count, p.total]),
    [["2025-12-29", 1, 50]],
  );
  assert.equal(periods[0].points[0].run, newer.id);
  assert.deepEqual(
    undated.map((p) => p.run),
    [b.id],
  );
  assert.equal(report.excluded.failed, 1);
  assert.equal(report.excluded.rerun, 1);
  assert.equal(report.excluded.insufficient, 1);
  assert.equal(report.excluded.undated, 1);
  assert.equal(report.profiles.length, 2);
  const args = [
    "--period",
    "month",
    "--profile",
    a.profile.id,
    "--from",
    "2026-01-01",
    "--to",
    "2026-01-01",
  ];
  assert.match(run(args), /2026-01-01\s+1\s+50/);
  const filtered = JSON.parse(run([...args, "--json"]));
  assert.equal(filtered.excluded.profile, 1);
  assert.equal(filtered.series[0].undated.length, 1);
  assert.deepEqual(files(), before);
  const file = join(root, "codex-normal.jsonl");
  const revised = readFileSync(file, "utf8")
    .replace('"cli_version":', '"revision":2,"cli_version":')
    .replace(String(Date.UTC(2026, 0, 1)), String(Date.UTC(2026, 1, 1)));
  writeFileSync(file, revised);
  run(["--period", "month"], 1);
  sdk.syncSessions(cache, root, () => {});
  const after = JSON.parse(run(["--period", "month", "--json"])).series[0]
    .periods[0];
  assert.equal(after.start, "2026-02-01");
  assert.deepEqual(after.points[0].key, newer.key);
  assert.deepEqual(after.points[0].activityKey, { ...newer.key, revision: 2 });
});
test("growth rejects invalid filters and damaged history without leaking paths", async (t) => {
  const { cache, run, evaluate } = setup(t);
  for (const args of [
    [],
    ["--period", "day"],
    ["--period", "week", "--from", "2025-02-29"],
    ["--period", "month", "--period", "week"],
    ["--period", "week", "--profile", "OMIT_PATH.md"],
    ["--period", "month", "--remote"],
  ])
    run(args, 2);
  await evaluate("codex");
  const file = join(
    cache,
    readdirSync(cache).find((f) => f.startsWith("evaluations-")),
  );
  writeFileSync(file, "OMIT_DAMAGED");
  run(["--period", "month", "--json"], 1);
  assert.equal(readFileSync(file, "utf8"), "OMIT_DAMAGED");
});
