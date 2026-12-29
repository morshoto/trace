import { z } from "zod";
import { Session, Id, problem } from "./session.mjs";

const text = z.string().trim().min(1);
const Decision = z.strictObject({
  id: Id,
  state: z.enum([
    "proposal",
    "adoption",
    "revision",
    "deferral",
    "verification",
  ]),
  event: Id,
  proposal: Id.optional(),
  rationale: text,
  result: text.optional(),
});
const Correction = z.discriminatedUnion("action", [
  z.strictObject({ decision: Id, action: z.literal("exclude") }),
  z.strictObject({
    decision: Id,
    action: z.literal("correct"),
    rationale: text,
  }),
]);
const Metric = z.strictObject({
  id: Id,
  weight: z.number().min(0).max(100),
  score: z.number().min(0).max(100).nullable(),
  event: Id.optional(),
  explanation: text,
});
export const Run = z.strictObject({
  id: Id,
  revision: z.int().positive(),
  profile: Id,
  profileVersion: text,
  promptHash: Id,
  configHash: Id,
  model: text,
  time: z.int().nonnegative(),
  status: z.enum(["complete", "pending", "cancelled", "error", "insufficient"]),
  metrics: z.array(Metric),
});
export function summary({ metrics }) {
  const observed = metrics.filter((m) => m.score !== null);
  const weight = (items) => items.reduce((total, m) => total + m.weight, 0);
  const used = weight(observed);
  return {
    total: used
      ? observed.reduce((sum, m) => sum + m.weight * m.score, 0) / used
      : null,
    coverage: used ? used / weight(metrics) : 0,
    observed: observed.length,
  };
}

export const Review = z
  .strictObject({
    version: z.literal(1),
    session: Session,
    decisions: z.array(Decision),
    corrections: z.array(Correction),
    runs: z.array(Run),
  })
  .superRefine(({ session, decisions, corrections, runs }, ctx) => {
    const events = new Map(session.events.map((e) => [e.id, e]));
    function unique(items, path, key = "id") {
      const ids = new Set();
      items.forEach((item, i) => {
        if (ids.has(item[key]))
          problem(ctx, [...path, i, key], "duplicate identity");
        ids.add(item[key]);
      });
      return ids;
    }
    const ids = unique(decisions, ["decisions"]);
    unique(corrections, ["corrections"], "decision");
    unique(runs, ["runs"]);
    decisions.forEach((d, i) => {
      if (
        events.get(d.event)?.speaker !==
        (d.state === "proposal" ? "assistant" : "developer")
      )
        problem(
          ctx,
          ["decisions", i, "event"],
          "missing or misattributed evidence",
        );
      if (
        d.proposal &&
        (events.get(d.proposal)?.speaker !== "assistant" ||
          events.get(d.proposal).order >= events.get(d.event)?.order)
      )
        problem(
          ctx,
          ["decisions", i, "proposal"],
          "expected an earlier assistant proposal",
        );
    });
    corrections.forEach((c, i) => {
      if (!ids.has(c.decision))
        problem(ctx, ["corrections", i, "decision"], "unknown decision");
    });
    runs.forEach((r, i) => {
      const path = ["runs", i];
      if (r.revision !== session.revision)
        problem(ctx, [...path, "revision"], "foreign session revision");
      unique(r.metrics, [...path, "metrics"]);
      if ((r.status === "complete") !== (summary(r).total !== null))
        problem(ctx, [...path, "status"], "completion requires usable scores");
      if (!["complete", "insufficient"].includes(r.status) && r.metrics.length)
        problem(ctx, [...path, "metrics"], "unfinished run has metrics");
      r.metrics.forEach((m, j) => {
        if (
          m.score === null
            ? m.event !== undefined
            : events.get(m.event)?.speaker !== "developer"
        )
          problem(
            ctx,
            [...path, "metrics", j, "event"],
            "score requires developer evidence",
          );
      });
    });
  });

export function growth(reviews) {
  const latest = new Map();
  for (const input of reviews) {
    const { session, runs } = Review.parse(input);
    const key = JSON.stringify([session.provider, session.id]);
    for (const run of runs) {
      if (
        run.status === "complete" &&
        (!latest.has(key) || latest.get(key).run.time <= run.time)
      )
        latest.set(key, { session, run });
    }
  }
  let series;
  return Array.from(latest.values(), ({ session, run }) => {
    const signature = JSON.stringify([
      run.profile,
      run.profileVersion,
      run.promptHash,
      run.configHash,
      run.model,
      run.metrics.map((m) => [m.id, m.weight, m.score !== null]),
    ]);
    if (series && series !== signature)
      throw Error("incompatible profile or coverage");
    series = signature;
    return {
      session: session.id,
      provider: session.provider,
      run: run.id,
      time: run.time,
      total: summary(run).total,
    };
  }).sort((a, b) => a.time - b.time);
}
