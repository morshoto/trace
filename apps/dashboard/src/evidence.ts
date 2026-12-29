import { createContext } from "react";
import type { EvidenceSpan, ReplayV3 } from "@trace-internal/sdk";
import { sameKey, type Citation } from "./review.js";

export type EvidenceVisit = {
  fromSkills?: boolean;
  target?: EvidenceSpan;
  onTarget: (found: boolean) => void;
  back: () => void;
};
export const EvidenceContext = createContext<EvidenceVisit | undefined>(
  undefined,
);

// Check the exact event and item again after the worker confirms its pinned source.
export function matchesCitation(log: ReplayV3 | undefined, c: Citation) {
  const s = c.evidence;
  if (!log || !sameKey(s, log.key)) return false;
  const e = log.events.find(
    (e) => e.event === s.event && e.agent === s.agent && e.item === s.item,
  );
  if (!e || e.kind === "gap" || e.confidence !== "observed") return false;
  const value =
    s.option === null
      ? e.text
      : e.kind === "question"
        ? e.options[s.option]
        : undefined;
  return value !== undefined && value.slice(s.start, s.end) === c.text;
}
