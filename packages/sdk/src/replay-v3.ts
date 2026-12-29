import { z } from "zod";
import type { Key } from "./ports.js";

const id = z.string().regex(/^[A-Za-z0-9_-]+$/);
const count = z.int().nonnegative();
const key = z.strictObject({
  provider: z.enum(["codex", "claude"]),
  id,
  revision: z.int().positive(),
});
const same = (a: Key, b: Key) =>
  a.provider === b.provider && a.id === b.id && a.revision === b.revision;
const label = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[^/\\\p{Cc}\p{Cf}]+$/u);
const name = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9_.+-]{0,95}$/);
const coverage = z.enum(["unknown", "partial", "complete"]);
const directory = { key: id, label };
const identity = { event: id, agent: id.nullable(), item: count };
const base = {
  ...identity,
  order: count,
  time: z.int().nullable(),
  text: z.string(),
  role: z.enum(["developer", "assistant", "tool", "context", "unknown"]),
  confidence: z.enum(["observed", "uncertain"]),
};
const question = { callId: id, index: count };
const row = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.enum([
      "prompt",
      "goal",
      "message",
      "progress",
      "final",
      "gap",
      "tool",
    ]),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("question"),
    ...question,
    options: z.array(z.string()),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("reply"),
    ...question,
    question: z.string(),
  }),
]);
export type LogEvent = z.infer<typeof row>;
const roles: Record<LogEvent["kind"], string[]> = {
  prompt: ["developer"],
  goal: ["context"],
  question: ["assistant"],
  reply: ["developer", "unknown"],
  progress: ["assistant"],
  final: ["assistant"],
  message: ["unknown", "assistant", "context", "developer"],
  gap: ["unknown"],
  tool: ["tool"],
};
const usage = z
  .strictObject({
    input: count.nullable(),
    cachedInput: count.nullable(),
    output: count.nullable(),
    total: count.nullable(),
    coverage,
    bins: z
      .array(z.strictObject({ start: count, end: count, output: count }))
      .max(20),
    models: z.array(z.strictObject({ event: id, model: label.nullable() })),
  })
  .refine((u) => {
    if (u.input !== null && u.cachedInput !== null && u.cachedInput > u.input)
      return false;
    if (
      u.input !== null &&
      u.output !== null &&
      u.total !== null &&
      u.input + u.output !== u.total
    )
      return false;
    const counters = [u.input, u.cachedInput, u.output, u.total];
    if (u.coverage === "unknown" && counters.some((v) => v !== null))
      return false;
    if (u.coverage === "complete" && counters.some((v) => v === null))
      return false;
    return u.output === null
      ? !u.bins.length
      : u.bins.length > 0 &&
          u.bins.every(
            (b, i) => b.start === (u.bins[i - 1]?.end ?? 0) && b.end > b.start,
          ) &&
          u.bins.reduce((n, b) => n + b.output, 0) === u.output;
  });
const execution = z
  .strictObject({
    id,
    event: id,
    kind: z.enum(["shell", "mcp", "wrapper"]),
    names: z.array(name),
    match: z.enum(["observed", "heuristic", "unknown"]),
    exit: z.int().nullable(),
    durationMs: count.nullable(),
    time: z.int().nullable(),
    skills: z.array(
      z.strictObject({ name: name.nullable(), pattern: z.boolean() }),
    ),
  })
  .refine(
    (e) =>
      new Set(e.names).size === e.names.length &&
      e.skills.every((s) => s.pattern || s.name !== null),
  );
const replay = z.strictObject({
  version: z.literal(3),
  key,
  events: z.array(row),
  directory: z.strictObject(directory).nullable(),
  usage: usage.nullable(),
  executions: z.array(execution).nullable(),
});
export type ReplayV3 = z.infer<typeof replay>;
export type LogUsage = z.infer<typeof usage>;
export type Execution = z.infer<typeof execution>;
function requireValid(ok: boolean) {
  if (!ok) throw Error("Invalid scoped replay");
}
export function readReplay(scope: Key, input: unknown): ReplayV3 {
  const parsed = replay.safeParse(input);
  if (!parsed.success || !same(parsed.data.key, scope))
    throw Error("Invalid scoped replay");
  const data = parsed.data;
  const seen = new Set<string>();
  for (const [i, e] of data.events.entries()) {
    const prev = data.events[i - 1];
    requireValid(roles[e.kind].includes(e.role));
    requireValid(
      e.role !== "developer" ||
        (e.agent === null && e.confidence === "observed"),
    );
    requireValid(e.role !== "unknown" || e.confidence === "uncertain");
    if (prev && prev.order === e.order) {
      requireValid(
        prev.event === e.event &&
          prev.item < e.item &&
          prev.agent === e.agent &&
          prev.time === e.time,
      );
    } else {
      requireValid(!seen.has(e.event) && (!prev || prev.order < e.order));
      seen.add(e.event);
    }
  }
  const executions = new Set<string>();
  for (const e of data.executions ?? []) {
    requireValid(!executions.has(e.id) && seen.has(e.event));
    executions.add(e.id);
  }
  for (const turn of data.usage?.models ?? [])
    requireValid(seen.has(turn.event));
  return data;
}
const excerpt = z.strictObject({
  version: z.literal(3),
  ...key.shape,
  ...identity,
  start: count,
  end: count,
  option: count.nullable(),
});
export type EvidenceSpan = z.infer<typeof excerpt>;
export function resolveExcerpt(input: unknown, span: EvidenceSpan) {
  const ref = excerpt.safeParse(span);
  if (!ref.success) throw Error("Invalid evidence span");
  const { event, agent, item, start, end, option } = ref.data;
  const data = readReplay(ref.data, input);
  const target = data.events.find(
    (e) => e.event === event && e.agent === agent && e.item === item,
  );
  if (!target) throw Error("Missing evidence");
  const value =
    option === null
      ? target.text
      : target.kind === "question"
        ? target.options[option]
        : undefined;
  if (
    value === undefined ||
    end > value.length ||
    start >= end ||
    /\p{Surrogate}/u.test(value.slice(start, end))
  )
    throw Error("Invalid excerpt");
  return {
    text: value.slice(start, end),
    role: target.role,
    confidence: target.confidence,
  };
}

