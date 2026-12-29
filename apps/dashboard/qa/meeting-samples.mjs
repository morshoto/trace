import assert from "node:assert/strict";
export function report(samples) {
  assert.ok(
    samples.length === 20 && samples.every((x) => Number.isFinite(x) && x >= 0),
  );
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    n: 20,
    median: (sorted[9] + sorted[10]) / 2,
    p95: sorted[18],
    max: sorted[19],
    misses: samples.filter((x) => x > 1000).length,
    samples,
  };
}
