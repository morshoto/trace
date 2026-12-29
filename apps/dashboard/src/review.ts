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
