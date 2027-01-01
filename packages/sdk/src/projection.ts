import { plainTitle, projectOpening } from "./preview-title.js";
import { facets } from "./facets.js";
import { executions } from "./executions.js";
import { usage } from "./usage.js";
import type { Activity, Session, ReplayDetail, Reader } from "./ports.js";
import { legacyReplay, readReplay } from "./replay-v3.js";
import { logEvents } from "./codex-log.js";

// Internal only. Raw adapter rows never become part of the returned inspection.
export type ProjectionRow = {
  line: number;
  segment: number;
  raw: Record<string, unknown> | null;
  supported: boolean;
  child: boolean;
  usageTarget?: string;
};
export type ProjectionInput = {
  session: Session;
  activity: Activity;
  details?: ReplayDetail[];
  rows: ProjectionRow[];
};

export function project(
  result: ReturnType<Reader["read"]>,
  rows: ProjectionRow[],
  source: string | Buffer,
): ReturnType<Reader["read"]> {
  if (!result.ok) return result;
  const input: ProjectionInput = {
    session: result.session,
    activity: result.activity,
    details: result.details,
    rows,
  };
  const log = legacyReplay(input.session, input.activity);
  if (input.session.provider === "codex")
    log.events = logEvents(input, log.events);
  log.executions = executions(input);
  log.usage = usage(input);
  if (log.usage?.samples.some((sample) => sample.target)) {
    const visible = new Set(
      log.events
        .filter(
          (e) =>
            e.role === "assistant" &&
            e.confidence === "observed" &&
            e.agent === null,
        )
        .map((e) => e.event),
    );
    for (const sample of log.usage.samples)
      if (sample.target && !visible.has(sample.target)) delete sample.target;
  }
  const { directory, title: recorded } = facets(input);
  const title = plainTitle(recorded, result.session.id);
  log.directory = directory;
  const item = {
    ...result,
    // Child envelopes may have no agent ID or only assistant/tool rows.
    ...(rows.some((row) => row.child)
      ? { unresolvedBranch: true as const }
      : {}),
    ...(title ? { title } : {}),
    log: readReplay(result.session, log),
  };
  projectOpening(item, source, recorded);
  return item;
}
