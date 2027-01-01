import type { LocalClient } from "../src/bridge.js";
import type { ReplayEvent } from "@trace-internal/sdk";

// Expected replay of the invented multi-block input in acceptance.mjs.
const key = { id: "shared", provider: "claude", revision: 5 } as const;
const time = Date.parse("2026-01-02T00:00:00Z");
const result = { segment: 1, line: 4, providerId: "result" };
const events: ReplayEvent[] = [
  {
    id: "start",
    order: 0,
    source: { segment: 1, line: 1 },
    kind: "message",
    speaker: "developer",
    text: "review",
  },
  {
    id: "use",
    order: 1,
    parent: "start",
    source: { segment: 1, line: 3 },
    kind: "tool",
    speaker: "tool",
    callId: "pair",
    output: "check",
  },
  {
    id: "result",
    order: 2,
    parent: "use",
    source: { ...result, block: 0 },
    kind: "tool",
    speaker: "tool",
    callId: "pair",
    output: "done",
  },
  {
    id: "result_b1",
    order: 3,
    parent: "use",
    source: { ...result, block: 1 },
    kind: "gap",
    reason: "unknown",
  },
  {
    id: "result_b2",
    order: 4,
    parent: "use",
    source: { ...result, block: 2 },
    kind: "message",
    speaker: "unknown",
    text: "review",
  },
];
const row = {
    label: "Review a shared draft",
    labelSource: "recorded" as const,
  ...key,
  count: events.length,
  startedAt: time,
  lastActivity: time,
};

export const replayExample: LocalClient = {
  search: async () => ({
    ok: true,
    value: { items: [row], cursor: null, partial: true },
  }),
  stats: async () => ({
    ok: true,
    value: {
      sessions: 1,
      events: 5,
      unknownDates: 0,
      tokens: null,
      observedSessions: 0,
      daily: [{ date: "2026-01-02", events: 5, tokens: null }],
      recent: [row],
    },
  }),
  detail: async (selected) => {
    if (
      selected.id !== key.id ||
      selected.provider !== key.provider ||
      selected.revision !== key.revision
    )
      return { ok: false, error: "missing" };
    return {
      ok: true,
      value: {
        ok: true,
        warnings: ["partial"],
        log: {
          version: 3,
          key,
          directory: null,
          executions: null,
          usage: {
            input: null,
            cachedInput: null,
            total: null,
            output: null,
            coverage: "unknown",
            samples: [],
            bins: [],
            models: [{ event: "use", model: null }],
          },
          events: events.map((e) => {
            const base = {
              event: e.id,
              agent: null,
              item: 0,
              source: {
                segment: e.source.segment,
                line: e.source.line,
                block: e.source.block ?? null,
              },
              order: e.order,
              time,
            };
            if (e.kind === "tool")
              return {
                ...base,
                role: "tool" as const,
                confidence: "observed" as const,
                kind: "tool" as const,
                text: "",
              };
            if (e.kind === "gap")
              return {
                ...base,
                role: "unknown" as const,
                confidence: "uncertain" as const,
                kind: "gap" as const,
                text: e.reason,
              };
            return {
              ...base,
              role: e.speaker,
              confidence:
                e.speaker === "unknown"
                  ? ("uncertain" as const)
                  : ("observed" as const),
              kind: "message" as const,
              text: e.text,
            };
          }),
        },
        session: { ...key, version: 1, providerVersion: "2.1.231", events },
        activity: {
          ...key,
          version: 2,
          startedAt: time,
          lastActivity: time,
          events: events.map(({ id }) => ({ id, time })),
        },
        details: [
          {
            id: "use",
            parentUuid: "start",
            tool: { kind: "call", callId: "pair" },
          },
          {
            id: "result",
            parentUuid: "use",
            tool: { kind: "result", callId: "pair" },
          },
          { id: "result_b1", parentUuid: "use" },
          { id: "result_b2", parentUuid: "use" },
        ],
      },
    };
  },
};
