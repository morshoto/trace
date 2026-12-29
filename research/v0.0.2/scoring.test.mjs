import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, profiles, aggregate } from "./scoring.mjs";

const proposal = {
  id: "p",
  actor: "assistant",
  text: "Add a regression test.",
};
const examples = [
  ["adopt", "I accept the regression test.", "adoption"],
  ["revise", "Instead, use a boundary test.", "revision"],
  ["defer", "Defer this until tomorrow.", "deferral"],
  ["verify", "I ran the test and it passed.", "verification"],
  ["negate", "I did not run the test.", null],
  ["quote", "The bot said “I ran the test”.", null],
];
test("two distinct prompt profiles are versioned", () => {
  assert.equal(profiles.length, 2);
  assert.notEqual(profiles[0].prompt, profiles[1].prompt);
  assert.ok(profiles.every((p) => p.version));
});
for (const profile of profiles) {
  for (const [id, text, label] of examples) {
    test(profile.id + " " + id, () => {
      const result = evaluate([proposal, { id, text, actor: "user" }], profile);
      assert.deepEqual(
        result.findings.map((f) => [f.id, f.label]),
        label ? [[id, label]] : [],
      );
      assert.ok(result.findings.every((f) => f.rationale));
    });
  }
  test(profile.id + " AC2 excludes AI, tools and unknown actors", () => {
    const events = [
      proposal,
      ...["assistant", "tool", "unknown"].map((actor) => ({
        id: actor,
        actor,
        text: "I ran the test and it passed.",
      })),
    ];
    const result = evaluate(events, profile);
    assert.deepEqual(result.findings, []);
    assert.equal(result.total, null);
    assert.equal(result.externalTokens, 0);
  });
}
test("manual exclusions are reversible and independent", () => {
  const events = [
    proposal,
    { id: "x", actor: "user", text: "I accept the regression test." },
  ];
  const before = structuredClone(events);
  assert.deepEqual(
    evaluate(events, profiles[0], { x: "exclude" }).findings,
    [],
  );
  assert.equal(evaluate(events, profiles[0]).findings.length, 1);
  assert.deepEqual(events, before);
});
test("team rules change scores for the same evidence", () => {
  const events = [
    proposal,
    { id: "x", actor: "user", text: "I accept the regression test." },
  ];
  const totals = profiles.map((profile) => evaluate(events, profile).total);
  assert.ok(totals.every(Number.isFinite));
  assert.notEqual(totals[0], totals[1]);
});
test("missing metrics reduce coverage while zero remains observed", () => {
  assert.deepEqual(aggregate([80, null], [60, 40]), {
    total: 80,
    coverage: 0.6,
    observed: 1,
  });
  assert.deepEqual(aggregate([0, null], [60, 40]), {
    total: 0,
    coverage: 0.6,
    observed: 1,
  });
  assert.equal(aggregate([80, null], [0, 40]).total, null);
});
