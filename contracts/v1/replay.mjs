import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { Session } from "./session.mjs";

export const cases = {
  normal: 3,
  debugging: 4,
  architecture: 3,
  research: 3,
  agents: 5,
  large: 1000,
  incomplete: 4,
  sensitive: 3,
  empty: 0,
  pending: 3,
  error: 3,
  insufficient: 1,
};
const subjects = {
  debugging: "reproduce the failing test",
  architecture: "isolate the storage layer",
  research: "compare two methods",
  agents: "delegate a review",
  sensitive: "mask FAKE_PRIVATE_A",
  large: "batch the updates",
};
function input(provider, name) {
  const id = provider + "-" + name;
  const codex = provider === "codex";
  const rows = [
    codex
      ? { type: "session_meta", payload: { id, cli_version: "synthetic-1" } }
      : { type: "summary", sessionId: id, version: "synthetic-1" },
  ];
  const subject = subjects[name] ?? "test the boundary";
  for (let i = 0; i < cases[name]; i++) {
    if (name === "incomplete" && i === 3) break;
    const child = name === "agents" && i >= 3 ? "child" : undefined;
    const user = i % 2 === 1,
      tool = name === "debugging" && i === 3;
    const text =
      i === 0
        ? "We could " + subject + "."
        : user
          ? "I chose to " + subject + "."
          : "Recorded step " + i;
    if (codex) {
      rows.push(
        tool
          ? {
              type: "response_item",
              payload: {
                type: "function_call_output",
                call_id: "check",
                output: "failure reproduced",
              },
            }
          : {
              type: "event_msg",
              payload: {
                type: user ? "user_message" : "agent_message",
                message: text,
              },
              agentId: child,
            },
      );
    } else {
      const role = user ? "user" : "assistant";
      rows.push({
        type: role,
        sessionId: id,
        uuid: "u" + i,
        parentUuid: i ? "u" + (i - 1) : null,
        agentId: child,
        version: "synthetic-1",
        message: {
          role,
          content: tool
            ? [
                {
                  type: "tool_result",
                  tool_use_id: "check",
                  content: "failure reproduced",
                },
              ]
            : text,
        },
      });
    }
  }
  return (
    rows.map((row) => JSON.stringify(row)).join("\n") +
    "\n" +
    (name === "incomplete" ? "{" : "")
  );
}

// Only the invented subset above is recognized. This is not a provider adapter.
export function replay(provider, raw) {
  const lines = raw.trimEnd().split("\n");
  const header = JSON.parse(lines.shift());
  const codex = provider === "codex";
  if (header.type !== (codex ? "session_meta" : "summary"))
    throw Error("invalid fixture header");
  const id = codex ? header.payload.id : header.sessionId;
  const events = lines.map((line, order) => {
    const source = { segment: 1, line: order + 2 };
    const event = { id: "line" + source.line, order, source };
    if (line === "{" && order === lines.length - 1)
      return { ...event, kind: "gap", reason: "partial" };
    const row = JSON.parse(line);
    if (row.agentId) source.agent = row.agentId;
    if (!codex) {
      if (row.sessionId !== id || !row.uuid || row.message.role !== row.type)
        throw Error("invalid Claude row");
      event.id = source.providerId = row.uuid;
      if (row.parentUuid) event.parent = row.parentUuid;
    }
    const body = codex ? row.payload : row.message.content;
    const tool = codex
      ? body.type === "function_call_output"
      : body[0]?.type === "tool_result";
    if (tool)
      return {
        ...event,
        kind: "tool",
        speaker: "tool",
        callId: codex ? body.call_id : body[0].tool_use_id,
        output: codex ? body.output : body[0].content,
      };
    const role = codex ? body.type : row.type;
    if (!["user_message", "agent_message", "user", "assistant"].includes(role))
      throw Error("unknown fixture role");
    const speaker = role.startsWith("user")
      ? source.agent
        ? "context"
        : "developer"
      : "assistant";
    return {
      ...event,
      kind: "message",
      speaker,
      text: codex ? body.message : body,
    };
  });
  return Session.parse({
    version: 1,
    provider,
    id,
    revision: 1,
    providerVersion: codex ? header.payload.cli_version : header.version,
    events,
  });
}
export function generate(dir) {
  mkdirSync(dir);
  const entries = [];
  for (const provider of ["codex", "claude"])
    for (const name of Object.keys(cases)) {
      const file = provider + "-" + name + ".jsonl";
      const raw = input(provider, name);
      const { events } = replay(provider, raw);
      if (events.length !== cases[name]) throw Error(file + " event count");
      writeFileSync(join(dir, file), raw, { flag: "wx" });
      entries.push({
        provider,
        name,
        file,
        count: events.length,
        bytes: Buffer.byteLength(raw),
        sha256: createHash("sha256").update(raw).digest("hex"),
      });
    }
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify(entries, null, 2) + "\n",
    { flag: "wx" },
  );
  return entries;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  generate(process.argv[2]);
