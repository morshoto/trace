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
import {
  createSessionBrowser,
  localRubric,
  readSessionEvaluations,
  runEvaluation,
  syncSessions,
} from "@trace-internal/sdk";
import { expect, onTestFinished, test, vi } from "vitest";
import { evaluationWorker } from "./evaluation-worker.js";

test("reopening shows persisted attempts, with no inference or retargeted citations after resync", async () => {
  const dir = mkdtempSync(join(tmpdir(), "trace-map-history-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const key = { provider: "codex" as const, id: "codex-normal", revision: 1 };
  const file = join(root, key.id + ".jsonl");
  copyFileSync(
    new URL(
      "../../../fixtures/synthetic/v1/codex-normal.jsonl",
      import.meta.url,
    ),
    file,
  );
  syncSessions(cache, root, () => {});
  const evaluator = { ...localRubric, evaluate: vi.fn(localRubric.evaluate) };
  const saved = await runEvaluation(cache, root, key, { evaluator });
  const open = (revision: number) =>
    evaluationWorker(
      cache,
      root,
      createSessionBrowser(cache, root).inspect,
      undefined,
      evaluator,
    )({ ...key, revision }, { type: "open" });
  const live = await open(1);
  expect(live).toMatchObject({
    ok: true,
    value: {
      reports: [
        { id: saved.id, evidenceAvailable: true, report: { total: 50 } },
      ],
    },
  });
  const updated = readFileSync(file, "utf8").replace(
    '"cli_version":',
    '"revision":2,"cli_version":',
  );
  writeFileSync(file, updated);
  syncSessions(cache, root, () => {});
  const result = await open(2);
  if (!result.ok) throw Error("Could not reopen the updated fixture");
  expect(result.value.choices).toEqual([]);
  expect(result.value.reports).toHaveLength(1);
  const [historical] = result.value.reports;
  expect(historical).toMatchObject({
    key,
    id: saved.id,
    evidenceAvailable: false,
    report: { key, total: 50 },
  });
  expect(historical.report?.metrics.flatMap((m) => m.evidence)).toEqual([]);
  expect(evaluator.evaluate).toHaveBeenCalledTimes(1);
  expect(readSessionEvaluations(cache, root, key)).toEqual([saved]);
  expect(readFileSync(file, "utf8")).toBe(updated);
});
