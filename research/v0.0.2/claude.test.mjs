import assert from "node:assert/strict";
import test from "node:test";
import { replay } from "./claude.mjs";

function line(uuid, parentUuid, content, extra = {}) {
  return JSON.stringify({
    uuid,
    parentUuid,
    sessionId: "A",
    version: "1.0",
    type: "user",
    message: { role: "user", content },
    ...extra,
  });
}
const root = line("a", null, "start");
const left = line("b", "a", "left");
const right = line("c", "a", "right");
const read = (...lines) => replay(lines.join("\n"));

test("siblings preserve branch edges and source order after resume", () => {
  const result = read(root, left, root, right);
  assert.deepEqual(
    result.events.map((e) => [e.uuid, e.parent]),
    [
      ["a", null],
      ["b", "a"],
      ["c", "a"],
    ],
  );
  assert.equal(result.gaps.length, 0);
});

test("missing parent and damaged line leave unrelated events readable", () => {
  const result = read(root, "{", line("d", "missing", "orphan"), right);
  assert.equal(result.gaps.length, 2);
  assert.equal(result.events.at(-1).text, "right");
});

test("mixed blocks retain distinct identities and tool attribution", () => {
  const result = read(
    line("a", null, [
      { type: "tool_result", tool_use_id: "x", content: "I tested it" },
      { type: "text", text: "next" },
    ]),
  );
  assert.deepEqual(
    result.events.map((e) => e.actor),
    ["tool", "user"],
  );
  assert.equal(result.events[0].callId, "x");
  assert.notEqual(result.events[0].id, result.events[1].id);
});

test("child prompts cannot supply developer credit", () => {
  const child = line("a", null, "instructions", {
    agentId: "agent1",
    isSidechain: true,
  });
  const result = read(root, child);
  assert.equal(result.events.length, 2);
  assert.equal(result.events[1].agent, "agent1");
  assert.notEqual(result.events[1].actor, "user");
});

test("model and token usage remain tied to assistant messages", () => {
  const result = read(
    root,
    line("b", "a", null, {
      type: "assistant",
      message: {
        role: "assistant",
        model: "test-model",
        usage: { output_tokens: 12 },
        content: [
          { type: "text", text: "done" },
          { type: "tool_use", name: "check", id: "x" },
        ],
      },
    }),
  );
  const [, reply, call] = result.events;
  assert.equal(reply.version, "1.0");
  assert.equal(reply.model, "test-model");
  assert.equal(reply.usage.output_tokens, 12);
  assert.equal(call.callId, "x");
  assert.equal(call.usage, undefined);
});

test("meta prompts and unknown record types stay out of user evidence", () => {
  const result = read(
    line("a", null, "generated", { isMeta: true }),
    line("b", "a", "future", { type: "unknown" }),
  );
  assert.ok(result.events.every((e) => e.actor !== "user"));
  assert.ok(result.gaps.length);
});

test("file replay deduplicates overlapping resumes and leaves originals untouched", async (t) => {
  const { mkdtempSync, rmSync, writeFileSync, readFileSync } = await import(
    "node:fs"
  );
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { probe } = await import("./claude.mjs");
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const paths = ["first", "resume"].map((name) => join(dir, name));
  const bodies = [
    [root, left],
    [root, right],
  ].map((lines) => lines.join("\n"));
  paths.forEach((path, i) => writeFileSync(path, bodies[i]));
  assert.equal(probe(paths).events.length, 3);
  assert.deepEqual(
    paths.map((path) => readFileSync(path, "utf8")),
    bodies,
  );
});
test("conflicting duplicate UUID is a visible gap", () => {
  const result = read(root, line("a", null, "changed"));
  assert.equal(result.events.length, 1);
  assert.equal(result.gaps.length, 1);
});

test("self-parent cannot establish a valid branch edge", () => {
  const result = read(line("loop", "loop", "unresolved"), root);
  assert.equal(result.gaps.length, 1);
  assert.equal(result.events.at(-1).uuid, "a");
});
