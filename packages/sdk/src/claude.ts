import { project, type ProjectionRow } from "./projection.js";
import type { Reader, Session, ReplayEvent } from "./ports.js";
import { finish, record, timestamp } from "./replay.js";

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]+$/.test(value);
}

function observation(usage: Record<string, unknown> | undefined) {
  if (!usage) return;
  const counts = [
    usage.input_tokens,
    usage.output_tokens,
    "cache_creation_input_tokens" in usage
      ? usage.cache_creation_input_tokens
      : 0,
    "cache_read_input_tokens" in usage ? usage.cache_read_input_tokens : 0,
  ];
  let tokens = 0;
  for (const count of counts) {
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
      return;
    tokens += count;
  }
  if (Number.isSafeInteger(tokens))
    return { scope: "message" as const, tokens };
}

type Detail = {
  id: string;
  parentUuid?: string | null;
  tool?: { kind: "call" | "result"; callId: string };
  usage?: ReturnType<typeof observation>;
};

function toolText(content: unknown) {
  if (typeof content === "string") return content;
  if (
    Array.isArray(content) &&
    content.length &&
    content.every(
      (item) => item?.type === "text" && typeof item.text === "string",
    )
  )
    return content.map((item) => item.text).join("\n");
}

function attribution(
  row: Record<string, unknown>,
  known: boolean,
  uncertain: boolean,
): Extract<ReplayEvent, { kind: "message" }>["speaker"] {
  const flags = [
    row.isMeta,
    row.isSidechain,
    row.isCompactSummary,
    row.isVisibleInTranscriptOnly,
  ];
  if (
    row.type === "user" &&
    (row.agentId || row.sourceToolAssistantUUID || flags.some(Boolean))
  )
    return "context";
  if (
    !known ||
    flags.some((flag) => flag !== undefined && typeof flag !== "boolean")
  )
    return "unknown";
  if (row.type === "assistant") return "assistant";
  return uncertain ? "unknown" : "developer";
}

// A projection locator is an untrusted hint. Recheck origin and content
// shape using the same attribution as the full reader before returning text.
export function claudeOpening(rows: ReturnType<typeof record>[], id: string) {
  const first = rows[0],
    row = rows.at(-1);
  if (
    !first ||
    !row ||
    first.sessionId !== id ||
    row.sessionId !== id ||
    (rows.length !== 1 && !(rows.length === 2 && first.type === "summary")) ||
    row.type !== "user" ||
    row.message?.role !== "user" ||
    row.parentUuid !== null ||
    !validId(row.uuid)
  )
    return;
  const known =
    row.version === "2.1.231" ||
    (first.type === "summary" &&
      first.version === "synthetic-1" &&
      row.version === first.version);
  if (attribution(row, known, false) !== "developer") return;
  // User-role envelopes may carry an automated tool result, context or
  // generated continuation. Unknown wrappers are ineligible for a preview.
  if (
    !Object.keys(row).every((key) =>
      [
        "sessionId",
        "version",
        "uuid",
        "parentUuid",
        "type",
        "message",
        "timestamp",
        "cwd",
        "userType",
        "entrypoint",
        "gitBranch",
        "slug",
        "permissionMode",
        "promptId",
        "isMeta",
        "isSidechain",
        "isCompactSummary",
        "isVisibleInTranscriptOnly",
      ].includes(key),
    ) ||
    !Object.keys(row.message).every(
      (key) => key === "role" || key === "content",
    )
  )
    return;
  const content = row.message.content;
  if (typeof content === "string") return content;
  if (
    Array.isArray(content) &&
    content.length === 1 &&
    content[0]?.type === "text" &&
    Object.keys(content[0]).every((key) => key === "type" || key === "text")
  )
    return content[0].text;
}

