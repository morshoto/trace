import test from "node:test";
import assert from "node:assert/strict";
import { activity, day, resume } from "./activity.mjs";
import { consume, fixtureDir } from "../v1/golden.mjs";
for (const provider of ["codex", "claude"])
  test(provider + " preserves source order and original start", () => {
    const { session } = consume(fixtureDir, provider, "normal").dashboard
      .review;
    const before = JSON.stringify(session);
    const a = activity(session);
    assert.deepEqual(
      a.events.map((e) => e.time),
      [null, null, null],
    );
    assert.equal(a.startedAt, null);
    assert.equal(day(a.lastActivity), null);
    const b = activity(session, [86399999, 86400000, 86400000]);
    assert.equal(day(b.startedAt), "1970-01-01");
    assert.equal(day(b.lastActivity), "1970-01-02");
    assert.deepEqual(
      b.events.map((e) => e.id),
      session.events.map((e) => e.id),
    );
    const next = {
      ...session,
      revision: 2,
      events: [
        ...session.events,
        {
          ...session.events[0],
          id: "later",
          order: 3,
          source: { segment: 2, line: 99 },
        },
      ],
    };
    const c = resume(session, b, next, [null, null, null, 90000000]);
    assert.equal(c.startedAt, b.startedAt);
    assert.equal(c.lastActivity, 90000000);
    assert.throws(() => resume(session, b, { ...next, id: "other" }, []));
    assert.throws(() => resume(session, b, next, [1, null, null, 2]));
    for (const bad of [1.2, "1", NaN, 8640000000000001])
      assert.throws(() => activity(session, [bad, null, null]));
    assert.equal(JSON.stringify(session), before);
  });
