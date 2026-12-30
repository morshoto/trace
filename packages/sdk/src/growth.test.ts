import { expect, test } from "vitest";
import {
  growthReport,
  type GrowthInput,
  type EvaluationAttempt,
  type Key,
} from "./index.js";
const A: Key = { provider: "codex", id: "A", revision: 1 };
const B: Key = { ...A, id: "B" };
const week = { period: "week" } as const;
const month = { period: "month" } as const;
const profile = { id: "garden", label: "庭", version: "1" };
const hash = "a".repeat(64);
function run(
  key: Key,
  id: string,
  finishedAt: number,
  total = 60,
): EvaluationAttempt {
  return {
    id,
    key,
    profile: { ...profile },
    configHash: hash,
    promptHash: hash,
    model: "test",
    source: hash,
    replay: hash,
    extractor: "v1",
    correctionScope: hash,
    correctionRevision: 0,
    startedAt: finishedAt - 1,
    finishedAt,
    status: "complete",
    mode: "fresh",
    error: null,
    scores: {
      key,
      profileId: profile.id,
      profileVersion: profile.version,
      correctionRevision: 0,
      status: "complete",
      observed: 1,
      coverage: 0.5,
      total,
      metrics: [
        {
          id: "x",
          label: "X",
          score: total,
          weight: 1,
          evidence: [],
          explanation: "OMIT_REASON",
        },
        {
          id: "y",
          label: "Y",
          score: null,
          weight: 1,
          evidence: [],
          explanation: "OMIT_REASON",
        },
      ],
    },
  };
}
function row(
  key: Key,
  day: string | null,
  ...attempts: EvaluationAttempt[]
): GrowthInput {
  return { key, lastActivity: day === null ? null : Date.parse(day), attempts };
}
test("UTC week and month reduce reruns before averaging in activity order", () => {
  const data = [
    row(A, "2026-01-31T23:59:59.999Z", run(A, "old", 1), run(A, "new", 3, 0)),
    row(B, "2026-02-01", run(B, "other", 2, 80)),
  ];
  const before = structuredClone(data);
  const result = growthReport(data, week);
  expect(result.series[0].periods).toMatchObject([
    {
      start: "2026-01-26",
      count: 2,
      total: 40,
      metrics: [
        { id: "x", score: 40 },
        { id: "y", score: null },
      ],
      points: [
        { key: A, run: "new", total: 0 },
        { key: B, run: "other", total: 80 },
      ],
    },
  ]);
  expect(result.excluded.rerun).toBe(1);
  expect(growthReport(data, month).series[0].periods).toMatchObject([
    { start: "2026-01-01", count: 1, total: 0 },
    { start: "2026-02-01", count: 1, total: 80 },
  ]);
  for (const query of [week, month]) {
    expect(
      growthReport(
        [...data]
          .reverse()
          .map((r) => ({ ...r, attempts: [...r.attempts].reverse() })),
        query,
      ),
    ).toEqual(growthReport(data, query));
  }
  expect(data).toEqual(before);
  expect(JSON.stringify(result)).not.toMatch(
    /OMIT_REASON|explanation|evidence|correctionScope/,
  );
});
test("latest activity revision is explicit, including when its date is unknown", () => {
  const latest = { ...A, revision: 2 };
  const first = row(A, "2025-10-01", run(A, "r", 1));
  const current = row(latest, "2026-02-02");
  const [series] = growthReport([current, first], week).series;
  expect(series.periods[0]).toMatchObject({
    start: "2026-02-02",
    points: [{ key: A, activityKey: latest }],
  });
  const result = growthReport([first, row(latest, null)], {
    ...month,
    from: "2024-01-01",
    to: "2028-01-01",
  });
  expect(result.series[0]).toMatchObject({
    periods: [],
    undated: [{ key: A, activityKey: latest, lastActivity: null }],
    excluded: { undated: 1 },
  });
  expect(result.excluded.undated).toBe(1);
});
test("rank by completion then revision and lexical id, isolating providers and conflicts", () => {
  const latest = { ...A, revision: 2 },
    other: Key = { ...A, provider: "claude" };
  const first = row(A, "2025-01-02", run(A, "z", 3));
  const second = row(
    latest,
    "2025-01-02",
    run(latest, "c", 3),
    run(latest, "b", 3),
  );
  const third = row(other, "2025-01-02", run(other, "z", 3));
  expect(
    growthReport([second, first, third, first], week).series[0].periods[0]
      .points,
  ).toMatchObject([
    { key: other, run: "z" },
    { key: latest, run: "c" },
  ]);
  for (const conflict of [
    row(A, "2025-01-01"),
    row(A, "2025-01-02", run(A, "z", 3, 40)),
    row(A, "2025-01-02", run(B, "z", 3)),
  ])
    expect(() => growthReport([first, second, conflict], week)).toThrow();
});
test("profile, version, prompt, config, model, weights and observed mask split series", () => {
  const runs = Array.from({ length: 9 }, (_, i) => run(A, String(i), i + 1));
  runs[1].profile.id = "new";
  runs[1].scores!.profileId = "new";
  runs[2].profile.version = "2";
  runs[2].scores!.profileVersion = "2";
  runs[3].promptHash = "b".repeat(64);
  runs[4].configHash = "c".repeat(64);
  runs[5].model = "second";
  runs[6].scores!.metrics[0].weight = 2;
  runs[6].scores!.coverage = 2 / 3;
  runs[7].scores!.metrics[0].score = null;
  runs[7].scores!.metrics[1].score = 60;
  runs[8].scores!.metrics.reverse();
  const data = [row(A, "2026-02-02", ...runs)];
  const result = growthReport(data, week);
  expect(result.series).toHaveLength(8);
  expect(result.excluded.rerun).toBe(1);
  expect(
    result.series.every(
      (s) => s.periods[0].count === 1 && s.excluded.incompatible >= 7,
    ),
  ).toBe(true);
  expect(
    growthReport([row(A, "2026-02-02", ...[...runs].reverse())], week),
  ).toEqual(result);
  const filtered = growthReport(data, {
    ...week,
    profile: "new",
    to: "2026-02-01",
  });
  expect(filtered.profiles).toHaveLength(3);
  expect(filtered.series).toHaveLength(1);
  expect(filtered.series[0].periods).toEqual([]);
  expect(filtered.excluded).toMatchObject({ outsideRange: 1, profile: 8 });
});
test("status exclusions preserve previous success and match inclusive date filters", () => {
  const interrupted = (
    ["failed", "cancelled", "superseded", "running", "insufficient"] as const
  ).map((status, i) => ({ ...run(A, status, 10 + i), status, scores: null }));
  const result = growthReport(
    [
      row(A, "2024-02-29T12:00Z", run(A, "good", 1), ...interrupted),
      row(B, "2024-03-01", run(B, "late", 1)),
    ],
    { ...week, from: "2024-02-29", to: "2024-02-29" },
  );
  expect(result.series[0].periods[0].points.map((p) => p.run)).toEqual([
    "good",
  ]);
  expect(result.excluded).toMatchObject({
    failed: 1,
    cancelled: 1,
    superseded: 1,
    running: 1,
    insufficient: 1,
    outsideRange: 1,
  });
  expect(result.series[0].excluded).toEqual(result.excluded);
  for (const q of [
    { period: "day" },
    { ...month, from: "2025-02-29" },
    { ...week, from: "2026-01-02", to: "2026-01-01" },
    { ...week, profile: "" },
    { ...week, raw: true },
  ]) {
    expect(() => growthReport([], q as typeof week)).toThrow();
  }
});
test("matching model labels cannot merge local and external evaluation series", () => {
  const destination = "https://api.openai.com/v1/responses";
  const { series } = growthReport(
    [
      row(A, "2026-01-01", run(A, "local", 1, 20)),
      row(B, "2026-01-01", { ...run(B, "external", 2, 80), destination }),
    ],
    week,
  );
  expect(series).toHaveLength(2);
  expect(
    series.find((s) => s.destination === destination)?.periods[0],
  ).toMatchObject({ total: 80, count: 1 });
  expect(series.find((s) => !s.destination)?.periods[0]).toMatchObject({
    total: 20,
    count: 1,
  });
});
