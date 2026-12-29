import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import { problem } from "./session.mjs";
import { Review } from "./evaluation.mjs";
import { Briefing, approve, project, Share } from "./sharing.mjs";
import { cases, replay } from "./replay.mjs";
import sample from "./examples/review.json" with { type: "json" };

export const fixtureDir = fileURLToPath(
  new URL("../../fixtures/synthetic/v1/", import.meta.url),
);
const Receipt = z.strictObject({
  version: z.literal(1),
  approved: z.literal(true),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export const Dashboard = z
  .strictObject({
    version: z.literal(1),
    state: z.enum(["normal", "pending", "empty", "error", "insufficient"]),
    review: Review,
    briefing: Briefing.nullable(),
    approval: Receipt.nullable(),
  })
  .superRefine(({ review, state, briefing, approval }, ctx) => {
    const status = review.runs.at(-1)?.status;
    const expected = review.session.events.length
      ? status === "complete"
        ? "normal"
        : status
      : "empty";
    if (state !== expected) problem(ctx, ["state"], "inconsistent run status");
    if (state === "normal") {
      try {
        project([review], briefing, approval);
      } catch {
        problem(ctx, ["approval"], "missing or stale approval");
      }
    } else if (approval || briefing)
      problem(ctx, ["approval"], "no export for this fixture state");
  });

// Hand-authored expectations for the fixture matrix only.
export function consume(dir, provider, name) {
  if (!["codex", "claude"].includes(provider) || !Object.hasOwn(cases, name))
    throw Error("unknown fixture");
  const session = replay(
    provider,
    readFileSync(join(dir, provider + "-" + name + ".jsonl"), "utf8"),
  );
  const state = ["pending", "empty", "error", "insufficient"].includes(name)
    ? name
    : "normal";
  const review = structuredClone({ ...sample, session });
  const run = review.runs[0];
  run.revision = session.revision;
  const [proposal, choice] = session.events;
  if (choice) {
    review.decisions[0] = {
      id: "d1",
      state: "adoption",
      proposal: proposal.id,
      event: choice.id,
      rationale: "Review the " + name + " choice",
    };
    run.metrics[0].event = choice.id;
  } else review.decisions = [];
  if (state === "empty") review.runs = [];
  else if (state !== "normal") {
    run.status = state;
    run.metrics = state === "insufficient" ? [run.metrics[1]] : [];
  }
  const briefing =
    state === "normal"
      ? {
          version: 1,
          provider,
          session: session.id,
          revision: session.revision,
          items: [{ decision: "d1", question: "What did we learn?" }],
        }
      : null;
  const approval = briefing ? approve(review, briefing) : null;
  const dashboard = Dashboard.parse({
    version: 1,
    state,
    review,
    briefing,
    approval,
  });
  const other = structuredClone(review);
  other.session.id = "other";
  if (other.decisions.length) other.decisions[0].rationale = "FAKE_OTHER_B";
  const share = approval
    ? Share.parse(project([other, review], briefing, approval))
    : null;
  if (/FAKE_PRIVATE_A|FAKE_OTHER_B/.test(JSON.stringify(share)))
    throw Error("forbidden share marker");
  return { dashboard, share };
}
export function createPairs(dir, destination) {
  mkdirSync(destination);
  for (const provider of ["codex", "claude"])
    for (const name of Object.keys(cases)) {
      const pair = consume(dir, provider, name);
      for (const [kind, value] of Object.entries(pair)) {
        const file = provider + "-" + name + "." + kind + ".json";
        writeFileSync(
          join(destination, file),
          JSON.stringify(
            value,
            null,
            name === "large" && kind === "dashboard" ? 0 : 2,
          ) + "\n",
          { flag: "wx" },
        );
      }
    }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  createPairs(fixtureDir, process.argv[2]);
