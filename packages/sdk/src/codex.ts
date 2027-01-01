import { z } from "zod";
import { standaloneGoal } from "./codex-log.js";
import { nativeCommand } from "./executions.js";
import type { Reader, ReplayDetail, ReplayEvent, Session } from "./ports.js";
import { type ProjectionRow, project } from "./projection.js";
import { finish, record, timestamp } from "./replay.js";

function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);
}

function actor(row: ReturnType<typeof record>) {
  return (
    row?.agentId ??
    row?.payload?.agentId ??
    row?.agent_id ??
    row?.payload?.agent_id
  );
}
function inherited(row: ReturnType<typeof record>) {
  const body = row?.payload;
  return (
    row?.agentId !== undefined ||
    body?.agentId !== undefined ||
    row?.agent_id !== undefined ||
    body?.agent_id !== undefined ||
    row?.is_meta ||
    body?.is_meta ||
    row?.isMeta ||
    body?.isMeta ||
    [body?.source, row?.source].some(
      (source) =>
        source !== undefined &&
        !["cli", "vscode", "desktop", "exec"].includes(source),
    )
  );
}

// Codex 0.169.1 records source evidence positionally, independent of role.
// Never fill missing classifications from another block or the message role.
const authored = z
  .object({
    content: z
      .array(
        z.strictObject({ type: z.literal("input_text"), text: z.string() }),
      )
      .nonempty(),
    internal_chat_message_metadata_passthrough: z.object({
      content_item_kinds: z.array(z.literal("user.text")),
      content_item_metadata: z.array(
        z.strictObject({
          provenance: z.strictObject({ type: z.literal("user") }),
        }),
      ),
    }),
    phase: z.null().optional(),
    encrypted_content: z.null().optional(),
  })
  .refine(
    ({ content, internal_chat_message_metadata_passthrough: meta }) =>
      content.length === meta.content_item_kinds.length &&
      content.length === meta.content_item_metadata.length,
  );

// A mixed message cannot safely be flattened to one speaker. Keep historical
// user-role records without provenance uncertain, never reconstruct a prefix.
function hiddenUserContent(body: ReturnType<typeof record>) {
  if (body.phase != null || body.encrypted_content != null) return true;
  const meta = body.internal_chat_message_metadata_passthrough;
  const kinds = meta?.content_item_kinds;
  if (Array.isArray(kinds) && kinds.some((kind) => kind !== "user.text"))
    return true;
  const metadata = meta?.content_item_metadata;
  return (
    Array.isArray(metadata) &&
    metadata.some(
      (part) =>
        [
          "developer_instructions",
          "skills",
          "agents_md",
          "harness",
          "tool",
        ].includes(part?.provenance?.type) ||
        part?.harness_injected === true ||
        part?.source_tool_namespace != null,
    )
  );
}

function text(output: unknown, format = "input_text") {
  if (typeof output === "string") return output;
  if (
    Array.isArray(output) &&
    output.length &&
    output.every(
      (block) => block?.type === format && typeof block.text === "string",
    )
  )
    return output.map((block) => block.text).join("\n");
  return undefined;
}

// Accept only an opening turn with explicit user provenance. A changed
// prefix bound cannot select a later response, tool result or fork.
export function codexOpening(rows: ReturnType<typeof record>[], id: string) {
  const first = rows[0],
    row = rows.at(-1);
  if (
    first?.type !== "session_meta" ||
    first.payload?.id !== id ||
    first.payload.forked_from_id != null ||
    rows.some((r) => !r || inherited(r)) ||
    rows
      .slice(1, -1)
      .some(
        (r) =>
          r?.type !== "turn_context" &&
          !(r?.type === "event_msg" && r.payload?.type === "task_started"),
      )
  )
    return;
  const version = first.payload.cli_version ?? null;
  if (![null, "synthetic-1", "synthetic-2", "0.169.1"].includes(version))
    return;
  const body = row?.payload;
  // A user_message discriminator alone is insufficient. Only accept known
  // plain input shapes, without result identifiers or injected provenance.
  if (
    !row ||
    !body ||
    !Object.keys(row).every((key) =>
      ["timestamp", "type", "payload", "id", "source"].includes(key),
    )
  )
    return;
  if (row.type === "event_msg" && body.type === "user_message") {
    if (
      (body.role === undefined || body.role === "user") &&
      Object.keys(body).every((key) =>
        [
          "type",
          "role",
          "message",
          "source",
          "turn_id",
          "images",
          "local_images",
          "text_elements",
        ].includes(key),
      ) &&
      [body.images, body.local_images, body.text_elements].every(
        (value) => value == null || (Array.isArray(value) && !value.length),
      )
    )
      return body.message;
    return;
  }
  if (
    version === "0.169.1" &&
    row?.type === "response_item" &&
    body?.type === "message" &&
    body.role === "user" &&
    body.content?.length === 1 &&
    Object.keys(body).every((key) =>
      [
        "type",
        "role",
        "id",
        "content",
        "phase",
        "encrypted_content",
        "internal_chat_message_metadata_passthrough",
      ].includes(key),
    ) &&
    Object.keys(body.internal_chat_message_metadata_passthrough ?? {}).every(
      (key) => ["content_item_kinds", "content_item_metadata"].includes(key),
    ) &&
    authored.safeParse(body).success
  )
    return body.content[0].text;
}

