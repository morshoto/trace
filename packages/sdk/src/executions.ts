import { z } from "zod";
import type { Execution, Session } from "./index.js";
import { timestamp } from "./replay.js";

type Summary = Pick<Execution, "names" | "match" | "skills">;
const unknown = (): Summary => ({ names: [], skills: [], match: "unknown" });
// Static vocabulary only. Never echo an unrecognized executable or argument.
const known = new Set(
  "git rg grep cat sed head tail less find ls pwd cd echo printf wc sort uniq cut awk jq node deno bun npm npx pnpm yarn tsc vitest python python3 pip pytest cargo rustc go make cmake docker gh curl mkdir cp mv rm touch chmod bash sh zsh".split(
    " ",
  ),
);
const readers = new Set(["cat", "head", "tail", "less", "sed", "rg", "grep"]);
const safeSkill = /^[a-z][a-z0-9-]{0,47}$/;
function references(word: string): Execution["skills"] {
  const match = word.match(/(?:^|\/)skills\/([^/]{1,120})\/SKILL\.md$/);
  if (!match) return [];
  const value = match[1];
  if (/[*?[\]]/.test(value)) return [{ name: null, pattern: true }];
  const pattern = value.startsWith("{") && value.endsWith("}");
  const names = pattern ? value.slice(1, -1).split(",") : [value];
  return names
    .filter(
      (n) => safeSkill.test(n) && !/^sk-|secret|token|password|canary/.test(n),
    )
    .map((name) => ({ name, pattern }));
}

