import test from "node:test";
import assert from "node:assert/strict";
import { matrix, compare, promptFor, usage } from "./inference.mjs";

test("hand annotations are withheld from both prompts", () => {
  for (const profile of [0, 1]) {
    const prompt = promptFor(profile);
    for (const row of matrix) assert.ok(prompt.includes(row.text));
    assert.ok(!prompt.includes("expected"));
  }
  assert.notEqual(promptFor(0), promptFor(1));
});
test("false attribution and omitted evidence count separately", () => {
  const result = compare({
    a: "verification",
    b: "adoption",
    c: "none",
    d: "deferral",
    e: "verification",
  });
  assert.deepEqual(result.falseLinks, ["a"]);
  assert.deepEqual(result.missing, ["c"]);
  assert.deepEqual(result.corrected, {
    b: "adoption",
    c: "revision",
    d: "deferral",
    e: "verification",
  });
});
test("fabricated event IDs cannot be retained", () => {
  assert.deepEqual(compare({ invented: "verification" }).falseLinks, [
    "invented",
  ]);
});
test("extract measured prompt and decoded token counts including first token", () => {
  assert.deepEqual(
    usage("prompt eval time = 10 ms / 45 tokens\n eval time = 20 ms / 3 runs"),
    { input: 45, generated: 4 },
  );
  assert.throws(() => usage("no counters"));
});
