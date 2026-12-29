import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { Dashboard, projection } from "../../../contracts/v2/dashboard.mjs";
import { verify } from "../../../contracts/v2/activity.mjs";
import { capability } from "../../../contracts/v2/eligibility.mjs";
import { growth } from "../../../contracts/v2/growth.mjs";

export function read(provider, dir = "fixtures/synthetic/v2") {
  if (!["claude", "codex"].includes(provider)) throw Error("unknown provider");
  const rows = JSON.parse(readFileSync(join(dir, provider + ".json")));
  return rows.map(({ name, rejected, dashboard, activity, second, share }) => {
    if (rejected) {
      const policy = capability(rejected);
      if (policy.tier !== "unsupported" || share !== undefined)
        throw Error("conflict expected");
      return { name, status: policy.tier, capability: policy, score: null };
    }
    const model = Dashboard.parse(dashboard);
    const { session, runs } = model.review;
    if (session.provider !== provider) throw Error("foreign provider");
    verify(session, activity);
    const policy = capability(session);
    const last = runs.findLast((r) => r.status === "complete");
    if (policy.tier !== "supported" && last) throw Error("unexpected credit");
    const metrics = last?.metrics.filter((m) => m.score !== null);
    const score = metrics
      ? metrics.reduce((sum, m) => sum + m.score * m.weight, 0) /
        metrics.reduce((sum, m) => sum + m.weight, 0)
      : null;
    if (
      !isDeepStrictEqual(
        share,
        projection(model, second ? [second.review] : []),
      )
    )
      throw Error("unauthorized share");
    const points =
      name === "rerun"
        ? growth([second, { review: model.review, activity }])[0].dated
        : [];
    return {
      name,
      status: runs.at(-1)?.status ?? "unevaluated",
      sharing: model.sharing.state,
      activity,
      speakers: session.events.map((e) => e.speaker),
      capability: policy,
      score,
      share,
      points,
    };
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(read(process.argv[2])));
