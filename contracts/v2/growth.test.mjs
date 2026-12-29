import test from "node:test";
import assert from "node:assert/strict";
import { growth } from "./growth.mjs";
import { activity } from "./activity.mjs";
import normal from "../../fixtures/synthetic/v1/golden/codex-normal.dashboard.json" with {
  type: "json",
};
function point(id, time, runTime, score = 80) {
  const review = structuredClone(normal.review);
  review.session.id = id;
  review.runs[0].id = "r" + runTime;
  review.runs[0].time = runTime;
  review.runs[0].metrics[0].score = score;
  return { review, activity: activity(review.session, [time, null, null]) };
}
test("reruns update in place independent of input order", () => {
  const inputs = [point("A", 1, 1), point("B", 2, 2), point("A", 1, 3, 90)];
  for (const status of ["cancelled", "error"]) {
    const item = point("A", 1, 4);
    Object.assign(item.review.runs[0], { status, metrics: [], id: status });
    inputs.push(item);
  }
  const before = JSON.stringify(inputs);
  const result = growth(inputs);
  assert.deepEqual(
    result[0].dated.map((p) => [p.id, p.total]),
    [
      ["A", 90],
      ["B", 80],
    ],
  );
  assert.equal(JSON.stringify(inputs), before);
  assert.deepEqual(growth(inputs.toReversed()), result);
});
test("ties, unknown dates and provider collisions", () => {
  const other = point("A", 2, 1);
  other.activity.provider = other.review.session.provider = "claude";
  const items = [
    point("B", 2, 1),
    point("A", 2, 1),
    other,
    point("C", null, 1),
  ];
  const [result] = growth(items);
  assert.deepEqual(
    result.dated.map((x) => x.provider + x.id),
    ["claudeA", "codexA", "codexB"],
  );
  assert.equal(result.undated[0].id, "C");
  assert.deepEqual(growth(items.toReversed()), [result]);
});
test("profile, model and coverage stay separate", () => {
  const inputs = [1, 2, 3, 4].map((i) => point("A", 1, i));
  inputs[1].review.runs[0].model = "new";
  inputs[2].review.runs[0].profileVersion = "2";
  inputs[3].review.runs[0].metrics[1].score = 20;
  inputs[3].review.runs[0].metrics[1].event = "line3";
  assert.equal(growth(inputs).length, 4);
});
test("newer winners cannot hide conflicting historical data", () => {
  const latest = point("A", 3, 2);
  latest.review.session.revision =
    latest.review.runs[0].revision =
    latest.activity.revision =
      2;
  for (const bad of [point("A", 2, 1), point("A", 1, 1, 10)]) {
    const items = [point("A", 1, 1), bad, latest];
    assert.throws(() => growth(items), /conflicting/);
    assert.throws(() => growth(items.toReversed()), /conflicting/);
  }
});
