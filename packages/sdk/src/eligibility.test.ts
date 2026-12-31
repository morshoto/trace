import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import {
  evaluationEligibility,
  type Key,
  localRubric,
  prepareEvaluation,
  syncSessions,
} from "./index.js";

const prompt = "I chose to check the garden.";
const meta = {
  type: "session_meta",
  payload: { id: "garden", revision: 1, cli_version: "0.169.1" },
};
const user = {
  type: "event_msg",
  payload: { type: "user_message", message: prompt },
};
const claude = (
  uuid: string,
  parentUuid: string | null,
  content: unknown,
  role = "user",
) => ({
  sessionId: "garden",
  version: "2.1.231",
  uuid,
  parentUuid,
  type: role,
  message: { role, content },
});
const first = claude("a", null, prompt);
function setup(provider: Key["provider"], revision: number, rows: unknown[]) {
  const dir = mkdtempSync(join(tmpdir(), "trace-policy-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  writeFileSync(
    join(root, provider + "-garden.jsonl"),
    rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  syncSessions(cache, root, () => {});
  return [cache, root, { provider, id: "garden", revision }] as const;
}
test.each([
  "codex",
  "claude",
] as const)("scopes resumed %s evidence to ordered developer events", async (provider) => {
  const mixed = "境界を確認する / check";
  const args =
    provider === "codex"
      ? setup(provider, 2, [
          meta,
          user,
          {
            type: "response_item",
            payload: { type: "function_call", name: "demo", call_id: "t" },
          },
          {
            type: "response_item",
            payload: {
              type: "function_call_output",
              call_id: "t",
              output: "excluded",
            },
          },
          { ...meta, payload: { ...meta.payload, revision: 2 } },
          { ...user, payload: { ...user.payload, message: mixed } },
        ])
      : setup(provider, 4, [
          first,
          first,
          claude(
            "b",
            "a",
            [{ type: "tool_use", id: "t", name: "demo" }],
            "assistant",
          ),
          claude("c", "b", [
            { type: "tool_result", tool_use_id: "t", content: "excluded" },
          ]),
          claude("d", "c", mixed),
        ]);
  const evaluate = vi.fn(localRubric.evaluate);
  const prepared = await prepareEvaluation(...args, {
    evaluator: { ...localRubric, evaluate },
  });
  expect(await evaluationEligibility(...args)).toEqual({
    version: 1,
    key: args[2],
    tier: "supported",
    reason: "partial",
    total: 4,
    eligible: 2,
    excluded: { tool: 2 },
  });
  expect(evaluate).not.toHaveBeenCalled();
  const result = await prepared.run();
  expect(result.total).toBe(50);
  expect(result.metrics.flatMap((m) => m.evidence)).toMatchObject([
    { ...args[2], event: provider === "codex" ? "line2" : "a" },
  ]);
  expect(evaluate.mock.calls[0][0].evidence.map((e) => e.text)).toEqual([
    prompt,
    mixed,
  ]);
  expect(
    (await evaluationEligibility(args[0], join(args[1], ".."), args[2])).tier,
  ).not.toBe("supported");
});
test("rejects uncertain authorship, forks, children, gaps and versions before scoring", async () => {
  const evaluate = vi.fn(localRubric.evaluate);
  for (const [args, reason] of [
    [setup("claude", 1, [{ ...first, version: "future" }]), "version"],
    [setup("claude", 1, [{ ...first, agentId: "child" }]), "child"],
    [
      setup("claude", 3, [
        first,
        claude("b", "a", "日本語"),
        claude("c", "a", "fork"),
      ]),
      "ambiguous",
    ],
    [setup("claude", 2, [claude("a", "missing", "text")]), "gap"],
    [
      setup("codex", 1, [
        meta,
        user,
        {
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "unknown" }],
          },
        },
      ]),
      "ambiguous",
    ],
  ] as const) {
    expect(await evaluationEligibility(...args)).toMatchObject({
      tier: "view_only",
      eligible: 0,
      reason,
    });
    await expect(
      prepareEvaluation(...args, { evaluator: { ...localRubric, evaluate } }),
    ).rejects.toThrow();
  }
  expect(evaluate).not.toHaveBeenCalled();
});
test("replay branch markers without agent IDs block the entire request", async () => {
  const evaluator = { ...localRubric, evaluate: vi.fn(localRubric.evaluate) };
  const side = { ...claude("b", "a", "unresolved"), isSidechain: true };
  for (const args of [
    setup("claude", 2, [first, side]),
    setup("claude", 1, [{ ...first, isSidechain: true }]),
    setup("claude", 2, [
      first,
      { ...claude("b", "a", "proposal", "assistant"), isSidechain: true },
    ]),
    setup("codex", 1, [
      { ...meta, payload: { ...meta.payload, source: { subagent: {} } } },
      user,
    ]),
  ]) {
    expect(await evaluationEligibility(...args)).toMatchObject({
      tier: "view_only",
      reason: "child",
      eligible: 0,
    });
    await expect(prepareEvaluation(...args, { evaluator })).rejects.toThrow();
  }
  expect(evaluator.evaluate).not.toHaveBeenCalled();
});

