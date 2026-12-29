import { readFileSync } from "node:fs";
import { gunzipSync, zstdDecompressSync } from "node:zlib";

// Prefer semantic messages over mirrored transport, which also carries context.
export function replay(source) {
  const events = [],
    gaps = [];
  let child, session, surface, version, model, parent, totalTokens;
  for (const [offset, line] of source.split("\n").entries()) {
    if (!line.trim()) continue;
    const position = offset + 1;
    const gap = (reason) => gaps.push({ position, reason });
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      gap("invalid JSON");
      continue;
    }
    const p = record?.payload;
    if (!p || typeof p !== "object") {
      gap("invalid payload");
      continue;
    }
    if (record.type === "session_meta") {
      session = typeof p.id === "string" ? p.id : undefined;
      version = p.cli_version;
      surface = typeof p.source === "string" ? p.source : undefined;
      parent = p.source?.subagent?.thread_spawn?.parent_thread_id;
      child = p.source?.subagent !== undefined;
      if (child && !parent) gap("missing child parent");
      model = undefined;
      totalTokens = undefined;
      if (!session) gap("missing session");
      continue;
    }
    if (!session) {
      gap("missing session");
      continue;
    }
    const add = (actor, text, callId) => {
      if (Array.isArray(text)) {
        const parts = text.filter((block) => typeof block?.text === "string");
        if (parts.length !== text.length) gap("non-text block");
        text = parts.length
          ? parts.map((block) => block.text).join("\n")
          : undefined;
      }
      if (typeof text !== "string") {
        gap("missing text");
        return;
      }
      events.push({
        id: JSON.stringify([session, position]),
        session,
        position,
        version,
        surface,
        parent,
        model,
        actor,
        text,
        callId,
      });
    };
    switch (record.type) {
      case "turn_context":
        model = p.model;
        break;
      case "compacted":
        gap("compacted");
        break;
      case "event_msg":
        if (p.type === "user_message")
          add(child ? "context" : "user", p.message);
        else if (p.type === "agent_message")
          add("assistant", p.message ?? p.content);
        else if (p.type === "token_count")
          totalTokens = p.info?.total_token_usage?.total_tokens;
        else if (!["task_started", "task_complete"].includes(p.type))
          gap("unmapped event");
        break;
      case "response_item":
        if (
          ["function_call_output", "custom_tool_call_output"].includes(p.type)
        )
          add("tool", p.output, p.call_id);
        else if (["function_call", "custom_tool_call"].includes(p.type))
          add("assistant", p.name, p.call_id);
        else if (p.type === "message" && p.role === "user") {
          const last = events.at(-1);
          if (
            last?.session !== session ||
            last.position !== position - 1 ||
            !["context", "user"].includes(last.actor)
          )
            gap("unverified user transport");
        } else if (!["message", "reasoning"].includes(p.type))
          gap("unmapped response");
        break;
      default:
        gap("unknown record");
    }
  }
  return { events, gaps, version, parent, totalTokens };
}

// A byte-equivalent archive shares positions. A divergent copy is ambiguous.
export function probe(paths) {
  const seen = new Map(),
    gaps = [];
  for (const path of paths) {
    let data;
    try {
      const bytes = readFileSync(path);
      data = replay(
        (path.endsWith(".gz")
          ? gunzipSync(bytes)
          : path.endsWith(".zst")
            ? zstdDecompressSync(bytes)
            : bytes
        ).toString("utf8"),
      );
    } catch {
      gaps.push({ reason: "unreadable source" });
      continue;
    }
    gaps.push(...data.gaps);
    for (const event of data.events) {
      const prior = seen.get(event.id);
      if (!prior) seen.set(event.id, event);
      else if (JSON.stringify(prior) !== JSON.stringify(event))
        gaps.push({ reason: "conflicting copy", position: event.position });
    }
  }
  return { events: [...seen.values()], gaps };
}
