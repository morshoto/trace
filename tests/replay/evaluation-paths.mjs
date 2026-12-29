import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  localRubric,
  readEvaluations,
  runEvaluation,
  syncSessions,
} from "../../packages/sdk/dist/index.js";

const key = { provider: "codex", id: "codex-normal", revision: 1 };
const source = readFileSync(
  new URL("../../fixtures/synthetic/v1/codex-normal.jsonl", import.meta.url),
);
const prompt = "Check the explicit choice and whether it names a test input.";
const statement = "I chose to test the boundary.";
function metric(id, label, weight, negative, positive) {
  return {
    id,
    label,
    weight,
    scale: { min: 0, max: 100 },
    anchors: [
      { score: 0, criterion: `Missing ${label}`, example: negative },
      { score: 100, criterion: `Explicit ${label}`, example: positive },
    ],
    insufficient: "No choice recorded",
  };
}
const config = JSON.stringify({
  schemaVersion: 1,
  id: "redraw",
  version: "1.0.0",
  label: "Redraw control",
  aggregation: "observed-weight",
  missing: "exclude",
  promptFile: "prompt.md",
  metrics: [
    metric("choice", "Choice", 60, "I left the decision open.", statement),
    metric("detail", "Test input", 40, statement, "I chose to test with zero."),
  ],
});
export const input = {
  sourceBytes: source.length,
  events: 3,
  profileBytes: Buffer.byteLength(config),
  promptBytes: Buffer.byteLength(prompt),
  model: localRubric.model,
};

function check(attempt) {
  assert.equal(attempt.status, "complete");
  assert.equal(attempt.model, localRubric.model);
  assert.deepEqual(attempt.key, key);
  assert.equal(attempt.scores.total, 60);
  assert.equal(attempt.scores.coverage, 1);
  assert.deepEqual(
    attempt.scores.metrics.map((m) => m.score),
    [100, 0],
  );
}

export async function withTrial(path, act) {
  const dir = mkdtempSync(join(tmpdir(), "trace-redraw-"));
  const root = join(dir, "input"),
    cache = join(dir, "cache"),
    file = join(root, "codex-normal.jsonl"),
    profileFile = join(dir, "control.yaml"),
    promptFile = join(dir, "prompt.md");
  const history = () => readEvaluations(cache, root, key);
  try {
    mkdirSync(root);
    writeFileSync(file, source);
    writeFileSync(profileFile, config);
    writeFileSync(
      promptFile,
      path === "reuse" ? `First draft. ${prompt}` : prompt,
    );
    syncSessions(cache, root, () => {});
    if (path !== "fresh") {
      const prime = await runEvaluation(cache, root, key, {
        profileFile,
        evaluator: localRubric,
      });
      check(prime);
      assert.equal(prime.mode, "fresh");
      if (path === "reuse") writeFileSync(promptFile, prompt);
    }
    const before = history();
    const verify = () => {
      const [latest, ...older] = history();
      check(latest);
      if (path === "weights") {
        assert.deepEqual([latest, ...older], before);
        return path;
      }
      assert.deepEqual(older, before);
      assert.equal(latest.mode, path);
      if (before.length) {
        assert.notEqual(latest.id, before[0].id);
        assert.equal(latest.configHash, before[0].configHash);
        assert.equal(
          latest.promptHash === before[0].promptHash,
          path === "cache",
        );
      }
      return latest.mode;
    };
    return await act({
      cache,
      root,
      key,
      profileFile,
      before,
      verify,
      history,
    });
  } finally {
    try {
      assert.deepEqual(readFileSync(file), source);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

// A deliberately non-cooperative local double, timed outside the redraw distributions.
export function delayedCancellation(delay) {
  return withTrial(
    "cache",
    async ({ cache, root, key, profileFile, before, history }) => {
      const controller = new AbortController();
      const started = Promise.withResolvers(),
        release = Promise.withResolvers(),
        finished = Promise.withResolvers();
      const evaluator = {
        mode: "local",
        model: "delayed-double",
        async evaluate(payload, signal) {
          started.resolve(signal);
          await release.promise;
          const result = await localRubric.evaluate(payload);
          finished.resolve();
          return result;
        },
      };
      const pending = runEvaluation(cache, root, key, {
        profileFile,
        evaluator,
        signal: controller.signal,
      });
      const signal = await Promise.race([
        started.promise,
        pending.then(() => {
          throw Error("Double skipped");
        }),
      ]);
      const start = performance.now();
      await wait(delay);
      while (performance.now() - start < delay) await wait(1);
      const cancel = performance.now();
      controller.abort();
      try {
        const stopped = await pending;
        const end = performance.now();
        assert.ok(signal.aborted);
        assert.equal(stopped.status, "cancelled");
        assert.equal(stopped.scores, null);
        assert.deepEqual(history(), [stopped, ...before]);
        release.resolve();
        await finished.promise;
        await wait(0);
        assert.deepEqual(history(), [stopped, ...before]);
        return {
          model: evaluator.model,
          status: stopped.status,
          delayMs: cancel - start,
          cancelMs: end - cancel,
          priorSuccess: true,
          lateIgnored: true,
        };
      } finally {
        release.resolve();
      }
    },
  );
}
