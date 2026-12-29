import { activity } from "../../../contracts/v2/activity.mjs";
import type { Reader, Session } from "./ports.js";

export function timestamp(input: unknown): number | null {
  if (
    typeof input === "number" &&
    Number.isSafeInteger(input) &&
    Math.abs(input) <= 8640000000000000
  )
    return input;
  if (
    typeof input === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(input)
  ) {
    const ms = Date.parse(input);
    if (
      Number.isFinite(ms) &&
      new Date(ms).toISOString().slice(0, 19) === input.slice(0, 19)
    )
      return ms;
  }
  return null;
}

export function finish(
  session: Session,
  times: (number | null)[],
): ReturnType<Reader["read"]> {
  return {
    ok: true,
    session,
    activity: activity(session, times),
    warnings: session.events.some((e) => e.kind === "gap") ? ["partial"] : [],
  };
}
export function record(line: string) {
  try {
    return JSON.parse(line) ?? {};
  } catch {
    return null;
  }
}
