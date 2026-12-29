import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { Session } from "../v1/session.mjs";

const instant = z.int().min(-8640000000000000).max(8640000000000000).nullable();
export function day(value) {
  return instant.parse(value) === null
    ? null
    : new Date(value).toISOString().split("T")[0];
}
export function activity(input, times) {
  const { provider, id, revision, events } = Session.parse(input);
  const values = z
    .array(instant)
    .length(events.length)
    .parse(times === undefined ? events.map(() => null) : times);
  return {
    version: 2,
    provider,
    id,
    revision,
    startedAt: values[0] ?? null,
    lastActivity: values.reduce(
      (last, t) => (t !== null && (last === null || last < t) ? t : last),
      null,
    ),
    events: events.map(({ id }, i) => ({ id, time: values[i] })),
  };
}
export function verify(session, record) {
  if (
    !isDeepStrictEqual(
      record,
      activity(
        session,
        record.events.map((e) => e.time),
      ),
    )
  )
    throw Error("invalid activity evidence");
  return record;
}
export function resume(previous, record, next, times) {
  verify(previous, record);
  if (
    previous.id !== next.id ||
    previous.provider !== next.provider ||
    next.revision <= previous.revision ||
    !isDeepStrictEqual(
      previous.events,
      next.events.slice(0, previous.events.length),
    )
  )
    throw Error("expected append");
  const fresh = activity(next, times);
  const merged = fresh.events.map(({ time }, i) => {
    const prior = record.events[i]?.time;
    if (prior != null && time !== null && prior !== time)
      throw Error("conflicting timestamp");
    return prior ?? time;
  });
  return activity(next, merged);
}
