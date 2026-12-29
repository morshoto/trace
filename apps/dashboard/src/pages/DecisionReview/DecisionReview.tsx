import { useEffect, useState, useId } from "react";
import type { Key } from "@trace-internal/sdk";
import {
  scopedReview,
  type LoadReview,
  type Citation,
  type ReviewItem,
} from "../../review.js";
import { useLocale } from "../../locale.js";
import styles from "./DecisionReview.module.scss";
export type DecisionReviewProps = {
  sessionKey: Key;
  load: LoadReview;
  back: () => void;
  onEvidence?: (citation: Citation) => void;
};
export function DecisionReview(props: DecisionReviewProps) {
  const { provider, id, revision } = props.sessionKey;
  return <Review key={JSON.stringify([provider, id, revision])} {...props} />;
}
function Review({ sessionKey, load, back, onEvidence }: DecisionReviewProps) {
  const { m, number } = useLocale();
  const [items, set] = useState<ReviewItem[] | "failed">();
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
    load(sessionKey)
      .then((r) => {
        if (live)
          set(
            r.ok && scopedReview(sessionKey, r.value)
              ? r.value.items
              : "failed",
          );
      })
      .catch(() => {
        if (live) set("failed");
      });
    return () => {
      live = false;
    };
  }, [load, sessionKey]);
  useEffect(() => {
    function onEscape(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        e.stopImmediatePropagation();
        back();
      }
    }
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [back]);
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
  return (
    <section className={styles.page} aria-label={m.review}>
      <div className={styles.bar}>
        <button type="button" onClick={back}>
          ← {m.reviewBack}
        </button>
        <span>
          {sessionKey.id} · {m.revision} {number(sessionKey.revision)}
        </span>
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
                    onClick={() => select(i)}
                  >
                    <strong>
                      <b>{number(i + 1)}</b> {item.proposal.text}
                    </strong>
                    <span>{m.replyState[item.status]}</span>
                  </button>
                </li>
              ))}
            </ol>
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
              <p>{d.rationale?.text ?? m.unknownReason}</p>
              {d.rationale && chip(d.rationale, m.sourceReason)}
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
          </article>
        </div>
      )}
    </section>
  );
}
