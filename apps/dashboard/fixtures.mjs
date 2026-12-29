// Build side only. Pin the bytes before selecting fields for the browser.
import { createHash } from "node:crypto";
import baseline from "../../contracts/v2/baseline.json" with { type: "json" };
import { capability } from "../../contracts/v2/eligibility.mjs";

export function compileCases(provider, input) {
  const expected = baseline[`fixtures/synthetic/v2/${provider}.json`];
  if (
    !["codex", "claude"].includes(provider) ||
    createHash("sha256").update(input).digest("hex") !== expected
  )
    throw Error("Unreviewed synthetic matrix");
  return JSON.parse(input).map(({ name, dashboard, activity, rejected }) => {
    if (rejected)
      return {
        provider,
        name,
        rejected: true,
        capability: capability(rejected),
      };
    const { session, runs, decisions } = dashboard.review;
    return {
      provider,
      name,
      rejected: false,
      key: { provider, id: session.id, revision: session.revision },
      events: session.events.map(({ id, kind, speaker, text }, index) => ({
        id,
        kind,
        speaker,
        text,
        time: activity.events[index].time,
      })),
      evidence: decisions.map(({ id, event, proposal }) => ({
        decision: id,
        event,
        proposal,
      })),
      capability: capability(session),
      status: runs.at(-1)?.status ?? "unevaluated",
      lastSuccess:
        runs.findLast((run) => run.status === "complete")?.id ?? null,
      sharing: dashboard.sharing.state,
      generation: dashboard.sharing.generation,
    };
  });
}
