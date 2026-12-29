import { capability } from "../../../contracts/v2/eligibility.mjs";
import {
  localRubric,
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
export function evaluationWorker(
  cache: string,
  root: string,
  inspect: LocalClient["detail"],
  profileFile?: string,
  evaluator: LocalEvaluator = localRubric,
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
  async function read(key: Key, log: ReplayV3): Promise<EvaluationView> {
    async function choice(slot: Choice["slot"]): Promise<Choice> {
      const {
        profile,
        model,
        configHash,
        promptHash,
        source,
        replay,
        correctionRevision,
        correctionScope,
      } = await previewEvaluation(cache, root, key, {
        evaluator,
        profileFile: slot === "team" ? profileFile : undefined,
      });
      return {
        slot,
        profile,
        expected: {
          model,
          configHash,
          promptHash,
          source,
          replay,
          correctionRevision,
          correctionScope,
        },
      };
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
    return { key, choices, reports, teamError };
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
    const pending =
      action.type === "run"
        ? {
            key,
            controller: new AbortController(),
            stage: "preparing" as Stage,
          }
        : null;
    if (action.type === "run" && pending) {
      if (jobs.has(action.job) || (action.slot === "team" && !profileFile))
        return { ok: false, error: "invalid" };
      jobs.set(action.job, pending);
    }
    try {
      const current = await inspect(key);
      if (!current.ok || !current.value.log)
        return { ok: false, error: "stale" };
      const { session, log } = current.value;
      if (capability(session).tier !== "supported")
        return action.type === "open"
          ? { ok: true, value: { ...empty, reports: reportsFor(key, log) } }
          : { ok: false, error: "denied" };
      let resultId: string | undefined;
      if (action.type === "run" && pending) {
        const result = await runEvaluation(cache, root, key, {
          evaluator,
          profileFile: action.slot === "team" ? profileFile : undefined,
          expected: action.expected,
          signal: pending.controller.signal,
          onProgress: (stage) => {
            pending.stage = stage;
          },
        });
        resultId = result.id;
      }
      const view = await read(key, log);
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
