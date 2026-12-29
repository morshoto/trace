import test from "node:test";
import assert from "node:assert/strict";
import { rescore } from "./model.mjs";
test("local model sees prepared developer evidence only", async () => {
  const result = await rescore(async (prompt) => {
    assert.match(prompt, /bounded queue/);
    assert.doesNotMatch(prompt, /All tests passed|We should add|expected/);
    return '{"b":80,"c":90,"d":60,"e":100}';
  });
  assert.deepEqual(result.links, ["b", "c", "d", "e"]);
  assert.equal(result.total, 82.5);
});
test("reject foreign or missing evidence before committing a model result", async () => {
  for (const values of [
    { B: 100 },
    { b: -1, c: 90, d: 60, e: 100 },
    { b: 80, c: 90, d: 60, e: 100, x: 5 },
  ]) {
    await assert.rejects(rescore(async () => JSON.stringify(values)));
  }
});
