import { executions } from "./executions.js";
import { usage } from "./usage.js";
import type { Activity, Session, ReplayDetail, Reader } from "./ports.js";
import { legacyReplay, readReplay, type LogEvent } from "./replay-v3.js";
import { timestamp } from "./replay.js";

// Internal only. Raw adapter rows never become part of the returned inspection.
export type ProjectionRow = {
  line: number;
  segment: number;
  raw: Record<string, unknown> | null;
  supported: boolean;
  child: boolean;
};
export type ProjectionInput = {
  session: Session;
  activity: Activity;
  details?: ReplayDetail[];
  rows: ProjectionRow[];
};

function anchors(input: ProjectionInput, events: LogEvent[]) {
  if (input.session.provider !== "codex") return events;
  const lines = new Set(events.map((e) => e.source.line));
  // A cumulative count may have attached to the preceding v1 event.
  // Keep its own source position for the v3 record-order series.
  for (const { line, segment, raw } of input.rows) {
    if (lines.has(line) || raw?.type === "session_meta") continue;
    events.push({
      kind: "gap",
      text: "omitted",
      source: { line, segment, block: null },
      order: 0,
      item: 0,
      event: "line" + line,
      agent: null,
      time: timestamp(raw?.timestamp),
      role: "unknown",
      confidence: "uncertain",
    });
  }
  events.sort((a, b) => a.source.line - b.source.line);
  for (const [order, e] of events.entries()) e.order = order;
  return events;
}

export function project(
  result: ReturnType<Reader["read"]>,
  rows: ProjectionRow[],
): ReturnType<Reader["read"]> {
  if (!result.ok) return result;
  const input: ProjectionInput = {
    session: result.session,
    activity: result.activity,
    details: result.details,
    rows,
  };
  const log = legacyReplay(input.session, input.activity);
  log.executions = executions(input);
  log.events = anchors(input, log.events);
  log.usage = usage(input);
  return { ...result, log: readReplay(result.session, log) };
}
