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
  previewEvaluation,
  readEvaluations,
  readSessionEvaluations,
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

test("a pre-cancelled request cannot supersede useful work", async () => {
  const { run, evaluator, history } = setup(),
    gate = delayed();
  evaluator.evaluate.mockImplementationOnce(gate.invoke);
  const earlier = run();
  await gate.started;
  try {
    await expect(run({ signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: "AbortError",
    });
  } finally {
    gate.finish();
  }
  expect((await earlier).status).toBe("complete");
  expect(history()).toHaveLength(1);
});
test("same-key source changes invalidate cached evidence after resync", async () => {
  const { run, history, root, cache, evaluator } = setup();
  const first = await run();
  const file = join(root, key.id + ".jsonl");
  const bytes = readFileSync(file, "utf8");
  writeFileSync(file, bytes.replace('{"type":', '{ "type":'));
  await expect(run()).rejects.toThrow();
  syncSessions(cache, root, () => {});
  const second = await run();
  expect(second.mode).toBe("fresh");
  expect(second.source).not.toBe(first.source);
  expect(evaluator.evaluate).toHaveBeenCalledTimes(2);
  expect(history()).toEqual([second, first]);
});
test("a write interruption before rename never publishes an incomplete success", async () => {
  const { run, cache, history } = setup();
  const first = await run();
  const { renameSync } = await import("node:fs");
  vi.mocked(renameSync)
    .mockImplementationOnce((from, to) => originalRename(from, to))
    .mockImplementationOnce(() => {
      throw Error("OMIT_IO");
    });
  await expect(run({ force: true })).rejects.toThrow(
    "Evaluation history unavailable",
  );
  expect(history()[0]).toMatchObject({ status: "failed", scores: null });
  expect(history()[1]).toEqual(first);
  expect(
    readdirSync(cache).every(
      (name) => !name.endsWith(".tmp") && !name.endsWith(".lock"),
    ),
  ).toBe(true);
});
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});
const { renameSync: originalRename } =
  await vi.importActual<typeof import("node:fs")>("node:fs");

test("confirmation pins all seven inputs before cache lookup or reservation", async () => {
  const { run, evaluator, history } = setup();
  const first = await run();
  const {
    configHash,
    promptHash,
    source,
    replay,
    correctionScope,
    correctionRevision,
    model,
  } = first;
  const expected = {
    configHash,
    promptHash,
    source,
    replay,
    correctionScope,
    correctionRevision,
    model,
  };
  for (const field of Object.keys(expected)) {
    const value =
      field === "correctionRevision"
        ? 1
        : field === "model"
          ? "other"
          : "0".repeat(64);
    for (const force of [true, false]) {
      await expect(
        run({ force, expected: { ...expected, [field]: value } }),
      ).rejects.toThrow("Stale evaluation confirmation");
    }
  }
  expect(history()).toEqual([first]);
  expect((await run({ expected })).mode).toBe("cache");
  expect(evaluator.evaluate).toHaveBeenCalledTimes(1);
});
test("preflight neither warms extraction nor invokes a model", async () => {
  const { cache, root, history, run, evaluator, profileFile } = setup();
  const preview = await previewEvaluation(cache, root, key, {
    evaluator,
    profileFile,
  });
  expect(preview.profile).toEqual({
    id: "garden",
    label: expect.any(String),
    version: expect.any(String),
  });
  expect(history()).toEqual([]);
  expect(evaluator.evaluate).not.toHaveBeenCalled();
  const { payload, ...metadata } = preview;
  expect(payload.evidence).toHaveLength(1);
  const result = await run({ profileFile });
  expect(result).not.toHaveProperty("payload");
  expect(result).toMatchObject({
    ...metadata,
    mode: "fresh",
  });
});

test("session history crosses revisions, never providers or session IDs", async () => {
  const { root, cache, run } = setup();
  const saved = await run();
  const file = join(root, key.id + ".jsonl");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(
      '"cli_version":',
      '"revision":500000,"cli_version":',
    ),
  );
  syncSessions(cache, root, () => {});
  const revision = { ...key, revision: 500000 };
  expect(readEvaluations(cache, root, revision)).toEqual([]);
  expect(readSessionEvaluations(cache, root, revision)).toEqual([saved]);
  expect(
    readSessionEvaluations(cache, root, { ...revision, provider: "claude" }),
  ).toEqual([]);
  expect(
    readSessionEvaluations(cache, root, { ...revision, id: "another" }),
  ).toEqual([]);
});
