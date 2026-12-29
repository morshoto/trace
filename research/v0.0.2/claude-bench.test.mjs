import assert from "node:assert/strict";
import test from "node:test";
import { sample, summarize } from "./claude-bench.mjs";

test("initial load and single dirty file refresh have distinct workloads", () => {
  const { initial, update } = sample(3, 5, 4);
  assert.equal(initial.sessions, 3);
  assert.equal(initial.events, 12);
  assert.equal(update.sessions, 5);
  assert.equal(update.events, 21);
  assert.equal(update.filesRead, 1);
  for (const result of [initial, update]) {
    assert.ok(result.ms >= 0);
    assert.ok(result.bytes > 0);
  }
});
test("median and nearest-rank p95 use the entire sample", () => {
  assert.deepEqual(summarize(Array.from({ length: 20 }, (_, i) => 20 - i)), {
    n: 20,
    median: 10.5,
    p95: 19,
  });
});
