import { defaultProfile } from "@trace-internal/sdk/profile";
import type { SkillReport } from "../src/skills.js";
import type {
  Action,
  Choice,
  EvaluationClient,
  EvaluationView,
  RunRecord,
} from "../src/evaluation.js";
import { skillsExample } from "./skill-example.js";
function scoped(
  view: EvaluationView,
  action: Extract<Action, { type: "preview" }>,
): EvaluationView {
  const choice = view.choices.find((c) => c.slot === action.slot);
  if (!choice) throw Error();
  const remote = action.evaluator === "codex";
  return {
    ...view,
    preview: {
      job: action.job,
      slot: action.slot,
      evaluator: action.evaluator,
      expected: {
        ...choice.expected,
        model: remote ? "synthetic-model" : choice.expected.model,
      },
      destination: remote ? "synthetic.invalid" : "local",
      payload: {
        prompt: "Review the choice",
        metrics: [],
        evidence: [
          { id: "one", kind: "message", text: "確認します · I will check." },
        ],
      },
    },
  };
}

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
    startedAt: Date.UTC(2026, 4, 10, 12),
    finishedAt: Date.UTC(2026, 4, 10, 12) + 1,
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
    eligibility: {
      version: 1,
      key,
      tier: "supported",
      reason: "partial",
      eligible: 1,
      total: 2,
      excluded: { tool: 1 },
    },
    codex: true,
    reports: [previous],
  };
  const calls: Action["type"][] = [];
  let finish = () => {};
  const client: EvaluationClient = async (_, action) => {
    calls.push(action.type);
    if (action.type === "preview")
      return { ok: true, value: scoped(view, action) };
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
      return { ok: true, value: { ...view, resultId: previous.id } };
    }
    if (action.type === "progress")
      return { ok: true, value: { ...view, stage: "running" } };
    return { ok: true, value: view };
  };
  return { client, calls, view, finish: () => finish() };
}

// Mirrors the public normal-session fixture and its deterministic local score.
export function normalEvaluation(
  mode: "ready" | "complete" | "failed" | "pending",
) {
  const fixture = evaluationFixture("ready");
  const key = { provider: "codex" as const, id: "codex-normal", revision: 1 };
  const { choices, reports } = fixture.view;
  choices[1].profile = {
    label: "庭のレビュー",
    id: "garden",
    version: "1.2.0",
  };
  const selected = choices[0];
  const text = "I chose to test the boundary.";
  const entry = reports[0];
  const report: SkillReport = {
    key,
    profileId: selected.profile.id,
    profileLabel: selected.profile.label,
    profileVersion: selected.profile.version,
    correctionRevision: 0,
    status: "complete",
    observed: 1,
    total: 50,
    coverage: 1 / 6,
    metrics: defaultProfile().metrics.map(({ id, label, weight }) => {
      const scored = id === "decisions";
      return {
        id,
        label,
        weight,
        score: scored ? 50 : null,
        explanation: scored
          ? "An explicit choice is recorded. No rationale or validation is inferred."
          : "No unique match for this local rubric.",
        evidence: scored
          ? [
              {
                text,
                evidence: {
                  ...key,
                  version: 3,
                  event: "line3",
                  agent: null,
                  item: 0,
                  start: 0,
                  end: text.length,
                  option: null,
                },
              },
            ]
          : [],
      };
    }),
  };
  const record: RunRecord = {
    ...entry,
    ...selected.expected,
    key,
    profile: selected.profile,
    report,
    scores: {
      ...report,
      metrics: report.metrics.map((m) => ({
        ...m,
        evidence: m.evidence.map((c) => c.evidence),
      })),
    },
  };
  const view: EvaluationView = {
    key,
    choices,
    reports: [record],
    codex: false,
    eligibility: {
      version: 1,
      key,
      tier: "supported",
      reason: "partial",
      eligible: 1,
      total: 3,
      excluded: { assistant: 2 },
    },
  };
  const initial = { ...view, reports: mode === "ready" ? [] : [record] };
  let release: () => void = () => {};
  const client: EvaluationClient = async (_, action) => {
    switch (action.type) {
      case "preview": {
        const value = scoped(initial, action);
        if (value.preview && action.slot === "team")
          value.preview.payload = {
            prompt:
              "# 観察できる行動\n\nUse only cited developer actions. Leave unsupported scores missing.\n",
            metrics: [
              {
                id: "validation",
                label: "検証 / Validation",
                scale: { min: 0, max: 100 },
                anchors: [
                  {
                    score: 0,
                    criterion: "An explicit decision to skip a required check",
                    example: "I skipped the test despite the known failure.",
                  },
                  {
                    score: 100,
                    criterion:
                      "A developer checks a prediction against an observed outcome",
                    example:
                      "I verified both predicted outputs and recorded the difference.",
                  },
                ],
                insufficient: "An assistant suggested running a check.",
              },
              {
                id: "risk",
                label: "リスク",
                scale: { min: 0, max: 100 },
                anchors: [
                  {
                    score: 0,
                    criterion: "An identified hazard is explicitly ignored",
                    example: "I chose to ignore the known overwrite risk.",
                  },
                  {
                    score: 100,
                    criterion: "A safeguard is checked against the hazard",
                    example: "I tested the backup before replacing the file.",
                  },
                ],
                insufficient: "Only a tool count is available.",
              },
            ],
            evidence: [
              {
                id: "003e1a646e4a685e3fe366cee4aff9d1a797f167282eff81baa67d2b450c9476",
                kind: "prompt",
                text: "I chose to test the boundary.",
              },
            ],
          };
        return { ok: true, value };
      }
      case "dismiss":
      case "open":
        return { ok: true, value: initial };
      case "progress":
        return { ok: true, value: { ...view, stage: "running" } };
      case "run":
        if (mode === "pending") {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          const cancelled: RunRecord = {
            ...record,
            id: "6a246cd2-ca75-4566-8660-000000000003",
            status: "cancelled",
            error: "cancelled",
            scores: null,
            report: null,
            evidenceAvailable: false,
          };
          return {
            ok: true,
            value: {
              ...view,
              reports: [cancelled, record],
              resultId: cancelled.id,
            },
          };
        }
        if (mode === "failed") return { ok: false, error: "failed" };
        return { ok: true, value: { ...view, resultId: record.id } };
      case "cancel":
        release();
        return { ok: true, value: view };
      case "weights": {
        const redraw = structuredClone(report);
        for (const m of redraw.metrics) m.weight = action.weights[m.id];
        redraw.coverage =
          action.weights.decisions /
          Object.values(action.weights).reduce((a, b) => a + b, 0);
        return { ok: true, value: { ...view, redraw } };
      }
    }
  };
  return { key, client };
}
