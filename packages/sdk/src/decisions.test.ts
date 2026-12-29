import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import * as sdk from "./index.js";
const key = { provider: "codex" as const, id: "fixture", revision: 4 };
function log(...rows: object[]): sdk.ReplayV3 {
  return sdk.readReplay(key, {
    version: 3,
    key,
    directory: null,
    usage: null,
    executions: null,
    events: rows.map((r, i) => ({
      event: `e${i}`,
      item: 0,
      order: i,
      time: null,
      source: { segment: 1, line: i + 2, block: null },
      role: "assistant",
      confidence: "observed",
      agent: null,
      kind: "message",
      ...r,
    })),
  });
}
const ask = {
  kind: "question",
  callId: "pair",
  index: 0,
  text: "Which check?",
  options: ["Apply", "Defer"],
};
const reply = {
  kind: "reply",
  callId: "pair",
  index: 0,
  question: ask.text,
  role: "developer",
  text: "Apply",
};
const proposal = { text: "I propose a length check." };
const prompt = (text: string) => ({ kind: "prompt", role: "developer", text });

test("replay all nine independent #11 evidence labels without model access", async () => {
  const path = new URL(
    "../../../research/v0.0.2/inference.mjs",
    import.meta.url,
  );
  const { matrix } = await import(path.href);
  expect(matrix).toHaveLength(9);
  for (const { actor, text, expected, id } of matrix) {
    const sample = log(
      proposal,
      actor === "user"
        ? prompt(text)
        : {
            text,
            role: actor,
            kind: actor === "tool" ? "tool" : "message",
            confidence: actor === "unknown" ? "uncertain" : "observed",
          },
    );
    const [d] = sdk.analyzeDecisions(sample);
    expect(d.action ? d.state : "none", id).toBe(expected);
    if (d.action)
      expect(sdk.resolveExcerpt(sample, d.action)).toMatchObject({
        role: "developer",
        confidence: "observed",
        text,
      });
  }
});
test("actual responses and options stay separate from conservative inferences", () => {
  const cases = JSON.parse(
    readFileSync(
      new URL("../../../fixtures/synthetic/v3/decisions.json", import.meta.url),
      "utf8",
    ),
  );
  for (const { question, options, answer, expected } of cases) {
    const sample = log(
      { ...ask, text: question, options },
      { kind: "progress", text: "Waiting" },
      ...(answer === null ? [] : [{ ...reply, question, text: answer }]),
    );
    const [d] = sdk.analyzeDecisions(sample);
    expect([d.status, d.responses[0]?.selected ?? null, d.state]).toEqual(
      expected,
    );
    expect(d.options.map((o) => sdk.resolveExcerpt(sample, o).text)).toEqual(
      options,
    );
    expect(
      d.responses.map((r) => sdk.resolveExcerpt(sample, r.evidence).text),
    ).toEqual(answer === null ? [] : [answer]);
    expect(d.action?.event ?? null).toBe(d.state === "proposal" ? null : "e2");
    expect(d.rationale).toBeNull();
  }
});
test("later corrections supersede an explicit choice without overwriting it", () => {
  const sample = log(
    ask,
    reply,
    prompt("Instead, use a bounded queue because memory is limited."),
  );
  const [d] = sdk.analyzeDecisions(sample);
  expect(d).toMatchObject({
    key,
    state: "revision",
    callId: "pair",
    questionIndex: 0,
    proposal: { event: "e0" },
    action: { event: "e2" },
  });
  expect(
    d.responses.map((r) => [r.evidence.event, r.status, r.selected]),
  ).toEqual([
    ["e1", "choice", 0],
    ["e2", "statement", null],
  ]);
  if (!d.rationale) throw Error("Missing rationale");
  expect(sdk.resolveExcerpt(sample, d.rationale).text).toBe(
    "memory is limited.",
  );
  expect(sdk.readDecisions(sample, structuredClone([d]))).toEqual([d]);
  for (const change of [
    { state: "adoption" },
    { key: { ...key, revision: 1 } },
    { action: d.proposal },
    { id: "forged" },
    { responses: [] },
  ]) {
    expect(() => sdk.readDecisions(sample, [{ ...d, ...change }])).toThrow();
  }
});
test("repeated questions, conflicting answers and unrelated evidence remain separate", () => {
  const data = log(
    ask,
    { ...ask, callId: "later" },
    { kind: "tool", role: "tool", text: "accepted:true" },
    { ...reply, callId: "later" },
    { ...reply, callId: "later", text: "Defer" },
  );
  const [a, b] = sdk.analyzeDecisions(data);
  expect(a.id).not.toBe(b.id);
  expect(a).toMatchObject({ status: "pending", action: null, responses: [] });
  expect(b).toMatchObject({ status: "ambiguous", action: null });
  expect(b.responses.map((r) => r.evidence.event)).toEqual(["e3", "e4"]);
  expect(b.responses.every((r) => r.selected === null)).toBe(true);
});
test("unsupported attribution and interrupted context cannot supply an action", () => {
  for (const extra of [
    { ...reply, question: "other" },
    { ...reply, role: "unknown", confidence: "uncertain", agent: "side" },
    { kind: "goal", text: "Apply", role: "context" },
    prompt("Apply"),
  ]) {
    expect(sdk.analyzeDecisions(log(ask, extra))[0].action).toBeNull();
  }
  for (const text of [
    "I accept nothing.",
    "I accept the proposed length check?",
    "I would accept if the tests passed.",
    "Instead, do not use a bounded queue.",
    "I ran the test but it did not pass.",
  ]) {
    expect(
      sdk.analyzeDecisions(log(proposal, prompt(text)))[0].action,
    ).toBeNull();
  }
  const gap = {
    kind: "gap",
    text: "unknown",
    role: "unknown",
    confidence: "uncertain",
  };
  expect(
    sdk.analyzeDecisions(
      log(proposal, gap, prompt("I accept the proposed length check.")),
    )[0].action,
  ).toBeNull();
});

