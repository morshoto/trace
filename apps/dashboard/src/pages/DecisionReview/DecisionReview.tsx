import { scopedBriefing, type LoadBriefing } from "../../briefing.js";
import { useEffect, useState, useId, useRef } from "react";
import type {
  PrivateBriefing,
  Key,
  CorrectionEdit,
  CorrectionOverlay,
} from "@trace-internal/sdk";
import {
  sameKey,
  scopedReview,
  type LoadReview,
  type Citation,
  type ReviewItem,
  type SaveCorrection,
} from "../../review.js";
import { useLocale } from "../../locale.js";
import styles from "./DecisionReview.module.scss";
export type DecisionReviewProps = {
  embedded?: boolean;
  anchor?: Pick<Citation["evidence"], "event" | "item">;
  sessionKey: Key;
  load: LoadReview;
  briefing?: LoadBriefing;
  onAgenda?: (draft: PrivateBriefing) => void;
  save?: SaveCorrection;
  suspended?: boolean;
  back: () => void;
  onEvidence?: (citation: Citation) => void;
};
export function DecisionReview(props: DecisionReviewProps) {
  const { provider, id, revision } = props.sessionKey;
  return <Review key={JSON.stringify([provider, id, revision])} {...props} />;
}
function Review({
  embedded,
  anchor,
  sessionKey,
  load,
  save,
  briefing,
  onAgenda,
  suspended,
  back,
  onEvidence,
}: DecisionReviewProps) {
  const { m, number } = useLocale();
  const [attempt, retry] = useState(0);
  const [topics, choose] = useState<string[]>([]);
  const agendaRef = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLInputElement>(null);
  const [items, set] = useState<ReviewItem[] | "failed">();
  const [overlay, update] = useState<CorrectionOverlay>();
  const [pending, busy] = useState(false);
  const [failed, fail] = useState(false);
  const [reload, refresh] = useState<{ decisionId: string }>();
  const [draft, edit] = useState<string>();
  const controls = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (returnFocus.current && !pending && draft === undefined) {
      returnFocus.current = false;
      controls.current
        ?.querySelector<HTMLButtonElement>("button:not([hidden])")
        ?.focus();
    }
  }, [pending, draft]);
  const generation = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (embedded) heading.current?.focus();
  }, [embedded]);
  const [selection, select] = useState(0);
  const [source, bind] = useState(() => load);
  if (source !== load) {
    bind(() => load);
    set(undefined);
    select(0);
  }
  const title = useId(),
    panel = useId();
  useEffect(() => {
    let live = true;
    generation.current++;
    set(undefined);
    update(undefined);
    choose([]);
    busy(false);
    fail(false);
    edit(undefined);
    load(sessionKey)
      .then((r) => {
        if (!live) return;
        if (
          !r.ok ||
          !scopedReview(sessionKey, r.value) ||
          (r.value.overlay && !sameKey(r.value.overlay.key, sessionKey))
        )
          return set("failed");
        if (reload)
          select(
            Math.max(
              0,
              r.value.items.findIndex((item) => item.id === reload.decisionId),
            ),
          );
        else if (anchor) {
          const index = r.value.items.findIndex(
            ({ proposal }) =>
              proposal.evidence.event === anchor.event &&
              proposal.evidence.item === anchor.item,
          );
          if (index === -1) return set("failed");
          select(index);
        }
        update(r.value.overlay);
        set(r.value.items);
      })
      .catch(() => {
        if (live) set("failed");
      });
    return () => {
      live = false;
      generation.current++;
    };
  }, [load, sessionKey, reload, anchor]);
  useEffect(() => {
    if (suspended) return;
    function onEscape(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        e.stopImmediatePropagation();
        if (pending) return;
        if (draft !== undefined) {
          edit(undefined);
          returnFocus.current = true;
          return;
        }
        back();
      }
    }
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [back, draft, pending, suspended]);
  function chip(citation: Citation, label: string) {
    return (
      onEvidence && (
        <button
          className={styles.chip}
          type="button"
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            onEvidence(citation);
          }}
        >
          {label} <span aria-hidden="true">↗</span>
        </button>
      )
    );
  }
  const d = Array.isArray(items) ? items[selection] : undefined;
  const entry = overlay?.entries.find((e) => e.decisionId === d?.id);
  async function apply(op: CorrectionEdit["op"]) {
    if (!overlay || !save || !d || pending || failed) return;
    const target = {
      scope: overlay.scope,
      expectedRevision: overlay.revision,
      decisionId: d.id,
    };
    const token = generation.current;
    busy(true);
    try {
      const r = await save(
        sessionKey,
        op === "replace"
          ? { ...target, op, text: draft?.trim() ?? "" }
          : { ...target, op },
      );
      if (token !== generation.current) return;
      if (
        !r.ok ||
        !sameKey(sessionKey, r.value.key) ||
        r.value.scope !== overlay.scope ||
        r.value.revision !== overlay.revision + 1
      )
        return fail(true);
      returnFocus.current = true;
      choose((ids) =>
        ids.filter(
          (id) =>
            !r.value.entries.some((e) => e.decisionId === id && e.excluded),
        ),
      );
      update(r.value);
      edit(undefined);
    } catch {
      if (token === generation.current) fail(true);
    } finally {
      if (token === generation.current) busy(false);
    }
  }
  return (
    <section className={styles.page} aria-label={m.review}>
      <div className={styles.bar}>
        <button type="button" onClick={back}>
          ← {m.reviewBack}
        </button>
        {embedded ? (
          <h2 tabIndex={-1} ref={heading}>
            {m.review}
          </h2>
        ) : (
          <span>
            {sessionKey.id} · {m.revision} {number(sessionKey.revision)}
          </span>
        )}
      </div>
      {items === "failed" ? (
        <p role="alert">{m.reviewFailed}</p>
      ) : !items ? (
        <output>{m.reviewLoading}</output>
      ) : !d ? (
        <output>{m.reviewEmpty}</output>
      ) : (
        <div className={styles.grid}>
          <div>
            <h2>
              {m.decisionList} <span>{number(items.length)}</span>
            </h2>
            <ol aria-label={m.decisionList} className={styles.list}>
              {items.map((item, i) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-controls={panel}
                    aria-current={i === selection ? "true" : undefined}
                    disabled={pending}
                    onClick={() => {
                      select(i);
                      edit(undefined);
                    }}
                  >
                    <strong>
                      <b>{number(i + 1)}</b> {item.proposal.text}
                    </strong>
                    <span>{m.replyState[item.status]}</span>
                    {overlay?.entries.some(
                      (e) => e.decisionId === item.id && e.excluded,
                    ) && <small>{m.excludedDecision}</small>}
                  </button>
                </li>
              ))}
            </ol>
            {briefing && overlay && !failed && topics.length > 0 && (
              <Agenda
                agendaRef={agendaRef}
                key={JSON.stringify([
                  overlay.scope,
                  overlay.revision,
                  topics,
                  attempt,
                ])}
                overlay={overlay}
                retry={() => retry(attempt + 1)}
                ids={topics}
                items={items}
                briefing={briefing}
                disabled={pending || draft !== undefined}
                onEvidence={onEvidence}
                onAgenda={onAgenda}
                remove={(id) => {
                  choose(topics.filter((t) => t !== id));
                  toggle.current?.focus();
                }}
              />
            )}
          </div>
          <article
            key={d.id}
            id={panel}
            aria-labelledby={title}
            aria-live="polite"
          >
            <div>
              <h3>{m.agentProposal}</h3>
              <h2 id={title}>{d.proposal.text}</h2>
              {chip(d.proposal, m.sourceProposal)}
              {briefing && overlay && (
                <label className={styles.discuss}>
                  <input
                    ref={toggle}
                    type="checkbox"
                    checked={topics.includes(d.id)}
                    disabled={
                      pending ||
                      failed ||
                      entry?.excluded ||
                      draft !== undefined
                    }
                    onChange={(event) =>
                      choose(
                        event.target.checked
                          ? [...topics, d.id]
                          : topics.filter((t) => t !== d.id),
                      )
                    }
                  />
                  {m.discussTopic}
                </label>
              )}
              {briefing && overlay && !failed && topics.length > 0 && (
                <button
                  type="button"
                  className={styles.chip}
                  onClick={() => agendaRef.current?.focus()}
                >
                  {m.goToAgenda} {number(topics.length)}
                </button>
              )}
              {!!d.options.length && (
                <ol aria-label={m.alternatives} className={styles.options}>
                  {d.options.map((o, i) => {
                    const selected = d.responses.some(
                      (r) =>
                        r.status === "choice" &&
                        r.selected === o.evidence.option,
                    );
                    return (
                      <li key={o.evidence.option}>
                        <span>{o.text}</span>
                        {selected && <strong>{m.reviewSelected}</strong>}
                        {chip(o, m.sourceOption + " " + number(i + 1))}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
            <div>
              <h3>{m.developerReply}</h3>
              {d.responses.length ? (
                d.responses.map((r, i) => (
                  <div key={r.evidence.event + "_" + r.evidence.item}>
                    <small>{m.replyState[r.status]}</small>
                    <p>{r.text}</p>
                    {chip(r, m.sourceResponse + " " + number(i + 1))}
                  </div>
                ))
              ) : (
                <p>{m.noReply}</p>
              )}
            </div>
            <div>
              <h3>{m.inferred}</h3>
              <strong>{m.decisionState[d.state]}</strong>
              {overlay && <h3>{m.originalReason}</h3>}
              <p>{d.rationale?.text ?? m.unknownReason}</p>
              {d.rationale && chip(d.rationale, m.sourceReason)}
              {entry?.text && (
                <>
                  <h3>{m.correctedReason}</h3>
                  <p>{entry.text}</p>
                </>
              )}
              {d.risks.map((r) => (
                <div key={r.evidence.event + ":" + r.evidence.item}>
                  <h3>{m.risk}</h3>
                  {chip(r, m.sourceRisk)}
                  <p>{r.text}</p>
                </div>
              ))}
            </div>
            <div>
              <h3>{m.observations}</h3>
              {!d.checks.length && <p>{m.noObserved}</p>}
              {d.checks.map((c) => (
                <div
                  key={
                    c.suggestion.evidence.event +
                    ":" +
                    c.suggestion.evidence.item
                  }
                >
                  <p>{c.suggestion.text}</p>
                  {chip(c.suggestion, m.sourceCheck)}
                  {c.reports.map((r) => (
                    <p key={r.evidence.event + ":" + r.evidence.item}>
                      <strong>{m.reportedState[r.outcome]}</strong> · {r.text}{" "}
                      {chip(r, m.sourceReport)}
                    </p>
                  ))}
                  {!c.observations.length && <p>{m.noObserved}</p>}
                  {c.observations.map((o) => (
                    <p key={o.execution}>{m.observedState[o.status]}</p>
                  ))}
                  {c.conflict && <strong>{m.conflicting}</strong>}
                </div>
              ))}
            </div>
            {overlay && save && (
              <div className={styles.edits}>
                <h3>
                  {m.localChanges} · {number(overlay.revision)}
                </h3>
                {failed ? (
                  <>
                    <p role="alert">{m.staleEdit}</p>
                    <button
                      type="button"
                      onClick={() => refresh({ decisionId: d.id })}
                    >
                      {m.reloadDecisions}
                    </button>
                  </>
                ) : (
                  <>
                    {draft !== undefined && (
                      <label>
                        {m.correctedReason}
                        <textarea
                          ref={focusDraft}
                          rows={3}
                          disabled={pending}
                          maxLength={4000}
                          value={draft}
                          onChange={(e) => edit(e.target.value)}
                        />
                      </label>
                    )}
                    <div className={styles.actions} ref={controls}>
                      {!entry?.excluded && (
                        <button
                          type="button"
                          hidden={draft !== undefined}
                          disabled={pending}
                          onClick={() =>
                            edit(entry?.text ?? d.rationale?.text ?? "")
                          }
                        >
                          {m.editReason}
                        </button>
                      )}
                      {draft !== undefined ? (
                        <>
                          <button
                            type="button"
                            disabled={pending || !draft.trim()}
                            onClick={() => apply("replace")}
                          >
                            {m.saveReason}
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => {
                              edit(undefined);
                              returnFocus.current = true;
                            }}
                          >
                            {m.cancelEdit}
                          </button>
                        </>
                      ) : (
                        <>
                          {!entry?.excluded && (
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => apply("exclude")}
                            >
                              {m.excludeDecision}
                            </button>
                          )}
                          {entry && (
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => apply("undo")}
                            >
                              {m.undoDecision}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                    <small>{pending ? m.savingEdit : m.editNote}</small>
                  </>
                )}
              </div>
            )}
          </article>
        </div>
      )}
    </section>
  );
}

function focusDraft(node: HTMLTextAreaElement | null) {
  node?.focus();
}

function Agenda({
  agendaRef,
  overlay,
  items,
  ids,
  retry,
  briefing,
  remove,
  onAgenda,
  onEvidence,
  disabled,
}: {
  agendaRef: React.RefObject<HTMLElement | null>;
  overlay: CorrectionOverlay;
  items: ReviewItem[];
  ids: string[];
  retry: () => void;
  briefing: NonNullable<DecisionReviewProps["briefing"]>;
  disabled: boolean;
  remove: (id: string) => void;
} & Pick<DecisionReviewProps, "onEvidence" | "onAgenda">) {
  const { m, number } = useLocale();
  const [preview, show] = useState<PrivateBriefing | "error">();
  useEffect(() => {
    let active = true;
    show(undefined);
    const selection = {
      scope: overlay.scope,
      correctionRevision: overlay.revision,
      decisionIds: ids,
    };
    briefing(overlay.key, selection)
      .then((result) => {
        if (!active) return;
        if (!result.ok) return show("error");
        const draft = result.value;
        if (
          !scopedBriefing(overlay.key, selection, draft) ||
          !draft.items.every((item, i) => {
            const span = items.find((d) => d.id === ids[i])?.proposal.evidence;
            return (
              span &&
              item.source.agent === span.agent &&
              item.source.event === span.event &&
              item.source.item === span.item &&
              item.source.option === span.option &&
              item.source.start === span.start &&
              item.source.end === span.end
            );
          })
        )
          return show("error");
        show(draft);
      })
      .catch(() => {
        if (active) show("error");
      });
    return () => {
      active = false;
    };
  }, [briefing, ids, overlay, items]);
  return (
    <section
      ref={agendaRef}
      tabIndex={-1}
      aria-label={m.privateAgenda}
      className={styles.agenda}
    >
      <h2>
        {m.privateAgenda} <span>{number(ids.length)}</span>
      </h2>
      {!preview ? (
        <output>{m.agendaWaiting}</output>
      ) : preview === "error" ? (
        <>
          <p role="alert">{m.agendaError}</p>
          <button type="button" onClick={retry}>
            {m.retryAgenda}
          </button>
        </>
      ) : (
        <>
          <ol>
            {preview.items.map((item, i) => (
              <li key={item.decisionId}>
                <strong>{item.topic}</strong>
                <small>{m.suggestedQuestion}</small>
                <p>{item.question}</p>
                <div className={styles.actions}>
                  {onEvidence && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={(e) => {
                        e.currentTarget.focus({ preventScroll: true });
                        const found = items.find(
                          (d) => d.id === item.decisionId,
                        );
                        if (found) onEvidence(found.proposal);
                      }}
                    >
                      {m.topicSource} {number(i + 1)}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => remove(item.decisionId)}
                  >
                    {m.removeTopic} {number(i + 1)}
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {onAgenda && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAgenda(preview)}
            >
              {m.openAgenda}
            </button>
          )}
        </>
      )}
    </section>
  );
}
