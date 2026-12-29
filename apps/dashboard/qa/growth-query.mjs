import assert from "node:assert/strict";
import test from "node:test";
import { evaluationSession, normal } from "./evaluation-fixture.mjs";
import {
  localRubric,
  readEvaluations,
  runEvaluation,
  syncSessions,
} from "../../../packages/sdk/dist/index.js";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { appendFileSync } from "node:fs";
test("offline worker growth matches CLI and rejects stale or invalid inputs", async (t) => {
  const { cache, root, page, dir } = await evaluationSession(t);
  await runEvaluation(cache, root, normal, { evaluator: localRubric });
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url)),
      "growth",
      "--period",
      "month",
      "--root",
      root,
      "--cache",
      cache,
      "--json",
    ],
    { cwd: dir, env: { HOME: dir }, encoding: "utf8" },
  );
  const read = (query) =>
    page.evaluate((q) => window.traceLocal.growth(q), query);
  const query = { period: "month" };
  const actual = await read(query);
  assert.equal(result.status, 0);
  assert.deepEqual(actual, { ok: true, value: JSON.parse(result.stdout) });
  assert.equal(actual.value.series[0].undated.length, 1);
  assert.equal(readEvaluations(cache, root, normal).length, 1);
  for (const q of [
    { period: "day" },
    { ...query, from: "2025-02-29" },
    { ...query, root: "OMIT_PATH" },
  ])
    assert.deepEqual(await read(q), { ok: false, error: "invalid" });
  appendFileSync(join(root, "codex-normal.jsonl"), "\n");
  syncSessions(cache, root, () => {});
  assert.deepEqual(await read(query), { ok: false, error: "stale" });
});
