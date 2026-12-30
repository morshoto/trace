import type {
  HistoryProps as Props,
  RunRecord as Run,
} from "../../evaluation.js";
import { useId } from "react";
import { useLocale } from "../../locale.js";
import { sameKey } from "../../review.js";

import styles from "./SkillMap.module.scss";

function difference(a: Run, b: Run) {
  if (
    a.model !== b.model ||
    a.destination !== b.destination ||
    a.configHash !== b.configHash ||
    a.promptHash !== b.promptHash ||
    a.profile.id !== b.profile.id ||
    a.profile.version !== b.profile.version
  )
    return "runPolicy";
  if (
    !sameKey(a.key, b.key) ||
    !a.evidenceAvailable ||
    !b.evidenceAvailable ||
    a.source !== b.source ||
    a.replay !== b.replay ||
    a.extractor !== b.extractor ||
    a.correctionScope !== b.correctionScope ||
    a.correctionRevision !== b.correctionRevision
  )
    return "runScope";
  const x = a.scores,
    y = b.scores;
  if (
    !x ||
    !y ||
    x.total === null ||
    y.total === null ||
    x.coverage !== y.coverage ||
    x.observed !== y.observed ||
    x.metrics.length !== y.metrics.length ||
    x.metrics.some(
      (m, i) =>
        m.id !== y.metrics[i].id ||
        m.weight !== y.metrics[i].weight ||
        (m.score === null) !== (y.metrics[i].score === null),
    )
  )
    return "runCoverage";
  return x.total - y.total;
}
export function EvaluationHistory({
  sessionKey,
  reports,
  applied,
  select,
}: Props) {
  const { m, locale, number } = useLocale(),
    heading = useId();
  const runs = reports.filter(
    ({ key }) =>
      key.provider === sessionKey.provider && key.id === sessionKey.id,
  );
  const previousById = new Map<string, Run>();
  let prior: Run | undefined;
  for (let i = runs.length - 1; i >= 0; i--) {
    const run = runs[i];
    if (!run.scores) continue;
    if (prior) previousById.set(run.id, prior);
    prior = run;
  }
  const stamp = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "UTC",
  });
  const delta = new Intl.NumberFormat(locale, {
    signDisplay: "exceptZero",
    maximumFractionDigits: 3,
  });
  const coverage = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 2,
  });
  return (
    <section className={styles.history} aria-labelledby={heading}>
      <h2 id={heading}>{m.runHistory}</h2>
      {!runs.length && <p>{m.runEmpty}</p>}
      <ol>
        {runs.map((run) => {
          const { profile, key, scores } = run;
          const available = run.evidenceAvailable && sameKey(key, sessionKey);
          const previous = previousById.get(run.id);
          const change = previous
            ? available
              ? difference(run, previous)
              : "runScope"
            : null;
          return (
            <li key={run.id}>
              <div>
                <strong>
                  {profile.label} · {profile.version}
                </strong>
                <span>{m.runState[run.status]}</span>
                {scores && (
                  <b>
                    {scores.total === null
                      ? m.skillMissing
                      : number(scores.total)}{" "}
                    · {m.skillCoverage} {coverage.format(scores.coverage)}
                  </b>
                )}
              </div>
              <p>
                {stamp.format(run.startedAt)} UTC · {m.revision}{" "}
                {number(key.revision)} · {m.runMode[run.mode]}
              </p>
              <p>
                {m.runModel} · {run.model} · {m.evalDestination} ·{" "}
                {run.destination ?? m.evalOffline}
              </p>
              {scores && !available && <p>{m.runUnavailable}</p>}
              {change !== null && (
                <p>
                  {typeof change === "number"
                    ? m.runPrevious + " " + delta.format(change)
                    : m.runDifferent + " · " + m[change]}
                </p>
              )}
              <details>
                <summary>{m.runProvenance}</summary>
                <p>
                  {profile.id} · {m.runCorrection}{" "}
                  {number(run.correctionRevision)}
                </p>
                <p>
                  {m.runPrompt} <code>{run.promptHash}</code>
                </p>
                <p>
                  {m.runConfig} <code>{run.configHash}</code>
                </p>
                <code>{run.id}</code>
              </details>
              {scores && (
                <button
                  type="button"
                  aria-pressed={run.id === applied?.id}
                  onClick={() =>
                    select(
                      available
                        ? run
                        : {
                            ...run,
                            evidenceAvailable: false,
                            report:
                              run.report &&
                              sameKey(run.key, run.report.key) &&
                              run.report.metrics.every(
                                (m) => !m.evidence.length,
                              )
                                ? run.report
                                : null,
                          },
                    )
                  }
                >
                  {m.runInspect} · {profile.label} ·{" "}
                  {stamp.format(run.startedAt)} UTC
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
