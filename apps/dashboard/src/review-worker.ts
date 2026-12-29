import {
  analyzeSession,
  resolveExcerpt,
  replayDigest as digest,
  type Inspection,
  type EvidenceSpan,
  type Key,
} from "@trace-internal/sdk";
import type { ReviewData } from "./review.js";
export async function reviewSession(
  cache: string,
  root: string,
  key: Key,
  inspect: (
    key: Key,
  ) => Promise<import("../../../contracts/v2/client.mjs").Result<Inspection>>,
) {
  const before = await inspect(key);
  if (!before.ok) return before;
  const result = await analyzeSession(cache, root, key);
  const after = await inspect(key);
  if (!after.ok) return after;
  const log = after.value.log;
  if (!log || digest(after.value) !== result.provenance.replay)
    return { ok: false, error: "stale" } as const;
  function cite(evidence: EvidenceSpan) {
    return { evidence, text: resolveExcerpt(log, evidence).text };
  }
  const value: ReviewData = {
    key,
    items: result.decisions.map((d, i) => {
      const v = result.verifications[i];
      if (v.decision.id !== d.id) throw Error("Missing verification");
      return {
        id: d.id,
        state: d.state,
        status: d.status,
        proposal: cite(d.proposal),
        options: d.options.map(cite),
        responses: d.responses.map((r) => ({
          ...cite(r.evidence),
          status: r.status,
          selected: r.selected,
        })),
        rationale: d.rationale ? cite(d.rationale) : null,
        risks: v.risks.map((r) => cite(r.evidence)),
        checks: v.checks.map((c) => ({
          suggestion: cite(c.suggestion.evidence),
          conflict: c.conflict,
          observations: c.observations,
          reports: c.reports.map((r) => ({
            ...cite(r.evidence),
            outcome: r.outcome,
          })),
        })),
      };
    }),
  };
  return { ok: true, value } as const;
}
