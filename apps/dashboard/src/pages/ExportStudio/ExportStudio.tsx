import type {
  Key,
  ShareChoice,
  ShareFormat,
  SharePreview,
  ShareReceipt,
} from "@trace-internal/sdk";
import {
  useCallback,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Result } from "../../../../../contracts/v2/client.mjs";
import { useLocale } from "../../locale.js";
import type { ShareAction, ShareClient } from "../../share.js";
import styles from "./ExportStudio.module.scss";

type Writer = (
  key: Key,
  receipt: ShareReceipt,
) => Promise<Result<"saved" | "download" | "cancelled">>;
export type ExportStudioProps = {
  sessionKey: Key;
  share: ShareClient;
  back: () => void;
  write?: Writer;
  present?: Writer;
};
type Choice = ShareChoice & { checked: boolean };
export function ExportStudio(props: ExportStudioProps) {
  const { provider, id, revision } = props.sessionKey;
  return <Studio key={JSON.stringify([provider, id, revision])} {...props} />;
}
function Studio({
  sessionKey: key,
  share,
  back,
  write,
  present,
}: ExportStudioProps) {
  const { locale, m, number } = useLocale();
  const [choices, setChoices] = useState<Choice[]>([]);
  const [format, setFormat] = useState<ShareFormat>("html");
  const [preview, show] = useState<SharePreview>();
  const [receipt, approve] = useState<ShareReceipt>();
  const [status, setStatus] = useState<
    | "pending"
    | "ready"
    | "error"
    | "saved"
    | "download"
    | "cancelled"
    | "writeError"
  >("pending");
  const panel = useRef<HTMLElement>(null);
  const outcome = useRef<HTMLOutputElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (receipt) outcome.current?.focus();
    else if (preview) panel.current?.focus();
  }, [preview, receipt]);
  useLayoutEffect(() => {
    if (status === "writeError") retry.current?.focus();
  }, [status]);
  const ticket = useRef(0);
  const previous = useRef(locale);
  const diagram = format === "mermaid";
  const selected = choices.filter((c) => c.checked);
  const writer = format === "presentation" ? present : write;
  const formats = {
    html: "HTML",
    markdown: "Markdown",
    png: "PNG",
    mermaid: "Mermaid",
    presentation: m.sharePresent,
  };
  const revoke = useCallback(() => {
    ticket.current++;
    void share(key, { type: "revoke" }).catch(() => {});
  }, [key, share]);
  const reset = useCallback(() => {
    revoke();
    show(undefined);
    approve(undefined);
    setStatus("ready");
  }, [revoke]);
  async function request(action: ShareAction) {
    const id = ++ticket.current;
    setStatus("pending");
    try {
      const result = await share(key, action);
      if (ticket.current !== id) return;
      if (!result.ok || result.value.type !== action.type) throw Error();
      const value = result.value;
      if (value.type === "options")
        setChoices(value.choices.map((c) => ({ ...c, checked: false })));
      else if (value.type === "preview" && value.preview.format === format) {
        // Mirror the checked prose in the editor too. The private source stays unchanged.
        const { items } = value.preview.projection;
        if (
          items.length !== selected.length ||
          items.some((item) => "question" in item === diagram)
        )
          throw Error();
        let index = 0;
        setChoices(
          choices.map((choice) => {
            if (!choice.checked) return choice;
            const item = items[index++];
            return {
              ...choice,
              topic: item.topic,
              question: "question" in item ? item.question : choice.question,
            };
          }),
        );
        show(value.preview);
      } else if (value.type === "approve" && value.receipt.format === format)
        approve(value.receipt);
      else throw Error();
      setStatus("ready");
    } catch {
      if (ticket.current === id) {
        reset();
        setStatus("error");
      }
    }
  }
  function reload() {
    show(undefined);
    approve(undefined);
    setChoices([]);
    void request({ type: "options" });
  }
  const initialLoad = useEffectEvent(reload);
  useLayoutEffect(() => {
    initialLoad();
    return revoke;
  }, [revoke]);
  useLayoutEffect(() => {
    if (previous.current !== locale) {
      previous.current = locale;
      if (choices.length) reset();
    }
  }, [locale, choices.length, reset]);
  useLayoutEffect(() => {
    function cancelStudio(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      back();
    }
    window.addEventListener("keydown", cancelStudio, true);
    return () => window.removeEventListener("keydown", cancelStudio, true);
  }, [back]);
  function change(i: number, patch: Partial<Choice>) {
    reset();
    setChoices(
      choices.map((c, index) => (i === index ? { ...c, ...patch } : c)),
    );
  }
  async function deliver() {
    if (!receipt || !writer) return;
    const id = ++ticket.current;
    setStatus("pending");
    try {
      const result = await writer(key, receipt);
      if (id !== ticket.current) return;
      if (!result.ok) throw Error();
      setStatus(format === "presentation" ? "ready" : result.value);
    } catch {
      if (id === ticket.current) {
        reset();
        setStatus(format === "presentation" ? "error" : "writeError");
      }
    }
  }
  const pending = status === "pending";
  return (
    <section className={styles.page} aria-label={m.studio}>
      <header>
        <button type="button" onClick={back}>
          {m.cancelEdit}
        </button>
        <span>
          {key.provider} · {key.id} · {m.revision} {number(key.revision)}
        </span>
      </header>
      <div className={styles.columns}>
        <section>
          <h2>{m.shareSelection}</h2>
          <label>
            {m.shareFormat}
            <select
              value={format}
              onChange={(e) => {
                reset();
                setFormat(e.target.value as ShareFormat);
              }}
              disabled={!choices.length}
            >
              {Object.entries(formats).map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <p>{diagram ? m.shareDiagram : m.shareHint}</p>
          {choices.map((choice, i) => (
            <div key={choice.token} className={styles.choice}>
              <label>
                <input
                  type="checkbox"
                  checked={choice.checked}
                  onChange={(e) => change(i, { checked: e.target.checked })}
                />
                {number(i + 1)} · {choice.topic || m.shareTopic}
              </label>
              {choice.checked && (
                <>
                  <label>
                    {m.shareTopic} {number(i + 1)}
                    <textarea
                      rows={2}
                      value={choice.topic}
                      onChange={(e) => change(i, { topic: e.target.value })}
                    />
                  </label>
                  {!diagram && (
                    <label>
                      {m.shareQuestion} {number(i + 1)}
                      <textarea
                        rows={2}
                        value={choice.question}
                        onChange={(e) =>
                          change(i, { question: e.target.value })
                        }
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          ))}
          {choices.length > 0 ? (
            <>
              <small>{m.shareProse}</small>
              {!preview && (
                <button
                  className={styles.primary}
                  ref={retry}
                  disabled={
                    pending ||
                    !selected.length ||
                    selected.some(
                      (c) =>
                        !c.topic.trim() || (!diagram && !c.question.trim()),
                    )
                  }
                  type="button"
                  onClick={() =>
                    request({
                      type: "preview",
                      selection: {
                        format,
                        items: selected.map(({ token, topic, question }) =>
                          diagram
                            ? { token, topic }
                            : { token, topic, question },
                        ),
                      },
                    })
                  }
                >
                  {m.shareCheck}
                </button>
              )}
            </>
          ) : (
            status === "ready" && <p>{m.shareEmpty}</p>
          )}
        </section>
        <div className={styles.panel}>
          <section ref={panel} tabIndex={-1} aria-label={m.sharePreview}>
            <h2>{m.sharePreview}</h2>
            <strong>{formats[format]}</strong>
            {preview ? (
              <ol>
                {preview.projection.items.map((item, i) => (
                  <li key={selected[i].token}>
                    <b>{item.topic}</b>
                    {"question" in item && <p>{item.question}</p>}
                  </li>
                ))}
              </ol>
            ) : (
              <p>{m.shareStart}</p>
            )}
          </section>
          <small>{m.sharePrivate}</small>
          {pending && <output>{m.shareWait}</output>}
          {(status === "error" || status === "writeError") && (
            <>
              <p role="alert">
                {status === "writeError" ? m.shareWriteError : m.shareError}
              </p>
              <button type="button" onClick={reload}>
                {m.shareReload}
              </button>
            </>
          )}
          {preview && !receipt && (
            <>
              <p>{m.shareReview}</p>
              <button
                className={styles.primary}
                type="button"
                disabled={pending}
                onClick={() => request({ type: "approve", preview })}
              >
                {m.shareConfirm}
              </button>
            </>
          )}
          {receipt && (
            <>
              <output ref={outcome} tabIndex={-1}>
                {status === "cancelled"
                  ? m.shareCancelled
                  : status === "saved"
                    ? m.shareSaved
                    : status === "download"
                      ? m.shareDownload
                      : m.shareApproved}
              </output>
              {writer && status !== "download" && status !== "saved" && (
                <button
                  type="button"
                  className={styles.primary}
                  disabled={pending}
                  onClick={deliver}
                >
                  {format === "presentation" ? m.shareOpen : m.shareSave}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  reset();
                  requestAnimationFrame(() => retry.current?.focus());
                }}
              >
                {m.shareRevoke}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
