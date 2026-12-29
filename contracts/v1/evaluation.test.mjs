import test from "node:test";
import assert from "node:assert/strict";
import { Review, summary, growth } from "./evaluation.mjs";
import session from "./examples/codex.json" with { type: "json" };
import sample from "./examples/review.json" with { type: "json" };
const make = () => structuredClone({ ...sample, session });
test("observed coverage omits missing weight", () => {
  const r = Review.parse(make());
  assert.deepEqual(summary(r.runs[0]), {
    total: 80,
    coverage: 0.6,
    observed: 1,
  });
});
test("zero is observed and zero usable weight has no total", () => {
  const r = make(),
    run = r.runs[0];
  run.metrics[0].score = 0;
  assert.equal(summary(run).total, 0);
  run.metrics[0].weight = 0;
  assert.equal(summary(run).total, null);
  assert.throws(() => Review.parse(r));
});
for (const [name, change] of Object.entries({
  "AI-only adoption": (r) => (r.decisions[0].event = "e0"),
  "tool verification": (r) => (r.runs[0].metrics[0].event = "e2"),
  "AI score": (r) => (r.runs[0].metrics[0].event = "e0"),
  "foreign event": (r) => (r.decisions[0].event = "B"),
  "foreign revision": (r) => r.runs[0].revision++,
  "missing correction target": (r) =>
    r.corrections.push({ decision: "bad", action: "exclude" }),
  "duplicate run": (r) => r.runs.push(r.runs[0]),
  "unlinked score": (r) => delete r.runs[0].metrics[0].event,
  "cancelled scores": (r) => (r.runs[0].status = "cancelled"),
})) {
  test("reject " + name, () => {
    const r = make();
    change(r);
    assert.throws(() => Review.parse(r));
  });
}
test("exclusion preserves source decision", () => {
  const r = make();
  r.corrections.push({ decision: "d1", action: "exclude" });
  assert.deepEqual(Review.parse(r).decisions, sample.decisions);
});
test("reruns and cancellations leave one growth point", () => {
  const r = make(),
    run = r.runs[0];
  r.runs.push(
    { ...run, id: "next", time: 2 },
    { ...run, id: "stop", time: 3, status: "cancelled", metrics: [] },
  );
  assert.deepEqual(growth([r]), [
    { session: "A", provider: "codex", run: "next", time: 2, total: 80 },
  ]);
});
for (const field of [
  "profileVersion",
  "promptHash",
  "configHash",
  "model",
  "profile",
]) {
  test("incompatible " + field + " blocks comparison", () => {
    const a = make(),
      b = make();
    b.session.id = "B";
    b.runs[0][field] += "x";
    assert.throws(() => growth([a, b]), /incompatible/);
  });
}
test("different coverage and changed weights block comparison", () => {
  const a = make(),
    b = make();
  b.session.id = "B";
  Object.assign(b.runs[0].metrics[1], { score: 0, event: "e1" });
  assert.throws(() => growth([a, b]), /incompatible/);
  b.runs[0].metrics[1] = { ...a.runs[0].metrics[1], weight: 30 };
  assert.throws(() => growth([a, b]), /incompatible/);
});

test("a proposal must precede the action it explains", () => {
  const input = make();
  const future = {
    ...input.session.events[0],
    id: "future",
    order: 4,
    source: { segment: 2, line: 4 },
  };
  input.session.events.push(future);
  input.decisions[0].proposal = future.id;
  assert.throws(() => Review.parse(input));
});
test("an assistant proposal cannot cite itself", () => {
  const input = make();
  Object.assign(input.decisions[0], {
    state: "proposal",
    event: "e0",
    proposal: "e0",
  });
  assert.throws(() => Review.parse(input));
});
