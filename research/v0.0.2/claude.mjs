import { readFileSync } from "node:fs";

export function replay(source) {
  const seen = new Map(),
    events = [],
    gaps = [];
  for (const [offset, line] of source.split("\n").entries()) {
    if (!line.trim()) continue;
    const position = offset + 1;
    const gap = (reason) => gaps.push({ position, reason });
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      gap("invalid JSON");
      continue;
    }
    const {
      sessionId: session,
      uuid,
      parentUuid: parent,
      agentId: agent,
      version,
      message,
      type,
    } = row ?? {};
    if (
      !session ||
      !uuid ||
      !["assistant", "user"].includes(type) ||
      message?.role !== type
    ) {
      gap("unknown or incomplete record");
      continue;
    }
    const scope = [session, agent ?? null];
    const key = JSON.stringify([...scope, uuid]);
    if (seen.has(key)) {
      if (seen.get(key) !== line) gap("conflicting duplicate");
      continue;
    }
    if (parent !== null && !seen.has(JSON.stringify([...scope, parent])))
      gap("missing or later parent");
    seen.set(key, line);
    const blocks =
      typeof message.content === "string"
        ? [{ type: "text", text: message.content }]
        : message.content;
    if (!Array.isArray(blocks) || !blocks.length) {
      gap("missing content");
      continue;
    }
    let usage = type === "assistant" ? message.usage : undefined;
    for (const [index, block] of blocks.entries()) {
      let actor = type,
        text,
        callId;
      if (block?.type === "tool_result") {
        actor = "tool";
        callId = block.tool_use_id;
        text =
          typeof block.content === "string"
            ? block.content
            : JSON.stringify(block.content);
      } else if (block?.type === "tool_use" && type === "assistant") {
        callId = block.id;
        text = block.name;
      } else if (block?.type === "text") {
        text = block.text;
        if (type === "user" && (row.isMeta || row.isSidechain || agent))
          actor = "context";
      } else {
        gap("unknown block");
        continue;
      }
      if (typeof text !== "string") {
        gap("missing text");
        continue;
      }
      events.push({
        id: JSON.stringify([...scope, uuid, index]),
        session,
        agent,
        uuid,
        parent,
        position,
        index,
        version,
        actor,
        text,
        callId,
        model: message.model,
        usage,
      });
      usage = undefined;
    }
  }
  return { events, gaps };
}

export function probe(paths) {
  const lines = paths.map((path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "null";
    }
  });
  return replay(lines.join("\n"));
}
