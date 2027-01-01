import type { SessionSearch } from "@trace-internal/sdk";
import { demo } from "./activity.js";

// Offline double for the fixed Overview examples. No source records.
export const demoSearch: SessionSearch = async ({
  provider,
  keyword,
  from,
  to,
  cursor,
  limit,
}) => {
  const start = Number(cursor ?? 0);
  const rows = demo
    .map(({ key, events }) => ({
      ...key,
      label: "Sample " + key.id,
      labelSource: "recorded" as const,
      count: events.length,
      startedAt: events[0].time,
      lastActivity: events.filter((e) => e.time !== null).at(-1)?.time ?? null,
    }))
    .filter((row) => {
      const date =
        row.startedAt === null
          ? null
          : new Date(row.startedAt).toISOString().slice(0, 10);
      return (
        (!provider || row.provider === provider) &&
        (!keyword || row.id.includes(keyword.toLowerCase())) &&
        (!from || (date !== null && date >= from)) &&
        (!to || (date !== null && date <= to))
      );
    });
  return {
    ok: true,
    value: {
      items: rows.slice(start, start + limit),
      cursor: start + limit < rows.length ? String(start + limit) : null,
      partial: false,
    },
  };
};

import type { Detail } from "./timeline.js";
export const demoDetail: Detail = async (key) => {
  const sample = demo.find(
    (row) =>
      row.key.provider === key.provider &&
      row.key.id === key.id &&
      row.key.revision === key.revision,
  );
  if (!sample) return { ok: false, error: "missing" };
  const events = sample.events.map(({ time }, i) => ({
    id: `event-${i + 1}`,
    time,
  }));
  return {
    ok: true,
    value: {
      session: {
        ...key,
        version: 1,
        providerVersion: null,
        events: events.map(({ id }, order) => ({
          id,
          order,
          source: { line: order + 1, segment: 1 },
          kind: "message",
          speaker: order % 2 ? "assistant" : "developer",
          text:
            order % 2
              ? "We can compare both outcomes."
              : "Check whether a second write creates a duplicate.",
        })),
      },
      activity: {
        ...key,
        version: 2,
        events,
        startedAt: events[0].time,
        lastActivity:
          events.filter((e) => e.time !== null).at(-1)?.time ?? null,
      },
    },
  };
};
