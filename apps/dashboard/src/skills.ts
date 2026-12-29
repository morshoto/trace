import { createContext } from "react";
import type { Key, ReplayV3 } from "@trace-internal/sdk";
import type { Result } from "../../../contracts/v2/client.mjs";
import { sameKey, type Citation } from "./review.js";
import { matchesCitation } from "./evidence.js";

// Read-only presentation of #117 scores with resolved, verbatim excerpts.
export type SkillReport = {
  key: Key;
  profileId: string;
  profileVersion: string;
  profileLabel: string;
  correctionRevision: number;
  status: "complete" | "insufficient";
  total: number | null;
  coverage: number;
  observed: number;
  metrics: {
    id: string;
    label: string;
    weight: number;
    score: number | null;
    explanation: string;
    evidence: Citation[];
  }[];
};
export type LoadSkills = (key: Key) => Promise<Result<SkillReport>>;
export const SkillContext = createContext<
  ((key: Key, log: ReplayV3) => void) | undefined
>(undefined);
export function validSkills(key: Key, data: SkillReport, log?: ReplayV3) {
  const percent = (score: number) =>
    Number.isFinite(score) && score >= 0 && score <= 100;
  return (
    sameKey(key, data.key) &&
    data.metrics.length > 0 &&
    data.metrics.some((m) => m.weight > 0) &&
    new Set(data.metrics.map((m) => m.id)).size === data.metrics.length &&
    (data.total === null
      ? data.status === "insufficient"
      : data.status === "complete" && percent(data.total)) &&
    Number.isFinite(data.coverage) &&
    data.coverage >= 0 &&
    data.coverage <= 1 &&
    data.metrics.every(
      (m) =>
        percent(m.weight) &&
        (m.score === null
          ? m.evidence.length === 0
          : percent(m.score) && m.evidence.length > 0) &&
        m.evidence.every((c) => {
          const s = c.evidence;
          return (
            sameKey(key, s) &&
            s.agent === null &&
            s.option === null &&
            s.start >= 0 &&
            s.end > s.start &&
            s.end - s.start === c.text.length &&
            (!log ||
              (matchesCitation(log, c) &&
                log.events.some(
                  (row) =>
                    row.event === s.event &&
                    row.item === s.item &&
                    row.agent === null &&
                    row.role === "developer",
                )))
          );
        }),
    )
  );
}
