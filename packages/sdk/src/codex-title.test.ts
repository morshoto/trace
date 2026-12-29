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
import { test, expect } from "vitest";
import {
  analyzeDecisions,
  analyzeSession,
  codexReader,
  createSessionBrowser,
  localIndex,
  matchReplies,
  syncSessions,
  unmatchedReplies,
} from "./index.js";
const raw = readFileSync(
  new URL("../../../fixtures/synthetic/v3/codex-title.jsonl", import.meta.url),
  "utf8",
);
const rows = () =>
  raw
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
function log(input: unknown[]) {
  const result = codexReader.read(
    input.map((r) => JSON.stringify(r)).join("\n"),
  );
  if (!result.ok || !result.log) throw Error("invalid fixture");
  return result.log;
}
const text = "Pick a color?";
const labels = ["Green", "Blue"];
const objects = labels.map((label) => ({ label }));
test("serialized title and string options agree with labeled questions", () => {
  const control = rows();
  control[2].payload.arguments = JSON.stringify({
    questions: [{ question: text, options: objects }],
  });
  const data = log(rows());
  expect(data).toEqual(log(control));
  expect(matchReplies(data)).toMatchObject([
    {
      status: "choice",
      selected: 1,
      question: {
        event: "line3",
        role: "assistant",
        agent: null,
        item: 0,
        time: 12,
        callId: "call_demo",
        text,
        index: 0,
        options: labels,
        source: { line: 3, segment: 1 },
      },
      reply: {
        event: "line6",
        time: 15,
        item: 0,
        role: "developer",
        text: "Blue",
      },
    },
  ]);
  expect(matchReplies(log(rows().slice(0, 5)))).toMatchObject([
    { status: "pending", selected: null },
  ]);
  expect(analyzeDecisions(data)).toMatchObject([
    {
      state: "proposal",
      action: null,
      responses: [{ status: "choice", selected: 1 }],
    },
  ]);
  expect(log([...rows(), ...rows()])).toEqual(data);
});
test("invalid and conflicting items retain gaps without shifting later questions", () => {
  const records = rows();
  const bad = [
    { title: text, question: "Different?", options: objects },
    { title: "Other", question: text, options: objects },
    { title: text, options: ["Blue", {}] },
    { title: text, options: ["Blue", " "] },
    null,
  ];
  const questions = [
    ...bad,
    { title: "どれ？", header: "色", options: ["青", "青"] },
    {
      question: "Details?",
      options: [{ label: "One", description: "First" }, { label: "Two" }],
    },
    { title: "Notes?" },
  ];
  records[2].payload.arguments = JSON.stringify({ questions });
  records[5].payload.message =
    "<send_user_message_question_reply>" +
    JSON.stringify(
      [
        [0, text, "Blue"],
        [5, "どれ？", "青"],
        [7, "Notes?", "午後"],
      ].map(([index, question, answer]) => ({
        questionItemId: JSON.stringify([
          "request_user_input_async",
          "call_demo",
          index,
        ]),
        question,
        answer,
      })),
    ) +
    "</send_user_message_question_reply>";
  const data = log(records);
  expect(
    data.events.filter((e) => e.event === "line3").map((e) => [e.item, e.kind]),
  ).toEqual(questions.map((_, i) => [i, i < 5 ? "gap" : "question"]));
  expect(matchReplies(data)).toMatchObject([
    {
      status: "ambiguous",
      selected: null,
      question: { index: 5, header: "色", options: ["青", "青"] },
    },
    {
      status: "pending",
      question: { index: 6, descriptions: ["First", null] },
    },
    { status: "free-text", question: { index: 7, options: [] } },
  ]);
  expect(unmatchedReplies(data).map((e) => e.index)).toEqual([0]);
  expect(analyzeDecisions(data).every((d) => d.action === null)).toBe(true);
});
test("retries, children, uncertain senders and malformed identities cannot select", () => {
  for (const variant of ["retry", "child", "transport", "tuple", "quoted"]) {
    const data = rows(),
      reply = data[5];
    if (variant === "retry") data.push({ ...reply, timestamp: 16 });
    if (variant === "child") reply.agentId = "sub";
    if (variant === "transport") {
      reply.type = "response_item";
      reply.payload = {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: reply.payload.message }],
      };
    }
    if (variant === "tuple")
      reply.payload.message = reply.payload.message.replace(
        "call_demo",
        "other",
      );
    if (variant === "quoted")
      reply.payload.message = "Example " + reply.payload.message;
    const [answer] = matchReplies(log(data));
    expect(answer.status, variant).toBe(
      variant === "retry" ? "ambiguous" : "pending",
    );
    expect(answer.selected).toBeNull();
  }
});
test("sync replaces a previous reader checkpoint, then reuses the scoped choice", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-title-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "root"),
    cache = join(dir, "cache"),
    file = join(root, "codex-title.jsonl");
  mkdirSync(root);
  writeFileSync(file, raw);
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const index = localIndex(cache, root),
    [current] = index.checkpoints();
  const old = createHash("sha256")
    .update("replay-v3.2-facets1")
    .update("codex")
    .update(raw)
    .digest("hex");
  index.publish([{ ...current, complete: old, fingerprint: old }]);
  const key = { provider: "codex" as const, id: "palette", revision: 1 };
  expect((await createSessionBrowser(cache, root).inspect(key)).ok).toBe(false);
  sync();
  const result = await analyzeSession(cache, root, key);
  expect(result.cache).toBe("miss");
  expect(result.decisions[0].responses[0].selected).toBe(1);
  sync();
  expect(await analyzeSession(cache, root, key)).toEqual({
    ...result,
    cache: "hit",
  });
  expect(index.checkpoints()).toEqual([current]);
  expect(readFileSync(file, "utf8")).toBe(raw);
});
