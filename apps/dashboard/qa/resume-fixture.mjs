const timestamp = "2026-01-02T00:00:00Z";
const marker = "EXCLUDED_ARGUMENT";
const header = {
  type: "session_meta",
  payload: { id: "shared", cli_version: "0.169.1", revision: 1 },
};
const prompt = {
  type: "event_msg",
  timestamp,
  id: "prompt",
  payload: { type: "user_message", message: "review" },
};
const codex = [
  header,
  prompt,
  { ...header, revision: 2, payload: { ...header.payload, revision: 2 } },
  prompt,
  {
    type: "response_item",
    timestamp,
    payload: {
      type: "function_call",
      call_id: "pair",
      name: "check",
      arguments: marker,
    },
  },
  {
    type: "response_item",
    timestamp,
    payload: { type: "function_call_output", call_id: "pair", output: "done" },
  },
  { type: "compacted" },
  {
    type: "event_msg",
    agentId: "child",
    timestamp,
    payload: { type: "user_message", message: "review" },
  },
];
const envelope = (type, uuid, parentUuid, content) => ({
  type,
  uuid,
  parentUuid,
  timestamp,
  version: "2.1.231",
  sessionId: "shared",
  message: { role: type, content },
});
const first = envelope("user", "start", null, "review");
const claude = [
  first,
  first,
  envelope("assistant", "use", "start", [
    { type: "tool_use", id: "pair", name: "check", input: { marker } },
  ]),
  envelope("user", "result", "use", [
    { type: "tool_result", tool_use_id: "pair", content: "done" },
    null,
    { type: "text", text: "review" },
  ]),
];

export { timestamp, marker, codex, claude };
