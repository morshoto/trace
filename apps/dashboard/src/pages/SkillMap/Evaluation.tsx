import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
  Choice,
  EvaluationClient,
  EvaluationView,
  Evaluator,
  Preview,
  RunRecord,
  Stage,
} from "../../evaluation.js";
import { useLocale } from "../../locale.js";
import { sameKey } from "../../review.js";
import { type SkillReport, validSkills } from "../../skills.js";
import { SkillChart, type SkillMapProps } from "./SkillMap.js";
import styles from "./SkillMap.module.scss";

type Props = Pick<
  SkillMapProps,
  "sessionKey" | "log" | "onEvidence" | "renderHistory"
> & { client: EvaluationClient };
export function Evaluation({
  sessionKey,
  client,
  log,
  onEvidence,
  renderHistory,
}: Props) {
  const { m, number } = useLocale();
  const [view, show] = useState<EvaluationView>();
  const [evaluator, setEvaluator] = useState<Evaluator>("local");
  const [preview, setPreview] = useState<Preview>();
  const [preparing, prepare] = useState(false);
  const reservation = useRef<string | undefined>(undefined);
  const [slot, choose] = useState<Choice["slot"]>("default");
  const [selection, select] = useState<string>();
  const [failure, fail] = useState(false);
  const [notice, notify] = useState<
    "evalCancelled" | "evalDone" | "evalCache" | "evalWeightError"
  >();
  const [stage, progress] = useState<Stage | "stopping">();
  const [redraw, setRedraw] = useState<SkillReport>();
  const [editing, edit] = useState(false);
  const [reload, refresh] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const sequence = useRef(0);
  const job = useRef<string | undefined>(undefined);
  const choice = view?.choices.find((p) => p.slot === slot);
  const applied =
    view?.reports.find((r) => r.id === selection) ??
    view?.reports.find((r) => r.report);
  const report = redraw ?? applied?.report ?? undefined;
  const valid =
    !report ||
    (!redraw && !applied?.evidenceAvailable) ||
    validSkills(sessionKey, report, log);
  function update(item: RunRecord) {
    if (job.current || !item.report) return;
    dismiss();
    prepare(false);
    sequence.current++;
    select(item.id);
    setRedraw(undefined);
    notify(undefined);
    fail(false);
    edit(false);
  }
  useEffect(() => {
    const ticket = ++sequence.current;
    fail(false);
    setEvaluator("local");
    setPreview(undefined);
    prepare(reload > 0);
    void client(sessionKey, { type: "open" })
      .then((result) => {
        if (sequence.current !== ticket) return;
        prepare(false);
        if (!result.ok || !sameKey(result.value.key, sessionKey)) {
          fail(true);
          return;
        }
        show(result.value);
        setRedraw(undefined);
        select(undefined);
        choose(result.value.choices[0]?.slot ?? "default");
      })
      .catch(() => {
        if (sequence.current === ticket) {
          prepare(false);
          fail(true);
        }
      });
    return () => {
      sequence.current++;
      if (reservation.current) {
        void client(sessionKey, {
          type: "dismiss",
          job: reservation.current,
        }).catch(() => {});
        reservation.current = undefined;
      }
      if (job.current)
        void client(sessionKey, { type: "cancel", job: job.current }).catch(
          () => {},
        );
      job.current = undefined;
    };
  }, [client, sessionKey, reload]);
  useEffect(() => {
    if (!stage || stage === "stopping") return;
    const id = job.current;
    if (!id) return;
    const interval = setInterval(() => {
      void client(sessionKey, { type: "progress", job: id })
        .then((r) => {
          if (r.ok && job.current === id && r.value.stage)
            progress((current) =>
              current === "stopping" ? current : (r.value.stage ?? current),
            );
        })
        .catch(() => {});
    }, 400);
    return () => clearInterval(interval);
  }, [client, sessionKey, stage]);
  function dismiss() {
    const id = reservation.current;
    if (!id) return;
    reservation.current = undefined;
    setPreview(undefined);
    prepare(false);
    dialog.current?.close();
    void client(sessionKey, { type: "dismiss", job: id }).catch(() => {});
  }
  async function review() {
    if (!choice || reservation.current || job.current) return;
    const id = crypto.randomUUID();
    reservation.current = id;
    prepare(true);
    fail(false);
    notify(undefined);
    const result = await client(sessionKey, {
      type: "preview",
      job: id,
      evaluator,
      slot,
    }).catch(() => null);
    if (reservation.current !== id) return;
    prepare(false);
    const scope =
      result?.ok &&
      sameKey(result.value.key, sessionKey) &&
      result.value.preview;
    if (
      !scope ||
      scope.job !== id ||
      scope.slot !== slot ||
      scope.evaluator !== evaluator ||
      scope.expected.configHash !== choice.expected.configHash ||
      scope.expected.promptHash !== choice.expected.promptHash ||
      scope.expected.source !== choice.expected.source ||
      scope.expected.replay !== choice.expected.replay ||
      scope.expected.correctionScope !== choice.expected.correctionScope ||
      scope.expected.correctionRevision !== choice.expected.correctionRevision
    ) {
      dismiss();
      fail(true);
      return;
    }
    flushSync(() => {
      prepare(false);
      setPreview(scope);
    });
    trigger.current?.focus({ preventScroll: true });
    dialog.current?.showModal();
  }
  async function run() {
    if (
      !choice ||
      job.current ||
      !preview ||
      preview.job !== reservation.current
    )
      return;
    const id = preview.job;
    reservation.current = undefined;
    dialog.current?.close();
    setPreview(undefined);
    job.current = id;
    const ticket = ++sequence.current;
    progress("preparing");
    notify(undefined);
    fail(false);
    const result = await client(sessionKey, {
      type: "run",
      slot: choice.slot,
      evaluator,
      expected: preview.expected,
      job: id,
    }).catch(() => null);
    if (sequence.current !== ticket) return;
    job.current = undefined;
    progress(undefined);
    if (!result?.ok || !sameKey(result.value.key, sessionKey)) {
      fail(true);
      return;
    }
    const latest = result.value.reports.find(
      (r) => r.id === result.value.resultId,
    );
    show(result.value);
    if (latest?.status === "cancelled" || latest?.status === "superseded") {
      notify("evalCancelled");
      return;
    }
    if (!latest?.report) {
      fail(true);
      return;
    }
    update(latest);
    notify(latest.mode === "cache" ? "evalCache" : "evalDone");
  }
  async function cancel() {
    const id = job.current;
    if (!id) return;
    progress("stopping");
    const result = await client(sessionKey, { type: "cancel", job: id }).catch(
      () => null,
    );
    if (job.current === id && !result?.ok) progress("running");
  }
  async function apply(form: HTMLFormElement) {
    if (!report || !applied || editing || job.current) return;
    dismiss();
    const values = new FormData(form);
    const weights = Object.fromEntries(
      report.metrics.map(({ id }) => [id, Number(values.get(id))]),
    );
    if (!Object.values(weights).some((w) => w > 0)) {
      notify("evalWeightError");
      return;
    }
    const ticket = ++sequence.current;
    edit(true);
    notify(undefined);
    fail(false);
    const result = await client(sessionKey, {
      type: "weights",
      id: applied.id,
      weights,
    }).catch(() => null);
    if (sequence.current !== ticket) return;
    edit(false);
    if (
      !result?.ok ||
      !result.value.redraw ||
      !sameKey(result.value.key, sessionKey)
    ) {
      fail(true);
      return;
    }
    setRedraw(result.value.redraw);
  }
  if (!view)
    return failure ? (
      <p role="alert">{m.skillUnavailable}</p>
    ) : (
      <output>{m.skillLoading}</output>
    );
  const disabled = !!stage || editing || preparing;
  const scope = view.eligibility;
  const reason = (code: string) =>
    Object.hasOwn(m.evalReason, code)
      ? m.evalReason[code as keyof typeof m.evalReason]
      : code;
  const canRun =
    view.choices.length > 0 && (!scope || scope.tier === "supported");
  return (
    <>
      {scope && (
        <div className={styles.scope}>
          <strong>
            {scope.tier === "supported"
              ? m.evalPartial
              : scope.tier === "view_only"
                ? m.evalView
                : m.evalUnsupported}
          </strong>
          <span>
            {m.evalCount
              .replace("{n}", number(scope.eligible))
              .replace("{total}", number(scope.total))}{" "}
            · {reason(scope.reason)}
          </span>
          {Object.keys(scope.excluded).length > 0 && (
            <small>
              {m.evalExcluded} ·{" "}
              {Object.entries(scope.excluded)
                .map(
                  ([name, count]) => reason(name) + " (" + number(count) + ")",
                )
                .join(" · ")}
            </small>
          )}
        </div>
      )}
      {canRun && (
        <section className={styles.evaluation} aria-label={m.evalSelected}>
          <div className={styles.toolbar}>
            <label>
              {m.evalProfile}
              <select
                disabled={disabled}
                value={slot}
                onChange={(e) => {
                  dismiss();
                  choose(e.currentTarget.value === "team" ? "team" : "default");
                  notify(undefined);
                  fail(false);
                }}
              >
                {view.choices.map((c) => (
                  <option key={c.slot} value={c.slot}>
                    {c.slot === "team" ? m.evalSlotTeam : m.evalSlotDefault} ·{" "}
                    {c.profile.label} ({c.profile.version})
                  </option>
                ))}
              </select>
            </label>
            <label>
              {m.evalEvaluator}
              <select
                disabled={disabled}
                value={evaluator}
                onChange={(e) => {
                  dismiss();
                  setEvaluator(
                    e.currentTarget.value === "codex" ? "codex" : "local",
                  );
                  notify(undefined);
                  fail(false);
                }}
              >
                <option value="local">local-rubric-v1 · {m.evalOffline}</option>
                <option value="codex" disabled={!view.codex}>
                  Codex
                </option>
              </select>
            </label>
            <button
              type="button"
              className={styles.primary}
              disabled={disabled || !choice}
              ref={trigger}
              onClick={review}
            >
              {m.evalStart}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                notify(undefined);
                refresh((n) => n + 1);
              }}
            >
              {m.evalReload}
            </button>
          </div>
          {evaluator === "local" && <p>{m.evalLimits}</p>}
          {!view.codex && <p>{m.evalDisabled}</p>}
          {preparing && (
            <output>
              {reservation.current ? m.evalPreviewing : m.skillLoading}
            </output>
          )}
          <p data-applied={applied?.id}>
            {m.evalApplied} ·{" "}
            {applied
              ? applied.profile.label + " (" + applied.profile.version + ")"
              : m.evalUnapplied}
          </p>
          {view.teamError && <p role="alert">{m.evalTeamError}</p>}
          {stage && (
            <div className={styles.toolbar}>
              <output>
                {stage === "preparing"
                  ? m.evalPreparing
                  : stage === "saving"
                    ? m.evalSaving
                    : stage === "stopping"
                      ? m.evalWait
                      : m.evalRunning}
              </output>
              <button
                type="button"
                disabled={stage === "stopping"}
                onClick={cancel}
              >
                {m.evalCancel}
              </button>
            </div>
          )}
          {failure && (
            <p role="alert">{applied ? m.evalPrevious : m.evalFailed}</p>
          )}
          {notice && <output>{m[notice]}</output>}
          {choice && preview && (
            <dialog
              onCancel={dismiss}
              ref={dialog}
              aria-labelledby="confirm-evaluation"
            >
              <h2 id="confirm-evaluation">{m.evalConfirm}</h2>
              <p>
                {sessionKey.provider} · {sessionKey.id} · {m.revision}{" "}
                {number(sessionKey.revision)}
              </p>
              <p>
                {m.evalSelected} · {choice.profile.label} ({choice.profile.id} ·{" "}
                {choice.profile.version})
              </p>
              <p>
                {m.evalEvaluator} · {preview.expected.model}
              </p>
              <p>
                {m.evalDestination} ·{" "}
                {evaluator === "local" ? m.evalOffline : preview.destination}
              </p>
              <p>{evaluator === "local" ? m.evalNotice : m.evalRemote}</p>
              <label>
                {m.evalPayload}
                <textarea
                  readOnly
                  rows={10}
                  value={JSON.stringify(preview.payload, null, 2)}
                />
              </label>
              <div className={styles.toolbar}>
                <button type="button" onClick={dismiss}>
                  {m.cancelEdit}
                </button>
                <button type="button" className={styles.primary} onClick={run}>
                  {m.evalRun}
                </button>
              </div>
            </dialog>
          )}
        </section>
      )}
      {report && !applied?.evidenceAvailable && <output>{m.evalStale}</output>}
      {valid ? (
        <SkillChart
          headingRef={heading}
          report={report}
          onEvidence={onEvidence}
          controls={
            valid &&
            report &&
            applied?.evidenceAvailable && (
              <form
                className={styles.weights}
                key={applied.id}
                onSubmit={(e) => {
                  e.preventDefault();
                  void apply(e.currentTarget);
                }}
              >
                <fieldset disabled={disabled}>
                  <legend>{m.evalWeights}</legend>
                  <p className={styles.note}>{m.evalWeightHelp}</p>
                  <div className={styles.inputs}>
                    {report.metrics.map((metric) => (
                      <label key={metric.id}>
                        {metric.label}
                        <input
                          type="number"
                          aria-label={m.evalWeight + " · " + metric.label}
                          min={0}
                          max={100}
                          required
                          step="any"
                          name={metric.id}
                          defaultValue={metric.weight}
                        />
                      </label>
                    ))}
                  </div>
                  <button type="submit">{m.evalApply}</button>
                  {redraw && <span> {m.evalRedrawn}</span>}
                </fieldset>
              </form>
            )
          }
        />
      ) : (
        <p role="alert">{m.skillUnavailable}</p>
      )}
      {renderHistory?.({
        sessionKey,
        applied,
        reports: view.reports,
        select: (item) => {
          if (job.current || !item.report) return;
          flushSync(() => update(item));
          heading.current?.focus();
        },
      })}
    </>
  );
}
