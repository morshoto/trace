import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  analyzeDecisions,
  analyzeSession,
  codexReader,
  createSessionBrowser,
  localIndex,
  syncSessions,
} from "./index.js";
const raw = readFileSync(
  new URL("../../../fixtures/synthetic/v3/codex-goals.jsonl", import.meta.url),
  "utf8",
);
const [header, first, nested, last, partial, missing] = raw
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
function read(...rows: unknown[]) {
  const result = codexReader.read(
    [header, ...rows].map((row) => JSON.stringify(row)).join("\n"),
  );
  if (!result.ok || !result.log) throw Error("invalid fixture");
  return result.log;
}
test("standalone and nested objectives preserve ordered context and partial states", () => {
  const log = read(first, nested, last, partial, missing);
  expect(
    log.events.map((e) => [
      e.kind,
      e.role,
      e.text,
      e.source.line,
      e.source.segment,
      e.time,
    ]),
  ).toEqual([
    ["goal", "context", "List spring flowers 🌷", 2, 1, 10],
    ["goal", "context", "鉢を比較する", 3, 1, 11],
    ["goal", "context", "Compare watering plans", 4, 1, 12],
    ["gap", "unknown", "partial", 5, 1, 13],
    ["gap", "unknown", "partial", 6, 1, 14],
  ]);
  expect(analyzeDecisions(log)).toEqual([]);
  expect(log.executions).toEqual([]);
  expect(
    read(first, first, nested, last, partial, missing).events,
  ).toHaveLength(5);
  expect(
    read(
      first,
      nested,
      last,
      partial,
      missing,
      header,
      first,
      nested,
      last,
      partial,
      missing,
    ),
  ).toEqual(log);
  expect(
    read(first, {
      ...first,
      payload: { ...first.payload, id: "different" },
    }).events.filter((e) => e.kind === "goal"),
  ).toHaveLength(2);
});
test("names, identities and partial output cannot spoof a complete goal", () => {
  const output = (fields: object) => ({
    ...last,
    payload: { ...last.payload, ...fields },
  });
  for (const row of [
    { ...last, agentId: "child" },
    output({ namespace: "foreign" }),
    output({ name: "echo" }),
    output({ type: "custom_tool_call_output" }),
    output({ call_id: " " }),
    output({ output: "  " }),
    output({ output: "Quoted <goal_objective>Example</goal_objective>" }),
    output({ output: [{ type: "input_text", text: "Example" }] }),
    output({ truncated: true }),
    output({ output: "…40 chars truncated…" }),
    output({ output: "[omitted]" }),
    output({ role: "developer" }),
    { ...nested, agentId: "child" },
  ]) {
    const log = read(row);
    expect(log.events[0].kind).not.toBe("goal");
    expect(log.events[0].role).not.toBe("developer");
    expect(analyzeDecisions(log)).toEqual([]);
  }
  const call = {
    type: "response_item",
    payload: {
      type: "function_call",
      name: "echo",
      call_id: last.payload.call_id,
      arguments: "{}",
    },
  };
  expect(read(call, last).events.map((e) => e.kind)).toEqual(["tool", "tool"]);
  expect(
    read({
      ...nested,
      payload: {
        ...nested.payload,
        message: nested.payload.message.replace(
          "鉢を比較する",
          "A…7 tokens truncated…B",
        ),
      },
    }).events[0],
  ).toMatchObject({ kind: "gap", text: "partial" });
});
test("goal sync migrates previous fingerprints and never creates decisions", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-goal-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache"),
    file = join(root, "codex-goals.jsonl");
  mkdirSync(root);
  writeFileSync(file, raw);
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const index = localIndex(cache, root),
    [current] = index.checkpoints();
  const old = createHash("sha256")
    .update("replay-v3.4-author")
    .update("codex")
    .update(raw)
    .digest("hex");
  index.publish([{ ...current, complete: old, fingerprint: old }]);
  const key = { provider: "codex" as const, id: "garden", revision: 1 };
  expect((await createSessionBrowser(cache, root).inspect(key)).ok).toBe(false);
  sync();
  const result = await analyzeSession(cache, root, key);
  expect(result.cache).toBe("miss");
  expect(result.decisions).toEqual([]);
  sync();
  expect(await analyzeSession(cache, root, key)).toEqual({
    ...result,
    cache: "hit",
  });
  expect(index.checkpoints()).toEqual([current]);
  expect(readFileSync(file, "utf8")).toBe(raw);
});
