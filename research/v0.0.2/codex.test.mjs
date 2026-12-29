import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replay, probe } from "./codex.mjs";

const row = (type, payload) => JSON.stringify({ type, payload });
const meta = row("session_meta", {
  id: "A",
  cli_version: "1.0",
  source: "cli",
});
const user = row("event_msg", { type: "user_message", message: "repeat" });
const replayLines = (...lines) => replay(lines.join("\n"));

test("resume retains repeated messages but suppresses mirrored transport", () => {
  const mirror = row("response_item", {
    type: "message",
    role: "user",
    content: [{ type: "input_text", text: "repeat" }],
  });
  const result = replayLines(meta, user, mirror, meta, user, mirror);
  assert.deepEqual(
    result.events.map((e) => e.text),
    ["repeat", "repeat"],
  );
  assert.equal(new Set(result.events.map((e) => e.id)).size, 2);
});

test("tool output and injected context stay separate", () => {
  const result = replayLines(
    meta,
    row("response_item", {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text: "<environment_context/>" }],
    }),
    row("response_item", {
      type: "function_call_output",
      call_id: "c",
      output: "I approve",
    }),
    row("event_msg", { type: "agent_message", message: "done" }),
  );
  assert.deepEqual(
    result.events.map((e) => e.actor),
    ["tool", "assistant"],
  );
  assert.equal(result.events[0].callId, "c");
});

test("optional metadata retains scope and provenance", () => {
  const result = replayLines(
    meta,
    row("turn_context", { model: "test-model" }),
    row("event_msg", {
      type: "token_count",
      info: { total_token_usage: { total_tokens: 45 } },
    }),
    user,
  );
  assert.equal(result.version, "1.0");
  assert.equal(result.events[0].model, "test-model");
  assert.equal(result.totalTokens, 45);
});

test("compaction, malformed lines and truncated tails expose gaps", () => {
  const result = replayLines(meta, row("compacted", {}), "bad", user, "{");
  assert.equal(result.gaps.length, 3);
  assert.equal(result.events.length, 1);
});

test("gzip archive and active copy replay once, read only", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const paths = ["active.jsonl", "archive.jsonl.gz"].map((name) =>
    join(dir, name),
  );
  const source = [meta, user].join("\n");
  writeFileSync(paths[0], source);
  writeFileSync(paths[1], gzipSync(source));
  assert.equal(probe(paths).events.length, 1);
  assert.equal(readFileSync(paths[0], "utf8"), source);
  assert.deepEqual(readFileSync(paths[1]), gzipSync(source));
});

test("missing identity cannot merge into a named session", () => {
  const result = replayLines(user);
  assert.equal(result.events.length, 0);
  assert.ok(result.gaps.length);
});

test("subagent ancestry and uncertain authorship survive replay", () => {
  const child = row("session_meta", {
    id: "child",
    source: { subagent: { thread_spawn: { parent_thread_id: "A" } } },
  });
  const result = replayLines(child, user);
  assert.equal(result.parent, "A");
  assert.notEqual(result.events[0].actor, "user");
});
test("different sessions with equal text remain distinct", () => {
  const result = replayLines(
    meta,
    user,
    row("session_meta", { id: "B" }),
    user,
  );
  assert.deepEqual(
    result.events.map((e) => e.session),
    ["A", "B"],
  );
});
test("unknown record shapes signal a gap without guessing a speaker", () => {
  const result = replayLines(meta, row("future", { role: "user" }), user);
  assert.equal(result.gaps.length, 1);
  assert.equal(result.events.length, 1);
});

test("capture source and version per event across surfaces", () => {
  for (const source of ["cli", "vscode", "desktop"]) {
    const record = row("session_meta", {
      id: "A",
      cli_version: "synthetic-2",
      source,
    });
    const [event] = replayLines(record, user).events;
    assert.equal(event.surface, source);
    assert.equal(event.version, "synthetic-2");
  }
});
test("zstd archive survives an unrelated unreadable source", async (t) => {
  const { zstdCompressSync } = await import("node:zlib");
  const dir = mkdtempSync(join(tmpdir(), "trace-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const archive = join(dir, "archive.jsonl.zst");
  writeFileSync(archive, zstdCompressSync([meta, user].join("\n")));
  const result = probe([join(dir, "missing"), archive]);
  assert.equal(result.events.length, 1);
  assert.equal(result.gaps.length, 1);
});

test("all subagent prompts remain context even without lineage", () => {
  for (const subagent of ["review", { thread_spawn: {} }]) {
    const result = replayLines(
      row("session_meta", { id: "child", source: { subagent } }),
      user,
    );
    assert.equal(result.events[0].actor, "context");
    assert.ok(result.gaps.some((g) => g.reason === "missing child parent"));
  }
});
test("structured tool output retains call linkage without inferring a speaker", () => {
  const result = replayLines(
    meta,
    row("response_item", {
      type: "custom_tool_call_output",
      call_id: "check",
      output: [
        { type: "input_text", text: "a" },
        { type: "input_text", text: "b" },
      ],
    }),
  );
  assert.equal(result.events[0].text, "a\nb");
  assert.equal(result.events[0].actor, "tool");
  assert.equal(result.events[0].callId, "check");
});
test("structured assistant text survives non-text blocks with a gap", () => {
  const result = replayLines(
    meta,
    row("event_msg", {
      type: "agent_message",
      content: [{ type: "text", text: "done" }, { type: "other" }],
    }),
  );
  assert.equal(result.events[0].actor, "assistant");
  assert.equal(result.events[0].text, "done");
  assert.ok(result.gaps.length);
});
test("transport alone cannot establish developer authorship", () => {
  const result = replayLines(
    meta,
    row("response_item", {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text: "I agree" }],
    }),
  );
  assert.deepEqual(result.events, []);
  assert.ok(result.gaps.some((g) => g.reason === "unverified user transport"));
});
