import { isDeepStrictEqual } from "node:util";
import { capability, evaluate } from "../../../contracts/v2/eligibility.mjs";
import { analyzeSession } from "./analysis.js";
import { createSessionBrowser } from "./browser.js";
import { correctionStore } from "./corrections.js";
import { loadProfile } from "./load-profile.js";
import { localIndex } from "./local.js";
import type { Key } from "./ports.js";
import { defaultProfile, type ProfileMetric } from "./profile.js";
import {
  type ScoringEvidence,
  type SkillScores,
  scoreProfile,
  scoringEvidence,
} from "./scoring.js";

export type EvaluationPayload = {
  prompt: string;
  metrics: Omit<ProfileMetric, "weight">[];
  evidence: Omit<ScoringEvidence, "span">[];
};
export type LocalEvaluator = {
  mode: "local";
  model: string;
  evaluate(payload: EvaluationPayload, signal?: AbortSignal): Promise<unknown>;
};
export type EvaluationOptions = {
  profileFile?: string;
  evaluator: LocalEvaluator;
};
export type PreparedEvaluation = ReturnType<typeof loadProfile> & {
  key: Key;
  model: string;
  source: string;
  replay: string;
  extractor: string;
  correctionRevision: number;
  correctionScope: string;
  extraction: "hit" | "miss";
  validate(scores: SkillScores): void;
  guard(): void;
  check(): Promise<void>;
  run(signal?: AbortSignal): Promise<SkillScores>;
};

// Deterministic local calibration. Match an explicit example, or the reviewed
// direct-choice anchor in the bundled rubric. Never infer intent or execution.
export const localRubric: LocalEvaluator = {
  mode: "local",
  model: "local-rubric-v1",
  async evaluate({ metrics, evidence, prompt }) {
    const defaults = defaultProfile();
    const decision = defaults.metrics.find((m) => m.id === "decisions");
    return metrics.map(({ id, anchors }) => {
      const exact = anchors.flatMap((a) =>
        evidence
          .filter((e) => e.text === a.example && e.kind !== "choice")
          .map((e) => ({
            id,
            score: a.score,
            evidence: [e.id],
            explanation: "The recorded action matches a rubric example.",
          })),
      );
      if (exact.length === 1) return exact[0];
      if (
        !exact.length &&
        id === "decisions" &&
        prompt === defaults.prompt &&
        isDeepStrictEqual(anchors, decision?.anchors)
      ) {
        const choice = evidence.find(
          (e) =>
            e.kind !== "choice" &&
            /^I chose to [a-z]+(?: [a-z]+){1,16}\.$/u.test(e.text) &&
            !/\b(if|unless|not|never|but|maybe|or|because)\b/u.test(e.text),
        );
        if (choice)
          return {
            id,
            score: 50,
            evidence: [choice.id],
            explanation:
              "An explicit choice is recorded. No rationale or validation is inferred.",
          };
      }
      return {
        id,
        score: null,
        evidence: [],
        explanation: "No unique match for this local rubric.",
      };
    });
  },
};

