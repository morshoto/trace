import type {
  CorrectionEdit,
  CorrectionOverlay,
  Decision,
  DecisionVerification,
  Key,
  EvidenceSpan,
} from "@trace-internal/sdk";
import type { Result } from "../../../contracts/v2/client.mjs";
export type Citation = { text: string; evidence: EvidenceSpan };
export type ReviewItem = {
  id: string;
  state: Decision["state"];
  status: Decision["status"];
  proposal: Citation;
  options: Citation[];
  responses: (Citation &
    Pick<Decision["responses"][number], "status" | "selected">)[];
  rationale: Citation | null;
  risks: Citation[];
  checks: {
    suggestion: Citation;
    conflict: boolean;
    reports: (Citation & { outcome: "passed" | "failed" | "inconclusive" })[];
    observations: DecisionVerification["checks"][number]["observations"];
  }[];
};
export type SaveCorrection = (
  key: Key,
  edit: CorrectionEdit,
) => Promise<Result<CorrectionOverlay>>;
export type ReviewData = {
  key: Key;
  overlay?: CorrectionOverlay;
  items: ReviewItem[];
};
export type LoadReview = (key: Key) => Promise<Result<ReviewData>>;
export const sameKey = (a: Key, b: Key) =>
  a.provider === b.provider && a.id === b.id && a.revision === b.revision;

export function scopedReview(key: Key, review: ReviewData) {
  return (
    sameKey(key, review.key) &&
    review.items.every((d) => {
      const evidence = [
        d.proposal,
        ...d.options,
        ...d.responses,
        ...d.risks,
        ...(d.rationale ? [d.rationale] : []),
        ...d.checks.flatMap((c) => [c.suggestion, ...c.reports]),
      ];
      return evidence.every(
        (c) => sameKey(key, c.evidence) && c.evidence.agent === null,
      );
    })
  );
}