test("integrated Codex replay keeps call items, options and delayed reply anchors", () => {
  const result = sdk.codexReader.read(
    readFileSync(
      new URL(
        "../../../fixtures/synthetic/v3/codex-log.jsonl",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  if (!result.ok || !result.log) throw Error("fixture");
  const decisions = sdk.analyzeDecisions(result.log);
  expect(decisions.map((d) => [d.id, d.status, d.action])).toEqual([
    ["d_line5_0", "choice", null],
    ["d_line5_1", "ambiguous", null],
    ["d_line5_2", "free-text", null],
    ["d_line5_3", "pending", null],
  ]);
  expect(decisions[0]).toMatchObject({
    questionIndex: 0,
    callId: "ask_9",
    responses: [{ selected: 1, evidence: { event: "line9", item: 1 } }],
  });
  expect(
    decisions[1].options.map((o) => sdk.resolveExcerpt(result.log, o).text),
  ).toEqual(["Desk", "Desk"]);
});

test("unrelated, conditional and reported statements cannot adopt a proposal", () => {
  for (const text of [
    "I accept the proposed schedule.",
    "I accept the other idea.",
    "I accept the proposed length check because I would if it worked.",
    "I accept this proposal because maybe?",
    "I accept this proposal because I have doubts. Instead, use a queue.",
  ]) {
    const [d] = sdk.analyzeDecisions(log(proposal, prompt(text)));
    expect(d.action, text).toBeNull();
  }
});
test("an intervening speaker or a multi-answer event prevents guessing a correction target", () => {
  const correction = prompt("Instead, use a bounded queue.");
  const second = { ...ask, callId: "second" };
  const data = log(
    ask,
    second,
    reply,
    { ...reply, callId: "second" },
    correction,
  );
  data.events[3] = {
    ...data.events[3],
    event: "e2",
    item: 1,
    order: 2,
    source: data.events[2].source,
  };
  const out = sdk.analyzeDecisions(data);
  expect(out.map((d) => d.state)).toEqual(["adoption", "adoption"]);
  expect(out.map((d) => d.responses.length)).toEqual([1, 1]);
  const repeated = log(ask, ask, reply);
  expect(
    sdk
      .analyzeDecisions(repeated)
      .every((d) => d.status === "ambiguous" && d.responses.length === 0),
  ).toBe(true);
});
test("an explanation in an option is offered wording, never developer-authored rationale", () => {
  const label = "Apply because memory is limited.";
  const data = log({ ...ask, options: [label] }, { ...reply, text: label });
  const [d] = sdk.analyzeDecisions(data);
  expect(d.responses[0].selected).toBe(0);
  expect(d.rationale).toBeNull();
});

test("selecting assistant-authored prose is not a report of verification", () => {
  const label = "I ran the suite and saw it pass.";
  const data = log({ ...ask, options: [label] }, { ...reply, text: label });
  const [d] = sdk.analyzeDecisions(data);
  expect(d.responses[0].selected).toBe(0);
  expect(d.state).toBe("proposal");
  expect(d.action).toBeNull();
});
test("quoted recommendations and multiple simultaneous proposals do not acquire an implicit acceptance", () => {
  const [first, second] = sdk.analyzeDecisions(
    log(
      proposal,
      { text: "I recommend an alternative." },
      prompt("I accept this proposal."),
    ),
  );
  expect(first.action).toBeNull();
  expect(second.action).toBeNull();
  const [one] = sdk.analyzeDecisions(
    log(proposal, prompt("I accept this proposal.")),
  );
  expect(one.state).toBe("adoption");
});