type Question = Extract<LogEvent, { kind: "question" }>;
type Reply = Extract<LogEvent, { kind: "reply" }>;
export type Answer = {
  question: Question;
  reply: Reply | null;
  status: "pending" | "choice" | "free-text" | "ambiguous";
  selected: number | null;
};
const token = (e: Question | Reply) =>
  JSON.stringify([e.agent, e.callId, e.index]);
export function matchReplies(data: ReplayV3): Answer[] {
  const questions: Question[] = [];
  const keys = new Set<string>(),
    duplicates = new Set<string>();
  const replies = new Map<string, Reply[]>();
  for (const e of data.events) {
    if (e.kind === "question") {
      questions.push(e);
      const k = token(e);
      if (keys.has(k)) duplicates.add(k);
      keys.add(k);
    } else if (
      e.kind === "reply" &&
      e.role === "developer" &&
      e.confidence === "observed" &&
      e.agent === null &&
      e.text.trim() !== ""
    ) {
      const k = token(e);
      const group = replies.get(k) ?? [];
      group.push(e);
      replies.set(k, group);
    }
  }
  return questions.map((question) => {
    const k = token(question);
    const pending = { question, reply: null, selected: null };
    if (duplicates.has(k)) return { ...pending, status: "ambiguous" };
    if (question.confidence !== "observed" || !question.text.trim())
      return { ...pending, status: "pending" };
    const candidates = (replies.get(k) ?? []).filter(
      (r) => r.order > question.order && r.question === question.text,
    );
    if (!candidates.length) return { ...pending, status: "pending" };
    if (candidates.length > 1) return { ...pending, status: "ambiguous" };
    const reply = candidates[0];
    const matches = question.options.flatMap((s, i) =>
      s === reply.text ? [i] : [],
    );
    return {
      question,
      reply,
      status:
        matches.length === 1
          ? "choice"
          : matches.length
            ? "ambiguous"
            : "free-text",
      selected: matches.length === 1 ? matches[0] : null,
    };
  });
}

export function unmatchedReplies(data: ReplayV3): Reply[] {
  const linked = new Set(matchReplies(data).map((a) => a.reply));
  return data.events.filter(
    (e): e is Reply => e.kind === "reply" && !linked.has(e),
  );
}

const workspace = z.strictObject({
  version: z.literal(3),
  timezone: z.literal("UTC"),
  fromDate: z.iso.date().nullable(),
  toDate: z.iso.date().nullable(),
  directories: z.array(
    z.strictObject({
      ...directory,
      output: count.nullable(),
      coverage,
      sessions: z.array(key),
    }),
  ),
  hours: z.array(
    z.strictObject({
      hour: count.max(23),
      directory: id,
      count,
      sessions: z.array(key),
    }),
  ),
});
export type WorkspaceV3 = z.infer<typeof workspace>;
export function readWorkspace(input: unknown): WorkspaceV3 {
  const result = workspace.safeParse(input);
  if (!result.success) throw Error("Invalid workspace");
  const data = result.data;
  requireValid(!data.fromDate || !data.toDate || data.fromDate <= data.toDate);
  const rows = new Map(data.directories.map((d) => [d.key, d]));
  requireValid(rows.size === data.directories.length);
  const identity = (s: Key) => JSON.stringify([s.provider, s.id, s.revision]);
  const membership = new Map<string, string>();
  for (const d of data.directories) {
    requireValid((d.coverage === "unknown") === (d.output === null));
    for (const session of d.sessions) {
      const k = identity(session);
      requireValid(!membership.has(k));
      membership.set(k, d.key);
    }
  }
  const seen = new Set<string>();
  for (const bucket of data.hours) {
    const k = JSON.stringify([bucket.directory, bucket.hour]);
    requireValid(rows.has(bucket.directory) && !seen.has(k));
    seen.add(k);
    const sessions = bucket.sessions.map(identity);
    requireValid(
      new Set(sessions).size === sessions.length &&
        sessions.every((s) => membership.get(s) === bucket.directory),
    );
    requireValid(
      bucket.count >= sessions.length &&
        (bucket.count === 0) === (sessions.length === 0),
    );
  }
  return data;
}
