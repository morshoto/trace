import type { LocalClient } from "../src/bridge.js";
import type { LogEvent, Answer, ReplayEvent } from "@trace-internal/sdk";
export const harbor = { id: "harbor", revision: 2, provider: "codex" } as const;
export function exchange(
  mode: "normal" | "long" | "missing" | "goal" | "partialGoal" = "normal",
): LocalClient {
  const entries: LogEvent[] = [];
  function anchor(line: number, time: number, order: number, item = 0) {
    return {
      source: { line, segment: line < 7 ? 1 : 2, block: null },
      order,
      item,
      agent: null,
      event: "line" + line,
      time,
      confidence: "observed" as const,
    };
  }
  entries.push({
    ...anchor(2, 1, 0),
    kind: "goal",
    role: "context",
    text: "Plan a visit",
  });
  if (mode === "missing")
    entries[0] = {
      ...anchor(2, 1, 0),
      kind: "gap",
      role: "unknown",
      confidence: "uncertain",
      text: "omitted",
    };
  entries.push({
    ...anchor(3, 2, 1),
    kind: "prompt",
    role: "developer",
    text: "Check the dates",
  });
  const questions = ["When?", "Where?", "Notes?", "Continue?"].map(
    (text, index) => ({
      ...anchor(5, 3, 2, index),
      kind: "question" as const,
      role: "assistant" as const,
      callId: "ask_9",
      index,
      text,
      options: [["Soon", "Later"], ["Desk", "Desk"], [], ["Yes", "No"]][index],
      ...(index === 0 ? { header: "Time" } : {}),
      ...(index !== 2 ? { descriptions: ["Detail 0", "Detail 1"] } : {}),
    }),
  );
  entries.push(...questions, {
    ...anchor(6, 4, 3),
    kind: "gap",
    role: "unknown",
    confidence: "uncertain",
    text: "omitted",
  });
  const extra = mode === "long" ? 1000 : 0;
  for (let i = 0; i <= extra; i++)
    entries.push({
      ...anchor(8 + i, 5, 4 + i),
      kind: "progress",
      role: "assistant",
      text: i === 500 ? "<img src=x>確認".repeat(120) : "Checking",
    });
  const replies = [2, 0, 1].map((index, item) => ({
    ...anchor(9 + extra, 6, 5 + extra, item),
    kind: "reply" as const,
    role: "developer" as const,
    callId: "ask_9",
    index,
    question: questions[index].text,
    text: ["午後", "Later", "Desk"][item],
  }));
  entries.push(...replies, {
    ...anchor(10 + extra, 7, 6 + extra),
    kind: "final",
    role: "assistant",
    text: "Ready",
  });
  const goalsOnly = mode === "goal" || mode === "partialGoal";
  if (goalsOnly) entries.splice(1);
  if (mode === "partialGoal")
    entries.push({
      ...anchor(3, 2, 1),
      kind: "gap",
      role: "unknown",
      confidence: "uncertain",
      text: "partial",
    });
  const answers: Answer[] = goalsOnly
    ? []
    : questions.map((question, i) => ({
        question,
        reply: [replies[1], replies[2], replies[0], null][i],
        status: (["choice", "ambiguous", "free-text", "pending"] as const)[i],
        selected: i === 0 ? 1 : null,
      }));
  const physical = entries.filter((e) => !e.item);
  const events: ReplayEvent[] = physical.map((e, order) => ({
    id: e.event,
    order,
    source: { segment: e.source.segment, line: e.source.line },
    ...(e.kind === "gap" && e.text === "partial"
      ? { kind: "gap" as const, reason: "partial" as const }
      : e.event === "line5" || e.event === "line6"
        ? {
            kind: "tool" as const,
            speaker: "tool" as const,
            callId: "ask_9",
            output: "",
          }
        : {
            kind: "message" as const,
            speaker:
              e.kind === "reply" || e.role === "tool"
                ? ("context" as const)
                : e.role,
            text:
              e.kind === "reply" || e.kind === "goal" ? "[omitted]" : e.text,
          }),
  }));
  const row = {
    label: "Plan a harbor visit",
    labelSource: "recorded" as const,
    ...harbor,
    startedAt: 1,
    lastActivity: physical.at(-1)?.time ?? null,
    count: events.length,
  };
  return {
    search: async () => ({
      ok: true,
      value: { items: [row], partial: false, cursor: null },
    }),
    stats: async () => ({
      ok: true,
      value: {
        sessions: 1,
        events: events.length,
        observedSessions: 0,
        tokens: null,
        unknownDates: 0,
        daily: [{ date: "1970-01-01", events: events.length, tokens: null }],
        recent: [row],
      },
    }),
    detail: async () => ({
      ok: true,
      value: {
        ok: true,
        warnings: mode === "partialGoal" ? ["partial"] : [],
        session: { ...harbor, version: 1, providerVersion: "0.169.1", events },
        details: goalsOnly
          ? []
          : [
              { id: "line5", tool: { kind: "call", callId: "ask_9" } },
              { id: "line6", tool: { kind: "result", callId: "ask_9" } },
            ],
        activity: {
          ...harbor,
          version: 2,
          startedAt: 1,
          lastActivity: row.lastActivity,
          events: physical.map((e) => ({ id: e.event, time: e.time })),
        },
        log: {
          key: harbor,
          events: entries,
          version: 3,
          directory: null,
          usage: null,
          executions: goalsOnly
            ? []
            : [
                {
                  kind: "wrapper",
                  event: "line6",
                  id: "exec_line6",
                  time: 4,
                  exit: null,
                  durationMs: null,
                  skills: [],
                  names: [],
                  match: "unknown",
                },
              ],
        },
        answers,
        commandCounts: [],
      },
    }),
  };
}

import type { EvidenceVisit } from "../src/evidence.js";
export function replyVisit(missing: boolean, back: () => void): EvidenceVisit {
  return {
    back,
    onTarget: () => {},
    ...(!missing && {
      target: {
        ...harbor,
        version: 3 as const,
        event: "line9",
        item: 0,
        agent: null,
        option: null,
        start: 0,
        end: 2,
      },
    }),
  };
}

// ResizeObserver may replace estimated row heights after the first focus.
export async function requireVisibleReply(reply: HTMLElement) {
  await document.fonts.ready;
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    ),
  );
  const viewport = reply.closest(".viewport")?.getBoundingClientRect();
  const row = reply.getBoundingClientRect();
  if (
    !viewport ||
    document.activeElement !== reply ||
    row.top < Math.max(viewport.top, 0) ||
    row.bottom > Math.min(viewport.bottom, window.innerHeight)
  ) {
    throw new Error("Focused reply is outside the visible timeline");
  }
}
