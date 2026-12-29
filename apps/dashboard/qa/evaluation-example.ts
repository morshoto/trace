import type {
  Action,
  Choice,
  EvaluationClient,
  EvaluationView,
  RunRecord,
} from "../src/evaluation.js";
import { skillsExample } from "./skill-example.js";
export function evaluationFixture(mode: "ready" | "failed" | "pending") {
  const report = skillsExample();
  const key = report.key;
  const expected = {
    model: "local-rubric-v1",
    configHash: "a".repeat(64),
    promptHash: "b".repeat(64),
    source: "c".repeat(64),
    replay: "d".repeat(64),
    correctionScope: "e".repeat(64),
    correctionRevision: 0,
  };
  const team: Choice = {
    slot: "team",
    profile: {
      id: report.profileId,
      label: report.profileLabel,
      version: report.profileVersion,
    },
    expected,
  };
  const builtIn: Choice = {
    slot: "default",
    profile: { id: "trace-default", label: "Trace default", version: "1.0.0" },
    expected: { ...expected, configHash: "f".repeat(64) },
  };
  const previous: RunRecord = {
    id: "6a246cd2-ca75-4566-8660-000000000002",
    key,
    profile: team.profile,
    ...expected,
    extractor: "synthetic",
    startedAt: 100,
    finishedAt: 101,
    status: "complete",
    mode: "fresh",
    error: null,
    scores: {
      ...report,
      metrics: report.metrics.map((m) => ({
        ...m,
        evidence: m.evidence.map((c) => c.evidence),
      })),
    },
    report,
    evidenceAvailable: true,
  };
  const view: EvaluationView = {
    key,
    choices: [builtIn, team],
    reports: [previous],
  };
  const calls: Action["type"][] = [];
  let finish = () => {};
  const client: EvaluationClient = async (_, action) => {
    calls.push(action.type);
    if (action.type === "weights") {
      const redraw = structuredClone(report);
      for (const metric of redraw.metrics)
        metric.weight = action.weights[metric.id];
      redraw.coverage =
        action.weights.timing / (action.weights.timing + action.weights.risk);
      return { ok: true, value: { ...view, redraw } };
    }
    if (action.type === "run") {
      if (mode === "pending")
        await new Promise<void>((r) => {
          finish = r;
        });
      if (mode === "failed") return { ok: false, error: "failed" };
return {ok:true,value:{...view,resultId:previous.id}}
    }
    if (action.type === "progress")
      return { ok: true, value: { ...view, stage: "running" } };
    return { ok: true, value: view };
  };
  return { client, calls, view, finish: () => finish() };
}
