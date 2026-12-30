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

export const differences = [
  "profile",
  "version",
  "model",
  "destination",
  "prompt",
  "config",
  "metrics",
  "weight",
  "coverage",
] as const;
export function separated(
  changes: readonly (typeof differences)[number][] = differences,
) {
  const value = example({ period: "week" });
  const selected = value.series[0];
  const previous = structuredClone(selected);
  previous.id = "prior";
  previous.periods = previous.periods.slice(0, 1);
  previous.undated = [];
  selected.periods = selected.periods.slice(1);
  selected.excluded = { ...selected.excluded, incompatible: 1 };
  previous.excluded = {
    ...previous.excluded,
    incompatible: 5,
    undated: 0,
    rerun: 0,
  };
  if (changes.includes("profile"))
    previous.profile = { ...previous.profile, id: "field", label: "Field" };
  if (changes.includes("version")) previous.profile.version = "0.8.0";
  if (changes.includes("model")) previous.model = "local-rubric-v0";
  if (changes.includes("destination"))
    previous.destination = "https://api.openai.com/v1/responses";
  if (changes.includes("config")) previous.configHash = "c".repeat(64);
  if (changes.includes("prompt")) previous.promptHash = "d".repeat(64);
  if (changes.includes("metrics")) previous.metrics[1].id = "checks";
  if (changes.includes("weight")) {
    previous.metrics[0].weight = 3;
    previous.coverage = 0.75;
  }
  if (changes.includes("coverage")) {
    previous.metrics[0].observed = false;
    previous.metrics[1].observed = true;
    previous.coverage = changes.includes("weight") ? 0.25 : 0.5;
  }
  for (const row of previous.periods) {
    row.metrics = previous.metrics.map((m) => ({
      id: m.id,
      score: m.observed ? 0 : null,
    }));
    row.points[0].metrics = row.metrics;
  }
  value.series.push(previous);
  value.profiles.push(previous.profile);
  return value;
}

export function flat() {
  const value = example({ period: "week" });
  const [first, second] = value.series[0].periods;
  second.points.push(point("cedar", 61.2, second.start));
  for (const row of [first, second]) {
    for (const p of row.points) {
      p.total = 61.2;
      p.metrics[0].score = 61.2;
    }
    row.count = row.points.length;
    row.total = row.points.reduce((sum, p) => sum + p.total, 0) / row.count;
    row.metrics[0].score = row.total;
  }
  return value;
}

export function emptyExample(): GrowthReport {
  return {
    profiles: [],
    series: [],
    excluded: { ...excluded, rerun: 0, undated: 0 },
  };
}
