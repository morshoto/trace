import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Review, summary } from "../../contracts/v1/evaluation.mjs";
import {
  analyzeDecisions,
  codexReader,
  defaultProfile,
  resolveExcerpt,
} from "../../packages/sdk/dist/index.js";
import { encode } from "./support.mjs";

const observations = JSON.parse(
  readFileSync(
    new URL(
      "../../fixtures/synthetic/evaluation/observations.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const [header, , ask, ack, , answer] = readFileSync(
  new URL("../../fixtures/synthetic/v3/codex-title.jsonl", import.meta.url),
  "utf8",
)
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const answerText = observations.at(-1).message;
const question = "Which version should we ship?";
ask.payload.arguments = JSON.stringify({
  questions: [
    { title: question, options: ["Use the hosted version.", answerText] },
  ],
});
answer.payload.message =
  "<send_user_message_question_reply>" +
  JSON.stringify([
    {
      questionItemId: JSON.stringify([
        "request_user_input_async",
        ask.payload.call_id,
        0,
      ]),
      question,
      answer: answerText,
    },
  ]) +
  "</send_user_message_question_reply>";
const event = (type, message) => ({
  type: "event_msg",
  payload: { type, message },
});
const statements = observations
  .slice(0, -1)
  .map((o) => event("user_message", o.message));
function replay(
  messages,
  {
    volume = 0,
    model = "small",
    tools = 1,
    skill = "README.md",
    delay = 4,
    tokens = 5,
  } = {},
) {
  const rows = [
    header,
    { type: "turn_context", payload: { model } },
    ...messages,
    ask,
    ack,
  ];
  for (let i = 0; i < volume; i++)
    rows.push(event("agent_message", "Still working."));
  for (let i = 0; i < tools; i++)
    rows.push({
      type: "event_msg",
      payload: {
        type: "exec_command_end",
        call_id: "check_" + i,
        command: ["cat", "skills/demo/" + skill],
        exit_code: 0,
      },
    });
  rows.push({
    type: "event_msg",
    payload: {
      type: "token_count",
      info: { total_token_usage: { output_tokens: tokens } },
    },
  });
  if (messages.length)
    rows.push({ ...answer, timestamp: ask.timestamp + delay });
  const result = codexReader.read(encode(rows));
  assert.ok(result.ok && result.log);
  return result;
}

// Closed calibration set only. Match complete example statements, never
// substrings. A real matched choice can support the decision midpoint alone.
function assess({ log, session }) {
  const profile = defaultProfile();
  const [decision] = analyzeDecisions(log);
  const reply = decision?.responses[0];
  const choice =
    reply?.status === "choice" && resolveExcerpt(log, reply.evidence);
  const metrics = profile.metrics.map(
    ({ id, weight, anchors, insufficient }) => {
      for (const a of anchors) {
        const e = log.events.find(
          (e) =>
            e.role === "developer" &&
            e.confidence === "observed" &&
            e.kind === "prompt" &&
            e.text === a.example,
        );
        if (e)
          return {
            id,
            weight,
            event: e.event,
            score: a.score,
            explanation: a.criterion,
          };
      }
      if (id === "decisions" && choice?.role === "developer") {
        assert.equal(decision.rationale, null);
        const a = anchors.find((a) => a.example === choice.text);
        return {
          id,
          weight,
          event: reply.evidence.event,
          score: a.score,
          explanation: a.criterion,
        };
      }
      return { id, weight, score: null, explanation: insufficient };
    },
  );
  const run = {
    id: "calibration",
    revision: session.revision,
    profile: profile.id,
    profileVersion: profile.version,
    model: "fixture",
    configHash: "synthetic",
    promptHash: "synthetic",
    time: 1,
    status: metrics.some((m) => m.score !== null) ? "complete" : "insufficient",
    metrics,
  };
  const review = Review.parse({
    version: 1,
    session,
    decisions: [],
    corrections: [],
    runs: [run],
  });
  return {
    scores: metrics.map(({ id, score }) => [id, score]),
    ...summary(review.runs[0]),
  };
}
test("labeled developer observations retain zero and an unanswered request supplies no decision", () => {
  const expected = observations.map((o) => [o.metric, o.score]);
  const baseline = replay(statements);
  const actual = assess(baseline);
  assert.deepEqual(actual.scores, expected);
  assert.equal(actual.total, 350 / 6);
  assert.equal(actual.coverage, 1);
  const none = assess(replay([]));
  assert.deepEqual(
    none.scores,
    observations.map((o) => [o.metric, null]),
  );
  assert.equal(none.total, null);
  assert.equal(none.coverage, 0);
  const choice = assess(
    replay(statements.map((r) => event("agent_message", r.payload.message))),
  );
  assert.deepEqual(
    choice.scores.map(([, score]) => score),
    [null, null, null, null, null, 50],
  );
  assert.equal(choice.coverage, 1 / 6);
});
for (const [change, measure] of [
  [{ volume: 50 }, (log) => log.events.length],
  [{ model: "large" }, (log) => log.usage.models[0].model],
  [{ tools: 20 }, (log) => log.executions.length],
  [
    { skill: "SKILL.md" },
    (log) => log.executions.flatMap((e) => e.skills).length,
  ],
  [{ delay: 60000 }, (log) => log.events.at(-1).time],
  [{ tokens: 999999 }, (log) => log.usage.output],
]) {
  test(
    "changing " +
      Object.keys(change)[0] +
      " alone preserves every score and coverage",
    () => {
      const before = replay(statements),
        after = replay(statements, change);
      assert.notDeepEqual(measure(before.log), measure(after.log));
      assert.deepEqual(assess(after), assess(before));
      assert.deepEqual(assess(replay([], change)), assess(replay([])));
    },
  );
}