test("native lifecycle and usage anchors never supply evidence or mask real gaps", async () => {
  const event = (type: string, fields = {}) => ({
    type: "event_msg",
    payload: { type, ...fields },
  });
  const response = (type: string, fields = {}) => ({
    type: "response_item",
    payload: { type, ...fields },
  });
  const rows = [
    meta,
    event("task_started", { turn_id: "turn" }),
    { type: "turn_context", payload: { turn_id: "turn", model: "demo" } },
    response("message", {
      role: "developer",
      content: [
        { type: "input_text", text: "<permissions>excluded</permissions>" },
      ],
    }),
    response("message", {
      role: "user",
      content: [{ type: "input_text", text: "excluded" }],
      internal_chat_message_metadata_passthrough: {
        content_item_kinds: ["agents_md.instructions"],
        content_item_metadata: [{ provenance: { type: "agents_md" } }],
      },
    }),
    user,
    response("reasoning", { summary: [], encrypted_content: "excluded" }),
    event("item_completed", {
      turn_id: "turn",
      item: { type: "Reasoning", id: "r", summary_text: [], raw_content: [] },
    }),
    event("agent_message", { message: "excluded" }),
    event("token_count", { info: { total_token_usage: { total_tokens: 42 } } }),
    event("task_complete", { turn_id: "turn" }),
  ];
  const args = setup("codex", 1, rows);
  expect(await evaluationEligibility(...args)).toMatchObject({
    tier: "supported",
    eligible: 1,
  });
  const evaluate = vi.fn(localRubric.evaluate);
  await (
    await prepareEvaluation(...args, {
      evaluator: { ...localRubric, evaluate },
    })
  ).run();
  expect(evaluate.mock.calls[0][0].evidence.map((e) => e.text)).toEqual([
    prompt,
  ]);
  expect((await evaluationEligibility(...args)).excluded.gap).toBeUndefined();
  for (const extra of [
    event("item_completed", {
      turn_id: "turn",
      item: { type: "ContextCompaction" },
    }),
    event("item_completed", {
      turn_id: "turn",
      item: { type: "FutureUnknown" },
    }),
    event("token_count", { info: { total_token_usage: "invalid" } }),
    response("message", {
      role: "user",
      content: [{ type: "input_text", text: "excluded" }],
      internal_chat_message_metadata_passthrough: {
        content_item_kinds: ["agents_md.instructions"],
        content_item_metadata: [{ provenance: { type: "user" } }],
      },
    }),
    { type: "compacted" },
    event("unknown"),
    event("item_completed"),
    response("message", {
      role: "user",
      content: [{ type: "input_text", text: "unknown" }],
    }),
  ]) {
    expect(
      (await evaluationEligibility(...setup("codex", 1, [...rows, extra])))
        .tier,
    ).toBe("view_only");
  }
});

test("a fork without an agent ID remains view only", async () => {
  const args = setup("codex", 1, [
    { ...meta, payload: { ...meta.payload, forked_from_id: "parent" } },
    user,
  ]);
  expect(await evaluationEligibility(...args)).toMatchObject({
    tier: "view_only",
    reason: "child",
    eligible: 0,
  });
});
