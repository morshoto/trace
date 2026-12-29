import assert from "node:assert/strict";
import test from "node:test";
import { plan, report } from "./latency-samples.mjs";

test("the four redraw paths alternate evenly without pooling measurements", () => {
  const schedule = plan();
  assert.equal(schedule.length, 80);
  const names = ["cache", "weights", "reuse", "fresh"];
  for (let round = 0; round < 20; round++) {
    const actual = schedule.slice(round * 4, round * 4 + 4);
    assert.deepEqual(
      actual,
      names.slice(round % 4).concat(names.slice(0, round % 4)),
    );
  }
  const rows = schedule.map((path, i) => ({
    path,
    mode: path,
    ms: Math.floor(i / 4) + 1,
  }));
  const before = structuredClone(rows);
  const summary = report(rows);
  for (const path of names) {
    assert.deepEqual(summary[path], {
      n: 20,
      ...(path === "reuse"
        ? { targetMs: 5000, misses: 0 }
        : path === "weights"
          ? { targetMs: 100, misses: 0 }
          : {}),
      failures: 0,
      min: 1,
      median: 10.5,
      p95: 19,
      max: 20,
      samples: Array.from({ length: 20 }, (_, i) => i + 1),
    });
  }
  assert.deepEqual(rows, before);
  // A single slow trial sits beyond nearest-rank p95. Count it explicitly.
  for (const [path, target] of [
    ["weights", 100],
    ["reuse", 5000],
  ]) {
    const edge = structuredClone(rows);
    const trials = edge.filter((r) => r.path === path);
    trials[0].ms = target;
    trials[1].ms = target + 1;
    assert.equal(report(edge)[path].misses, 1);
    assert.equal(report(edge)[path].p95, target);
  }
});

test("a wrong cache path, failed result or missing timing invalidates that distribution", () => {
  const rows = plan().map((path) => ({ path, mode: path, ms: 10 }));
  const changed = rows.findIndex((r) => r.path === "reuse");
  for (const fields of [
    { mode: "cache" },
    { mode: "fresh" },
    { ms: NaN },
    { ms: -1 },
    { ms: Infinity },
    { ms: null },
    { mode: "failed", error: "OMIT_FAILURE" },
  ]) {
    const input = structuredClone(rows);
    Object.assign(input[changed], fields);
    const result = report(input);
    assert.deepEqual(result.reuse, { n: 19, failures: 1 });
    assert.equal(result.cache.p95, 10);
    assert.doesNotMatch(JSON.stringify(result), /OMIT/);
  }
  assert.throws(() => report(rows.slice(1)));
  assert.throws(() => report(rows.concat(rows[0])));
});
