import type { Reader, Session, ReplayEvent } from "./ports.js";
import { finish, record, timestamp } from "./replay.js";

export const claudeReader: Reader = {
  provider: "claude",
  read(raw) {
    try {
      const lines = raw.trimEnd().split("\n");
      const header = record(lines[0]);
      if (header?.type !== "summary") throw Error();
      const session: Session = {
        version: 1,
        provider: "claude",
        id: header.sessionId,
        providerVersion: header.version ?? null,
        revision: header.revision ?? 1,
        events: [],
      };
      const times: (number | null)[] = [];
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
      for (let i = 1; i < lines.length; i++) {
        const row = record(lines[i]);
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
          !uuid ||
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
          const time = timestamp(row.timestamp);
          if (
            block?.type === "tool_result" &&
            block.tool_use_id &&
            typeof block.content === "string"
          ) {
            append(
              {
                ...base,
                kind: "tool",
                speaker: "tool",
                callId: block.tool_use_id,
                output: block.content,
              },
              time,
            );
          } else if (
            block?.type === "text" &&
            typeof block.text === "string" &&
            block.text
          ) {
            const speaker =
              type === "assistant"
                ? "assistant"
                : agent || row.isMeta || row.isSidechain
                  ? "context"
                  : "developer";
            append(
              { ...base, kind: "message", speaker, text: block.text },
              time,
            );
          } else append({ ...base, kind: "gap", reason: "unknown" }, time);
          parents.set(key, id);
        }
      }
      return finish(session, times);
    } catch {
      return { ok: false, error: "malformed" };
    }
  },
};
