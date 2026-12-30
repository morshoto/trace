import { isDeepStrictEqual } from "node:util";
import {
  localRubric,
  codexEvaluator,
  evaluationEligibility,
  type EvaluationEligibility,
  previewEvaluation,
  readSessionEvaluations,
  reweightScores,
  runEvaluation,
  resolveExcerpt,
  type Key,
  type LocalEvaluator,
  type ReplayV3,
  type SkillScores,
  type EvaluationAttempt,
} from "@trace-internal/sdk";
import type {
  Choice,
  Preview,
  EvaluationClient,
  EvaluationView,
  Stage,
  RunRecord,
} from "./evaluation.js";
import type { SkillReport } from "./skills.js";
import { sameKey } from "./review.js";
import type { LocalClient } from "./bridge.js";

function project(
  scores: SkillScores,
  label: string,
  log?: ReplayV3,
): SkillReport {
  return {
    ...scores,
    profileLabel: label,
    metrics: scores.metrics.map((m) => ({
      ...m,
      evidence: log
        ? m.evidence.map((evidence) => {
            const { text, role, confidence } = resolveExcerpt(log, evidence);
            if (role !== "developer" || confidence !== "observed")
              throw Error();
            return { text, evidence };
          })
        : [],
    })),
  };
}
function record(
  item: EvaluationAttempt,
  current: Choice["expected"] | undefined,
  log: ReplayV3,
): RunRecord {
  const available =
    current &&
    sameKey(item.key, log.key) &&
    item.source === current.source &&
    item.replay === current.replay &&
    item.correctionScope === current.correctionScope &&
    item.correctionRevision === current.correctionRevision;
  const scores = item.scores;
  if (!scores) return { ...item, report: null, evidenceAvailable: false };
  if (available) {
    try {
      return {
        ...item,
        report: project(scores, item.profile.label, log),
        evidenceAvailable: true,
      };
    } catch {
      /* Keep historical values readable when citations no longer resolve. */
    }
  }
  return {
    ...item,
    report: project(scores, item.profile.label),
    evidenceAvailable: false,
  };
}
function expected({
  model,
  configHash,
  promptHash,
  source,
  replay,
  correctionRevision,
  correctionScope,
}: Choice["expected"]) {
  return {
    model,
    configHash,
    promptHash,
    source,
    replay,
    correctionRevision,
    correctionScope,
  };
}

