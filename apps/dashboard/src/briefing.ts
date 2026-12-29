import type {
  BriefingSelection,
  PrivateBriefing,
  Key,
} from "@trace-internal/sdk";
import type { Result } from "../../../contracts/v2/client.mjs";
import { sameKey } from "./review.js";

export type LoadBriefing = (
  key: Key,
  selection?: BriefingSelection,
) => Promise<Result<PrivateBriefing>>;
export function scopedBriefing(
  key: Key,
  selection: BriefingSelection | undefined,
  draft: PrivateBriefing,
) {
  const ids = selection?.decisionIds ?? [];
  return (
    draft.version === 1 &&
    draft.memo === "" &&
    sameKey(key, draft.key) &&
    (!selection ||
      (draft.scope === selection.scope &&
        draft.correctionRevision === selection.correctionRevision)) &&
    draft.items.length === ids.length &&
    draft.items.every(
      ({ decisionId, source }, i) =>
        decisionId === ids[i] &&
        sameKey(key, source) &&
        source.agent === null &&
        source.option === null &&
        decisionId === `d_${source.event}_${source.item}`,
    )
  );
}
