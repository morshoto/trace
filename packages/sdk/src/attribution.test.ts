import { readFileSync } from "node:fs";
import { test, expect } from "vitest";
import {
  analyzeDecisions,
  codexReader,
  matchReplies,
  readReplay,
  resolveExcerpt,
} from "./index.js";

function rows() {
  return readFileSync(
    new URL(
      "../../../fixtures/synthetic/v3/codex-authored.jsonl",
      import.meta.url,
    ),
    "utf8",
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
function replay(input: unknown[]) {
  const r = codexReader.read(
    input.map((row) => JSON.stringify(row)).join("\n"),
  );
  if (!r.ok) throw Error(r.error);
  return readReplay(r.session, r.log);
}
const semantic = (row: ReturnType<typeof rows>[number]) => ({
  type: "event_msg",
  timestamp: row.timestamp,
  payload: { type: "user_message", message: row.payload.content[0].text },
});
for (const title of [false, true])
  for (const transport of [false, true]) {
    test(
      "Codex confirmation " +
        (title ? "title" : "question") +
        " via " +
        (transport ? "response_item" : "event_msg"),
      () => {
        const input = rows();
        if (title)
          input[2].payload.arguments = JSON.stringify({
            questions: [{ title: "Pick a color?", options: ["Green", "Blue"] }],
          });
        if (!transport) {
          input[1] = semantic(input[1]);
          input[5] = semantic(input[5]);
        }
        const log = replay(input);
        expect(log.key).toEqual({
          id: "palette",
          provider: "codex",
          revision: 1,
        });
        expect(log.events.filter((e) => e.kind === "prompt")).toMatchObject([
          {
            event: "line2",
            time: 11,
            text: "Choose one color.",
            role: "developer",
            agent: null,
            confidence: "observed",
          },
        ]);
        expect(matchReplies(log)).toMatchObject([
          {
            status: "choice",
            selected: 1,
            question: {
              text: "Pick a color?",
              options: ["Green", "Blue"],
              time: 12,
              event: "line3",
              agent: null,
              item: 0,
              index: 0,
              callId: "call_demo",
              source: { segment: 1, line: 3, block: null },
            },
            reply: {
              event: "line6",
              source: { line: 6, segment: 1, block: null },
              text: "Blue",
              time: 15,
              agent: null,
              item: 0,
              index: 0,
              callId: "call_demo",
              confidence: "observed",
              role: "developer",
            },
          },
        ]);
        const decisions = analyzeDecisions(log);
        expect(decisions).toMatchObject([
          {
            state: "proposal",
            action: null,
            responses: [
              {
                status: "choice",
                selected: 1,
                evidence: { event: "line6", item: 0 },
              },
            ],
          },
        ]);
        expect(
          resolveExcerpt(log, decisions[0].responses[0].evidence).text,
        ).toBe("Blue");
      },
    );
  }

const marker = "internal_chat_message_metadata_passthrough";
test("role, incomplete alignment, conflicting origin and non-user input do not prove authorship", () => {
  for (const origin of [
    undefined,
    {},
    { content_item_kinds: ["user.text"] },
    { content_item_metadata: [{ provenance: { type: "user" } }] },
    {
      content_item_kinds: ["user.text"],
      content_item_metadata: [{ harness_injected: false }],
    },
    {
      content_item_kinds: ["user.text"],
      content_item_metadata: [
        { provenance: { type: "user" }, harness_injected: true },
      ],
    },
    {
      content_item_kinds: ["user.text"],
      content_item_metadata: [{ provenance: { type: "user", hook: true } }],
    },
    {
      content_item_kinds: ["user.text", "user.text"],
      content_item_metadata: [{ provenance: { type: "user" } }],
    },
    {
      content_item_kinds: ["developer.instructions"],
      content_item_metadata: [{ provenance: { type: "user" } }],
    },
    ...[
      "harness",
      "tool",
      "skills",
      "agents_md",
      "developer_instructions",
      "unknown",
      "user_configured",
    ].map((type) => ({
      content_item_kinds: ["user.text"],
      content_item_metadata: [{ provenance: { type } }],
    })),
  ]) {
    const input = rows();
    for (const i of [1, 5]) input[i].payload[marker] = origin;
    const log = replay(input);
    expect(log.events.some((e) => e.role === "developer")).toBe(false);
    expect(matchReplies(log)).toMatchObject([
      { status: "pending", reply: null },
    ]);
    expect(analyzeDecisions(log)).toMatchObject([
      { action: null, responses: [] },
    ]);
  }
});
test("children, inherited context, unsupported versions and mixed blocks cannot supply a main reply", () => {
  for (const variant of [
    "child",
    "inherited",
    "metadata",
    "other",
    "hidden",
    "developer",
    "mixed",
    "quoted",
    "malformed",
    "unrelated",
  ]) {
    const input = rows();
    const row = input[5],
      body = row.payload;
    if (variant === "child") row.agentId = "child";
    if (variant === "inherited")
      input[0].payload.source = { subagent: "child" };
    if (variant === "metadata") body.isMeta = true;
    if (variant === "other") input[0].payload.cli_version = "synthetic-2";
    if (variant === "hidden") body.phase = "analysis";
    if (variant === "developer") body.role = "developer";
    if (variant === "mixed")
      body.content.push({ type: "input_text", text: "OMIT_PRIVATE" });
    if (variant === "quoted")
      body.content[0].text = "An example " + body.content[0].text;
    if (variant === "malformed")
      body.content[0].text = body.content[0].text.replace("call_demo", "!");
    if (variant === "unrelated")
      body.content[0].text = body.content[0].text.replace("call_demo", "other");
    const log = replay(input);
    expect(matchReplies(log), variant).toMatchObject([
      { status: "pending", reply: null },
    ]);
    expect(
      analyzeDecisions(log).every((d) => !d.action && !d.responses.length),
      variant,
    ).toBe(true);
    expect(JSON.stringify(log), variant).not.toContain("OMIT_PRIVATE");
  }
});
test("same-actor mirrors collapse in either order while retries remain ambiguous", () => {
  for (const offset of [0, 1]) {
    const input = rows();
    input.splice(5 + offset, 0, semantic(input[5]));
    input.splice(1 + offset, 0, semantic(input[1]));
    const log = replay(input);
    expect(log.events.filter((e) => e.kind === "prompt")).toHaveLength(1);
    expect(log.events.filter((e) => e.kind === "reply")).toHaveLength(1);
    expect(matchReplies(log)).toMatchObject([
      { status: "choice", reply: { event: "line" + (7 + offset) } },
    ]);
  }
  const input = rows();
  expect(
    matchReplies(replay([...input, { ...input[5], timestamp: 16 }])),
  ).toMatchObject([{ status: "ambiguous", selected: null }]);
  expect(matchReplies(replay(input.slice(0, 5)))).toMatchObject([
    { status: "pending" },
  ]);
});

import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  analyzeSession,
  createSessionBrowser,
  localIndex,
  syncSessions,
} from "./index.js";
test("old author projections require sync and same-key provenance loss invalidates decisions", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-author-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, "cache"),
    file = join(root, "codex-palette.jsonl");
  mkdirSync(root);
  const input = rows();
  const text = input.map((row) => JSON.stringify(row)).join("\n") + "\n";
  writeFileSync(file, text);
  const key = { provider: "codex" as const, id: "palette", revision: 1 };
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const local = localIndex(cache, root);
  const [current] = local.checkpoints();
  const old = createHash("sha256")
    .update("replay-v3.3-title")
    .update("codex")
    .update(text)
    .digest("hex");
  local.publish([{ ...current, complete: old, fingerprint: old }]);
  expect((await createSessionBrowser(cache, root).inspect(key)).ok).toBe(false);
  sync();
  const browser = createSessionBrowser(cache, root);
  expect((await browser.inspect({ ...key, revision: 2 })).ok).toBe(false);
  const first = await analyzeSession(cache, root, key);
  expect(first.decisions).toMatchObject([{ responses: [{ selected: 1 }] }]);
  expect((await analyzeSession(cache, root, key)).cache).toBe("hit");
  const changed = text.replaceAll(
    '"provenance":{"type":"user"}',
    '"provenance":{"type":"tool"}',
  );
  expect(changed.length).toBe(text.length);
  writeFileSync(file, changed);
  expect((await browser.inspect(key)).ok).toBe(false);
  sync();
  const next = await analyzeSession(cache, root, key);
  expect(next.cache).toBe("miss");
  expect(next.decisions).toMatchObject([{ status: "pending", responses: [] }]);
  expect(readFileSync(file, "utf8")).toBe(changed);
});
