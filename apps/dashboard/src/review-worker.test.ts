import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import {
  readReplay,
  analyzeDecisions,
  verifyDecision,
} from "@trace-internal/sdk";
import { reviewData } from "./review-worker.js";
test("resolve #106 repeated questions by item and preserve attribution", () => {
  const raw = JSON.parse(
    readFileSync(
      new URL("../../../fixtures/synthetic/v3/replay.json", import.meta.url),
      "utf8",
    ),
  );
  const log = readReplay(raw.key, raw);
  const decisions = analyzeDecisions(log);
  const verifications = decisions.map((d) =>
    verifyDecision(log, d, { hypotheses: [], risks: [], checks: [] }),
  );
  const { items } = reviewData(log, { decisions, verifications });
  expect(
    items.map((d) => [
      d.proposal.evidence.item,
      d.status,
      d.responses[0]?.text,
      d.responses[0]?.selected,
    ]),
  ).toEqual([
    [0, "choice", "Apply", 1],
    [1, "ambiguous", "Wait", null],
    [2, "free-text", "後で", null],
    [3, "pending", undefined, undefined],
  ]);
  expect(items[0].state).toBe("adoption");
  expect(items[3].state).toBe("proposal");
});
