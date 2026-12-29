import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { privateDetail } from "./detail.mjs";
import { activity } from "./activity.mjs";
import { createClient } from "./client.mjs";

for (const provider of ["codex", "claude"]) {
  const rows = JSON.parse(
    readFileSync(
      new URL(
        "../../fixtures/synthetic/v2/" + provider + ".json",
        import.meta.url,
      ),
    ),
  );
  const {
    dashboard: { review },
    activity: dates,
  } = rows[0];
  const key = { provider, id: review.session.id, revision: 1 };
  test(provider + " scoped replay and private evidence", async () => {
    for (const row of rows) {
      if (!row.dashboard) {
        assert.equal(privateDetail(key, row.rejected, null).ok, false);
        continue;
      }
      const { session, decisions } = row.dashboard.review;
      const result = privateDetail(key, row.dashboard.review, row.activity);
      assert.equal(result.ok, true);
      const detail = result.value;
      assert.deepEqual(detail.key, key);
      assert.deepEqual(
        detail.events,
        session.events.map(({ id, kind, speaker, text }, i) => ({
          id,
          kind,
          speaker,
          text,
          time: row.activity.events[i].time,
        })),
      );
      assert.deepEqual(
        detail.evidence,
        decisions.map(({ id, event, proposal }) => ({
          decision: id,
          event,
          proposal,
        })),
      );
      assert.doesNotMatch(JSON.stringify(detail), /SENTINEL/);
      for (const e of session.events)
        assert.ok(!JSON.stringify(row.share ?? null).includes(e.text));
    }
    const list = await createClient()({ op: "list" });
    assert.deepEqual(Object.keys(list.value.items[0]).sort(), [
      "id",
      "provider",
      "revision",
    ]);
  });
  test(provider + " rejects stale scope and dangling evidence", () => {
    for (const change of [
      { provider: provider === "codex" ? "claude" : "codex" },
      { id: "other" },
      { revision: 2 },
      { extra: 1 },
    ])
      assert.equal(
        privateDetail({ ...key, ...change }, review, dates).ok,
        false,
      );
    for (const change of [{ event: "missing" }, { proposal: "missing" }]) {
      const copy = structuredClone(review);
      Object.assign(copy.decisions[0], change);
      assert.deepEqual(privateDetail(key, copy, dates), {
        ok: false,
        error: "invalid",
      });
    }
    const copy = structuredClone(dates);
    copy.events.reverse();
    assert.equal(privateDetail(key, review, copy).ok, false);
  });
  test(provider + " gaps have no speaker and tool output stays private", () => {
    const session = {
      ...review.session,
      events: [
        {
          kind: "gap",
          id: "a",
          order: 0,
          reason: "partial",
          source: { segment: 1, line: 1 },
        },
        {
          kind: "tool",
          id: "b",
          order: 1,
          speaker: "tool",
          callId: "call",
          output: "hidden",
          source: { segment: 1, line: 2 },
        },
      ],
    };
    const result = privateDetail(
      key,
      { ...review, session, decisions: [] },
      activity(session),
    );
    assert.deepEqual(result.value.events, [
      { kind: "gap", id: "a", reason: "partial", speaker: null, time: null },
      {
        kind: "tool",
        id: "b",
        speaker: "tool",
        callId: "call",
        hasOutput: true,
        time: null,
      },
    ]);
  });
}
