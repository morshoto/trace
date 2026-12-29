import { createHash } from "node:crypto";
import { z } from "zod";
import type { CorrectionOverlay } from "./corrections.js";
import { analyzeDecisions } from "./decisions.js";
import type { Key } from "./ports.js";
import { EvaluationProfileSchema, type EvaluationProfile } from "./profile.js";
import { readReplay, type EvidenceSpan, type ReplayV3 } from "./replay-v3.js";

export type ScoringEvidence = {
  id: string;
  kind: "prompt" | "message" | "statement" | "choice" | "free-text";
  span: EvidenceSpan;
  text: string;
  correction?: string;
};
export type SkillMetric = {
  id: string;
  label: string;
  weight: number;
  score: number | null;
  explanation: string;
  evidence: EvidenceSpan[];
};
export type SkillScores = {
  key: Key;
  profileId: string;
  profileVersion: string;
  correctionRevision: number;
  status: "complete" | "insufficient";
  metrics: SkillMetric[];
  observed: number;
  coverage: number;
  total: number | null;
};

const overlaySchema = z.strictObject({
  key: z.strictObject({
    provider: z.enum(["codex", "claude"]),
    id: z.string(),
    revision: z.int().positive(),
  }),
  scope: z.string().regex(/^[0-9a-f]{64}$/),
  revision: z.int().nonnegative(),
  entries: z.array(
    z
      .strictObject({
        decisionId: z.string(),
        text: z.string().trim().min(1).max(4000).optional(),
        excluded: z.literal(true).optional(),
      })
      .refine((e) => e.text !== undefined || e.excluded),
  ),
});
const position = ({ event, item }: Pick<EvidenceSpan, "event" | "item">) =>
  event + ":" + item;

// Only matched, unambiguous replies inherit eligibility. Index all linked
// statements too so exclusions cannot fall through as ordinary prompts.
export function scoringEvidence(
  input: ReplayV3,
  overlay: CorrectionOverlay,
): ScoringEvidence[] {
  const checked = overlaySchema.safeParse(overlay);
  if (!checked.success) throw Error("Invalid corrections");
  const { key, entries, scope, revision } = checked.data;
  const log = readReplay(key, input);
  const edits = new Map(entries.map((e) => [e.decisionId, e]));
  if (edits.size !== entries.length || edits.size > revision)
    throw Error("Invalid corrections");
  const links = new Map<
    string,
    {
      kind: "statement" | "choice" | "free-text";
      correction?: string;
      end?: number;
    } | null
  >();
  for (const d of analyzeDecisions(log)) {
    const edit = edits.get(d.id);
    edits.delete(d.id);
    for (const r of d.responses) {
      const end =
        edit?.text &&
        d.rationale &&
        position(d.rationale) === position(r.evidence)
          ? d.rationale.start
          : undefined;
      links.set(
        position(r.evidence),
        edit?.excluded || r.status === "ambiguous"
          ? null
          : { kind: r.status, correction: edit?.text, end },
      );
    }
  }
  if (edits.size) throw Error("Missing correction target");

  const result: ScoringEvidence[] = [];
  for (const e of log.events) {
    if (
      e.role !== "developer" ||
      e.confidence !== "observed" ||
      e.agent !== null
    )
      continue;
    const linked = links.get(position(e));
    if (linked === null) continue;
    const kind =
      linked?.kind ??
      (e.kind === "prompt" || e.kind === "message" ? e.kind : null);
    if (!kind) continue;
    // Corrections are separate context. A superseded rationale is never
    // submitted as current evidence or replaced inside the recorded text.
    const text =
      linked?.end === undefined
        ? e.text
        : e.text.slice(0, linked.end).replace(/ because $/u, "");
    if (!text.trim() || /\p{Surrogate}/u.test(text)) continue;
    const span: EvidenceSpan = {
      version: 3,
      ...log.key,
      event: e.event,
      item: e.item,
      agent: null,
      option: null,
      start: 0,
      end: text.length,
    };
    const correction = linked?.correction;
    const id = createHash("sha256")
      .update(JSON.stringify([scope, revision, span, kind, text, correction]))
      .digest("hex");
    result.push({
      id,
      kind,
      span,
      text,
      ...(correction ? { correction } : {}),
    });
  }
  return result;
}

