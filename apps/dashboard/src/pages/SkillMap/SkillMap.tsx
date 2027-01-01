import type { Key, ReplayV3 } from "@trace-internal/sdk";
import { defaultProfile } from "@trace-internal/sdk/profile";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import type { EvaluationClient, HistoryProps } from "../../evaluation.js";
import { useLocale } from "../../locale.js";
import type { Citation } from "../../review.js";
import {
  type LoadSkills,
  type SkillReport,
  validSkills,
} from "../../skills.js";
import { Evaluation } from "./Evaluation.js";
import { EvaluationHistory } from "./EvaluationHistory.js";
import styles from "./SkillMap.module.scss";

export type SkillMapProps = {
  sessionKey: Key;
  load?: LoadSkills;
  log?: ReplayV3;
  onEvidence: (citation: Citation) => void;
  back: () => void;
  embedded?: boolean;
  suspended?: boolean;
  history?: ReactNode;
  evaluation?: EvaluationClient;
  renderHistory?: (props: HistoryProps) => ReactNode;
};
const profile = defaultProfile();
const unscored = profile.metrics.map(({ id, label, weight }) => ({
  id,
  label,
  weight,
  score: null,
  explanation: "",
  evidence: [],
}));
export function SkillMap(props: SkillMapProps) {
  const { provider, id, revision } = props.sessionKey;
  // A citation visit may construct a fresh key object for the same revision.
  // Keep that visit from restarting the evaluation client or cancelling a job.
  const sessionKey = useMemo(
    () => ({ provider, id, revision }),
    [provider, id, revision],
  );
  return (
    <SessionMap
      key={JSON.stringify([provider, id, revision])}
      {...props}
      sessionKey={sessionKey}
    />
  );
}
function SessionMap({
  sessionKey,
  load,
  log,
  onEvidence,
  back,
  embedded,
  suspended,
  history,
  evaluation,
  renderHistory,
}: SkillMapProps) {
  const { m, number } = useLocale();
  const [loaded, setLoaded] = useState<{
    source: LoadSkills;
    value: SkillReport | null;
  }>();
  useEffect(() => {
    if (!load) return;
    let live = true;
    load(sessionKey)
      .then((result) => {
        if (live)
          setLoaded({ source: load, value: result.ok ? result.value : null });
      })
      .catch(() => {
        if (live) setLoaded({ source: load, value: null });
      });
    return () => {
      live = false;
    };
  }, [load, sessionKey]);
  useEffect(() => {
    if (suspended) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        event.stopImmediatePropagation();
        back();
      }
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [back, suspended]);
  const data = loaded?.source === load ? loaded?.value : undefined;
  return (
    <section className={styles.map}>
      {!embedded && (
        <div className={styles.actions}>
          <button type="button" onClick={back}>
            ← {m.reviewBack}
          </button>
          <span>
            {sessionKey.id} · {m.revision} {number(sessionKey.revision)}
          </span>
        </div>
      )}
      {evaluation && !load ? (
        <Evaluation
          sessionKey={sessionKey}
          client={evaluation}
          embedded={embedded}
          renderHistory={
            renderHistory ?? ((props) => <EvaluationHistory {...props} />)
          }
          onEvidence={onEvidence}
          log={log}
        />
      ) : load && data === undefined ? (
        <output>{m.skillLoading}</output>
      ) : data === null || (data && !validSkills(sessionKey, data, log)) ? (
        <p role="alert">{m.skillUnavailable}</p>
      ) : (
        <SkillChart
          report={data}
          log={log}
          embedded={embedded}
          onEvidence={onEvidence}
        />
      )}
      {history}
    </section>
  );
}
export function SkillChart({
  headingRef,
  log,
  evidenceAvailable = true,
  embedded,
  controls,
  report,
  onEvidence,
}: {
  headingRef?: React.Ref<HTMLHeadingElement>;
  log?: ReplayV3;
  evidenceAvailable?: boolean;
  embedded?: boolean;
  controls?: ReactNode;
  report?: SkillReport;
  onEvidence: SkillMapProps["onEvidence"];
}) {
  const { m, number, locale } = useLocale();
  const metrics = report?.metrics ?? unscored;
  const eventPositions = useMemo(() => {
    const positions = new Map<string, number>();
    for (const e of log?.events ?? [])
      if (
        e.agent === null &&
        e.role === "developer" &&
        e.confidence === "observed"
      )
        positions.set(e.event, e.order + 1);
    return positions;
  }, [log]);
  const bundled =
    !report ||
    (report.profileId === profile.id &&
      report.profileVersion === profile.version);
  function meaning(metric: SkillReport["metrics"][number]) {
    if (
      !bundled ||
      !profile.metrics.some(
        (m) => m.id === metric.id && m.label === metric.label,
      )
    )
      return;
    return Object.entries(m.skillMeaning).find(([id]) => id === metric.id)?.[1];
  }
  function eventLabel(citation: Citation) {
    const ordinal = eventPositions.get(citation.evidence.event);
    return ordinal ? m.skillEvent + " " + number(ordinal) + " · " : "";
  }
  const all = metrics.reduce((sum, item) => sum + item.weight, 0);
  const format = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 2,
  });
  const percentage = (fraction: number) =>
    fraction > 0 && fraction < 0.0001
      ? "<" + format.format(0.0001)
      : fraction < 1 && fraction > 0.9999
        ? ">" + format.format(0.9999)
        : format.format(fraction);
  const label = useId();
  const scale = useId();
  const missing = report ? m.skillMissing : m.skillUnscored;
  if (!report && embedded)
    return (
      <div>
        <h2 ref={headingRef} tabIndex={-1}>
          {m.skillUnscored}
        </h2>
        <p>{m.skillNoScore}</p>
      </div>
    );
  return (
    <>
      <div className={styles.heading}>
        <h2 ref={headingRef} tabIndex={-1}>
          {report?.profileLabel ?? profile.label}
        </h2>
        <span>
          {m.skillVersion} {report?.profileVersion ?? profile.version}
        </span>
      </div>
      {!report && <p>{m.skillNoScore}</p>}
      <p className={styles.note}>{m.skillGuide}</p>
      <p className={styles.note} id={scale}>
        {m.skillScale}
      </p>
      <div className={styles.panel}>
        <dl>
          <div>
            <dt>{m.skillTotal}</dt>
            <dd>{report?.total == null ? missing : number(report.total)}</dd>
          </div>
          <div>
            <dt>{m.skillCoverage}</dt>
            <dd>{report ? percentage(report.coverage) : "—"}</dd>
          </div>
          <div>
            <dt>{m.skillObserved}</dt>
            <dd>
              {report ? number(report.observed) : "—"} /{" "}
              {number(metrics.length)}
            </dd>
          </div>
        </dl>
        <figure aria-labelledby={label}>
          <figcaption id={label}>{m.skillScores}</figcaption>
          <div aria-hidden="true" className={styles.ticks}>
            {[0, 25, 50, 75, 100].map((n) => (
              <span key={n}>{number(n)}</span>
            ))}
          </div>
          {metrics.map((metric) => (
            <div className={styles.axis} key={metric.id}>
              {metric.evidence.length ? (
                <button
                  type="button"
                  className={styles.axisLink}
                  aria-label={metric.label + " · " + m.skillOriginal}
                  onClick={(e) => {
                    e.currentTarget.focus({ preventScroll: true });
                    onEvidence(metric.evidence[0]);
                  }}
                >
                  {metric.label} <span aria-hidden="true">↗</span>
                </button>
              ) : (
                <span>{metric.label}</span>
              )}
              {metric.score === null ? (
                <span className={styles.empty}>{missing}</span>
              ) : (
                <>
                  <meter
                    className={styles.track}
                    min={0}
                    max={100}
                    value={metric.score}
                    aria-label={metric.label}
                    aria-valuenow={metric.score}
                    aria-valuetext={number(metric.score) + " / 100"}
                  />
                  <b>{number(metric.score)}</b>
                </>
              )}
            </div>
          ))}
        </figure>
        <p className={styles.note}>{m.skillCalculation}</p>
      </div>
      {controls}
      <table>
        <caption>{m.skillEvidence}</caption>
        <thead>
          <tr>
            <th scope="col">{m.skillAxis}</th>
            <th scope="col">{m.skillWeight}</th>
            <th scope="col">{m.skillScore}</th>
          </tr>
        </thead>
        {metrics.map((metric) => (
          <tbody key={metric.id}>
            {metric.label.length > 32 && (
              <tr>
                <th colSpan={3} scope="rowgroup">
                  {metric.label}
                </th>
              </tr>
            )}
            <tr>
              {metric.label.length > 32 ? (
                <td />
              ) : (
                <th scope="row">{metric.label}</th>
              )}
              <td>{percentage(metric.weight / all)}</td>
              <td aria-describedby={scale}>
                {!report
                  ? "—"
                  : metric.score === null
                    ? missing
                    : number(metric.score)}
              </td>
            </tr>
            {(report || meaning(metric)) && (
              <tr>
                <td colSpan={3}>
                  {meaning(metric) && (
                    <p className={styles.definition}>{meaning(metric)}</p>
                  )}
                  {report && (
                    <p>
                      {metric.explanation ||
                        (metric.score === null
                          ? m.skillMissing
                          : m.skillRationaleMissing)}
                    </p>
                  )}
                  {report && evidenceAvailable && (
                    <small className={styles.count}>
                      {m.skillEvidenceCount} · {number(metric.evidence.length)}
                    </small>
                  )}
                  {metric.evidence.map((c, i) => (
                    <button
                      key={JSON.stringify(c.evidence)}
                      type="button"
                      aria-label={
                        m.skillOriginal +
                        " " +
                        number(i + 1) +
                        " · " +
                        metric.label +
                        " · " +
                        eventLabel(c) +
                        c.text
                      }
                      onClick={(e) => {
                        e.currentTarget.focus({ preventScroll: true });
                        onEvidence(c);
                      }}
                    >
                      {m.skillOriginal} {number(i + 1)} · {eventLabel(c)}
                      {c.text} <span aria-hidden="true">↗</span>
                    </button>
                  ))}
                </td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
    </>
  );
}
