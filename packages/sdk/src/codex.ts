import type { Reader, Session, ReplayEvent } from "./ports.js";
import { finish, record, timestamp } from "./replay.js";

export const codexReader: Reader = {
  provider: "codex",
  read(raw) {
    try {
      const lines = raw.trimEnd().split("\n");
      const header = record(lines[0]);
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
      const times: (number | null)[] = [];
      let child = Boolean(
        meta.source?.subagent !== undefined || meta.agentId || header.agentId,
      );
      for (let i = 1; i < lines.length; i++) {
        const row = record(lines[i]);
        const body = row?.payload;
        if (row?.type === "session_meta") {
          const next = body?.revision ?? row.revision ?? session.revision + 1;
          if (
            body?.id !== session.id ||
            next <= session.revision ||
            !Number.isSafeInteger(next)
          )
            return { ok: false, error: "conflict" };
          session.revision = next;
          child ||= Boolean(
            body.source?.subagent !== undefined || body.agentId || row.agentId,
          );
          if (body.cli_version !== session.providerVersion)
            session.providerVersion = null;
          continue;
        }
        const agent = row?.agentId ?? body?.agentId;
        const source = {
          segment: 1,
          line: i + 1,
          ...(agent != null ? { agent } : {}),
        };
        const base = {
          id: "line" + source.line,
          order: session.events.length,
          source,
        };
        let event: ReplayEvent;
        const output = body?.output;
        const toolText =
          Array.isArray(output) &&
          output.length &&
          output.every(
            (block) =>
              block?.type === "input_text" && typeof block.text === "string",
          )
            ? output.map((block) => block.text).join("\n")
            : output;
        if (
          row?.type === "event_msg" &&
          ["user_message", "agent_message"].includes(body?.type) &&
          typeof body.message === "string" &&
          body.message
        ) {
          const speaker =
            body.type === "agent_message"
              ? "assistant"
              : child || agent || row.isMeta
                ? "context"
                : "developer";
          event = { ...base, kind: "message", speaker, text: body.message };
        } else if (
          row?.type === "response_item" &&
          ["function_call_output", "custom_tool_call_output"].includes(
            body?.type,
          ) &&
          typeof toolText === "string" &&
          body.call_id
        ) {
          event = {
            ...base,
            kind: "tool",
            speaker: "tool",
            callId: body.call_id,
            output: toolText,
          };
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
      return finish(session, times);
    } catch {
      return { ok: false, error: "malformed" };
    }
  },
};
