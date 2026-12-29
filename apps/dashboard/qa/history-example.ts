import type { EvaluationAttempt } from "@trace-internal/sdk";
import { skillsExample } from "./skill-example.js";

export function historyExample(index = 1, total = 80) {
  const report = skillsExample();
  report.metrics[0].score = report.total = total;
  const startedAt = Date.UTC(2026, 4, 10, 12, index);
  const hash = "a".repeat(64);
  const attempt: EvaluationAttempt = {
    id: "11111111-1111-4111-8111-" + String(index).padStart(12, "0"),
    key: report.key,
    profile: {
      id: report.profileId,
      label: report.profileLabel,
      version: report.profileVersion,
    },
    model: "example-local",
    configHash: hash,
    promptHash: "b".repeat(64),
    source: hash,
    replay: hash,
    correctionScope: hash,
    extractor: "example",
    correctionRevision: 0,
    startedAt,
    finishedAt: startedAt + 500,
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
  };
  return { ...attempt, report, evidenceAvailable: true };
}

import type { RunRecord } from "../src/evaluation.js";
import { evaluationFixture } from "./evaluation-example.js";

export type HistoryCase =
  | "history"
  | "changed-policy"
  | "stale-history"
  | "empty-history";
export function historyView(mode: HistoryCase) {
  const { view } = evaluationFixture("ready");
  const latest = historyExample(3),
    prior = historyExample(1, 50);
  const cancelled: RunRecord = {
    ...historyExample(2),
    report: null,
    scores: null,
    status: "cancelled",
    error: "cancelled",
    evidenceAvailable: false,
  };
  if (mode === "changed-policy") {
    prior.profile = { ...prior.profile, version: "1.0.0" };
    prior.report.profileVersion = prior.profile.version;
    if (prior.scores) prior.scores.profileVersion = prior.profile.version;
    prior.configHash = "c".repeat(64);
    prior.model = "earlier-local";
  }
  if (mode === "stale-history") {
    prior.evidenceAvailable = false;
    prior.report.metrics.forEach((m) => {
      m.evidence = [];
    });
    latest.correctionRevision = latest.report.correctionRevision = 1;
    if (latest.scores) latest.scores.correctionRevision = 1;
  }
  return {
    ...view,
    reports: mode === "empty-history" ? [] : [latest, cancelled, prior],
  };
}
