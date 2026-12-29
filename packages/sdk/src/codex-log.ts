import { z } from "zod";
import type { ProjectionInput } from "./projection.js";
import type { LogEvent } from "./replay-v3.js";
import { timestamp } from "./replay.js";

const tool = "request_user_input_async";
const id = z.string().regex(/^[A-Za-z0-9_-]+$/);
const nonblank = z.string().refine((s) => s.trim().length > 0);
const request = z.object({ questions: z.array(z.unknown()).min(1) });
// Keep the two provider shapes distinct. Do not choose one prompt when
// conflicting fields arrive, or shift a later item around a malformed option.
const labeled = z.object({
  title: z.never().optional(),
  question: nonblank,
  header: z.string().optional(),
  options: z
    .array(z.object({ label: nonblank, description: z.string().optional() }))
    .optional(),
});
const titled = z
  .object({
    question: z.never().optional(),
    title: nonblank,
    header: z.string().optional(),
    options: z.array(nonblank).optional(),
  })
  .transform(
    ({ title, header, options }): z.infer<typeof labeled> => ({
      question: title,
      header,
      options: options?.map((label) => ({ label })),
    }),
  );
const question = z.union([labeled, titled]);
const response = z.strictObject({
  questionItemId: z.union([z.string(), z.array(z.unknown())]),
  question: nonblank,
  answer: nonblank,
});
const identity = z.tuple([z.literal(tool), id, z.int().nonnegative()]);
const envelope =
  /^<send_user_message_question_reply>([\s\S]*)<\/send_user_message_question_reply>$/;
function objectiveText(value: string) {
  const outer =
    /^<codex_internal_context source="goal">([\s\S]*)<\/codex_internal_context>$/.exec(
      value,
    );
  if (!outer || /<\/?codex_internal_context\b/.test(outer[1])) return;
  const parts = outer[1].split(/(<\/?goal_objective>)/);
  if (
    parts.length === 5 &&
    parts[1] === "<goal_objective>" &&
    parts[3] === "</goal_objective>" &&
    parts[2].trim() &&
    !reserved.test(parts[2])
  )
    return parts[2];
}
const reserved =
  /<\/?(?:send_user_message_question_reply|codex_internal_context|goal_objective|environment_context|developer_instructions|permissions|collaboration_mode|skills_instructions|turn_aborted)\b/;
// Additional context is plain, bounded text. A shortened objective can
// reverse the meaning of an instruction, so never infer the missing part.
const incomplete =
  /…\d+ (?:tokens|chars) truncated…|^\[(?:omitted|truncated)\]$|^Warning: truncated output/i;
