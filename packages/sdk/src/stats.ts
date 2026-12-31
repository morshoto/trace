import {
  directoryLabels,
  preview,
  workspace,
  type PreviewRow,
} from "./facets.js";
import { isDeepStrictEqual } from "node:util";
import { validQuery, type Inspection } from "./browser.js";
import type { Provider, Usage } from "./ports.js";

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

function add(current: number | null, delta: number) {
  const value = (current ?? 0) + delta;
  if (!Number.isSafeInteger(value) || delta < 0) throw Error("invalid usage");
  return value;
}

// Compute the counter delta in replay order, before filtering on UTC dates.
function counter() {
  let previous = 0;
  return (usage?: Usage) => {
    if (usage?.scope !== "cumulative") return usage?.tokens;
    const delta =
      usage.tokens >= previous ? usage.tokens - previous : usage.tokens;
    previous = usage.tokens;
    return delta;
  };
}

export function sessionStats(
  inputs: readonly Inspection[],
  filters: StatsFilters = {},
): SessionStats {
  if (!validStatsFilters(filters)) throw Error("invalid filters");
  const { provider, from, to } = filters;
  const days = new Map<string, Day>();
  const recent: PreviewRow[] = [];
  const items = [...latest(inputs)].filter(
    (item) =>
      !filters.directory ||
      (item.log?.directory?.key ?? "unknown") === filters.directory,
  );
  const dirs = directoryLabels(items);
  let tokens: number | null = null,
    events = 0,
    unknownDates = 0,
    observedSessions = 0;
  for (const item of items) {
    const { session, activity, details } = item;
    if (provider && session.provider !== provider) continue;
    const toolUsage = new Map(details?.map((d) => [d.id, d.usage]));
    const count = counter();
    let observed = false;
    let matched = !from && !to;
    for (const event of session.events) {
      const usage =
        event.kind === "message" ? event.usage : toolUsage.get(event.id);
      const delta = count(usage);
      const { time } = activity.events[event.order];
      const date =
        time === null ? null : new Date(time).toISOString().split("T")[0];
      if ((from && (!date || date < from)) || (to && (!date || date > to)))
        continue;
      matched = true;
      events++;
      if (delta !== undefined) {
        tokens = add(tokens, delta);
        observed = true;
      }
      if (date === null) {
        unknownDates++;
        continue;
      }
      const bucket = days.get(date) ?? { date, events: 0, tokens: null };
      bucket.events++;
      if (delta !== undefined) bucket.tokens = add(bucket.tokens, delta);
      days.set(date, bucket);
    }
    if (!matched) continue;
    if (observed) observedSessions++;
    recent.push({
      ...(filters.facets ? preview(item, dirs) : {}),
      provider: session.provider,
      id: session.id,
      revision: session.revision,
      count: session.events.length,
      startedAt: activity.startedAt,
      lastActivity: activity.lastActivity,
    });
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
