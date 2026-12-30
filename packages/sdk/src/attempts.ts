import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  prepareEvaluation,
  type EvaluationOptions,
  type PreparedEvaluation,
} from "./evaluate.js";
import { analysisFile } from "./local.js";
import type { Key } from "./ports.js";
import { EvaluationProfileSchema } from "./profile.js";
import { evidenceSpanSchema } from "./replay-v3.js";
import { reweightScores, type SkillScores } from "./scoring.js";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const digest = (input: unknown) =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");
const keySchema = evidenceSpanSchema.pick({
  provider: true,
  id: true,
  revision: true,
});
const count = z.int().nonnegative();
const percent = z.number().min(0).max(100);
const profile = EvaluationProfileSchema.pick({
  id: true,
  label: true,
  version: true,
});
const scores = z.strictObject({
  key: keySchema,
  profileId: profile.shape.id,
  profileVersion: profile.shape.version,
  correctionRevision: count,
  status: z.enum(["complete", "insufficient"]),
  metrics: z
    .array(
      z.strictObject({
        id: profile.shape.id,
        label: profile.shape.label,
        weight: percent,
        score: percent.nullable(),
        explanation: z.string().trim().min(1).max(4000),
        evidence: z.array(evidenceSpanSchema),
      }),
    )
    .min(1)
    .max(64),
  observed: count,
  coverage: z.number().min(0).max(1),
  total: percent.nullable(),
});
const attempt = z.strictObject({
  id: z.uuid(),
  key: keySchema,
  profile,
  configHash: hash,
  promptHash: hash,
  model: z.string().regex(/^[a-zA-Z0-9_.-]{1,96}$/),
  destination: z.literal("https://api.openai.com/v1/responses").optional(),
  source: hash,
  replay: hash,
  extractor: z.string().min(1),
  correctionScope: hash,
  correctionRevision: count,
  startedAt: count,
  finishedAt: count.nullable(),
  status: z.enum([
    "running",
    "complete",
    "insufficient",
    "failed",
    "cancelled",
    "superseded",
  ]),
  mode: z.enum(["cache", "reuse", "fresh"]),
  scores: scores.nullable(),
  error: z.enum(["cancelled", "superseded", "failed", "stale"]).nullable(),
});
export type EvaluationAttempt = z.infer<typeof attempt>;
const confirmation = attempt.pick({
  configHash: true,
  promptHash: true,
  model: true,
  source: true,
  replay: true,
  correctionScope: true,
  correctionRevision: true,
});
export type RunOptions = EvaluationOptions & {
  expected?: z.infer<typeof confirmation>;
  signal?: AbortSignal;
  force?: boolean;
  onProgress?: (stage: "preparing" | "running" | "saving") => void;
};
const stored = z.strictObject({
  version: z.literal(1),
  scope: hash,
  attempts: z.array(attempt),
  checksum: hash,
});
const unavailable = () => Error("Evaluation history unavailable");

function validResult(a: EvaluationAttempt) {
  const s = a.scores;
  if (!s)
    return a.status === "running"
      ? a.finishedAt === null && !a.error
      : a.finishedAt !== null &&
          (a.status === "failed"
            ? a.error === "failed" || a.error === "stale"
            : (a.status === "superseded" || a.status === "cancelled") &&
              a.error === a.status);
  if (
    a.status !== s.status ||
    a.error ||
    a.finishedAt === null ||
    !isDeepStrictEqual(a.key, s.key) ||
    a.profile.id !== s.profileId ||
    a.profile.version !== s.profileVersion ||
    a.correctionRevision !== s.correctionRevision
  )
    return false;
  const weights = Object.fromEntries(s.metrics.map((m) => [m.id, m.weight]));
  return (
    s.metrics.every(
      (m) =>
        (m.score === null) === (m.evidence.length === 0) &&
        m.evidence.every(
          (e) =>
            e.provider === a.key.provider &&
            e.id === a.key.id &&
            e.revision === a.key.revision &&
            e.agent === null &&
            e.option === null &&
            e.end > e.start,
        ),
    ) && isDeepStrictEqual(s, reweightScores(s, weights))
  );
}

