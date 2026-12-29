import assert from "node:assert/strict";
import test from "node:test";
import { Bridge } from "./bridge.mjs";

const session = {
  id: "A",
  revision: 1,
  events: [{ id: "a", actor: "user", text: "I accept the regression test." }],
};
const config = { prompt: "first", weights: [60, 40] };
function setup() {
  const sentinel = {
    id: "B",
    revision: 1,
    get events() {
      throw Error("B accessed");
    },
  };
  return new Bridge([session, sentinel]);
}
test("AC3 scopes work and history to A", async () => {
  const bridge = setup();
  const first = await bridge.run("A", config);
  const second = await bridge.run("A", { ...config, prompt: "second" });
  assert.deepEqual(bridge.history("A"), [first, second]);
  assert.deepEqual(bridge.history("B"), []);
  assert.deepEqual(
    second.findings.map((f) => f.id),
    ["a"],
  );
});
test("late completion after cancellation cannot commit", async () => {
  const bridge = setup();
  const first = await bridge.run("A", config);
  const pending = bridge.run("A", { ...config, prompt: "second" });
  bridge.cancel();
  await assert.rejects(pending, /cancel/i);
  assert.deepEqual(bridge.history("A"), [first]);
});
test("failure preserves last success", async () => {
  const bridge = setup();
  const first = await bridge.run("A", config);
  await assert.rejects(bridge.run("A", { ...config, weights: [-1, 1] }));
  assert.deepEqual(bridge.history("A"), [first]);
});
test("cache separates prompts, weight edits, revisions and forced extraction", async () => {
  const bridge = setup();
  const a = structuredClone(config);
  assert.equal((await bridge.run("A", a)).path, "cold");
  assert.equal((await bridge.run("A", a)).path, "cache");
  a.prompt = "changed";
  assert.equal((await bridge.run("A", a)).path, "warm");
  a.weights = [0, 1];
  const weighted = await bridge.run("A", a);
  assert.equal(weighted.path, "weights");
  assert.equal(weighted.total, null);
  assert.equal((await bridge.run("A", a, { force: true })).path, "full");
  bridge.replace({ ...session, revision: 2, events: [] });
  const revised = await bridge.run("A", a);
  assert.equal(revised.path, "cold");
  assert.equal(revised.total, null);
});