type Line = string | Buffer;
function sameLine(a: Line, b: Line) {
  return typeof a === "string" ? a === b : typeof b !== "string" && a.equals(b);
}

// The caller has verified UTF-8. LF cannot occur inside a multibyte character.
// Match TextDecoder (one initial BOM) and trimEnd without widening the file.
function byteLines(bytes: Buffer) {
  const lines: Buffer[] = [];
  let start =
    bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  // Trim before splitting. Bound scratch space even for a very long last
  // record or a tail containing millions of blank lines.
  let limit = bytes.length;
  while (limit > start) {
    let from = Math.max(start, limit - 4096);
    while (from > start && (bytes[from] & 0xc0) === 0x80) from--;
    const tail = bytes.toString("utf8", from, limit).trimEnd();
    limit = from + Buffer.byteLength(tail);
    if (tail) break;
  }
  const input = bytes.subarray(start, limit);
  start = 0;
  for (
    let end = input.indexOf(10, start);
    end >= 0;
    end = input.indexOf(10, start)
  ) {
    lines.push(input.subarray(start, end));
    start = end + 1;
  }
  lines.push(input.subarray(start));
  return lines;
}

// Without IDs, compare the complete timestamped prefix, never just the text.
function repeatsHistory(
  history: Line[],
  lines: Line[],
  rows: ReturnType<typeof record>[],
  start: number,
  end: number,
) {
  return (
    history.length > 0 &&
    end - start >= history.length &&
    history.every(
      (line, j) =>
        sameLine(line, lines[start + j]) &&
        timestamp(rows[start + j]?.timestamp) !== null,
    )
  );
}

function mirrorKey(
  row: ReturnType<typeof record>,
  role: string,
  value: string,
) {
  return JSON.stringify([
    actor(row),
    Boolean(inherited(row)),
    row.id ?? row.payload.id,
    role,
    value,
  ]);
}

