import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { replay } from "../../../contracts/v1/replay.mjs";
import { fixtureDir } from "../../../contracts/v1/golden.mjs";
import { summary } from "../../../contracts/v1/evaluation.mjs";
import { activity } from "../../../contracts/v2/activity.mjs";
import {
  display,
  migrate,
  transition,
  projection,
} from "../../../contracts/v2/dashboard.mjs";
import { capability, evaluate } from "../../../contracts/v2/eligibility.mjs";
import { growth } from "../../../contracts/v2/growth.mjs";

function load(provider, name) {
  const id = provider + "-" + name;
  const legacy = JSON.parse(
    readFileSync(join(fixtureDir, "golden", id + ".dashboard.json")),
  );
  legacy.review.session = replay(
    provider,
    readFileSync(join(fixtureDir, id + ".jsonl"), "utf8"),
  );
  return legacy;
}
export function matrix(provider) {
  if (!["codex", "claude"].includes(provider)) throw Error("invalid provider");
  const legacy = load(provider, "normal");
  const other = migrate(load(provider, "debugging")).review;
  other.decisions[0].rationale = "OTHER B SENTINEL";
  other.runs[0].time = 2;
  const second = {
    review: other,
    activity: activity(other.session, [3, 4, 5, 6]),
  };
  return [
    "unevaluated",
    "private",
    "draft",
    "approved",
    "revoked",
    "cancelled",
    "failed",
    "view_only",
    "unknown_date",
    "rerun",
    "conflict",
  ].map((name) => {
    let dashboard = migrate(legacy);
    const { review } = dashboard;
    const { session, runs, decisions } = review;
    if (name === "conflict")
      return { name, rejected: { ...session, supported: true } };
    decisions.push({
      ...decisions[0],
      id: "excluded",
      rationale: "PRIVATE A SENTINEL",
    });
    if (name === "view_only") session.providerVersion = null;
    if (name === "unevaluated" || name === "view_only") review.runs = [];
    else runs[0] = evaluate(session, () => runs[0]);
    if (name === "failed" || name === "cancelled")
      runs.push({
        ...runs[0],
        id: "r2",
        time: 2,
        status: name === "failed" ? "error" : "cancelled",
        metrics: [],
      });
    if (name === "rerun")
      runs.push(
        evaluate(session, () => {
          const run = structuredClone(runs[0]);
          run.id = "r3";
          run.time = 3;
          run.metrics[0].score = 90;
          return run;
        }),
      );
    if (["draft", "approved", "revoked"].includes(name))
      dashboard = transition(dashboard, "edit", legacy.briefing);
    if (["approved", "revoked"].includes(name))
      dashboard = transition(dashboard, "approve");
    if (name === "revoked") dashboard = transition(dashboard, "revoke");
    const dates = activity(
      session,
      name === "unknown_date" ? undefined : [0, 1, 1],
    );
    const share = projection(dashboard, [other]);
    if (/PRIVATE A SENTINEL|OTHER B SENTINEL/.test(JSON.stringify(share)))
      throw Error("excluded share");
    return {
      name,
      dashboard,
      activity: dates,
      second: name === "rerun" || name === "approved" ? second : null,
      share,
    };
  });
}
export function produce(provider) {
  return matrix(provider).map(
    ({ name, rejected, dashboard, activity, second, share }) => {
      if (rejected)
        return {
          name,
          status: "unsupported",
          capability: capability(rejected),
          score: null,
        };
      const { review, sharing } = dashboard;
      const { session } = review;
      const { status, lastSuccess } = display(dashboard);
      return {
        name,
        status,
        sharing: sharing.state,
        activity,
        speakers: session.events.map((e) => e.speaker),
        capability: capability(session),
        score: lastSuccess ? summary(lastSuccess).total : null,
        share,
        points:
          name === "rerun"
            ? growth([{ review, activity }, second])[0].dated
            : [],
      };
    },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(produce(process.argv[2])));