async function inputs(
  cache: string,
  root: string,
  selection: Key,
  options: EvaluationOptions,
) {
  const key = { ...selection };
  const { profileFile, evaluator } = options;
  if (
    evaluator?.mode !== "local" ||
    typeof evaluator.evaluate !== "function" ||
    typeof evaluator.model !== "string" ||
    !/^[a-zA-Z0-9_.-]{1,96}$/.test(evaluator.model)
  )
    throw Error("Select a local evaluator");
  const { model } = evaluator;
  const invoke = evaluator.evaluate.bind(evaluator);
  const browser = createSessionBrowser(cache, root);
  const read = await browser.inspect(key);
  if (
    !read.ok ||
    !read.value.log ||
    capability(read.value.session).tier !== "supported"
  )
    throw Error("Session is unavailable or view-only");
  const partial = localIndex(cache, root)
    .checkpoints()
    .some(
      ({ row, partial, fingerprint, complete }) =>
        row.provider === key.provider &&
        row.id === key.id &&
        row.revision === key.revision &&
        (partial || fingerprint !== complete),
    );
  if (partial) throw Error("Incomplete source");
  const { session, log } = read.value;
  const loaded = loadProfile(profileFile);
  const { profile, configHash, promptHash } = loaded;
  const store = correctionStore(cache, root, read.value);
  const { overlay, source, replay, extractor } = store;
  function guard() {
    store.check();
    const current = loadProfile(profileFile);
    if (
      current.configHash !== configHash ||
      current.promptHash !== promptHash ||
      evaluator.model !== model ||
      evaluator.mode !== "local"
    )
      throw Error("Stale evaluation");
  }
  async function check() {
    if (!(await browser.inspect(key)).ok)
      throw Error("Stale evaluation source");
    guard();
  }
  await check();
  const metadata = {
    key: { ...key },
    model,
    source,
    replay,
    extractor,
    correctionRevision: overlay.revision,
    correctionScope: overlay.scope,
  };
  return { metadata, loaded, guard, check, session, log, overlay, invoke };
}

export async function previewEvaluation(
  cache: string,
  root: string,
  key: Key,
  options: EvaluationOptions,
) {
  const {
    metadata,
    loaded: {
      profile: { id, label, version },
      promptHash,
      configHash,
    },
  } = await inputs(cache, root, key, options);
  return {
    ...metadata,
    profile: { id, label, version },
    promptHash,
    configHash,
  };
}

export async function prepareEvaluation(
  cache: string,
  root: string,
  selection: Key,
  options: EvaluationOptions,
): Promise<PreparedEvaluation> {
  const { metadata, loaded, guard, check, session, log, overlay, invoke } =
    await inputs(cache, root, selection, options);
  const { profile, configHash, promptHash } = loaded;
  const { key, model } = metadata;
  const analysis = await analyzeSession(cache, root, key);
  const candidates = scoringEvidence(log, overlay);
  const evidence = candidates.map(({ span: _, ...item }) => item);
  const payload: EvaluationPayload = {
    prompt: profile.prompt,
    metrics: profile.metrics.map(({ weight: _, ...metric }) => metric),
    evidence,
  };
  await check();
  function validate(scores: SkillScores) {
    const rows = scores.metrics.map(({ id, score, explanation, evidence }) => ({
      id,
      score,
      explanation,
      evidence: evidence.map((span) => {
        const match = candidates.find((c) => isDeepStrictEqual(c.span, span));
        if (!match) throw Error("Ineligible stored evidence");
        return match.id;
      }),
    }));
    if (!isDeepStrictEqual(scoreProfile(profile, log, overlay, rows), scores))
      throw Error("Inconsistent stored scores");
  }
  async function run(signal?: AbortSignal) {
    await check();
    signal?.throwIfAborted();
    let claims: unknown = [];
    if (evidence.length) {
      try {
        claims = await invoke(structuredClone(payload), signal);
      } catch {
        signal?.throwIfAborted();
        throw Error("Local evaluation failed");
      }
    }
    await check();
    signal?.throwIfAborted();
    const result = scoreProfile(profile, log, overlay, claims);
    // The v3 scorer resolves every ID against the exact eligible set sent to
    // the adapter. Also validate its projection against the v2 session gate.
    evaluate(session, () => ({
      id: "candidate",
      revision: key.revision,
      profile: profile.id,
      profileVersion: profile.version,
      promptHash,
      configHash,
      model,
      time: Date.now(),
      status: result.status,
      metrics: result.metrics.map(
        ({ id, weight, score, explanation, evidence }) => ({
          id,
          weight,
          score,
          explanation,
          ...(evidence.length ? { event: evidence[0].event } : {}),
        }),
      ),
    }));
    return result;
  }
  return {
    ...structuredClone(loaded),
    ...metadata,
    extraction: analysis.cache,
    guard,
    validate,
    check,
    run,
  };
}