// A semantic observation replaces at most one matching transport observation
// in its own segment. Equal messages within either channel remain distinct.
function semanticCounts(
  rows: ReturnType<typeof record>[],
  start: number,
  end: number,
) {
  const counts = new Map<string, number>();
  for (let i = start; i < end; i++) {
    const row = rows[i];
    const body = row?.payload;
    if (
      row?.type !== "event_msg" ||
      typeof body?.message !== "string" ||
      !body.message
    )
      continue;
    const role =
      body.type === "user_message"
        ? "user"
        : body.type === "agent_message"
          ? "assistant"
          : undefined;
    if (!role) continue;
    const key = mirrorKey(row, role, body.message);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

// Keep classification private to the exact parsed session. Never trust a
// flag from a serialized replay or turn an omitted row into scoring evidence.
const metadata = new WeakMap<Session, Set<string>>();
export function metadataAnchors(session: Session) {
  return metadata.get(session) as ReadonlySet<string> | undefined;
}
const counters = z
  .object({ total_tokens: z.int().nonnegative() })
  .catchall(z.int().nonnegative());
const completion = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("Reasoning"),
    id: z.string().min(1),
    summary_text: z.array(z.string()),
    raw_content: z.array(z.string()),
  }),
  z.object({
    type: z.enum(["UserMessage", "AgentMessage"]),
    id: z.string().min(1),
    content: z.array(z.object({ type: z.string().min(1) })).nonempty(),
  }),
  nativeCommand,
]);
function telemetry(row: ReturnType<typeof record>) {
  const b = row?.payload;
  if (!b || typeof b !== "object" || Array.isArray(b)) return false;
  if (row.type === "world_state")
    return (
      typeof b.full === "boolean" &&
      typeof b.state?.environments === "object" &&
      !!b.state.environments
    );
  if (row.type === "turn_context")
    return identifier(b.turn_id) && typeof b.model === "string";
  if (row.type === "token_usage_record")
    return identifier(b.turn_id) && counters.safeParse(b.usage).success;
  if (row.type === "event_msg") {
    switch (b.type) {
      case "thread_settings_applied":
        return identifier(b.thread_id);
      case "task_started":
      case "task_complete":
        return identifier(b.turn_id);
      case "item_completed":
        return identifier(b.turn_id) && completion.safeParse(b.item).success;
      case "token_count":
        return (
          !!b.info &&
          typeof b.info === "object" &&
          counters.safeParse(
            b.info.total_token_usage ?? b.info.last_token_usage,
          ).success &&
          (b.info.last_token_usage == null ||
            counters.safeParse(b.info.last_token_usage).success)
        );
    }
  }
  if (row.type !== "response_item") return false;
  switch (b.type) {
    case "reasoning":
      return (
        Array.isArray(b.summary) && typeof b.encrypted_content === "string"
      );
    case "configuration_update":
      return typeof b.reasoning?.effort === "string";
    case "additional_tools":
      return b.role === "developer" && Array.isArray(b.tools);
    case "message": {
      if (!text(b.content)) return false;
      if (b.role === "developer" || b.role === "system") return true;
      const meta = b.internal_chat_message_metadata_passthrough;
      const kinds = meta?.content_item_kinds,
        parts = meta?.content_item_metadata;
      return (
        b.role === "user" &&
        Array.isArray(kinds) &&
        Array.isArray(b.content) &&
        kinds.length === b.content.length &&
        Array.isArray(parts) &&
        parts.length === kinds.length &&
        kinds.every(
          (kind: unknown, i: number) =>
            (kind === "agents_md.instructions" &&
              parts[i]?.provenance?.type === "agents_md") ||
            (kind === "environments.environment_context" &&
              parts[i]?.provenance?.type === "harness"),
        )
      );
    }
    default:
      return false;
  }
}