const percent = z.number().min(0).max(100);
const observations = z
  .array(
    z.strictObject({
      id: z.string().min(1).max(64),
      score: percent.nullable(),
      evidence: z.array(z.string().regex(/^[0-9a-f]{64}$/)),
      explanation: z.string().trim().min(1).max(4000),
    }),
  )
  .max(64);
function summarize(metrics: SkillMetric[]) {
  let used = 0,
    configured = 0,
    average = 0,
    observed = 0;
  for (const { weight, score } of metrics) {
    configured += weight;
    if (score !== null) {
      observed++;
      if (weight === 0) continue;
      // Interpolate from the heavier side. The fraction cannot exceed 1/2.
      // Equal ratings stay exact even for subnormal weights.
      const next = used + weight;
      average =
        weight > used
          ? score + (average - score) * (used / next)
          : average + (score - average) * (weight / next);
      used = next;
    }
  }
  if (!configured) throw Error("Missing positive weight");
  return {
    metrics,
    observed,
    coverage: used / configured,
    total: used ? average : null,
    status: used ? ("complete" as const) : ("insufficient" as const),
  };
}

// Rebuild the eligible set locally. Evaluators may name an issued ID but
// cannot supply a role, source location, quote, weight or total.
export function scoreProfile(
  input: EvaluationProfile,
  log: ReplayV3,
  overlay: CorrectionOverlay,
  claims: unknown,
): SkillScores {
  const profile = EvaluationProfileSchema.parse(input);
  const pool = new Map(scoringEvidence(log, overlay).map((e) => [e.id, e]));
  const parsed = observations.safeParse(claims);
  if (!parsed.success) throw Error("Invalid scoring observations");
  const rows = new Map(parsed.data.map((r) => [r.id, r]));
  const empty = !pool.size && !rows.size;
  if (
    !empty &&
    (rows.size !== parsed.data.length || rows.size !== profile.metrics.length)
  )
    throw Error("Invalid metric set");
  const metrics = profile.metrics.map(({ id, label, weight }) => {
    if (empty)
      return {
        id,
        label,
        weight,
        score: null,
        explanation: "No eligible developer evidence.",
        evidence: [],
      };
    const row = rows.get(id);
    if (!row) throw Error("Missing metric");
    const { score, explanation, evidence } = row;
    if (
      (score === null) !== (evidence.length === 0) ||
      new Set(evidence).size !== evidence.length
    )
      throw Error("Invalid score evidence");
    const sources = evidence.map((token) => {
      const source = pool.get(token);
      if (!source) throw Error("Ineligible evidence");
      return source;
    });
    if (
      sources.length &&
      sources.every((e) => e.kind === "choice") &&
      profile.id === "trace-default" &&
      (id !== "decisions" || score !== 50)
    )
      throw Error("A choice alone cannot support this score");
    return {
      id,
      label,
      weight,
      score,
      explanation,
      evidence: sources.map((e) => ({ ...e.span })),
    };
  });
  return {
    key: { ...log.key },
    profileId: profile.id,
    profileVersion: profile.version,
    correctionRevision: overlay.revision,
    ...summarize(metrics),
  };
}

// The local worker passes a previously validated result. This operation
// accepts only a replacement weight vector, never a new prompt or score.
export function reweightScores(
  scores: SkillScores,
  weights: Record<string, number>,
): SkillScores {
  if (
    !weights ||
    typeof weights !== "object" ||
    Array.isArray(weights) ||
    Object.keys(weights).length !== scores.metrics.length
  )
    throw Error("Invalid weights");
  const result = structuredClone(scores);
  for (const metric of result.metrics) {
    if (
      !Object.hasOwn(weights, metric.id) ||
      !percent.safeParse(weights[metric.id]).success
    )
      throw Error("Invalid weight");
    metric.weight = weights[metric.id];
  }
  return { ...result, ...summarize(result.metrics) };
}
