import type { BriefingEdit, BriefingState, Key } from "@trace-internal/sdk";
import type { Result } from "../../../contracts/v2/client.mjs";
import { sameKey } from "./review.js";

export type ReadBriefing = (key: Key) => Promise<Result<BriefingState>>;
export type EditBriefing = (
  key: Key,
  edit: BriefingEdit,
) => Promise<Result<BriefingState>>;

export function scopedDraft(
  key: Key,
  state: BriefingState,
  edit?: BriefingEdit,
) {
  const { draft, generation, saved, blocked, needsReview, approvalKey } = state;
  if (!sameKey(key, draft.key) || draft.version !== 1) return false;
  const { memo, items, scope, correctionRevision } = draft;
  if (saved !== !!(memo.trim() || items.length)) return false;
  if (
    (approvalKey !== null) !==
    !!(items.length && !needsReview && !blocked.length)
  )
    return false;
  if (blocked.some((id) => !items.some((item) => item.decisionId === id)))
    return false;
  if (
    items.some(
      ({ decisionId, source }) =>
        !sameKey(key, source) ||
        source.agent !== null ||
        source.option !== null ||
        decisionId !== `d_${source.event}_${source.item}`,
    )
  )
    return false;
  if (!edit) return true;
  if (
    generation !== edit.generation + 1 ||
    scope !== edit.scope ||
    correctionRevision !== edit.correctionRevision ||
    needsReview ||
    blocked.length
  )
    return false;
  if (edit.op === "discard") return !saved;
  return (
    saved &&
    memo === edit.memo &&
    items.length === edit.items.length &&
    items.every(({ decisionId, topic, question }, i) => {
      const requested = edit.items[i];
      return (
        requested.decisionId === decisionId &&
        requested.topic === topic &&
        requested.question === question
      );
    })
  );
}
