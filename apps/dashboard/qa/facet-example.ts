import type {
  SessionSearch,
  SessionPage,
  ReplayEvent,
} from "@trace-internal/sdk";
import type { Detail } from "../src/timeline.js";

// Mirror the permitted preview fields in the synthetic v3 directory case.
const directory = {
  key: "dir_34949b0ebae42bfd0ef34b8e6633d296850bd7eb09eb4a5b7c8b39da139bb112",
  label: "team",
};
const times = [1793511000000, 1793511060000, 1793514660000, 1793514720000];
export const project: SessionPage["items"][number] = {
  provider: "codex",
  id: "project",
  revision: 1,
  count: times.length,
  startedAt: times[0],
  lastActivity: times.at(-1) ?? null,
  directory,
  label: "調査",
  labelSource: "recorded",
  executionCount: 2,
};
export const browse: SessionSearch = async ({
  keyword,
  provider,
  directory: key,
}) => {
  const items =
    (!keyword || "確認".includes(keyword)) &&
    provider !== "claude" &&
    (!key || key === directory.key)
      ? [project]
      : [];
  return {
    ok: true,
    value: {
      directories: [directory],
      items,
      cursor: null,
      partial: true,
      coverage: {
        version: 1,
        indexed: 1,
        available: 1,
        unavailable: 0,
        partial: 1,
        matched: items.length,
      },
    },
  };
};
export const inspectProject: Detail = async (key) => {
  if (
    key.id !== project.id ||
    key.provider !== project.provider ||
    key.revision !== project.revision
  )
    return { ok: false, error: "missing" };
  const events: ReplayEvent[] = times.map((_, order) => ({
    order,
    id: `line${order + 2}`,
    source: { segment: 1, line: order + 2 },
    ...(order === 0
      ? {
          kind: "message" as const,
          speaker: "developer" as const,
          text: "確認",
        }
      : { kind: "gap" as const, reason: "unknown" as const }),
  }));
  return {
    ok: true,
    value: {
      session: { ...key, version: 1, providerVersion: "synthetic-1", events },
      activity: {
        ...key,
        version: 2,
        startedAt: project.startedAt,
        lastActivity: project.lastActivity,
        events: events.map(({ id }, i) => ({ id, time: times[i] })),
      },
      log: {
        version: 3,
        key,
        directory,
        events: [
          {
            event: "line2",
            agent: null,
            item: 0,
            source: { segment: 1, line: 2, block: null },
            order: 0,
            time: times[0],
            text: "確認",
            role: "developer",
            confidence: "observed",
            kind: "prompt",
          },
        ],
        usage: null,
        executions: null,
      },
    },
  };
};