export const claudeReader = {
  provider: "claude",
  read(raw) {
    try {
      const lines = raw.trimEnd().split("\n");
      const rows = lines.map(record);
      const header = rows.find(
        (row) =>
          validId(row?.sessionId) &&
          ["summary", "user", "assistant"].includes(row.type),
      );
      if (!header) throw Error();
      const summarized = header === rows[0] && header.type === "summary";
      const synthetic = summarized && header.version === "synthetic-1";
      const details: Detail[] = [];
      const session: Session = {
        version: 1,
        provider: "claude",
        id: header.sessionId,
        providerVersion:
          (typeof header.version === "string" && header.version) || null,
        revision: header.revision ?? 1,
        events: [],
      };
      const times: (number | null)[] = [];
      const accepted: ProjectionRow[] = [];
      const seen = new Map<string, string>();
      const parents = new Map<string, string>();
      const ids = new Set<string>();
      function unique(candidate: string) {
        let id = candidate;
        while (ids.has(id)) id += "_";
        ids.add(id);
        return id;
      }
      function append(event: ReplayEvent, time: number | null) {
        session.events.push(event);
        times.push(time);
      }
      for (let i = summarized ? 1 : 0; i < lines.length; i++) {
        const row = rows[i];
        const source = { segment: 1, line: i + 1 };
        function gap(reason: "partial" | "missing-parent" | "unknown") {
          append(
            {
              source,
              id: unique("line" + source.line),
              order: session.events.length,
              kind: "gap",
              reason,
            },
            null,
          );
        }
        if (!row) {
          gap("partial");
          continue;
        }
        if (row.sessionId == null) {
          gap("unknown");
          continue;
        }
        if (row.sessionId !== session.id)
          return { ok: false, error: "conflict" };
        if (row.version !== session.providerVersion)
          session.providerVersion = null;
        if (row.type === "summary") {
          const next = row.revision ?? session.revision + 1;
          if (next <= session.revision || !Number.isSafeInteger(next))
            return { ok: false, error: "conflict" };
          session.revision = next;
          continue;
        }
        const { agentId: agent, uuid, parentUuid, message, type } = row;
        if (
          !validId(uuid) ||
          (agent != null && !validId(agent)) ||
          !["user", "assistant"].includes(type) ||
          message?.role !== type
        ) {
          gap("unknown");
          continue;
        }
        const scope = (id: string, owner: string | null) =>
          JSON.stringify([owner, id]);
        const key = scope(uuid, agent ?? null);
        if (seen.has(key)) {
          if (seen.get(key) !== lines[i])
            return { ok: false, error: "conflict" };
          continue;
        }
        seen.set(key, lines[i]);
        const parent =
          parents.get(scope(parentUuid, agent ?? null)) ??
          parents.get(scope(parentUuid, null));
        const missingParent = parentUuid !== null && !parent;
        if (missingParent) gap("missing-parent");
        const blocks =
          typeof message.content === "string"
            ? [{ type: "text", text: message.content }]
            : message.content;
        if (!Array.isArray(blocks) || !blocks.length) {
          if (!missingParent) gap("unknown");
          continue;
        }
        const known =
          row.version === "2.1.231" ||
          (synthetic && row.version === "synthetic-1");
        accepted.push({
          line: i + 1,
          segment: 1,
          raw: row,
          supported: known,
          child: agent != null || !!row.isSidechain,
        });
        const mixed = blocks.some((block) => block?.type !== "text");
        // The frozen view-only matrix erases versions but retains display roles.
        const legacyLabels =
          summarized && header.version === null && row.version === null;
        const speaker = attribution(
          row,
          known || legacyLabels,
          !synthetic && (mixed || missingParent),
        );
        const time = timestamp(row.timestamp);
        let usage =
          type === "assistant" && known && typeof message.usage === "object"
            ? observation(message.usage)
            : undefined;
        for (const [index, block] of blocks.entries()) {
          const id = unique(index === 0 ? uuid : uuid + "_b" + index);
          const base = {
            id,
            order: session.events.length,
            ...(parent ? { parent } : {}),
            source: {
              ...source,
              providerId: uuid,
              ...(agent != null ? { agent } : {}),
              ...(blocks.length > 1 ? { block: index } : {}),
            },
          };
          const detail: Detail = { id };
          if (parentUuid === null || validId(parentUuid))
            detail.parentUuid = parentUuid;
          details.push(detail);
          const call = block?.type === "tool_use" && type === "assistant";
          const result = block?.type === "tool_result" && type === "user";
          const callId = call ? block.id : block?.tool_use_id;
          const output =
            call && typeof block.name === "string" && block.name
              ? block.name
              : result
                ? toolText(block.content)
                : undefined;
          if (validId(callId) && output !== undefined) {
            detail.tool = { kind: call ? "call" : "result", callId };
            if (usage) detail.usage = usage;
            usage = undefined;
            append(
              { ...base, kind: "tool", speaker: "tool", callId, output },
              time,
            );
          } else if (
            block?.type === "text" &&
            typeof block.text === "string" &&
            block.text
          ) {
            append(
              {
                ...base,
                kind: "message",
                speaker,
                text: block.text,
                ...(usage ? { usage } : {}),
              },
              time,
            );
            usage = undefined;
          } else append({ ...base, kind: "gap", reason: "unknown" }, time);
          parents.set(key, id);
        }
      }
      if (!summarized && header.revision == null)
        session.revision = Math.max(session.revision, session.events.length);
      const replay = finish(session, times);
      return project(
        replay.ok ? { ...replay, details } : replay,
        accepted,
        raw,
      );
    } catch {
      return { ok: false, error: "malformed" };
    }
  },
} satisfies Reader;