export function evaluationWorker(
  cache: string,
  root: string,
  inspect: LocalClient["detail"],
  profileFile?: string,
  evaluator: LocalEvaluator = localRubric,
  registerReset?: (reset: () => void) => void,
): EvaluationClient {
  const jobs = new Map<
    string,
    { key: Key; controller: AbortController; stage: Stage }
  >();
  function reportsFor(key: Key, log: ReplayV3, current?: Choice["expected"]) {
    return readSessionEvaluations(cache, root, key)
      .filter((row) => row.key.revision <= key.revision)
      .map((row) => record(row, current, log));
  }
  // One active private dialog per worker. Invalidate even an in-flight preview.
  let generation = 0;
  let approval:
    | { key: Key; preview: Preview; confirmation?: string }
    | undefined;
  registerReset?.(() => {
    generation++;
    approval = undefined;
  });
  async function read(
    key: Key,
    log: ReplayV3,
    eligibility: EvaluationEligibility,
  ): Promise<EvaluationView> {
    async function choice(slot: Choice["slot"]): Promise<Choice> {
      const info = await previewEvaluation(cache, root, key, {
        evaluator,
        profileFile: slot === "team" ? profileFile : undefined,
      });
      return { slot, profile: info.profile, expected: expected(info) };
    }
    const builtIn = await choice("default");
    const choices = [builtIn];
    let teamError = false;
    if (profileFile) {
      try {
        choices.push(await choice("team"));
      } catch {
        teamError = true;
      }
    }
    const reports = reportsFor(key, log, builtIn.expected);
    return {
      key,
      choices,
      reports,
      teamError,
      eligibility,
      codex: !!codexEvaluator(),
    };
  }
  return async (key, action) => {
    const empty = { key, choices: [], reports: [] };
    if (action.type === "progress" || action.type === "cancel") {
      const job = jobs.get(action.job);
      if (!job || !sameKey(key, job.key))
        return { ok: false, error: "missing" };
      if (action.type === "cancel") job.controller.abort();
      return { ok: true, value: { ...empty, stage: job.stage } };
    }
    const ticket = ++generation;
    const held = approval;
    approval = undefined;
    if (action.type === "dismiss") return { ok: true, value: empty };
    if (action.type === "preview" || action.type === "run") {
      if (jobs.has(action.job) || (action.slot === "team" && !profileFile))
        return { ok: false, error: "invalid" };
      if (
        action.type === "run" &&
        (!held ||
          !sameKey(key, held.key) ||
          held.preview.job !== action.job ||
          held.preview.slot !== action.slot ||
          held.preview.evaluator !== action.evaluator ||
          !isDeepStrictEqual(held.preview.expected, action.expected))
      )
        return { ok: false, error: "denied" };
    }
    const pending =
      action.type === "run"
        ? {
            key,
            controller: new AbortController(),
            stage: "preparing" as Stage,
          }
        : null;
    if (action.type === "run" && pending) {
      jobs.set(action.job, pending);
    }
    try {
      const current = await inspect(key);
      if (!current.ok || !current.value.log)
        return { ok: false, error: "stale" };
      const { log } = current.value;
      const eligibility = await evaluationEligibility(cache, root, key);
      if (eligibility.tier !== "supported")
        return action.type === "open"
          ? {
              ok: true,
              value: { ...empty, eligibility, reports: reportsFor(key, log) },
            }
          : { ok: false, error: "denied" };
      let resultId: string | undefined;
      if (action.type === "preview" || action.type === "run") {
        const selected =
          action.evaluator === "local" ? evaluator : codexEvaluator();
        if (!selected) return { ok: false, error: "denied" };
        const options = {
          evaluator: selected,
          profileFile: action.slot === "team" ? profileFile : undefined,
        };
        if (action.type === "preview") {
          const info = await previewEvaluation(cache, root, key, options);
          if (ticket !== generation || !sameKey(info.key, key))
            return { ok: false, error: "stale" };
          const remote = "confirmation" in info ? info : undefined;
          if (!!remote !== (action.evaluator === "codex"))
            return { ok: false, error: "denied" };
          const preview: Preview = {
            slot: action.slot,
            evaluator: action.evaluator,
            job: action.job,
            expected: expected(info),
            destination: remote?.destination ?? "local",
            payload: info.payload,
          };
          approval = {
            key: { ...key },
            preview: structuredClone(preview),
            confirmation: remote?.confirmation,
          };
          return { ok: true, value: { ...empty, preview } };
        }
        if (!pending || !held) return { ok: false, error: "denied" };
        const result = await runEvaluation(cache, root, key, {
          ...options,
          confirmation: held.confirmation,
          expected: action.expected,
          signal: pending.controller.signal,
          onProgress: (stage) => {
            pending.stage = stage;
          },
        });
        resultId = result.id;
      }
      const view = await read(key, log, eligibility);
      if (resultId) view.resultId = resultId;
      if (action.type === "weights") {
        const row = view.reports.find((r) => r.id === action.id);
        if (!row?.scores || !row.evidenceAvailable)
          return { ok: false, error: "stale" };
        view.redraw = project(
          reweightScores(row.scores, action.weights),
          row.profile.label,
          log,
        );
      }
      return { ok: true, value: view };
    } catch {
      return { ok: false, error: "failed" };
    } finally {
      if (action.type === "run") jobs.delete(action.job);
    }
  };
}
