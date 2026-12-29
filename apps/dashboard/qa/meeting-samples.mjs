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

export const formats = ["html", "markdown", "mermaid", "png"];
export function schedule() {
  return Array.from({ length: 20 }, (_, round) => {
    const start = round % formats.length;
    return [...formats.slice(start), ...formats.slice(0, start)];
  }).flat();
}
export function summarize(rows) {
  const order = schedule();
  assert.equal(rows.length, order.length);
  for (const [i, format] of order.entries()) {
    const row = rows[i];
    assert.ok(
      row.format === format &&
        row.bytes > 0 &&
        row.cli >= row.confirm &&
        row.gui >= row.saveMs,
    );
  }
  const result = {};
  for (const format of formats) {
    const trials = rows.filter((row) => row.format === format);
    result[format] = { outputBytes: trials.map((r) => r.bytes) };
    for (const mode of ["cli", "confirm", "gui", "saveMs"])
      result[format][mode] = report(trials.map((row) => row[mode]));
  }
  return result;
}
