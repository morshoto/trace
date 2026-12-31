import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  localIndex,
  createSessionBrowser,
  readIndexedSessions,
  sessionStats,
  syncSessions,
  validStatsFilters,
} from "@trace-internal/sdk";
import { briefingCommand, briefingUsage } from "./briefing.js";
import { dashboard } from "./dashboard.js";
import { evaluateCommand } from "./evaluate.js";
import { exportCommand, exportUsage } from "./export.js";
import { growthCommand, growthUsage } from "./growth.js";
import { profileCommand } from "./profile.js";
import { printRows, query } from "./query.js";

export { project } from "@trace-internal/sdk";

const usage =
  "Usage: trace-mentor help | version | sync | sessions | inspect | analyze | decisions | stats | growth | profile | evaluate | history | briefing | export | dashboard\n  evaluate, history: --root DIR --cache DIR --provider codex|claude --id ID --revision N [--json]\n  evaluate: --eligibility | --evaluator local-rubric-v1 [--profile FILE] [--preview] [--force]\n  profile: [--profile FILE] [--json]\n  dashboard: --root DIR --cache DIR [--no-open] [--port PORT] [--headless] [--profile FILE]\n  sync, sessions, inspect, analyze, decisions, stats: --root DIR --cache DIR [--json]\n  sessions: [--provider codex|claude] [--keyword TEXT] [--facets] [--directory KEY] [--hour UTC_HOUR] [--from DATE] [--to DATE] [--limit N] [--cursor TOKEN]\n  inspect, analyze, decisions: --provider codex|claude --id ID --revision N\n  stats: [--facets] [--directory KEY] [--provider codex|claude] [--from DATE] [--to DATE]\n  " +
  growthUsage;

function sync(cache: string, root: string, json: boolean) {
  const { count, warnings } = syncSessions(cache, root, (code) =>
    console.error("warning: " + code),
  );
  console.log(
    json
      ? JSON.stringify({ count, warnings })
      : `${count} sessions, ${warnings} warnings`,
  );
  return warnings ? 3 : 0;
}

export async function main(args: string[]): Promise<number> {
  const [command = "help", ...rest] = args;
  if (command === "export") return exportCommand(rest);
  if (command === "growth") return growthCommand(rest);
  if (command === "briefing") return briefingCommand(rest);
  if (command === "dashboard") return dashboard(rest);
  if (command === "evaluate" || command === "history")
    return evaluateCommand(command, rest);
  if (command === "profile") return profileCommand(rest);
  if (!rest.length) {
    if (["help", "--help", "-h"].includes(command)) {
      console.log(usage);
      console.log(`  ${briefingUsage}`);
      console.log(`  ${exportUsage}`);
      return 0;
    }
    if (["version", "--version", "-v"].includes(command)) {
      console.log("trace-mentor 0.1.0");
      return 0;
    }
  }
  let options: Record<string, string | boolean | undefined>;
  let root: string, cache: string, json: boolean;
  try {
    if (
      ![
        "sync",
        "sessions",
        "inspect",
        "analyze",
        "decisions",
        "stats",
      ].includes(command)
    )
      throw Error();
    const { values, tokens } = parseArgs({
      args: rest,
      tokens: true,
      options: {
        provider: { type: "string" },
        facets: { type: "boolean" },
        directory: { type: "string" },
        hour: { type: "string" },
        keyword: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        cursor: { type: "string" },
        limit: { type: "string" },
        id: { type: "string" },
        revision: { type: "string" },
        root: { type: "string" },
        cache: { type: "string" },
        json: { type: "boolean" },
      },
    });
    if (
      !values.root ||
      !values.cache ||
      tokens.length !== Object.keys(values).length
    )
      throw Error();
    root = values.root;
    cache = values.cache;
    json = !!values.json;
    const { root: _root, cache: _cache, json: _json, ...restOptions } = values;
    options = restOptions;
    if (command === "sync" && Object.keys(options).length) throw Error();
  } catch {
    console.error(usage);
    return 2;
  }
  try {
    if (command === "sync") return sync(cache, root, json);
    if (command === "stats") {
      if (!validStatsFilters(options)) {
        console.error(usage);
        return 2;
      }
      const result = options.facets
        ? await createSessionBrowser(cache, root).stats(options)
        : undefined;
      if (result && !result.ok) throw Error();
      const stats =
        result?.value ??
        sessionStats(readIndexedSessions(cache, root), options);
      if (json) console.log(JSON.stringify(stats));
      else {
        if (stats.coverage) {
          const { available, indexed, partial } = stats.coverage;
          console.log(`Readable: ${available}/${indexed}, partial: ${partial}`);
          if (indexed && !available) {
            console.log("Activity unavailable. Repair sources and sync again.");
            return 0;
          }
        }
        console.log(
          `Sessions: ${stats.sessions}\nEvents: ${stats.events}\nUnknown date: ${stats.unknownDates}`,
        );
        console.log(
          `Tokens: ${stats.tokens ?? "unknown"}\nUsage coverage: ${stats.observedSessions}/${stats.sessions} sessions`,
        );
        console.log("DATE (UTC)\tEVENTS\tTOKENS");
        for (const day of stats.daily)
          console.log(
            [day.date, day.events, day.tokens ?? "unknown"].join("\t"),
          );
      }
      return 0;
    }
    if (command !== "sessions" || Object.keys(options).length) {
      const code = await query(command, cache, root, json, options);
      if (code === 2) console.error(usage);
      return code;
    }
    const rows = localIndex(cache, root).list();
    if (json) console.log(JSON.stringify(rows));
    else printRows(rows);
    return 0;
  } catch {
    if (command === "analyze" || command === "decisions")
      console.error(
        "Analysis evidence unavailable. Check the revision and run sync.",
      );
    else
      console.error(
        "Local index failed. Check inputs or use a separate cache.",
      );
    return 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2));