// A bounded lexer for simple lists and pipelines. Unsupported syntax is opaque.
function commands(input: string): string[][] | null {
  if (input.length > 8192 || /[\0\r`$<>#()]/.test(input)) return null;
  const result: string[][] = [];
  let quote = "",
    word = "",
    active = false;
  let argv: string[] = [];
  function finishWord() {
    if (active) argv.push(word);
    active = false;
    word = "";
  }
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "\\" && quote !== "'") {
      if (++i >= input.length || input[i] === "\n") return null;
      word += input[i];
      active = true;
    } else if (quote) {
      if (ch === quote) quote = "";
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      active = true;
    } else if (ch === ";" || ch === "|" || ch === "&" || ch === "\n") {
      finishWord();
      if ((ch === "|" || ch === "&") && input[i + 1] === ch) i++;
      if (argv.length) result.push(argv);
      argv = [];
      if (result.length > 64) return null;
    } else if (ch === " " || ch === "\t") finishWord();
    else {
      active = true;
      word += ch;
    }
  }
  if (quote) return null;
  finishWord();
  if (argv.length) result.push(argv);
  return result.length <= 64 ? result : null;
}
export function summarizeCommand(input: string): Summary {
  const list = commands(input);
  if (!list) return unknown();
  const names = new Set<string>();
  const skills = new Map<string, Execution["skills"][number]>();
  for (const [cmd, ...args] of list) {
    if (!known.has(cmd)) continue;
    names.add(cmd);
    if (readers.has(cmd)) {
      for (const arg of args)
        for (const ref of references(arg)) skills.set(JSON.stringify(ref), ref);
    }
  }
  return {
    names: [...names],
    match: names.size ? "heuristic" : "unknown",
    skills: [...skills.values()],
  };
}

function duration(body: Record<string, unknown>) {
  let ms = body.duration_ms;
  const d = body.duration;
  if (
    d &&
    typeof d === "object" &&
    "secs" in d &&
    "nanos" in d &&
    typeof d.secs === "number" &&
    typeof d.nanos === "number" &&
    Number.isSafeInteger(d.secs) &&
    Number.isSafeInteger(d.nanos) &&
    d.nanos >= 0 &&
    d.nanos < 1e9
  )
    ms = d.secs * 1000 + Math.floor(d.nanos / 1e6);
  return typeof ms === "number" && Number.isSafeInteger(ms) && ms >= 0
    ? ms
    : null;
}
function command(value: unknown): Summary {
  if (typeof value === "string") return summarizeCommand(value);
  if (
    !Array.isArray(value) ||
    value.length > 1024 ||
    !value.every((x) => typeof x === "string" && x.length <= 8192)
  )
    return unknown();
  if (
    value.length === 3 &&
    /^(?:\/bin\/|\/usr\/bin\/)?(?:ba|z)?sh$/.test(value[0]) &&
    ["-c", "-lc"].includes(value[1])
  )
    return summarizeCommand(value[2]);
  const first = value[0];
  return known.has(first)
    ? {
        names: [first],
        match: "observed",
        skills: readers.has(first) ? value.slice(1).flatMap(references) : [],
      }
    : unknown();
}
function fromArgs(args: unknown): Summary {
  if (typeof args !== "string" || args.length > 16384) return unknown();
  try {
    const parsed = JSON.parse(args);
    return command(parsed?.cmd ?? parsed?.command);
  } catch {
    return unknown();
  }
}

export const nativeCommand = z.object({
  type: z.literal("CommandExecution"),
  id: z.string().min(1),
  command: z.array(z.string()).nonempty(),
  status: z.enum(["completed", "failed"]),
  exit_code: z.int().nullish(),
  duration: z.unknown().optional(),
});

type Input = {
  session: Session;
  rows: {
    line: number;
    segment: number;
    raw: Record<string, unknown> | null;
    supported: boolean;
  }[];
};
type Call = { kind: Execution["kind"]; summary: Summary };
export function executions({ session, rows }: Input): Execution[] | null {
  if (session.provider !== "codex" || !rows.some((r) => r.supported))
    return null;
  const anchors = new Map(session.events.map((e) => [e.source.line, e]));
  const calls = new Map<string, Call>();
  const completed = new Map<
    string,
    { order: number; entry: Execution; direct: boolean }
  >();
  for (const { line, raw, supported, segment } of rows) {
    const event = anchors.get(line);
    if (!supported || !raw || !event || event.source.segment !== segment)
      continue;
    let b = raw.payload;
    if (
      session.providerVersion === "0.169.1" &&
      raw.type === "event_msg" &&
      b &&
      typeof b === "object" &&
      "type" in b &&
      b.type === "item_completed" &&
      "turn_id" in b &&
      typeof b.turn_id === "string" &&
      b.turn_id &&
      "item" in b
    ) {
      const item = nativeCommand.safeParse(b.item);
      if (!item.success) continue;
      // Share the direct completion key with legacy end events and wrappers.
      b = { ...item.data, type: "exec_command_end", call_id: item.data.id };
    }
    if (
      !b ||
      typeof b !== "object" ||
      !("call_id" in b) ||
      typeof b.call_id !== "string" ||
      !b.call_id ||
      !("type" in b)
    )
      continue;
    const body = b as Record<string, unknown>;
    const k = JSON.stringify([event.source.agent, b.call_id]);
    const direct = raw.type === "event_msg" && body.type === "exec_command_end";
    if (
      raw.type === "response_item" &&
      (body.type === "function_call" || body.type === "custom_tool_call")
    ) {
      const name = body.name;
      if (typeof name !== "string") continue;
      const kind = [
        "exec_command",
        "shell_command",
        "shell",
        "functions.exec_command",
      ].includes(name)
        ? "shell"
        : name.startsWith("mcp__")
          ? "mcp"
          : "wrapper";
      calls.set(k, {
        kind,
        summary: kind === "shell" ? fromArgs(body.arguments) : unknown(),
      });
      continue;
    }
    const call = calls.get(k);
    const prior = completed.get(k);
    if (prior && (!direct || prior.direct)) continue;
    if (
      !direct &&
      (!call ||
        raw.type !== "response_item" ||
        !["function_call_output", "custom_tool_call_output"].includes(
          String(body.type),
        ))
    )
      continue;
    if (
      !direct &&
      (typeof body.output !== "string" ||
        (body.status !== undefined &&
          body.status !== "completed" &&
          body.status !== "failed") ||
        body.session_id != null ||
        /^(?:Process|Script) running with (?:session|cell) ID /im.test(
          body.output.slice(0, 1024),
        ))
    )
      continue;
    const summary =
      direct && body.command !== undefined
        ? command(body.command)
        : (call?.summary ?? unknown());
    const exit = body.exit_code;
    const entry: Execution = {
      ...summary,
      id: `exec_${event.id}`,
      event: event.id,
      kind: direct ? "shell" : (call?.kind ?? "wrapper"),
      time: timestamp(raw.timestamp),
      exit:
        typeof exit === "number" && Number.isSafeInteger(exit) ? exit : null,
      durationMs: duration(body),
    };
    completed.set(k, { entry, order: event.order, direct });
  }
  return [...completed.values()]
    .sort((a, b) => a.order - b.order)
    .map((r) => r.entry);
}

// The caller supplies a single validated revision. Unsupported differs from empty.
export function commandCounts(rows: readonly Execution[] | null) {
  if (rows === null) return null;
  const counts = new Map<
    string,
    { name: string; count: number; heuristic: number }
  >();
  for (const row of rows) {
    if (row.kind !== "shell" || row.match === "unknown") continue;
    for (const name of new Set(row.names)) {
      if (!known.has(name)) continue;
      const item = counts.get(name) ?? { name, count: 0, heuristic: 0 };
      item.count++;
      if (row.match === "heuristic") item.heuristic++;
      counts.set(name, item);
    }
  }
  return [...counts.values()].sort(
    (a, b) =>
      b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}
