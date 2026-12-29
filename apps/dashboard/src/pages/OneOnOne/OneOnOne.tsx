import type { PrivateBriefing } from "@trace-internal/sdk";
import { useLocale } from "../../locale.js";
import styles from "./OneOnOne.module.scss";

function Preview({
  draft,
  back,
}: {
  draft: PrivateBriefing;
  back: () => void;
}) {
  const { m, number } = useLocale();
  return (
    <section className={styles.page} aria-label={m.privateAgenda}>
      <header>
        <button type="button" onClick={back}>
          ← {m.toDecision}
        </button>
        <span>
          {draft.key.provider} · {draft.key.id} · {m.revision}{" "}
          {number(draft.key.revision)}
        </span>
      </header>
      <p>
        {m.privateAgenda} · {number(draft.items.length)}
      </p>
      <ol>
        {draft.items.map((item) => (
          <li key={item.decisionId}>
            <h2>{item.topic}</h2>
            <small>{m.suggestedQuestion}</small>
            <p>{item.question}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

import { useState, useEffect } from "react";
import type {
  BriefingState,
  BriefingEdit,
  Key,
  SessionSearch,
} from "@trace-internal/sdk";
import {
  scopedDraft,
  type ReadBriefing,
  type EditBriefing,
} from "../../private-drafts.js";
type Client = {
  search: SessionSearch;
  readBriefing: ReadBriefing;
  editBriefing: EditBriefing;
};
export type OneOnOneProps = {
  draft?: PrivateBriefing;
  back?: () => void;
  client?: Client;
};
function identity({ id, provider, revision }: Key) {
  return JSON.stringify([provider, id, revision]);
}
export function OneOnOne({ client, draft, back }: OneOnOneProps) {
  const { m } = useLocale();
  if (!client)
    return draft && back ? (
      <Preview draft={draft} back={back} />
    ) : (
      <p role="alert">{m.meetingFailed}</p>
    );
  return (
    <Workspace
      key={draft ? identity(draft.key) : "pick"}
      client={client}
      draft={draft}
      back={back}
    />
  );
}
function Workspace({
  client,
  draft,
  back,
}: OneOnOneProps & { client: Client }) {
  const { m, number } = useLocale();
  const [options, setOptions] = useState<Key[]>([]);
  const [cursor, next] = useState<string>();
  const [more, setMore] = useState<string | null>(null);
  const [partial, warn] = useState(false);
  const [selected, select] = useState<Key | undefined>(draft?.key);
  const [dirty, mark] = useState(false);
  useEffect(() => {
    const href = location.href;
    let leaving = false;
    const allow = () => !dirty || leaving || window.confirm(m.meetingLeave);
    function leave(e: BeforeUnloadEvent) {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = true;
    }
    function navigate(e: MouseEvent) {
      if (!(e.target instanceof Element)) return;
      const link = e.target.closest("nav a");
      if (!(link instanceof HTMLAnchorElement) || (link.href === href && !back))
        return;
      if (!allow()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else leaving = true;
    }
    function historyChange(e: HashChangeEvent) {
      if (location.href !== href && !allow()) {
        history.replaceState(history.state, "", href);
        e.stopImmediatePropagation();
      }
    }
    function escapeAgenda(e: KeyboardEvent) {
      if (back && e.key === "Escape") {
        if (allow()) back();
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    window.addEventListener("click", navigate, true);
    window.addEventListener("beforeunload", leave);
    window.addEventListener("hashchange", historyChange, true);
    window.addEventListener("keydown", escapeAgenda, true);
    return () => {
      window.removeEventListener("click", navigate, true);
      window.removeEventListener("beforeunload", leave);
      window.removeEventListener("hashchange", historyChange, true);
      window.removeEventListener("keydown", escapeAgenda, true);
    };
  }, [dirty, m.meetingLeave, back]);
  useEffect(() => {
    if (!dirty) block(false);
  }, [dirty]);
  const [switching, block] = useState(false);
  useEffect(() => {
    if (draft) return;
    let live = true;
    client
      .search({ limit: 50, ...(cursor ? { cursor } : {}) })
      .then((result) => {
        if (!live) return;
        if (!result.ok) return warn(true);
        const keys = result.value.items.map(({ provider, id, revision }) => ({
          provider,
          id,
          revision,
        }));
        setOptions((previous) => (cursor ? [...previous, ...keys] : keys));
        setMore(result.value.cursor);
        warn(result.value.partial);
      })
      .catch(() => {
        if (live) warn(true);
      });
    return () => {
      live = false;
    };
  }, [client, draft, cursor]);
  const label = (k: Key) =>
    k.provider + " · " + k.id + " · " + m.revision + " " + number(k.revision);
  return (
    <section className={styles.page} aria-label={m.privateAgenda}>
      <header>
        {draft && back ? (
          <>
            <button
              type="button"
              onClick={() => {
                if (!dirty || window.confirm(m.meetingLeave)) back();
              }}
            >
              ← {m.toDecision}
            </button>
            <span>{label(draft.key)}</span>
          </>
        ) : (
          <>
            <label>
              {m.meetingSession}
              <select
                value={selected ? identity(selected) : ""}
                onChange={(event) => {
                  if (dirty) {
                    block(true);
                    return;
                  }
                  select(
                    options.find((k) => identity(k) === event.target.value),
                  );
                }}
              >
                <option value="">{m.meetingSelect}</option>
                {options.map((k) => (
                  <option key={identity(k)} value={identity(k)}>
                    {label(k)}
                  </option>
                ))}
              </select>
            </label>
            {more && (
              <button
                type="button"
                onClick={() => {
                  next(more);
                  setMore(null);
                }}
              >
                {m.meetingMore}
              </button>
            )}
            {partial && <p role="alert">{m.meetingPartial}</p>}
          </>
        )}
      </header>
      {dirty && switching && <p role="alert">{m.meetingChange}</p>}
      {selected ? (
        <Editor
          key={identity(selected)}
          session={selected}
          client={client}
          initial={draft}
          mark={mark}
        />
      ) : (
        <p>{m.meetingPrompt}</p>
      )}
    </section>
  );
}
function Editor({
  session,
  client,
  initial,
  mark,
}: {
  session: Key;
  client: Client;
  initial?: PrivateBriefing;
  mark: (active: boolean) => void;
}) {
  const { m, number } = useLocale();
  const [state, snapshot] = useState<BriefingState>();
  const [draft, change] = useState<PrivateBriefing>();
  const [initialDraft, baseline] = useState<PrivateBriefing>();
  const [pending, busy] = useState(false);
  const [error, fail] = useState<"conflict" | "failed">();
  const [confirm, ask] = useState(false);
  const [reload, refresh] = useState(0);

  const dirty = !!draft && draft !== state?.draft;
  useEffect(() => {
    mark((dirty && draft !== initialDraft) || pending);
  }, [dirty, draft, initialDraft, pending, mark]);
  useEffect(() => {
    let live = true;
    snapshot(undefined);
    ask(false);
    change(undefined);
    fail(undefined);
    client
      .readBriefing(session)
      .then((result) => {
        if (!live) return;
        if (!result.ok || !scopedDraft(session, result.value))
          return fail("failed");
        const current = result.value;
        const selected = reload === 0 ? initial : undefined;
        if (
          selected &&
          (current.draft.scope !== selected.scope ||
            current.draft.correctionRevision !== selected.correctionRevision)
        )
          return fail("failed");

        snapshot(current);
        const start = selected
          ? {
              ...current.draft,
              items: selected.items.map(
                (item) =>
                  current.draft.items.find(
                    (saved) => saved.decisionId === item.decisionId,
                  ) ?? item,
              ),
            }
          : current.draft;
        baseline(start);
        change(start);
      })
      .catch(() => {
        if (live) fail("failed");
      });
    return () => {
      live = false;
    };
  }, [session, client, initial, reload]);
  if (!draft || !state)
    return error ? (
      <p role="alert">{m.meetingFailed}</p>
    ) : (
      <output>{m.meetingLoading}</output>
    );
  const { items, memo } = draft;
  const blocked = items.some((item) => state.blocked.includes(item.decisionId));
  const valid =
    !blocked &&
    (items.length > 0 || memo.trim().length > 0) &&
    items.every((item) => item.topic.trim() && item.question.trim());
  const stamp = {
    generation: state.generation,
    scope: draft.scope,
    correctionRevision: draft.correctionRevision,
  };
  async function commit(edit: BriefingEdit) {
    busy(true);
    fail(undefined);
    ask(false);
    try {
      const result = await client.editBriefing(session, edit);
      if (!result.ok)
        return fail(result.error === "conflict" ? "conflict" : "failed");
      const saved = result.value;
      if (!scopedDraft(session, saved, edit)) return fail("conflict");
      snapshot(saved);
      change(saved.draft);
    } catch {
      fail("failed");
    } finally {
      busy(false);
    }
  }
  function move(i: number, delta: number) {
    const copy = items.slice();
    const [item] = copy.splice(i, 1);
    if (delta) copy.splice(i + delta, 0, item);
    if (draft) change({ ...draft, items: copy });
  }
  return (
    <div className={styles.editor}>
      <div>
        <h2>
          {m.privateAgenda} · {number(items.length)}
        </h2>
        {state.needsReview && <p role="alert">{m.meetingReview}</p>}
        {state.saved &&
          dirty &&
          state.draft.items.some(
            (old) => !items.some((item) => item.decisionId === old.decisionId),
          ) && <p>{m.meetingReplace}</p>}
        {!items.length && <p>{m.meetingNoTopics}</p>}
        <ol>
          {items.map((item, i) => {
            const n = number(i + 1),
              locked = state.blocked.includes(item.decisionId);
            return (
              <li key={item.decisionId}>
                {locked && <p role="alert">{m.meetingBlocked}</p>}
                {(["topic", "question"] as const).map((field) => (
                  <label key={field}>
                    {field === "topic" ? m.meetingTopic : m.meetingQuestion} {n}
                    <textarea
                      rows={field === "topic" ? 2 : 3}
                      disabled={pending || locked}
                      value={item[field]}
                      onChange={(e) =>
                        change({
                          ...draft,
                          items: items.map((t, j) =>
                            i === j ? { ...t, [field]: e.target.value } : t,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
                <div className={styles.actions}>
                  <button
                    type="button"
                    disabled={pending || !i}
                    aria-label={m.meetingUp.replace("{n}", n)}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={pending || i === items.length - 1}
                    aria-label={m.meetingDown.replace("{n}", n)}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => move(i, 0)}
                  >
                    {m.removeTopic} {n}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      <div className={styles.notes}>
        <h2>{m.meetingPrompt}</h2>
        <label>
          {m.meetingMemo}
          <textarea
            rows={7}
            value={memo}
            disabled={pending}
            onChange={(e) => change({ ...draft, memo: e.target.value })}
          />
        </label>
        <small>{m.meetingOnly}</small>
        <output>
          {pending
            ? m.meetingPending
            : dirty
              ? m.meetingUnsaved
              : state.saved
                ? m.meetingSaved
                : m.meetingDraft}
        </output>
        {error && (
          <p role="alert">
            {error === "conflict" ? m.meetingConflict : m.meetingFailed}
          </p>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            disabled={
              pending ||
              !valid ||
              error === "conflict" ||
              (!dirty && !state.needsReview)
            }
            onClick={() =>
              commit({
                ...stamp,
                op: "save",
                memo,
                items: items.map(({ decisionId, topic, question }) => ({
                  decisionId,
                  topic,
                  question,
                })),
              })
            }
          >
            {items.length ? m.meetingSave : m.meetingNoteSave}
          </button>
          {(dirty || error) && (
            <button
              type="button"
              disabled={pending}
              onClick={() => refresh(reload + 1)}
            >
              {m.meetingDiscard}
            </button>
          )}
          {state.saved &&
            !dirty &&
            !error &&
            (confirm ? (
              <>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => commit({ ...stamp, op: "discard" })}
                >
                  {m.meetingConfirm}
                </button>
                <button type="button" onClick={() => ask(false)}>
                  {m.meetingCancel}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={pending}
                onClick={() => ask(true)}
              >
                {m.meetingDelete}
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
