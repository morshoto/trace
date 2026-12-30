import { readIndexedSessions } from "./browser.js";
import { readSessionEvaluations } from "./attempts.js";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { EvaluationAttempt } from "./attempts.js";
import type { Key } from "./ports.js";
import { EvaluationProfileSchema } from "./profile.js";

export const growthQuery = z
  .strictObject({
    period: z.enum(["week", "month"]),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    profile: EvaluationProfileSchema.shape.id.optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to);
export type GrowthQuery = z.infer<typeof growthQuery>;
export type GrowthInput = {
  key: Key;
  lastActivity: number | null;
  attempts: readonly EvaluationAttempt[];
};
type Profile = EvaluationAttempt["profile"];
type Values = { id: string; score: number | null }[];
export type GrowthPoint = {
  key: Key;
  activityKey: Key;
  run: string;
  lastActivity: number | null;
  total: number;
  metrics: Values;
};
export type GrowthPeriod = {
  start: string;
  count: number;
  total: number;
  metrics: Values;
  points: GrowthPoint[];
};
function exclusions() {
  return {
    failed: 0,
    cancelled: 0,
    superseded: 0,
    running: 0,
    insufficient: 0,
    rerun: 0,
    undated: 0,
    outsideRange: 0,
    profile: 0,
    incompatible: 0,
  };
}
export type GrowthExcluded = ReturnType<typeof exclusions>;
export type GrowthSeries = {
  id: string;
  profile: Profile;
  model: string;
  destination?: EvaluationAttempt["destination"];
  promptHash: string;
  configHash: string;
  coverage: number;
  metrics: { id: string; label: string; weight: number; observed: boolean }[];
  periods: GrowthPeriod[];
  undated: GrowthPoint[];
  excluded: GrowthExcluded;
};
export type GrowthReport = {
  series: GrowthSeries[];
  profiles: Profile[];
  excluded: GrowthExcluded;
};
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const session = (k: Key) => JSON.stringify([k.provider, k.id]);
const ordered = <T extends { id: string }>(a: T, b: T) => cmp(a.id, b.id);
const day = (n: number) => new Date(n).toISOString().split("T")[0];
function start(time: number, period: GrowthQuery["period"]) {
  const date = new Date(time);
  if (period === "month") date.setUTCDate(1);
  else date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return day(date.valueOf());
}
function summarize(start: string, points: GrowthPoint[]): GrowthPeriod {
  const count = points.length;
  const mean = (value: (p: GrowthPoint) => number) =>
    points.reduce((sum, p) => sum + value(p), 0) / count;
  const metrics = points[0].metrics.map(({ id, score }, i) => ({
    id,
    score: score === null ? null : mean((p) => p.metrics[i].score!),
  }));
  return { start, count, total: mean((p) => p.total), metrics, points };
}

// The frozen v2 policy uses completion time only to choose a winner. The
// latest activity revision supplies its position, even when undated.
function index(inputs: readonly GrowthInput[]) {
  const dates = new Map<string, { key: Key; lastActivity: number | null }>(),
    seen = new Map<string, number | null>(),
    runs = new Map<string, EvaluationAttempt>();
  for (const { key, lastActivity, attempts } of inputs) {
    const scope = session(key),
      revision = JSON.stringify([scope, key.revision]);
    if (seen.has(revision) && seen.get(revision) !== lastActivity)
      throw Error("Conflicting activity");
    seen.set(revision, lastActivity);
    if ((dates.get(scope)?.key.revision ?? 0) < key.revision)
      dates.set(scope, { key, lastActivity });
    for (const a of attempts) {
      const id = JSON.stringify([scope, a.key.revision, a.id]);
      if (session(a.key) !== scope || a.key.revision > key.revision)
        throw Error("Mismatched session");
      if (runs.has(id) && !isDeepStrictEqual(runs.get(id), a))
        throw Error("Conflicting run");
      runs.set(id, a);
    }
  }
  return { dates, runs };
}
type Winner = { point: GrowthPoint; time: number };
type Group = {
  series: GrowthSeries;
  winners: Map<string, Winner>;
  attempts: number;
};
function describe(a: EvaluationAttempt) {
  const { profile, promptHash, configHash, model, scores } = a;
  if (
    !scores ||
    scores.total === null ||
    a.finishedAt === null ||
    !isDeepStrictEqual(scores.key, a.key)
  )
    throw Error("Invalid completion");
  const sorted = [...scores.metrics].sort(ordered);
  const metrics = sorted.map(({ id, label, weight, score }) => ({
    id,
    label,
    weight,
    observed: score !== null,
  }));
  const mask = metrics.map((m) => [m.id, m.weight, m.observed]);
  const id = JSON.stringify([
    profile.id,
    profile.version,
    promptHash,
    configHash,
    model,
    ...(a.destination ? [a.destination] : []),
    mask,
  ]);
  const series: GrowthSeries = {
    id,
    profile: { ...profile },
    promptHash,
    configHash,
    model,
    ...(a.destination ? { destination: a.destination } : {}),
    coverage: scores.coverage,
    metrics,
    periods: [],
    undated: [],
    excluded: exclusions(),
  };
  const values = sorted.map(({ id, score }) => ({ id, score }));
  return { series, values, total: scores.total, time: a.finishedAt };
}
export function growthReport(
  inputs: readonly GrowthInput[],
  query: GrowthQuery,
): GrowthReport {
  if (!growthQuery.safeParse(query).success)
    throw Error("Invalid growth query");
  const { dates, runs } = index(inputs);
  const groups = new Map<string, Group>(),
    profiles = new Map<string, Profile>();
  const excluded = exclusions();
  let complete = 0;
  for (const a of runs.values()) {
    profiles.set(
      JSON.stringify([a.profile.id, a.profile.version, a.profile.label]),
      { ...a.profile },
    );
    if (query.profile && query.profile !== a.profile.id) {
      excluded.profile++;
      continue;
    }
    if (a.status !== "complete") {
      excluded[a.status]++;
      continue;
    }
    complete++;
    const { series, values, total, time } = describe(a);
    const group = groups.get(series.id) ?? {
      series,
      winners: new Map<string, Winner>(),
      attempts: 0,
    };
    if (!isDeepStrictEqual(group.series, series))
      throw Error("Conflicting series");
    groups.set(series.id, group);
    group.attempts++;
    const scope = session(a.key),
      prior = group.winners.get(scope);
    if (
      prior &&
      (time - prior.time ||
        a.key.revision - prior.point.key.revision ||
        cmp(a.id, prior.point.run)) <= 0
    )
      continue;
    const { key, lastActivity } = dates.get(scope)!;
    group.winners.set(scope, {
      time,
      point: {
        key: { ...a.key },
        activityKey: { ...key },
        run: a.id,
        lastActivity,
        total,
        metrics: values,
      },
    });
  }
  const base = { ...excluded };
  for (const { series, winners, attempts } of groups.values()) {
    const counts = {
      ...base,
      rerun: attempts - winners.size,
      incompatible: complete - attempts,
    };
    excluded.rerun += counts.rerun;
    const periods = new Map<string, GrowthPoint[]>();
    const points = [...winners.values()]
      .map((w) => w.point)
      .sort(
        (a, b) =>
          (a.lastActivity ?? 0) - (b.lastActivity ?? 0) ||
          cmp(a.key.provider, b.key.provider) ||
          cmp(a.key.id, b.key.id),
      );
    for (const p of points) {
      if (p.lastActivity === null) {
        series.undated.push(p);
        counts.undated++;
        continue;
      }
      const date = day(p.lastActivity);
      if ((query.from && date < query.from) || (query.to && date > query.to)) {
        counts.outsideRange++;
        continue;
      }
      const period = start(p.lastActivity, query.period);
      if (!periods.has(period)) periods.set(period, []);
      periods.get(period)!.push(p);
    }
    series.periods = [...periods].map(([s, points]) => summarize(s, points));
    series.excluded = counts;
    excluded.undated += counts.undated;
    excluded.outsideRange += counts.outsideRange;
  }
  return {
    series: [...groups.values()].map((g) => g.series).sort(ordered),
    profiles: [...profiles.keys()].sort().map((id) => profiles.get(id)!),
    excluded,
  };
}

// Use the verified latest activity and all available historical evaluations.
// A restored older snapshot cannot authorize reading a future revision.
export function readGrowth(
  cache: string,
  root: string,
  query: GrowthQuery,
): GrowthReport {
  if (!growthQuery.safeParse(query).success)
    throw Error("Invalid growth query");
  const inputs = readIndexedSessions(cache, root).map(
    ({ activity: { provider, id, revision, lastActivity } }) => {
      const key = { provider, id, revision };
      return {
        key,
        lastActivity,
        attempts: readSessionEvaluations(cache, root, key).filter(
          (a) => a.key.revision <= revision,
        ),
      };
    },
  );
  return growthReport(inputs, query);
}
