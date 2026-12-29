import { Review, summary } from "../v1/evaluation.mjs";
import { verify } from "./activity.mjs";
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function signature(run) {
  return JSON.stringify([
    run.profile,
    run.profileVersion,
    run.promptHash,
    run.configHash,
    run.model,
    run.metrics
      .map((m) => [m.id, m.weight, m.score !== null])
      .sort(([a], [b]) => compare(a, b)),
  ]);
}
export function growth(inputs) {
  const seen = new Map();
  function remember(key, value) {
    const id = JSON.stringify(key);
    const bytes = JSON.stringify(value);
    if (seen.has(id) && seen.get(id) !== bytes)
      throw Error("conflicting " + key[0]);
    seen.set(id, bytes);
  }
  const groups = new Map(),
    dates = new Map();
  for (const input of inputs) {
    const { session, runs } = Review.parse(input.review);
    const { provider, id, revision, lastActivity } = verify(
      session,
      input.activity,
    );
    const key = JSON.stringify([provider, id]);
    const date = dates.get(key);
    remember(
      ["activity", key, revision],
      [session, input.activity.events.map((e) => e.time)],
    );
    if (!date || revision > date.revision)
      dates.set(key, { lastActivity, revision });
    for (const run of runs) {
      if (run.status !== "complete") continue;
      remember(["run", key, revision, run.id], run);
      const series = signature(run);
      if (!groups.has(series)) groups.set(series, new Map());
      const latest = groups.get(series);
      const prior = latest.get(key);
      const point = {
        provider,
        id,
        revision,
        run: run.id,
        time: run.time,
        total: summary(run).total,
      };
      const rank = prior
        ? run.time - prior.time ||
          revision - prior.revision ||
          compare(run.id, prior.run)
        : 1;

      if (rank > 0) latest.set(key, point);
    }
  }
  return [...groups.keys()].sort().map((series) => {
    const dated = [],
      undated = [];
    for (const [key, point] of groups.get(series)) {
      const { lastActivity } = dates.get(key);
      const target = lastActivity === null ? undated : dated;
      target.push({ ...point, lastActivity });
    }
    const order = (a, b) =>
      a.lastActivity - b.lastActivity ||
      compare(a.provider, b.provider) ||
      compare(a.id, b.id);
    return { series, dated: dated.sort(order), undated: undated.sort(order) };
  });
}
