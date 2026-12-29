import { isDeepStrictEqual } from "node:util";
import { Review } from "../v1/evaluation.mjs";
import { verify } from "./activity.mjs";
import { capability } from "./eligibility.mjs";

function project(event, time) {
  const { id, kind, speaker } = event;
  switch (kind) {
    case "message":
      return { id, time, kind, speaker, text: event.text };
    case "tool":
      return {
        id,
        time,
        kind,
        speaker,
        callId: event.callId,
        hasOutput: event.output.length > 0,
      };
    case "gap":
      return { id, time, kind, speaker: null, reason: event.reason };
  }
}

export function privateDetail(request, input, dates) {
  try {
    const { session, decisions } = Review.parse(input);
    const { provider, id, revision } = session;
    const key = { provider, id, revision };
    if (!isDeepStrictEqual(request, key))
      return { ok: false, error: "conflict" };
    const { events } = verify(session, dates);
    return {
      ok: true,
      value: {
        key,
        capability: capability(session),
        events: session.events.map((event, i) =>
          project(event, events[i].time),
        ),
        evidence: decisions.map(({ id, event, proposal }) => ({
          decision: id,
          event,
          ...(proposal === undefined ? {} : { proposal }),
        })),
      },
    };
  } catch {
    return { ok: false, error: "invalid" };
  }
}
