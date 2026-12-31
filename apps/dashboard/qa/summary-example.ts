import type { LocalClient } from "../src/bridge.js";
import { browse, inspectProject, project } from "./facet-example.js";

// Mirror the scoped project fixture. Other states exercise missing data and model changes.
export function summaryExample(
  mode: "project" | "mixed" | "missing" | "long" = "project",
  commands?: string[],
): LocalClient {
  return {
    search: browse,
    stats: async () => ({
      ok: true,
      value: {
        sessions: 1,
        events: 4,
        unknownDates: 0,
        tokens: null,
        observedSessions: 0,
        daily: [{ date: "2026-11-01", events: 4, tokens: null }],
        recent: [project],
      },
    }),
    detail: async (key) => {
      const result = await inspectProject(key);
      if (!result.ok || !result.value.log)
        return { ok: false, error: "missing" };
      const { log, activity, session } = result.value;
      const mixed = mode === "mixed" || mode === "long";
      const output = mixed ? [4, 11, 6, 19] : [0];
      const event = (i: number) => session.events[i].id;
      log.events.push(
        ...session.events.slice(1).map((row, i) => ({
          event: row.id,
          agent: null,
          item: 0,
          order: i + 1,
          source: { ...row.source, block: null },
          time: activity.events[i + 1].time,
          kind: "gap" as const,
          confidence: "uncertain" as const,
          role: "unknown" as const,
          text: "unknown",
        })),
      );
      if (mode !== "missing") {
        log.executions = ["git", "rg"].map((name, i) => ({
          id: "exec_" + event(i + 1),
          event: event(i + 1),
          kind: "shell",
          match: "observed",
          names: mixed && i === 1 ? [name, "git"] : [name],
          time: activity.events[i + 1].time,
          exit: mixed ? i : null,
          durationMs: mixed ? 120 + i : null,
          skills: mixed && i ? [{ name: null, pattern: true }] : [],
        }));
        if (commands) {
          log.executions = commands.length ? log.executions : [];
          if (commands.length) {
            log.executions[0].names = commands;
            log.executions[1].names = [commands[0]];
          }
        }
        log.usage = {
          coverage: mixed ? "complete" : "partial",
          input: mixed ? 70 : null,
          cachedInput: mixed ? 20 : null,
          output: mixed ? 40 : 0,
          total: mixed ? 110 : null,
          samples: output.map((n, i) => ({
            event: event(mixed ? i : 3),
            time: activity.events[mixed ? i : 3].time,
            output: n,
          })),
          bins: output.map((n, i) => ({ start: i, end: i + 1, output: n })),
          models: mixed
            ? [
                { event: event(0), model: "example-a" },
                {
                  event: event(2),
                  model:
                    mode === "long" ? "model-" + "a".repeat(88) : "example-b",
                },
              ]
            : [],
        };
      }
      return {
        ok: true,
        value: {
          ...result.value,
          ok: true,
          warnings: ["partial"],
          commandCounts: commands
            ? commands.map((name, i) => ({
                name,
                count: i === 0 ? 2 : 1,
                heuristic: 0,
              }))
            : (log.executions?.map((e) => ({
                name: e.names[0],
                count:
                  log.executions?.filter((row) =>
                    row.names.includes(e.names[0]),
                  ).length ?? 0,
                heuristic: 0,
              })) ?? null),
        },
      };
    },
  };
}
