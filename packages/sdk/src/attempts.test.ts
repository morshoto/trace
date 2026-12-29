import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import {
  type EvaluationPayload,
  localRubric,
  readEvaluations,
  runEvaluation,
  syncSessions,
} from "./index.js";

const key = { provider: "codex", id: "codex-normal", revision: 1 } as const;
const other = { provider: "claude", id: "claude-normal", revision: 1 } as const;
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-attempts-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  for (const k of [key, other])
    copyFileSync(
      new URL(
        "../../../fixtures/synthetic/v1/" + k.id + ".jsonl",
        import.meta.url,
      ),
      join(root, k.id + ".jsonl"),
    );
  for (const name of ["team.yaml", "rubric.md"])
    copyFileSync(
      new URL("../../../fixtures/synthetic/profiles/" + name, import.meta.url),
      join(dir, name),
    );
  syncSessions(cache, root, () => {});
  const evaluator = {
    mode: "local" as const,
    model: "local-a",
    evaluate: vi.fn(
      async (p: EvaluationPayload): Promise<unknown> => localRubric.evaluate(p),
    ),
  };
  const run = (extra: Partial<Parameters<typeof runEvaluation>[3]> = {}) =>
    runEvaluation(cache, root, key, { evaluator, ...extra });
  const history = () => readEvaluations(cache, root, key);
  return {
    dir,
    root,
    cache,
    run,
    history,
    evaluator,
    profileFile: join(dir, "team.yaml"),
  };
}

test("scope, evidence reuse and exact cache hits survive later failed attempts", async () => {
  const { run, history, evaluator, root, cache, profileFile, dir } = setup();
  const stages: string[] = [];
  const first = await run({ onProgress: (stage) => stages.push(stage) });
  expect(stages).toEqual(["preparing", "running", "saving"]);
  expect(first).toMatchObject({
    status: "complete",
    key,
    mode: "fresh",
    model: "local-a",
    correctionRevision: 0,
    scores: { total: 50 },
  });
  expect(await run()).toMatchObject({ mode: "cache", scores: first.scores });
  expect(evaluator.evaluate).toHaveBeenCalledTimes(1);
  const team = await run({ profileFile });
  expect(team).toMatchObject({
    mode: "reuse",
    status: "insufficient",
    scores: { total: null },
  });
  writeFileSync(join(dir, "rubric.md"), "OMIT_PROMPT");
  const changed = await run({ profileFile });
  expect(changed.mode).toBe("reuse");
  expect(changed.promptHash).not.toBe(team.promptHash);
  expect(changed.configHash).toBe(team.configHash);
  evaluator.model = "local-b";
  expect((await run()).mode).toBe("reuse");
  evaluator.evaluate.mockRejectedValueOnce(Error("OMIT_FAILURE"));
  const failed = await run({ force: true });
  expect(failed).toMatchObject({
    status: "failed",
    error: "failed",
    scores: null,
  });
  expect(history()[0]).toEqual(failed);
  expect(history().at(-1)).toEqual(first);
  expect(new Set(history().map((r) => r.id)).size).toBe(6);
  expect(JSON.stringify(history())).not.toMatch(
    /OMIT_|promptFile|\.jsonl|recorded action matches a rubric example/i,
  );
  expect(readEvaluations(cache, root, other)).toEqual([]);
  expect(readEvaluations(cache, root, { ...key, revision: 2 })).toEqual([]);
});
function delayed() {
  let start!: () => void, finish!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const waiting = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return {
    started,
    finish,
    async invoke(payload: EvaluationPayload) {
      start();
      await waiting;
      return localRubric.evaluate(payload);
    },
  };
}
test("abort resolves even when the evaluator ignores its signal and finishes late", async () => {
  const { evaluator, run, history } = setup();
  const good = await run();
  const gate = delayed(),
    controller = new AbortController();
  evaluator.evaluate.mockImplementationOnce(gate.invoke);
  const pending = run({ force: true, signal: controller.signal });
  await gate.started;
  expect(history()[0].status).toBe("running");
  controller.abort();
  const cancelled = await pending;
  expect(cancelled).toMatchObject({ status: "cancelled", scores: null });
  gate.finish();
  await new Promise((resolve) => setImmediate(resolve));
  expect(history()).toEqual([cancelled, good]);
});
test("a newer run wins in the same scope and never affects another session", async () => {
  const { cache, root, evaluator, run, history } = setup(),
    gate = delayed();
  evaluator.evaluate.mockImplementationOnce(gate.invoke);
  const earlier = run();
  await gate.started;
  const separate = await runEvaluation(cache, root, other, { evaluator });
  expect(history()[0].status).toBe("running");
  const newer = await run();
  gate.finish();
  const late = await earlier;
  expect(late).toMatchObject({ status: "superseded", scores: null });
  expect(newer.status).toBe("complete");
  expect(history()).toEqual([newer, late]);
  expect(readEvaluations(cache, root, other)).toEqual([separate]);
});
test("a changed prompt or a cancellation at publication cannot replace a prior success", async () => {
  const { run, dir, history, profileFile } = setup();
  const good = await run();
  const stale = await run({
    profileFile,
    onProgress: (stage) => {
      if (stage === "saving")
        writeFileSync(join(dir, "rubric.md"), "OMIT_CHANGED");
    },
  });
  expect(stale).toMatchObject({
    status: "failed",
    error: "stale",
    scores: null,
  });
  const controller = new AbortController();
  const cancelled = await run({
    signal: controller.signal,
    onProgress: (stage) => {
      if (stage === "saving") controller.abort();
    },
  });
  expect(cancelled.status).toBe("cancelled");
  expect(history()).toEqual([cancelled, stale, good]);
});
test("a failed atomic replacement preserves the last published snapshot", async () => {
  const { run, cache, history } = setup();
  const first = await run();
  const file = join(
    cache,
    readdirSync(cache).find((f) => f.startsWith("evaluations-"))!,
  );
  const bytes = readFileSync(file);
  writeFileSync(file + ".lock", "");
  await expect(run({ force: true })).rejects.toThrow(
    "Evaluation history unavailable",
  );
  expect(readFileSync(file)).toEqual(bytes);
  expect(history()).toEqual([first]);
  rmSync(file + ".lock");
  writeFileSync(file, "{}");
  expect(() => history()).toThrow("Evaluation history unavailable");
  await expect(run()).rejects.toThrow("Evaluation history unavailable");
});
