// One of each path per round. Rotate the first position to distribute startup
// and background load. A path never borrows a time from another path.
const paths = ["cache", "weights", "reuse", "fresh"];
export function plan() {
  return Array.from({ length: 20 }, (_, i) => {
    const first = i % paths.length;
    return [...paths.slice(first), ...paths.slice(0, first)];
  }).flat();
}

export function report(rows) {
  const schedule = plan();
  if (
    rows.length !== schedule.length ||
    rows.some((r, i) => r.path !== schedule[i])
  )
    throw Error("Incomplete or reordered latency run");
  const result = {};
  for (const path of paths) {
    const trials = rows.filter((r) => r.path === path);
    const samples = trials
      .filter((r) => r.mode === path && Number.isFinite(r.ms) && r.ms >= 0)
      .map((r) => r.ms);
    const n = samples.length;
    const failures = trials.length - n;
    // Never let a fast failure or a skipped timeout improve the percentiles.
    result[path] = { n, failures };
    if (failures) continue;
    const targetMs = { weights: 100, reuse: 5000 }[path];
    if (targetMs)
      Object.assign(result[path], {
        targetMs,
        misses: samples.filter((ms) => ms > targetMs).length,
      });
    const sorted = [...samples].sort((a, b) => a - b);
    Object.assign(result[path], {
      min: sorted[0],
      median: (sorted[9] + sorted[10]) / 2,
      p95: sorted[18],
      max: sorted[19],
      samples,
    });
  }
  return result;
}
