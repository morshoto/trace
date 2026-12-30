import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test, expect, vi, onTestFinished } from "vitest";
import {
  createSessionBrowser,
  syncSessions,
  readSessionEvaluations,
  localRubric,
  type EvaluationPayload,
} from "@trace-internal/sdk";
import { evaluationWorker } from "./evaluation-worker.js";
import type { Action } from "./evaluation.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const a = { provider: "codex", id: "codex-normal", revision: 1 } as const;
const b = { provider: "claude", id: "claude-normal", revision: 1 } as const;
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-scope-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, "cache");
  mkdirSync(root);
  for (const key of [a, b])
    copyFileSync(
      new URL(
        "../../../fixtures/synthetic/v1/" + key.id + ".jsonl",
        import.meta.url,
      ),
      join(root, key.id + ".jsonl"),
    );
  for (const file of ["team.yaml", "rubric.md"])
    copyFileSync(
      new URL("../../../fixtures/synthetic/profiles/" + file, import.meta.url),
      join(dir, file),
    );
  syncSessions(cache, root, () => {});
  const model = "gpt-5.3-codex";
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const payload: EvaluationPayload = JSON.parse(
      JSON.parse(String(init.body)).input,
    );
    const rows = payload.metrics.map(({ id }) => ({
      id,
      score: 75,
      evidence: [payload.evidence[0].id],
      explanation: "Observed",
    }));
    return Response.json({
      model,
      status: "completed",
      output: [
        {
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: JSON.stringify({ rows }) }],
        },
      ],
    });
  });
  vi.stubGlobal("fetch", send);
  vi.stubEnv("TRACE_CODEX_API_KEY", "synthetic");
  vi.stubEnv("TRACE_CODEX_MODEL", model);
  vi.stubEnv("TRACE_CODEX_POLICY", "allow");
  const local = vi.fn(localRubric.evaluate);
  const client = evaluationWorker(
    cache,
    root,
    createSessionBrowser(cache, root).inspect,
    join(dir, "team.yaml"),
    { ...localRubric, evaluate: local },
  );
  async function preview() {
    const request = {
      slot: "team",
      evaluator: "codex",
      job: crypto.randomUUID(),
    } as const;
    const result = await client(a, { type: "preview", ...request });
    if (!result.ok || !result.value.preview)
      throw Error("Missing scoped preview");
    expect(result.value.preview).not.toHaveProperty("confirmation");
    expect(result.value.preview.payload.evidence).toHaveLength(1);
    const run: Action = {
      type: "run",
      ...request,
      expected: result.value.preview.expected,
    };
    return { run, scope: result.value.preview };
  }
  return {
    client,
    preview,
    send,
    local,
    history: (key: typeof a | typeof b) =>
      readSessionEvaluations(cache, root, key),
    dir,
  };
}
test("worker consumes only the reviewed A request and keeps confirmation private", async () => {
  const { client, preview, send, local, history } = setup();
  const opened = await client(a, { type: "open" });
  expect(opened).toMatchObject({
    ok: true,
    value: {
      eligibility: { eligible: 1, total: 3, excluded: { assistant: 2 } },
      codex: true,
    },
  });
  const { run, scope } = await preview();
  expect(send).not.toHaveBeenCalled();
  expect((await client(a, run)).ok).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toBe(scope.destination);
  expect(
    JSON.parse(JSON.parse(String(send.mock.calls[0][1].body)).input),
  ).toEqual(scope.payload);
  expect((await client(a, run)).ok).toBe(false);
  expect(local).not.toHaveBeenCalled();
  expect(history(a)).toHaveLength(1);
  expect(history(b)).toEqual([]);
});
test("dismissal, navigation, stale input and evaluator swaps revoke previews", async () => {
  const { client, preview, send, local, history, dir } = setup();
  const first = await preview();
  await client(a, { type: "dismiss", job: first.run.job });
  expect((await client(a, first.run)).ok).toBe(false);
  const second = await preview();
  await client(b, { type: "open" });
  expect((await client(a, second.run)).ok).toBe(false);
  const third = await preview();
  expect((await client(a, { ...third.run, evaluator: "local" })).ok).toBe(
    false,
  );
  expect((await client(a, third.run)).ok).toBe(false);
  const stale = await preview();
  appendFileSync(join(dir, "rubric.md"), "Changed criterion.");
  expect((await client(a, stale.run)).ok).toBe(false);
  vi.stubEnv("TRACE_CODEX_POLICY", "");
  expect(await client(a, { type: "open" })).toMatchObject({
    ok: true,
    value: { codex: false },
  });
  expect(
    (
      await client(a, {
        type: "preview",
        job: crypto.randomUUID(),
        slot: "team",
        evaluator: "codex",
      })
    ).ok,
  ).toBe(false);
  expect(send).not.toHaveBeenCalled();
  expect(local).not.toHaveBeenCalled();
  expect(history(b)).toEqual([]);
});
