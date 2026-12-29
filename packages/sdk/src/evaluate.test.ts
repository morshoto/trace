import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import {
  type EvaluationPayload,
  localRubric,
  prepareEvaluation,
  syncSessions,
} from "./index.js";

const key = { provider: "codex", id: "codex-normal", revision: 1 } as const;
const other = { provider: "claude", id: "claude-normal", revision: 1 } as const;
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-evaluation-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  for (const k of [key, other])
    copyFileSync(
      new URL(
        "../../../fixtures/synthetic/v1/" + k.id + ".jsonl",
        import.meta.url,
      ),
      join(root, k.id + ".jsonl"),
    );
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  return { root, cache, file: join(root, key.id + ".jsonl"), sync, dir };
}
function fake() {
  return {
    mode: "local" as const,
    model: "local-test",
    evaluate: vi.fn(
      async (payload: EvaluationPayload): Promise<unknown> =>
        localRubric.evaluate(payload),
    ),
  };
}
test("preparation is inert and sends only opaque scoped evidence and rubric on explicit run", async () => {
  const { root, cache, file } = setup(),
    evaluator = fake();
  const bytes = readFileSync(file);
  const request = await prepareEvaluation(cache, root, key, { evaluator });
  expect(evaluator.evaluate).not.toHaveBeenCalled();
  expect(request.extraction).toBe("miss");
  const result = await request.run();
  expect(result).toMatchObject({
    key,
    total: 50,
    observed: 1,
    coverage: 1 / 6,
  });
  expect(
    result.metrics.find((m) => m.id === "decisions")?.evidence,
  ).toMatchObject([{ ...key, event: "line3" }]);
  expect(evaluator.evaluate).toHaveBeenCalledTimes(1);
  const payload = evaluator.evaluate.mock.calls[0][0];
  expect(Object.keys(payload).sort()).toEqual([
    "evidence",
    "metrics",
    "prompt",
  ]);
  expect(payload.evidence).toEqual([
    {
      id: expect.stringMatching(/^[0-9a-f]{64}$/),
      kind: "prompt",
      text: "I chose to test the boundary.",
    },
  ]);
  expect(JSON.stringify(payload)).not.toMatch(
    /codex-normal|claude-normal|Recorded step|We could|\.jsonl/,
  );
  expect(JSON.stringify(payload)).not.toContain(root);
  expect(readFileSync(file)).toEqual(bytes);
  expect(
    (await prepareEvaluation(cache, root, key, { evaluator })).extraction,
  ).toBe("hit");
});
test("unknown, incomplete, stale and unreviewed sources never invoke an evaluator", async () => {
  const { root, cache, file, sync } = setup(),
    evaluator = fake();
  const raw = readFileSync(file, "utf8");
  for (const input of [
    raw.replace("synthetic-1", "other"),
    raw + '{"type":',
    raw.replace("boundary.", "something else."),
  ]) {
    writeFileSync(file, input);
    sync();
    await expect(
      prepareEvaluation(cache, root, key, { evaluator }),
    ).rejects.toThrow();
  }
  await expect(
    prepareEvaluation(cache, root, { ...key, revision: 2 }, { evaluator }),
  ).rejects.toThrow();
  expect(evaluator.evaluate).not.toHaveBeenCalled();
});
test("no implicit provider, remote adapter or fallback after offline failure", async () => {
  const { root, cache } = setup(),
    evaluator = fake();
  for (const bad of [undefined, { ...evaluator, mode: "remote" }])
    await expect(
      prepareEvaluation(cache, root, key, { evaluator: bad as never }),
    ).rejects.toThrow();
  expect(evaluator.evaluate).not.toHaveBeenCalled();
  evaluator.evaluate.mockRejectedValueOnce(Error("OMIT_PROVIDER_BODY"));
  const prepared = await prepareEvaluation(cache, root, key, { evaluator });
  await expect(prepared.run()).rejects.toThrow(/^Local evaluation failed$/);
  expect(evaluator.evaluate).toHaveBeenCalledTimes(1);
});
test("foreign IDs, malformed scores and delayed cancellation cannot produce results", async () => {
  const { root, cache, file } = setup(),
    evaluator = fake();
  await (await prepareEvaluation(cache, root, other, { evaluator })).run();
  const foreign = evaluator.evaluate.mock.calls[0][0].evidence[0].id;
  const request = await prepareEvaluation(cache, root, key, { evaluator });
  for (const value of [
    null,
    [],
    { score: 90 },
    [{ id: "decisions", score: 50, evidence: [foreign] }],
  ]) {
    evaluator.evaluate.mockResolvedValueOnce(value);
    await expect(request.run()).rejects.toThrow();
  }
  evaluator.evaluate.mockImplementationOnce(async (payload) =>
    payload.metrics.map((m) => ({
      id: m.id,
      score: 90,
      explanation: "Claim",
      evidence: [foreign],
    })),
  );
  await expect(request.run()).rejects.toThrow();
  const controller = new AbortController();
  evaluator.evaluate.mockImplementationOnce(async (payload) => {
    controller.abort();
    return localRubric.evaluate(payload);
  });
  await expect(request.run(controller.signal)).rejects.toThrow();
  evaluator.evaluate.mockImplementationOnce(async (payload) => {
    writeFileSync(file, "");
    return localRubric.evaluate(payload);
  });
  await expect(request.run()).rejects.toThrow();
});
test("changing prompt bytes after preparation requires a new request", async () => {
  const { root, cache, dir } = setup(),
    evaluator = fake();
  for (const name of ["team.yaml", "rubric.md"])
    copyFileSync(
      new URL("../../../fixtures/synthetic/profiles/" + name, import.meta.url),
      join(dir, name),
    );
  const request = await prepareEvaluation(cache, root, key, {
    evaluator,
    profileFile: join(dir, "team.yaml"),
  });
  writeFileSync(join(dir, "rubric.md"), "Different");
  await expect(request.run()).rejects.toThrow();
  expect(evaluator.evaluate).not.toHaveBeenCalled();
});
test("validate re-resolves every stored score without another invocation", async () => {
  const { cache, root } = setup(),
    evaluator = fake();
  const request = await prepareEvaluation(cache, root, key, { evaluator });
  const scores = await request.run();
  expect(() => request.validate(structuredClone(scores))).not.toThrow();
  const stale = structuredClone(scores);
  stale.metrics.at(-1)!.evidence[0].item++;
  expect(() => request.validate(stale)).toThrow();
  expect(() => request.validate({ ...scores, total: 100 })).toThrow();
  expect(() => request.validate({ ...scores, key: other })).toThrow();
  expect(evaluator.evaluate).toHaveBeenCalledTimes(1);
});
test("local calibration recognizes direct choices without guessing from quotations or denials", async () => {
  const { cache, root } = setup(),
    evaluator = fake();
  await (await prepareEvaluation(cache, root, key, { evaluator })).run();
  const payload = evaluator.evaluate.mock.calls[0][0];
  for (const [text, score] of [
    ["I chose to compare the outputs.", 50],
    ["I chose not to publish.", null],
    ["They wrote: I chose to compare the outputs.", null],
    ["I chose to skip the test if needed.", null],
  ] as const) {
    payload.evidence[0].text = text;
    expect(await localRubric.evaluate(payload)).toContainEqual(
      expect.objectContaining({ id: "decisions", score }),
    );
  }
});
