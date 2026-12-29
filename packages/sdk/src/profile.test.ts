import { expect, test } from "vitest";
import { defaultProfile, EvaluationProfileSchema } from "./index.js";

const ids = [
  "reasoning",
  "decomposition",
  "alternatives",
  "risk",
  "validation",
  "decisions",
];
test("default rubric is versioned, usable without files and isolated on each load", () => {
  const first = defaultProfile();
  expect(first).toMatchObject({
    schemaVersion: 1,
    id: "trace-default",
    version: "1.0.0",
    aggregation: "observed-weight",
    missing: "exclude",
  });
  expect(first.metrics.map((m) => m.id)).toEqual(ids);
  for (const metric of first.metrics) {
    expect(metric.weight).toBe(1);
    expect(metric.scale).toEqual({ min: 0, max: 100 });
    expect(metric.anchors.map((a) => a.score)).toEqual([0, 50, 100]);
    expect(
      new Set([...metric.anchors.map((a) => a.example), metric.insufficient])
        .size,
    ).toBe(4);
  }
  const other = defaultProfile();
  first.metrics[0].anchors[0].example = "changed";
  first.metrics.pop();
  expect(defaultProfile()).toEqual(other);
});
test("a team profile retains visible, multilingual labels and zero weights", () => {
  const input = defaultProfile();
  input.label = "検証の観点";
  input.metrics[0].label = "技術的な根拠 — explanation";
  input.metrics[0].weight = 0;
  expect(EvaluationProfileSchema.parse(input)).toEqual(input);
});
test("strict metadata and scales reject unsupported or executable fields", () => {
  const p = defaultProfile(),
    m = p.metrics[0],
    [low, mid, high] = m.anchors;
  const invalid = [
    { schemaVersion: 2 },
    { id: "trace default" },
    { id: "constructor" },
    { version: "" },
    { version: 1 },
    { version: "v".repeat(65) },
    { label: " " },
    { label: "x".repeat(161) },
    { prompt: " " },
    { prompt: "x".repeat(32769) },
    { promptFile: "run.md" },
    { aggregation: "eval" },
    { missing: "zero" },
    { metrics: [] },
    { metrics: Array.from({ length: 65 }, (_, i) => ({ ...m, id: "m" + i })) },
    ...[
      { id: "bad id" },
      { id: "__proto__" },
      { id: "x".repeat(65) },
      { id: 1 },
      { label: "" },
      { weight: 0 },
      { weight: -1 },
      { weight: 101 },
      { weight: Number.NaN },
      { weight: Infinity },
      { insufficient: " " },
      { scale: { min: 1, max: 100 } },
      { scale: { min: 0, max: 100, fn: "run" } },
      { anchors: [low] },
      { anchors: [mid, high] },
      { anchors: [low, mid] },
      { anchors: [low, high, mid] },
      { anchors: [low, mid, mid, high] },
      { anchors: [low, { ...mid, example: " " }, high] },
      { anchors: [low, { ...mid, criterion: "x".repeat(2049) }, high] },
      { anchors: [low, { ...mid, code: "run" }, high] },
    ].map((o) => ({ metrics: [{ ...m, ...o }] })),
  ];
  for (const change of invalid)
    expect(EvaluationProfileSchema.safeParse({ ...p, ...change }).success).toBe(
      false,
    );
});
test("duplicate metric diagnostics identify the duplicate without reflecting user text", () => {
  const p = defaultProfile();
  p.metrics[1].id = p.metrics[0].id;
  const result = EvaluationProfileSchema.safeParse(p);
  expect(result.error?.issues).toContainEqual(
    expect.objectContaining({
      path: ["metrics", 1, "id"],
      message: "Duplicate metric ID",
    }),
  );
});
