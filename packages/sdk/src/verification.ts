import type { Key } from "./ports.js";
import {
  readReplay,
  resolveExcerpt,
  type EvidenceSpan,
  type ReplayV3,
} from "./replay-v3.js";

type Proposal = { id: string; proposal: EvidenceSpan };
type ReportedOutcome = "passed" | "failed" | "inconclusive";
type ResultRef = Key & { execution: string; event: string };
export type VerificationLinks = {
  hypotheses: EvidenceSpan[];
  risks: EvidenceSpan[];
  checks: {
    suggestion: EvidenceSpan;
    reports: { evidence: EvidenceSpan; outcome: ReportedOutcome }[];
    executions: ResultRef[];
  }[];
};

function requireEvidence(valid: boolean): asserts valid {
  if (!valid) throw Error("Invalid verification evidence");
}

// Resolve links supplied by analysis. Proximity and repeated names never
// establish which command belongs to a check, or who authorized it.
export function verifyDecision(
  input: ReplayV3,
  decision: Proposal,
  links: VerificationLinks,
) {
  const { key, events, executions } = readReplay(decision.proposal, input);
  const anchors = new Map(events.map((e) => [e.event, e]));
  const items = new Map(events.map((e) => [`${e.event}:${e.item}`, e]));
  const results = new Map(executions?.map((e) => [e.id, e]));
  const order = (id: string) => anchors.get(id)?.order ?? -1;
  function cite(evidence: EvidenceSpan) {
    const { role, confidence, text } = resolveExcerpt(input, evidence);
    requireEvidence(
      evidence.agent === null &&
        confidence === "observed" &&
        (role === "developer" || role === "assistant") &&
        !!text.trim(),
    );
    return { evidence: { ...evidence }, role };
  }
  const proposal = cite(decision.proposal);
  requireEvidence(
    proposal.role === "assistant" &&
      decision.id === `d_${proposal.evidence.event}_${proposal.evidence.item}`,
  );
  const checks = links.checks.map((check) => {
    const suggestion = cite(check.suggestion);
    const start = order(check.suggestion.event);
    requireEvidence(start >= order(decision.proposal.event));
    const reports = check.reports
      .map(({ evidence, outcome }) => {
        const source = cite(evidence);
        requireEvidence(
          order(evidence.event) > start &&
            evidence.option === null &&
            items.get(`${evidence.event}:${evidence.item}`)?.kind !==
              "question" &&
            ["passed", "failed", "inconclusive"].includes(outcome),
        );
        return { ...source, outcome };
      })
      .sort((a, b) => order(a.evidence.event) - order(b.evidence.event));
    const seen = new Set<string>();
    const observations = check.executions
      .map((ref) => {
        const result = results.get(ref.execution);
        requireEvidence(
          ref.provider === key.provider &&
            ref.id === key.id &&
            ref.revision === key.revision &&
            !seen.has(ref.execution),
        );
        if (!result || ref.event !== result.event)
          throw Error("Missing execution evidence");
        const anchor = anchors.get(result.event);
        requireEvidence(
          !!anchor && anchor.agent === null && anchor.order > start,
        );
        seen.add(result.id);
        const { id: execution, event, exit } = result;
        const status =
          exit === null ? "attempted" : exit === 0 ? "confirmed" : "failed";
        return { execution, event, exit, status } as const;
      })
      .sort((a, b) => order(a.event) - order(b.event));
    const outcomes = new Set(reports.map((r) => r.outcome));
    for (const obs of observations) {
      if (obs.status === "confirmed") outcomes.add("passed");
      if (obs.status === "failed") outcomes.add("failed");
    }
    return {
      suggestion,
      status: observations.at(-1)?.status ?? ("suggested" as const),
      conflict: outcomes.has("failed") && outcomes.has("passed"),
      reports,
      observations,
    };
  });
  return {
    version: 3 as const,
    key,
    decision: { id: decision.id, proposal: proposal.evidence },
    hypotheses: links.hypotheses.map(cite),
    risks: links.risks.map(cite),
    checks,
  };
}
export type DecisionVerification = ReturnType<typeof verifyDecision>;
