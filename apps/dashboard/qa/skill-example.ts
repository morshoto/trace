// Synthetic, already-scored display input only. Nothing here runs an evaluator.
export function skillsExample(
  mode: "partial" | "zero" | "missing" | "long" = "partial",
) {
  const key = { provider: "codex" as const, id: "harbor", revision: 2 };
  const reply = {
    text: "午後",
    evidence: {
      ...key,
      version: 3 as const,
      event: "line9",
      item: 0,
      agent: null,
      option: null,
      start: 0,
      end: 2,
    },
  };
  const score = mode === "missing" ? null : mode === "zero" ? 0 : 80;
  return {
    key,
    profileId: "practice",
    profileVersion: mode === "zero" ? "3.0" : "2.1",
    profileLabel: "Planning · 計画",
    correctionRevision: 0,
    status: score === null ? ("insufficient" as const) : ("complete" as const),
    total: score,
    observed: score === null ? 0 : 1,
    coverage: score === null ? 0 : 0.6,
    metrics: [
      {
        id: "timing",
        label: mode === "long" ? "日程と制約の伝達・".repeat(15) : "日程の明示",
        weight: 60,
        score,
        evidence: score === null ? [] : [reply],
        explanation:
          score === null
            ? ""
            : mode === "zero"
              ? "No exact clock time was specified."
              : "The response specifies a time of day.",
      },
      {
        id: "risk",
        label: "Contingency planning",
        weight: 40,
        score: null,
        evidence: [],
        explanation: "",
      },
    ],
  };
}

import type { EvaluationAttempt } from "@trace-internal/sdk";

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

export type HistoryCase =
  | "history"
  | "changed-policy"
  | "stale-history"
  | "empty-history";
export function historyView(mode: HistoryCase) {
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
    key: latest.key,
    choices: [
      {
        slot: "default" as const,
        profile: latest.profile,
        expected: {
          model: latest.model,
          configHash: latest.configHash,
          promptHash: latest.promptHash,
          correctionScope: latest.correctionScope,
          correctionRevision: latest.correctionRevision,
          source: latest.source,
          replay: latest.replay,
        },
      },
    ],
    reports: mode === "empty-history" ? [] : [latest, cancelled, prior],
  };
}
