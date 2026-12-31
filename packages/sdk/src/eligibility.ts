import { capability } from "../../../contracts/v2/eligibility.mjs";
import { createSessionBrowser, type Inspection } from "./browser.js";
import { metadataAnchors } from "./codex.js";
import { correctionStore } from "./corrections.js";
import { localIndex } from "./local.js";
import type { Key } from "./ports.js";
import { scoringEvidence } from "./scoring.js";

export type EvaluationEligibility = {
  version: 1;
  key: Key;
  tier: "supported" | "view_only" | "unsupported";
  reason: string;
  eligible: number;
  total: number;
  excluded: Record<string, number>;
};
function refusal({ session, log, unresolvedBranch }: Inspection) {
  const { provider, providerVersion, events } = session;
  if (providerVersion === "synthetic-1") {
    const legacy = capability(session);
    return legacy.tier === "supported" ? undefined : legacy.reason;
  }
  if (providerVersion !== (provider === "codex" ? "0.169.1" : "2.1.231"))
    return "version";
  if (unresolvedBranch || events.some((e) => e.source.agent)) return "child";
  const metadata = metadataAnchors(session);
  if (events.some((e) => e.kind === "gap" && !metadata?.has(e.id)))
    return "gap";
  if (events.some((e) => e.kind === "message" && e.speaker === "unknown"))
    return "ambiguous";
  // A paired tool acknowledgement is deliberately hidden in v3.
  // Other replay-only gaps cannot establish a safe evidence boundary.
  const paired = new Set(
    events.filter((e) => e.kind === "tool" && e.parent).map((e) => e.id),
  );
  if (
    log?.events.some(
      (e) =>
        e.kind === "gap" && !paired.has(e.event) && !metadata?.has(e.event),
    )
  )
    return "gap";
  // Multiple roots and siblings have no selected branch. Blocks within an
  // envelope share its parent and are already ordered by the reader.
  if (
    provider === "claude" &&
    events.some((e, i) => !e.source.block && e.parent !== events[i - 1]?.id)
  )
    return "ambiguous";
}

export function inspectEligibility(
  cache: string,
  root: string,
  item: Inspection,
) {
  const { log } = item;
  if (!log) throw Error("Missing replay");
  const key = log.key;
  const partial = localIndex(cache, root)
    .checkpoints()
    .some(
      ({ row, partial, fingerprint, complete }) =>
        row.provider === key.provider &&
        row.id === key.id &&
        row.revision === key.revision &&
        (partial || fingerprint !== complete),
    );
  const reason = refusal(item) ?? (partial ? "incomplete" : undefined);
  const total = log.events.length;
  const base = { version: 1, key, total } as const;
  if (reason)
    return {
      policy: {
        ...base,
        tier: "view_only",
        reason,
        eligible: 0,
        excluded: { [reason]: total },
      } satisfies EvaluationEligibility,
    };
  const store = correctionStore(cache, root, item);
  const candidates = scoringEvidence(log, store.overlay);
  const included = new Set(
    candidates.map(({ span }) => span.event + ":" + span.item),
  );
  const excluded: Record<string, number> = {};
  const metadata = metadataAnchors(item.session);
  for (const e of log.events) {
    if (included.has(e.event + ":" + e.item)) continue;
    const why = e.agent
      ? "child"
      : metadata?.has(e.event)
        ? "context"
        : e.kind === "gap"
          ? "gap"
          : e.role === "developer"
            ? "excluded"
            : e.role;
    excluded[why] = (excluded[why] ?? 0) + 1;
  }
  const eligible = included.size;
  return {
    store,
    candidates,
    policy: {
      ...base,
      tier: "supported",
      reason: !eligible
        ? "insufficient"
        : eligible < total
          ? "partial"
          : "reviewed",
      eligible,
      excluded,
    } satisfies EvaluationEligibility,
  };
}
export async function evaluationEligibility(
  cache: string,
  root: string,
  selection: Key,
): Promise<EvaluationEligibility> {
  const key = { ...selection };
  try {
    const read = await createSessionBrowser(cache, root).inspect(key);
    if (read.ok) return inspectEligibility(cache, root, read.value).policy;
  } catch {
    // Do not expose source or cache diagnostics to a preview consumer.
  }
  return {
    version: 1,
    key,
    tier: "unsupported",
    reason: "unavailable",
    eligible: 0,
    total: 0,
    excluded: {},
  };
}
