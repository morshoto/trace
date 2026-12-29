import test from "node:test";
import assert from "node:assert/strict";
import { consume, fixtureDir } from "../v1/golden.mjs";
import { capability, evaluate } from "./eligibility.mjs";
for (const provider of ["codex", "claude"]) {
  const { review } = consume(fixtureDir, provider, "normal").dashboard;
  const session = review.session;
  test(provider + " accepts reviewed control only", () => {
    assert.equal(capability(session).tier, "supported");
    assert.deepEqual(
      evaluate(session, () => review.runs[0]),
      review.runs[0],
    );
    assert.throws(() =>
      evaluate(session, () => ({
        ...review.runs[0],
        metrics: [
          { ...review.runs[0].metrics[0], event: session.events[0].id },
        ],
      })),
    );
  });
  for (const [reason, change] of [
    [
      "version",
      (s) => {
        s.providerVersion = null;
      },
    ],
    [
      "version",
      (s) => {
        s.providerVersion = "future";
      },
    ],
    [
      "child",
      (s) => {
        s.events[0].source.agent = "child";
      },
    ],
    [
      "ambiguous",
      (s) => {
        s.events[1].speaker = "unknown";
      },
    ],
    [
      "unverified",
      (s) => {
        s.events[1].text = "Different";
      },
    ],
    [
      "invalid",
      (s) => {
        s.supported = true;
      },
    ],
    [
      "invalid",
      (s) => {
        s.events[1].source.agent = "child";
      },
    ],
    [
      "tool",
      (s) => {
        s.events[1] = {
          id: s.events[1].id,
          order: 1,
          source: s.events[1].source,
          kind: "tool",
          speaker: "tool",
          output: "ok",
          callId: "x",
        };
      },
    ],
  ])
    test(provider + " blocks " + reason, () => {
      const s = structuredClone(session);
      change(s);
      assert.deepEqual(capability(s), {
        tier: reason === "invalid" ? "unsupported" : "view_only",
        reason,
      });
      let calls = 0;
      assert.throws(() =>
        evaluate(s, () => {
          calls++;
          return review.runs[0];
        }),
      );
      assert.equal(calls, 0);
    });
}
