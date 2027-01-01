import {
  directoryLabels,
  preview,
  workspace,
  type PreviewRow,
} from "./facets.js";
import { isDeepStrictEqual } from "node:util";
import { validQuery, type Inspection } from "./browser.js";
import { add, summarize, type Projected } from "./summary.js";
import type { Provider } from "./ports.js";
import { firstRequest } from "./preview-title.js";

export type StatsFilters = {
  facets?: boolean;
  directory?: string;
  provider?: Provider;
  from?: string;
  to?: string;
};
type Day = { date: string; events: number; tokens: number | null };
export type IndexCoverage = {
  version: 1;
  indexed: number;
  available: number;
  unavailable: number;
  partial: number;
  matched: number;
};
export type SessionStats = {
  coverage?: IndexCoverage;
  sessions: number;
  events: number;
  unknownDates: number;
  tokens: number | null;
  observedSessions: number;
  daily: Day[];
  recent: PreviewRow[];
  workspace?: import("./replay-v3.js").WorkspaceV3;
  executionCoverage?: "unknown" | "partial" | "complete";
};

export function validStatsFilters(filters: unknown): filters is StatsFilters {
  return (
    !!filters &&
    typeof filters === "object" &&
    !Array.isArray(filters) &&
    Object.keys(filters).every((k) =>
      ["provider", "from", "to", "facets", "directory"].includes(k),
    ) &&
    validQuery({ ...filters, limit: 1 })
  );
}

function latest(inputs: readonly Inspection[]) {
  const revisions = new Map<string, Inspection>();
  const selected = new Map<string, Inspection>();
  for (const item of inputs) {
    const { provider, id, revision } = item.session;
    const identity = JSON.stringify([provider, id]);
    const key = JSON.stringify([provider, id, revision]);
    const existing = revisions.get(key);
    if (existing && !isDeepStrictEqual(item, existing)) throw Error("conflict");
    revisions.set(key, item);
    if ((selected.get(identity)?.session.revision ?? 0) < revision)
      selected.set(identity, item);
  }
  return selected.values();
}

export function sessionStats(
  inputs: readonly Inspection[],
  filters: StatsFilters = {},
): SessionStats {
  if (!validStatsFilters(filters)) throw Error("invalid filters");
  return aggregate(
    [...latest(inputs)].map((item) => {
      const { provider, id, revision, events } = item.session;
      const { startedAt, lastActivity } = item.activity;
      return {
        row: {
          provider,
          id,
          revision,
          count: events.length,
          startedAt,
          lastActivity,
        },
        summary: summarize(item),
        derived: filters.facets ? firstRequest(item)?.text : undefined,
      };
    }),
    filters,
  );
}
export function aggregate(
  inputs: Projected[],
  filters: StatsFilters,
): SessionStats {
  const { provider, from, to } = filters;
  const days = new Map<string, Day>();
  const recent: PreviewRow[] = [];
  const items = inputs.filter(
    ({ summary }) =>
      !filters.directory ||
      (summary.directory?.key ?? "unknown") === filters.directory,
  );
  const dirs = directoryLabels(items);
  let tokens: number | null = null,
    events = 0,
    unknownDates = 0,
    observedSessions = 0;
  for (const item of items) {
    const { row, summary } = item;
    if (provider && row.provider !== provider) continue;
    let observed = false,
      matched = !from && !to;
    if (matched) {
      unknownDates += summary.unknownDates;
      events += summary.unknownDates;
      if (summary.unknownTokens !== null) {
        tokens = add(tokens, summary.unknownTokens);
        observed = true;
      }
    }
    for (const day of summary.days) {
      const { date } = day;
      if ((from && date < from) || (to && date > to)) continue;
      matched = true;
      events += day.events;
      const bucket = days.get(date) ?? { date, events: 0, tokens: null };
      bucket.events += day.events;
      if (day.tokens !== null) {
        bucket.tokens = add(bucket.tokens, day.tokens);
        tokens = add(tokens, day.tokens);
        observed = true;
      }
      days.set(date, bucket);
    }
    if (!matched) continue;
    if (observed) observedSessions++;
    recent.push({ ...row, ...(filters.facets ? preview(item, dirs) : {}) });
  }
  recent.sort(
    (a, b) =>
      (b.lastActivity ?? -Infinity) - (a.lastActivity ?? -Infinity) ||
      a.provider.localeCompare(b.provider) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return {
    ...(filters.facets ? workspace(items, filters, dirs) : {}),
    sessions: recent.length,
    events,
    unknownDates,
    tokens,
    observedSessions,
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    recent: recent.slice(0, 5),
  };
}