function history(cache: string, root: string, key: Key) {
  try {
    const selected = keySchema.parse(key);
    const scope = digest([
      realpathSync(cache),
      realpathSync(root),
      selected.provider,
      selected.id,
    ]);
    const file = (check = () => {}) =>
      analysisFile(cache, root, scope, check, "evaluations");
    const previous = file().read();
    let rows: EvaluationAttempt[] = [];
    if (previous !== undefined) {
      const data = stored.parse(JSON.parse(previous));
      rows = data.attempts;
      if (
        data.scope !== scope ||
        data.checksum !== digest([scope, rows]) ||
        new Set(rows.map((a) => a.id)).size !== rows.length ||
        rows.some(
          (a, i) =>
            a.key.provider !== selected.provider ||
            a.key.id !== selected.id ||
            (i > 0 && a.status === "running") ||
            !validResult(a),
        )
      )
        throw unavailable();
    }
    return {
      scope,
      rows,
      replace(next: EvaluationAttempt[], guard?: () => void) {
        try {
          const attempts = next.map((a) => attempt.parse(a));
          file(guard).replace(
            previous,
            JSON.stringify({
              version: 1,
              scope,
              attempts,
              checksum: digest([scope, attempts]),
            }),
          );
        } catch {
          throw unavailable();
        }
      },
    };
  } catch {
    throw unavailable();
  }
}
export function readEvaluations(
  cache: string,
  root: string,
  key: Key,
): EvaluationAttempt[] {
  return readSessionEvaluations(cache, root, key).filter(
    (a) => a.key.revision === key.revision,
  );
}
// History is for display. Historical citations must only resolve against their
// original snapshot, even when a new revision uses the same event IDs.
export function readSessionEvaluations(
  cache: string,
  root: string,
  key: Key,
): EvaluationAttempt[] {
  return history(cache, root, key).rows;
}
function identity(p: PreparedEvaluation | EvaluationAttempt) {
  return {
    key: p.key,
    profile: {
      id: p.profile.id,
      version: p.profile.version,
      label: p.profile.label,
    },
    model: p.model,
    ...(p.destination ? { destination: p.destination } : {}),
    configHash: p.configHash,
    promptHash: p.promptHash,
    source: p.source,
    replay: p.replay,
    extractor: p.extractor,
    correctionScope: p.correctionScope,
    correctionRevision: p.correctionRevision,
  };
}
const active = new Map<string, AbortController>();
function stop(
  a: EvaluationAttempt,
  error: NonNullable<EvaluationAttempt["error"]>,
): EvaluationAttempt {
  return {
    ...a,
    status: error === "stale" ? "failed" : error,
    error,
    scores: null,
    finishedAt: Date.now(),
  };
}

// The durable head owns publication, including across independent processes.
// The in-process signal also releases a caller if an adapter ignores abort.
export async function runEvaluation(
  cache: string,
  root: string,
  key: Key,
  options: RunOptions,
): Promise<EvaluationAttempt> {
  const { signal, onProgress, force } = options;
  signal?.throwIfAborted();
  const expected =
    options.expected === undefined
      ? undefined
      : confirmation.safeParse(options.expected);
  onProgress?.("preparing");
  const request = await prepareEvaluation(cache, root, key, options);
  signal?.throwIfAborted();
  if (
    expected &&
    (!expected.success ||
      !isDeepStrictEqual(expected.data, confirmation.strip().parse(request)))
  )
    throw Error("Stale evaluation confirmation");
  const initial = history(cache, root, request.key);
  const metadata = identity(request);
  const cached =
    !force &&
    initial.rows.find(
      (a) => a.scores && isDeepStrictEqual(metadata, identity(a)),
    )?.scores;
  const pending: EvaluationAttempt = {
    ...metadata,
    id: randomUUID(),
    startedAt: Date.now(),
    finishedAt: null,
    status: "running",
    scores: null,
    error: null,
    mode: cached ? "cache" : request.extraction === "hit" ? "reuse" : "fresh",
  };
  initial.replace(
    [
      pending,
      ...initial.rows.map((a) =>
        a.status === "running" ? stop(a, "superseded") : a,
      ),
    ],
    request.guard,
  );
  const controller = new AbortController();
  const prior = active.get(initial.scope);
  active.set(initial.scope, controller);
  prior?.abort();
  const combined = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal;
  let cancel!: () => void;
  const interrupted = new Promise<null>((resolve) => {
    cancel = () => resolve(null);
  });
  combined.addEventListener("abort", cancel, { once: true });
  let outcome: EvaluationAttempt;
  try {
    try {
      combined.throwIfAborted();
      onProgress?.("running");
      combined.throwIfAborted();
      const result: SkillScores | null =
        cached || (await Promise.race([request.run(combined), interrupted]));
      combined.throwIfAborted();
      if (!result) throw unavailable();
      onProgress?.("saving");
      await request.check();
      request.validate(result);
      combined.throwIfAborted();
      outcome = {
        ...pending,
        status: result.status,
        scores: result,
        finishedAt: Date.now(),
      };
    } catch {
      let reason: "failed" | "stale" = "failed";
      try {
        await request.check();
      } catch {
        reason = "stale";
      }
      outcome = stop(
        pending,
        controller.signal.aborted
          ? "superseded"
          : signal?.aborted
            ? "cancelled"
            : reason,
      );
    }
    const current = history(cache, root, request.key);
    const [head, ...older] = current.rows;
    if (head?.id !== pending.id) {
      const replaced = older.find(
        (a) => a.id === pending.id && a.status === "superseded",
      );
      if (!replaced) throw unavailable();
      return replaced;
    }
    if (head.status !== "running") throw unavailable();
    try {
      current.replace(
        [outcome, ...older],
        outcome.scores
          ? () => {
              combined.throwIfAborted();
              request.guard();
            }
          : undefined,
      );
    } catch {
      // A one-time storage failure may leave the reservation in place. Seal
      // it as failed using the same compare-and-swap, never over a newer run.
      current.replace([stop(pending, "failed"), ...older]);
      throw unavailable();
    }
    return outcome;
  } finally {
    combined.removeEventListener("abort", cancel);
    if (active.get(initial.scope) === controller) active.delete(initial.scope);
  }
}
