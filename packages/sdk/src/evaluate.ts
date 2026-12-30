import { checkCodex, consent, type CodexEvaluator } from "./codex-evaluator.js";
import { isDeepStrictEqual } from "node:util";
import { evaluate } from "../../../contracts/v2/eligibility.mjs";
import { analyzeSession } from "./analysis.js";
import { createSessionBrowser } from "./browser.js";
import { inspectEligibility } from "./eligibility.js";
import { loadProfile } from "./load-profile.js";

import type { Key } from "./ports.js";
import { defaultProfile, type ProfileMetric } from "./profile.js";
import {
  type ScoringEvidence,
  type SkillScores,
  scoreProfile,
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
  evaluator: LocalEvaluator | CodexEvaluator;
  confirmation?: string;
};
export type PreparedEvaluation = ReturnType<typeof loadProfile> & {
  key: Key;
  model: string;
  destination?: CodexEvaluator["destination"];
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
  const mode = evaluator?.mode;
  if (evaluator?.mode === "codex") checkCodex(evaluator);
  else if (
    evaluator?.mode !== "local" ||
    typeof evaluator.evaluate !== "function" ||
    typeof evaluator.model !== "string" ||
    !/^[a-zA-Z0-9_.-]{1,96}$/.test(evaluator.model)
  )
    throw Error("Select a local evaluator");
  const { model } = evaluator;
  const local =
    evaluator.mode === "local" ? evaluator.evaluate.bind(evaluator) : undefined;
  const browser = createSessionBrowser(cache, root);
  const read = await browser.inspect(key);
  if (!read.ok || !read.value.log)
    throw Error("Session is unavailable or view-only");
  const { store, candidates, policy } = inspectEligibility(
    cache,
    root,
    read.value,
  );
  if (!store || !candidates)
    throw Error(
      policy.reason === "incomplete"
        ? "Incomplete source"
        : "Session is unavailable or view-only",
    );
  const { session, log } = read.value;
  const loaded = loadProfile(profileFile);
  const { profile, configHash, promptHash } = loaded;

  const { overlay, source, replay, extractor, check: checkStore } = store;
  function guard() {
    checkStore();
    if (evaluator.mode === "codex") checkCodex(evaluator);
    const current = loadProfile(profileFile);
    if (
      current.configHash !== configHash ||
      current.promptHash !== promptHash ||
      evaluator.model !== model ||
      evaluator.mode !== mode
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
  const payload: EvaluationPayload = {
    prompt: profile.prompt,
    metrics: profile.metrics.map(({ weight: _, ...metric }) => metric),
    evidence: candidates.map(({ span: _, ...item }) => item),
  };
  const { id, label, version } = profile;
  const view = {
    ...metadata,
    profile: { id, label, version },
    promptHash,
    configHash,
    payload,
  };
  const remote =
    evaluator.mode === "codex"
      ? consent(cache, root, evaluator, view, guard)
      : undefined;
  return {
    metadata,
    loaded,
    guard,
    check,
    session,
    log,
    overlay,
    local,
    candidates,
    view,
    remote,
  };
}

type Preview = Awaited<ReturnType<typeof inputs>>["view"];
export type CodexPreview = Preview & {
  destination: string;
  confirmation: string;
};
export async function previewEvaluation(
  cache: string,
  root: string,
  key: Key,
  options: EvaluationOptions,
): Promise<Preview | CodexPreview> {
  const { view, remote } = await inputs(cache, root, key, options);
  return remote ? { ...view, ...remote.preview() } : view;
}
export async function prepareEvaluation(
  cache: string,
  root: string,
  selection: Key,
  options: EvaluationOptions,
): Promise<PreparedEvaluation> {
  const {
    metadata,
    loaded,
    guard,
    check,
    session,
    log,
    overlay,
    local,
    remote,
    view,
    candidates,
  } = await inputs(cache, root, selection, options);
  const { profile, configHash, promptHash } = loaded;
  const { key, model } = metadata;
  const selected = remote ? remote.consume(options.confirmation) : local;
  if (!selected || (!remote && options.confirmation !== undefined))
    throw Error("Invalid evaluator");
  const invoke = selected;
  const analysis = await analyzeSession(cache, root, key);
  const { payload } = view;
  const { evidence } = payload;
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
        throw Error(
          remote ? "Codex evaluation failed" : "Local evaluation failed",
        );
      }
    }
    await check();
    signal?.throwIfAborted();
    const result = scoreProfile(profile, log, overlay, claims);
    // The v3 scorer resolves every ID against the exact eligible set sent to
    // the adapter. Frozen synthetic controls also require the v2 projection.
    if (session.providerVersion === "synthetic-1")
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
    ...(remote && options.evaluator.mode === "codex"
      ? { destination: options.evaluator.destination }
      : {}),
    ...metadata,
    extraction: analysis.cache,
    guard,
    validate,
    check,
    run,
  };
}
