import type {
  GrowthReport,
  GrowthQuery,
  GrowthPoint,
} from "@trace-internal/sdk";

const excluded = {
  failed: 0,
  cancelled: 0,
  superseded: 0,
  running: 0,
  insufficient: 0,
  rerun: 1,
  undated: 1,
  outsideRange: 0,
  profile: 0,
  incompatible: 0,
};
const profile = { id: "garden", label: "Garden", version: "1.0.0" };
function point(id: string, score: number, date: string | null): GrowthPoint {
  const key = { id, provider: "claude" as const, revision: 5 };
  return {
    key,
    activityKey: { ...key, revision: 6 },
    run: id,
    lastActivity: date ? Date.parse(date) : null,
    total: score,
    metrics: [
      { id: "design", score },
      { id: "review", score: null },
    ],
  };
}
export function example({ period }: GrowthQuery): GrowthReport {
  const dates =
    period === "week"
      ? ["2025-12-29", "2026-01-05", "2026-01-12", "2026-02-02"]
      : ["2026-01-01", "2026-02-01"];
  const periods = dates.map((start, i) => {
    const points =
      period === "week"
        ? i === 0
          ? [point("shared", 0, "2026-01-02")]
          : i === 1
            ? [point("alpha", 40, start), point("beta", 60, start)]
            : i === 2
              ? [point("gamma", 75, start)]
              : [point("delta", 90, start)]
        : i === 0
          ? [
              point("shared", 0, "2026-01-02"),
              point("alpha", 40, "2026-01-05"),
              point("beta", 60, "2026-01-05"),
              point("gamma", 75, "2026-01-12"),
            ]
          : [point("delta", 90, start)];
    const total = points.reduce((s, p) => s + p.total, 0) / points.length;
    return {
      start,
      points,
      count: points.length,
      total,
      metrics: [
        { id: "design", score: total },
        { id: "review", score: null },
      ],
    };
  });
  return {
    profiles: [profile],
    excluded,
    series: [
      {
        id: "one",
        model: "local-rubric-v1",
        profile,
        configHash: "a".repeat(64),
        promptHash: "b".repeat(64),
        coverage: 0.5,
        metrics: [
          { id: "design", label: "Design", weight: 1, observed: true },
          { id: "review", label: "Review", weight: 1, observed: false },
        ],
        periods,
        undated: [point("unknown", 60, null)],
        excluded,
      },
    ],
  };
}
