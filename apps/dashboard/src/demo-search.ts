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