// A native completion identifies both the turn and the message. Require
// its exact transport copy and the immediately following turn measurement.
// Count IDs before linking so a later duplicate also invalidates a match.
function linkTurnUsage(
  rows: ReturnType<typeof record>[],
  accepted: ProjectionRow[],
) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const b = row?.payload;
    const id =
      row?.type === "event_msg" && b?.type === "item_completed"
        ? b.item?.id
        : row?.type === "response_item"
          ? b?.id
          : undefined;
    if (identifier(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let turn: string | undefined;
  for (const [i, measurement] of accepted.entries()) {
    const { raw, line, segment } = measurement;
    const row = rows[line - 1],
      body = row?.payload;
    if (
      raw?.type === "session_meta" ||
      (row?.type === "event_msg" &&
        ["task_started", "task_complete", "turn_aborted"].includes(body?.type))
    )
      turn = undefined;
    if (row?.type === "turn_context")
      turn = !measurement.child && telemetry(row) ? body.turn_id : undefined;
    if (
      !turn ||
      row?.type !== "token_usage_record" ||
      !measurement.supported ||
      measurement.child ||
      body?.turn_id !== turn ||
      !telemetry(row)
    )
      continue;
    const done = accepted[i - 2],
      message = accepted[i - 1];
    if (
      !done ||
      done.line !== line - 2 ||
      message.line !== line - 1 ||
      done.segment !== segment ||
      message.segment !== segment ||
      done.child ||
      message.child
    )
      continue;
    const completionRow = rows[line - 3],
      transport = rows[line - 2];
    const c = completionRow?.payload,
      item = c?.item,
      m = transport?.payload;
    if (
      completionRow?.type !== "event_msg" ||
      c?.type !== "item_completed" ||
      c.turn_id !== turn ||
      item?.type !== "AgentMessage" ||
      !identifier(item.id) ||
      counts.get(item.id) !== 2 ||
      transport?.type !== "response_item" ||
      m?.type !== "message" ||
      m.role !== "assistant" ||
      m.id !== item.id ||
      m.phase !== item.phase ||
      (m.turn_id !== undefined && m.turn_id !== turn) ||
      (transport.id !== undefined && transport.id !== m.id) ||
      !Array.isArray(item.content) ||
      !Array.isArray(m.content) ||
      !item.content.length ||
      item.content.length !== m.content.length ||
      !item.content.every(
        (part: Record<string, unknown>, j: number) =>
          part?.type === "Text" &&
          typeof part.text === "string" &&
          part.text.trim() &&
          m.content[j]?.type === "output_text" &&
          m.content[j].text === part.text,
      )
    )
      continue;
    measurement.usageTarget = "line" + message.line;
  }
}

const replay = {
  provider: "codex",
  read(raw: string | Buffer): ReturnType<Reader["read"]> {
    try {
      const lines =
        typeof raw === "string" ? raw.trimEnd().split("\n") : byteLines(raw);
      const rows = lines.map((line) => record(line.toString()));
      const header = rows[0];
      if (header?.type !== "session_meta") throw Error();
      const meta = header.payload;
      const session: Session = {
        version: 1,
        provider: "codex",
        id: meta.id,
        providerVersion: meta.cli_version ?? null,
        revision: meta.revision ?? header.revision ?? 1,
        events: [],
      };
      const anchors = new Set<string>();
      metadata.set(session, anchors);
      const times: (number | null)[] = [];
      const accepted: ProjectionRow[] = [];
      const details: ReplayDetail[] = [];
      const calls = new Map<string, string>();
      const identities = new Map<string, Line>();
      const segments = new Map<string, number[]>();
      const history: Line[] = [];
      let deriveRevision = meta.cli_version === "0.169.1";
      let child = false;
      let segment = 0;
      let supported = false;
      let attributed = false;
      let firstEvent = 0;
      let mirrors = new Map<string, number>();
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const body = row?.payload;
        if (row?.type === "session_meta") {
          let end = i + 1;
          while (end < rows.length && rows[end]?.type !== "session_meta") end++;
          // Compare candidate ranges in place. Joining a native history can
          // otherwise allocate a second full UTF-16 copy of every line.
          const key = end - i + ":" + lines[i].toString();
          const candidates = segments.get(key) ?? [];
          if (
            candidates.some((start) => {
              for (let j = i + 1; j < end; j++)
                if (!sameLine(lines[j], lines[start + j - i])) return false;
              return true;
            })
          ) {
            i = end - 1;
            continue;
          }
          candidates.push(i);
          segments.set(key, candidates);
          if (i > 0) {
            // Native child logs may embed the parent rollout. Do not
            // attribute either side to the other or import a partial child.
            if (
              meta.cli_version === "0.169.1" &&
              meta.source?.subagent &&
              identifier(meta.forked_from_id) &&
              meta.forked_from_id === body?.id &&
              body.id !== session.id
            )
              return { ok: false, error: "partial" };
            const next = body?.revision ?? row.revision ?? session.revision + 1;
            if (
              body?.id !== session.id ||
              next <= session.revision ||
              !Number.isSafeInteger(next)
            )
              return { ok: false, error: "conflict" };
            session.revision = next;
          }
          if (body.revision != null || row.revision != null)
            deriveRevision = false;
          segment++;
          firstEvent = session.events.length;
          child ||= inherited(row) || body.forked_from_id != null;
          const version = body.cli_version ?? null;
          if (version !== session.providerVersion)
            session.providerVersion = null;
          attributed = version === "0.169.1";
          supported = [null, "synthetic-1", "synthetic-2", "0.169.1"].includes(
            version,
          );
          accepted.push({ line: i + 1, segment, raw: row, supported, child });
          if (repeatsHistory(history, lines, rows, i + 1, end))
            i += history.length;
          mirrors = semanticCounts(rows, i + 1, end);
          continue;
        }
        const value =
          row?.type === "response_item" &&
          body?.type === "message" &&
          ["user", "assistant", "system", "developer"].includes(body.role) &&
          Array.isArray(body.content) &&
          !(body.role === "user" && hiddenUserContent(body))
            ? text(
                body.content,
                body.role === "assistant" ? "output_text" : "input_text",
              )
            : undefined;
        if (supported && value) {
          const key = mirrorKey(row, body.role, value);
          const remaining = mirrors.get(key) ?? 0;
          if (remaining > 0) {
            mirrors.set(key, remaining - 1);
            history.push(lines[i]);
            continue;
          }
        }
        const agent = actor(row);
        const providerId = row?.id ?? body?.id;
        if (identifier(providerId)) {
          const key = JSON.stringify([agent, providerId]);
          const prior = identities.get(key);
          if (prior !== undefined) {
            if (!sameLine(prior, lines[i]))
              return { ok: false, error: "conflict" };
            continue;
          }
          identities.set(key, lines[i]);
        }
        history.push(lines[i]);
        accepted.push({
          line: i + 1,
          segment,
          raw: row,
          supported,
          child: child || Boolean(inherited(row)),
        });
        const source = {
          segment,
          line: i + 1,
          ...(identifier(agent) ? { agent } : {}),
          ...(identifier(providerId) ? { providerId } : {}),
        };
        const base = {
          id: "line" + source.line,
          order: session.events.length,
          source,
        };
        let event: ReplayEvent;
        if (attributed && !child && !inherited(row) && telemetry(row))
          anchors.add(base.id);
        const callId = body?.call_id;
        const call = ["function_call", "custom_tool_call"].includes(body?.type);
        const result = [
          "function_call_output",
          "custom_tool_call_output",
        ].includes(body?.type);
        const output = call ? body.name : text(body?.output);
        const tokens = body?.info?.total_token_usage?.total_tokens;
        const previous = session.events.at(-1);
        if (
          supported &&
          row?.type === "event_msg" &&
          body?.type === "token_count" &&
          Number.isSafeInteger(tokens) &&
          tokens >= 0 &&
          previous &&
          previous.order >= firstEvent
        ) {
          const usage = { scope: "cumulative" as const, tokens };
          if (previous.kind === "message" && previous.speaker === "assistant") {
            previous.usage = usage;
            const measurement = accepted.at(-1)!;
            const origin = accepted.at(-2);
            if (
              origin &&
              !origin.child &&
              !measurement.child &&
              previous.source.line === origin.line &&
              origin.line + 1 === measurement.line &&
              !previous.source.agent &&
              !agent &&
              origin.segment === segment &&
              body.turn_id === undefined
            )
              measurement.usageTarget = previous.id;
            continue;
          }
          const detail = details.at(-1);
          if (previous.kind === "tool" && detail?.id === previous.id) {
            detail.usage = usage;
            continue;
          }
        }
        if (
          supported &&
          row?.type === "event_msg" &&
          ["user_message", "agent_message"].includes(body?.type) &&
          typeof body.message === "string" &&
          body.message
        ) {
          const speaker =
            body.type === "agent_message"
              ? "assistant"
              : child || inherited(row)
                ? "context"
                : "developer";
          event = { ...base, kind: "message", speaker, text: body.message };
        } else if (supported && value) {
          const speaker =
            body.role === "assistant"
              ? "assistant"
              : body.role === "user" && !child && !inherited(row)
                ? attributed && authored.safeParse(body).success
                  ? "developer"
                  : "unknown"
                : "context";
          event = { ...base, kind: "message", speaker, text: value };
        } else if (
          supported &&
          row?.type === "response_item" &&
          body?.type === "function_call_output" &&
          body.name === "goal_objective" &&
          !calls.has(JSON.stringify([agent, callId]))
        ) {
          // An actual paired tool result retains its original link and role.
          const objective = !child && !inherited(row) && standaloneGoal(body);
          event = objective
            ? { ...base, kind: "message", speaker: "context", text: objective }
            : { ...base, kind: "gap", reason: "partial" };
        } else if (
          supported &&
          row?.type === "response_item" &&
          (call || result) &&
          typeof output === "string" &&
          (!call || output.length) &&
          identifier(callId)
        ) {
          const key = JSON.stringify([agent, callId]);
          const parent = result && calls.get(key);
          if (call) calls.set(key, base.id);
          else calls.delete(key);
          event = {
            ...base,
            kind: "tool",
            speaker: "tool",
            callId,
            ...(parent ? { parent } : {}),
            output,
          };
          details.push({
            id: event.id,
            tool: { kind: call ? "call" : "result", callId },
          });
        } else {
          event = {
            ...base,
            kind: "gap",
            reason:
              row === null
                ? "partial"
                : row.type === "compacted"
                  ? "compacted"
                  : "unknown",
          };
        }
        session.events.push(event);
        times.push(timestamp(row?.timestamp));
      }
      if (deriveRevision) session.revision = history.length + segment;
      if (session.providerVersion === "0.169.1") linkTurnUsage(rows, accepted);
      const replay = finish(session, times);
      if (
        replay.ok &&
        session.events.every((e) => e.kind !== "gap" || anchors.has(e.id))
      )
        replay.warnings = [];
      return project(
        {
          ...replay,
          ...(details.length ? { details } : {}),
        },
        accepted,
        raw,
      );
    } catch {
      return { ok: false, error: "malformed" };
    }
  },
} satisfies Reader;
export const codexReader: Reader = replay;
export const readCodexBytes = (bytes: Buffer) => replay.read(bytes);