const standalone = z.strictObject({
  type: z.literal("function_call_output"),
  name: z.literal("goal_objective"),
  namespace: z.literal("agent").nullish(),
  id: id.nullish(),
  call_id: id.nullish(),
  internal_chat_message_metadata_passthrough: z.null().optional(),
  output: nonblank.refine(
    (text) => !reserved.test(text) && !incomplete.test(text.trim()),
  ),
});
export function standaloneGoal(payload: unknown) {
  return standalone.safeParse(payload).data?.output;
}
function json(value: unknown): unknown {
  if (typeof value !== "string") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

type Anchor = Pick<
  LogEvent,
  "source" | "order" | "event" | "item" | "agent" | "time"
>;
const gap = (anchor: Anchor, text = "omitted"): LogEvent => ({
  ...anchor,
  kind: "gap",
  text,
  role: "unknown",
  confidence: "uncertain",
});

function questions(
  anchor: Anchor,
  call: unknown,
  args: unknown,
  child: boolean,
): LogEvent[] {
  const parsed = request.safeParse(json(args));
  const key = id.safeParse(call);
  if (!parsed.success || !key.success) return [gap(anchor, "partial")];
  return parsed.data.questions.map((value, index) => {
    const part = question.safeParse(value);
    if (!part.success) return gap({ ...anchor, item: index }, "partial");
    const q = part.data;
    const options = q.options ?? [];
    return {
      ...anchor,
      kind: "question",
      role: "assistant",
      confidence: child ? "uncertain" : "observed",
      item: index,
      index,
      callId: key.data,
      text: q.question,
      ...(q.header !== undefined ? { header: q.header } : {}),
      options: options.map((o) => o.label),
      ...(options.some((o) => o.description !== undefined)
        ? { descriptions: options.map((o) => o.description ?? null) }
        : {}),
    };
  });
}

function replies(anchor: Anchor, body: string, observed: boolean): LogEvent[] {
  const items = json(body);
  if (!Array.isArray(items) || !items.length) return [gap(anchor, "partial")];
  return items.map((value, item) => {
    const part = { ...anchor, item };
    const r = response.safeParse(value);
    if (!r.success) return gap(part, "partial");
    const tuple = r.data.questionItemId;
    const parsed = identity.safeParse(
      typeof tuple === "string" ? json(tuple) : tuple,
    );
    if (!parsed.success) return gap(part, "partial");
    const [, callId, index] = parsed.data;
    return {
      ...part,
      kind: "reply",
      role: observed ? "developer" : "unknown",
      confidence: observed ? "observed" : "uncertain",
      index,
      callId,
      text: r.data.answer,
      question: r.data.question,
    };
  });
}

// Only inspect whole envelopes on supported user records. Provider wrappers
// inside prose, assistant examples and tool results cannot supply an answer.
export function logEvents(
  input: ProjectionInput,
  legacy: LogEvent[],
): LogEvent[] {
  const byLine = new Map(
    input.session.events.map((e, i) => [
      e.source.line,
      { original: e, entry: legacy[i] },
    ]),
  );
  const asks = new Set<string>();
  const events: LogEvent[] = [];
  let order = 0;
  for (const { raw, line, segment, child, supported } of input.rows) {
    if (raw?.type === "session_meta") continue;
    const source = byLine.get(line);
    const anchor: Anchor = {
      source: { segment, line, block: null },
      order: order++,
      item: 0,
      event: `line${line}`,
      agent: source?.entry.agent ?? null,
      time: timestamp(raw?.timestamp),
    };
    const payload =
      raw?.payload && typeof raw.payload === "object"
        ? (raw.payload as Record<string, unknown>)
        : {};
    const phase = typeof payload.phase === "string" ? payload.phase : "";
    if (!source || !supported) {
      events.push(source ? { ...source.entry, ...anchor } : gap(anchor));
      continue;
    }
    const { original, entry } = source;
    const normal = { ...entry, ...anchor };
    const scope =
      typeof payload.call_id === "string"
        ? JSON.stringify([anchor.agent, payload.call_id])
        : null;
    if (
      raw?.type === "response_item" &&
      payload?.type === "function_call" &&
      payload.name === tool
    ) {
      if (scope) asks.add(scope);
      for (const e of questions(
        anchor,
        payload.call_id,
        payload.arguments,
        child,
      ))
        events.push(e);
    } else if (
      raw?.type === "response_item" &&
      payload?.type === "function_call_output" &&
      scope &&
      asks.delete(scope)
    ) {
      events.push(gap(anchor));
    } else if (original.kind === "message") {
      const user =
        (raw?.type === "event_msg" && payload.type === "user_message") ||
        (raw?.type === "response_item" && payload.role === "user");
      const value = original.text.trim();
      const answer = user && envelope.exec(value);
      const objective =
        !child &&
        (payload.type === "function_call_output"
          ? original.text
          : user && objectiveText(value));
      if (answer)
        for (const e of replies(
          anchor,
          answer[1],
          !child && original.speaker === "developer",
        ))
          events.push(e);
      else if (objective && incomplete.test(objective.trim()))
        events.push(gap(anchor, "partial"));
      else if (objective)
        events.push({
          ...anchor,
          kind: "goal",
          role: "context",
          confidence: "observed",
          text: objective,
        });
      else if (
        reserved.test(value) ||
        (original.speaker === "assistant" &&
          ["analysis", "reasoning", "hidden"].includes(phase))
      )
        events.push(gap(anchor));
      else if (original.speaker === "developer")
        events.push({ ...normal, kind: "prompt" });
      else if (
        original.speaker === "assistant" &&
        ["commentary", "final_answer"].includes(phase)
      )
        events.push({
          ...normal,
          kind: phase === "commentary" ? "progress" : "final",
        });
      else events.push(normal);
    } else events.push(normal);
  }
  return events;
}
