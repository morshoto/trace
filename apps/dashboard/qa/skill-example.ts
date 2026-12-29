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
