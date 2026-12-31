import { activity } from "../../../contracts/v2/activity.mjs";
import type { Reader, Session } from "./ports.js";

// Dashboard dates use four UTC year digits, including after timezone conversion.
function calendarTime(ms: number) {
  const year = new Date(ms).getUTCFullYear();
  return year >= 0 && year <= 9999 ? ms : null;
}

export function timestamp(input: unknown): number | null {
  if (
    typeof input === "number" &&
    Number.isSafeInteger(input) &&
    Math.abs(input) <= 8640000000000000
  )
    return calendarTime(input);
  if (
    typeof input === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      input,
    )
  ) {
    const ms = Date.parse(input);
    const wall = Date.parse(input.replace(/[+-]\d\d:\d\d$/, "Z"));
    if (
      Number.isFinite(ms) &&
      Number.isFinite(wall) &&
      new Date(wall).toISOString().slice(0, 19) === input.slice(0, 19)
    )
      return calendarTime(ms);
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
