import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  verifyDecision,
  type ReplayV3,
  type EvidenceSpan,
  type VerificationLinks,
} from "./index.js";

const key = { provider: "codex", id: "retry", revision: 4 } as const;
const log: ReplayV3 = JSON.parse(
  readFileSync(
    new URL(
      "../../../fixtures/synthetic/v3/verification.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
function span(event: string): EvidenceSpan {
  const row = log.events.find((e) => e.event === event);
  if (!row) throw Error("fixture");
  return {
    ...key,
    version: 3,
    event,
    agent: null,
    item: 0,
    option: null,
    start: 0,
    end: row.text.length,
  };
}
const decision = { id: "d_propose_0", proposal: span("propose") };
const ref = (event: string) => ({ ...key, execution: `exec_${event}`, event });
const links: VerificationLinks = {
  hypotheses: [span("propose")],
  risks: [span("risk")],
  checks: [
    {
      suggestion: span("suggest"),
      reports: [{ evidence: span("claim"), outcome: "passed" }],
      executions: [ref("retry"), ref("failed")],
    },
  ],
};
test("separate claims from observed results and keep the failed attempt on retry", () => {
  const actual = verifyDecision(log, decision, links);
  expect(actual).toEqual(
    JSON.parse(
      readFileSync(
        new URL(
          "../../../fixtures/synthetic/v3/verification.expected.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ),
  );
  expect(JSON.stringify(actual)).not.toMatch(
    /EXCLUDED|adoption|consent|skill|arguments/,
  );
  expect(actual.risks[0].evidence).toEqual(span("risk"));
});
test("no result is suggested, a missing exit is attempted, and a reported pass cannot erase failure", () => {
  for (const [executions, status, conflict] of [
    [[], "suggested", false],
    [[ref("pending")], "attempted", false],
    [[ref("failed")], "failed", true],
    [[ref("retry")], "confirmed", false],
  ] as const) {
    const result = verifyDecision(log, decision, {
      ...links,
      checks: [{ ...links.checks[0], executions: [...executions] }],
    });
    expect(result.checks[0]).toMatchObject({ status, conflict });
  }
});
test("an unrelated or unlinked execution and skill reference establish nothing", () => {
  const result = verifyDecision(log, decision, {
    hypotheses: [],
    risks: [],
    checks: [{ suggestion: span("suggest"), reports: [], executions: [] }],
  });
  expect(result.checks[0]).toMatchObject({
    status: "suggested",
    observations: [],
  });
});
test("validate source scope and chronology, never infer from adjacency", () => {
  const check = links.checks[0];
  for (const changed of [
    { ...ref("failed"), provider: "claude" as const },
    { ...ref("failed"), id: "other" },
    { ...ref("failed"), revision: 3 },
    { ...ref("failed"), event: "retry" },
    ref("missing"),
    ref("earlier"),
  ])
    expect(() =>
      verifyDecision(log, decision, {
        ...links,
        checks: [{ ...check, executions: [changed] }],
      }),
    ).toThrow();
  expect(() =>
    verifyDecision(log, decision, {
      ...links,
      checks: [{ ...check, executions: [ref("retry"), ref("retry")] }],
    }),
  ).toThrow();
  expect(() =>
    verifyDecision(
      log,
      { ...decision, proposal: { ...decision.proposal, revision: 2 } },
      links,
    ),
  ).toThrow();
  expect(() =>
    verifyDecision(log, decision, {
      ...links,
      risks: [{ ...span("risk"), id: "other" }],
    }),
  ).toThrow();
  expect(() =>
    verifyDecision(log, decision, {
      ...links,
      checks: [
        {
          ...check,
          reports: [{ evidence: span("propose"), outcome: "failed" }],
        },
      ],
    }),
  ).toThrow();
});
test("unknown actors, offered options and goals cannot assert a result", () => {
  for (const event of ["uncertain", "goal", "child", "ask"]) {
    const evidence = {
      ...span(event),
      agent: event === "child" ? "side" : null,
      option: event === "ask" ? 0 : null,
    };
    expect(() =>
      verifyDecision(log, decision, {
        ...links,
        checks: [
          { ...links.checks[0], reports: [{ evidence, outcome: "passed" }] },
        ],
      }),
    ).toThrow();
  }
});

test("a decision ID cannot move to a neighboring proposal", () => {
  expect(() =>
    verifyDecision(log, { ...decision, id: "d_suggest_0" }, links),
  ).toThrow();
});

test("a report cannot cite a neighboring question even if another item is omitted", () => {
  const mixed = structuredClone(log);
  const last = mixed.events.at(-1);
  if (!last) throw Error("Empty transcript");
  mixed.events.push({
    kind: "gap",
    role: "unknown",
    confidence: "uncertain",
    text: "partial",
    item: 1,
    source: last.source,
    event: last.event,
    agent: null,
    time: last.time,
    order: last.order,
  });
  const check = {
    ...links.checks[0],
    reports: [{ evidence: span("ask"), outcome: "passed" as const }],
  };
  expect(() =>
    verifyDecision(mixed, decision, { ...links, checks: [check] }),
  ).toThrow();
});
