import { safeDirectory, sessionTitle } from "../../session-title.js";
import { useLocale } from "../../locale.js";
import { SessionDetail, type Detail, matches } from "../../timeline.js";
import type {
  Answer,
  SessionQuery,
  SessionSearch,
  SessionPage,
  Key,
} from "@trace-internal/sdk";
import {
  useCallback,
  useMemo,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
} from "react";
import styles from "./SessionExplorer.module.scss";

type Row = SessionPage["items"][number];
type Filters = Omit<SessionQuery, "cursor" | "limit">;
type Request = { filters: Filters; pages: (string | undefined)[] };
const initial: Request = { filters: {}, pages: [undefined] };
const names = { claude: "Claude Code", codex: "Codex" };
export type SessionExplorerProps = {
  facets?: boolean;
  search: SessionSearch;
  detail?: Detail;
  initialFilters?: Filters;
  memory?: { current?: { request: Request; key?: Key } };
};
export function SessionExplorer({
  search,
  detail: readDetail,
  initialFilters,
  memory,
  facets = false,
}: SessionExplorerProps) {
  // A pointer can start a preview just before the click opens that replay.
  // Reuse only the in-flight read from this client, never a settled payload.
  const detail = useMemo<Detail | undefined>(() => {
    if (!readDetail) return;
    let pending: { key: Key; result: ReturnType<Detail> } | undefined;
    return (key) => {
      if (
        pending &&
        pending.key.provider === key.provider &&
        pending.key.id === key.id &&
        pending.key.revision === key.revision
      )
        return pending.result;
      const result = readDetail(key).finally(() => {
        if (pending?.result === result) pending = undefined;
      });
      pending = { key, result };
      return result;
    };
  }, [readDetail]);
  const {
    m,
    locale,
    date: formatDate,
    eventLabel,
    pageCount,
    number,
  } = useLocale();
  function date(time: number | null) {
    return time === null
      ? m.unknownDate
      : formatDate(new Date(time).toISOString().slice(0, 10));
  }

  const [request, setRequest] = useState<Request>(
    () =>
      memory?.current?.request ?? {
        ...initial,
        filters: initialFilters ?? {},
      },
  );
  const { filters, pages } = request;
  const [result, show] = useState<SessionPage | "loading" | "failed" | "stale">(
    "loading",
  );
  const [selected, select] = useState<Row>();
  // Only restore a preview after revalidating the exact revision in this page.
  const pendingKey = useRef(memory?.current?.key);
  useLayoutEffect(() => {
    if (memory)
      memory.current = {
        request,
        key: selected
          ? {
              provider: selected.provider,
              id: selected.id,
              revision: selected.revision,
            }
          : result === "loading"
            ? pendingKey.current
            : undefined,
      };
  }, [memory, request, selected, result]);
  const [directories, setDirectories] = useState<SessionPage["directories"]>(
    [],
  );
  const [expanded, setExpanded] = useState(false);
  const preview = useRef<HTMLElement>(null);
  const openPreview = useRef<HTMLButtonElement>(null);
  const focusPreview = useRef(false);
  function directory(row: Row) {
    return row.directory
      ? safeDirectory(row.directory, m.unknown, row.id)
      : m.missingDirectory;
  }
  function title(row: Row) {
    return sessionTitle(row, locale, m.untitledSession);
  }
  function highlight(row: Row) {
    if (facets && !preview.current?.contains(document.activeElement))
      select(row);
  }
  function inspect(row: Row, index: number, fromPreview = false) {
    select(row);
    if (detail) {
      restore.current = { index, top: window.scrollY, fromPreview };
      open(true);
    }
  }
  function focus(row: Row) {
    if (selected === row) openPreview.current?.focus();
    else {
      focusPreview.current = true;
      select(row);
    }
  }
  useLayoutEffect(() => {
    if (selected && focusPreview.current) {
      focusPreview.current = false;
      openPreview.current?.focus();
    }
  }, [selected]);

  const [opened, open] = useState(false);
  const restore = useRef<
    { index: number; top: number; fromPreview: boolean } | undefined
  >(undefined);
  const close = useCallback(() => open(false), []);
  const section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!opened && restore.current) {
      const { index, top, fromPreview } = restore.current;
      if (fromPreview) openPreview.current?.focus({ preventScroll: true });
      else
        section.current
          ?.querySelectorAll<HTMLButtonElement>("li button:first-child")
          [index]?.focus({ preventScroll: true });
      window.scrollTo(0, top);
      restore.current = undefined;
    }
  }, [opened]);
  const first = useRef<HTMLButtonElement>(null);
  const focusPage = useRef(false);
  const invalid = Boolean(
    filters.from && filters.to && filters.from > filters.to,
  );
  function change(next: Request, focus = false) {
    pendingKey.current = undefined;
    focusPage.current = focus;
    select(undefined);
    show("loading");
    setRequest(next);
  }
  function filter(next: Filters) {
    const filters = Object.fromEntries(
      Object.entries(next).filter(([, value]) => value !== undefined),
    );
    change({ filters, pages: [undefined] });
  }
  // Discard the previous page before querying a replacement workspace. A
  // passive effect would briefly send its opaque cursor to the new client.
  const [scope, bind] = useState({ search, detail, facets });
  if (
    scope.search !== search ||
    scope.detail !== detail ||
    scope.facets !== facets
  ) {
    pendingKey.current = undefined;
    bind({ search, detail, facets });
    setRequest({ ...initial, filters: initialFilters ?? {} });
    select(undefined);
    setDirectories([]);
    show("loading");
    open(false);
  }
  useEffect(() => {
    if (invalid) return;
    let active = true;
    const cursor = request.pages.at(-1);
    search({
      ...request.filters,
      ...(facets ? { facets: true } : {}),
      limit: 25,
      ...(cursor ? { cursor } : {}),
    })
      .then((response) => {
        if (active && response.ok) {
          const ids = new Set(response.value.items.map((row) => row.id));
          setDirectories(
            (response.value.directories ?? []).map((entry) =>
              ids.has(entry.label.trim()) ? { ...entry, label: "" } : entry,
            ),
          );
          const key = pendingKey.current;
          if (key) {
            pendingKey.current = undefined;
            select(
              response.value.items.find(
                (row) =>
                  row.provider === key.provider &&
                  row.id === key.id &&
                  row.revision === key.revision,
              ),
            );
          }
        }
        if (active)
          show(
            response.ok
              ? response.value
              : response.error === "stale"
                ? "stale"
                : "failed",
          );
      })
      .catch(() => {
        if (active) show("failed");
      });
    return () => {
      active = false;
    };
  }, [request, invalid, search, facets]);
  useEffect(() => {
    if (focusPage.current && typeof result !== "string") {
      first.current?.focus();
      focusPage.current = false;
    }
  }, [result]);

  if (opened && selected && detail)
    return (
      <SessionDetail
        onDirectory={
          facets
            ? (directory) => {
                restore.current = undefined;
                close();
                change(
                  { filters: { ...filters, directory }, pages: [undefined] },
                  true,
                );
              }
            : undefined
        }
        sessionTitle={title(selected)}
        sessionKey={selected}
        detail={detail}
        close={close}
      />
    );
  return (
    <section ref={section} className={styles.explorer} aria-label={m.search}>
      <Toolbar
        expanded={expanded}
        setExpanded={setExpanded}
        facets={facets}
        filters={filters}
        filter={filter}
        directories={directories ?? []}
      />
      {invalid ? (
        <p role="alert">{m.invalidRange}</p>
      ) : result === "loading" ? (
        <output>{m.searching}</output>
      ) : result === "failed" ? (
        <p role="alert">
          {m.failedSearch}{" "}
          <button type="button" onClick={() => change({ ...request })}>
            {m.retry}
          </button>
        </p>
      ) : result === "stale" ? (
        <p role="alert">
          {m.changed}{" "}
          {pages.length > 1 ? (
            <button type="button" onClick={() => filter(filters)}>
              {m.restart}
            </button>
          ) : (
            m.reopenDashboard
          )}
        </p>
      ) : (
        <>
          {result.coverage && (
            <output className={styles.counts}>
              {m.resultCounts(
                number(result.coverage.indexed),
                number(result.coverage.available),
                number(result.coverage.matched),
                number(result.items.length),
              )}
            </output>
          )}
          {result.partial && (
            <p className={styles.partial} role="alert">
              {result.coverage && !result.coverage.unavailable
                ? m.incompleteRecords
                : m.partial}{" "}
              <button type="button" onClick={() => filter(filters)}>
                {m.refresh}
              </button>
            </p>
          )}
          {!result.items.length && !result.partial && (
            <>
              <output>{m.noMatches}</output>
              {!facets && (
                <button type="button" onClick={() => filter({})}>
                  {m.clear}
                </button>
              )}
            </>
          )}
          {!!result.items.length && (
            <>
              {!result.coverage && (
                <output>{pageCount(result.items.length)}</output>
              )}
              <div className={facets ? styles.results : undefined}>
                <ul aria-label={m.sessions}>
                  {result.items.map((row, i) => (
                    <li
                      key={JSON.stringify([row.provider, row.id, row.revision])}
                    >
                      <button
                        ref={i === 0 ? first : undefined}
                        type="button"
                        aria-pressed={selected === row}
                        aria-keyshortcuts={
                          facets && detail ? "ArrowRight" : undefined
                        }
                        onFocus={() => highlight(row)}
                        onKeyDown={(e) => {
                          if (facets && detail && e.key === "ArrowRight") {
                            e.preventDefault();
                            focus(row);
                          }
                        }}
                        onPointerEnter={(e) => {
                          if (e.pointerType === "mouse") highlight(row);
                        }}
                        onClick={() => inspect(row, i)}
                      >
                        <strong>{title(row)}</strong>
                        {facets &&
                          row.labelSource === "derived" &&
                          title(row) === row.label?.trim() && (
                            <span className={styles.derived}>{m.derived}</span>
                          )}
                        {facets && <span>{directory(row)}</span>}
                        <span>{names[row.provider]}</span>
                        <span>{date(row.startedAt)}</span>
                        <span>{eventLabel(row.count)}</span>
                        {facets && (
                          <span>
                            {row.executionCount == null
                              ? m.executions + " · " + m.unknown
                              : m.executionLabel(row.executionCount)}
                          </span>
                        )}
                      </button>
                      {facets && detail && (
                        <button
                          type="button"
                          className={styles.peek}
                          aria-label={m.previewRow + " " + (i + 1)}
                          onFocus={() => highlight(row)}
                          onClick={() => focus(row)}
                        >
                          {m.preview}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                {facets && (
                  <aside
                    className={styles.preview}
                    aria-label={m.previewTitle}
                    ref={preview}
                  >
                    <p>{m.previewTitle}</p>
                    {selected ? (
                      <>
                        <h2>{title(selected)}</h2>
                        {selected.labelSource === "derived" &&
                          title(selected) === selected.label?.trim() && (
                            <p>{m.derived}</p>
                          )}
                        {detail && (
                          <button
                            ref={openPreview}
                            onKeyDown={(e) => {
                              if (e.key === "Escape" || e.key === "ArrowLeft") {
                                e.preventDefault();
                                section.current
                                  ?.querySelector<HTMLButtonElement>(
                                    "li button[aria-pressed=true]",
                                  )
                                  ?.focus();
                              }
                            }}
                            type="button"
                            onClick={() =>
                              inspect(
                                selected,
                                result.items.indexOf(selected),
                                true,
                              )
                            }
                          >
                            {m.openSession}
                          </button>
                        )}
                        {detail && (
                          <Excerpt
                            key={JSON.stringify([
                              selected.provider,
                              selected.id,
                              selected.revision,
                            ])}
                            row={selected}
                            detail={detail}
                          />
                        )}
                        <p>
                          {names[selected.provider]} · {m.revision}{" "}
                          {selected.revision}
                        </p>
                        <dl>
                          {[
                            [m.directory, directory(selected)],
                            [m.started, date(selected.startedAt)],
                            [m.latest, date(selected.lastActivity)],
                            [
                              m.executions,
                              selected.executionCount == null
                                ? m.unknown
                                : number(selected.executionCount),
                            ],
                          ].map(([k, v]) => (
                            <div key={k}>
                              <dt>{k}</dt>
                              <dd>{v}</dd>
                            </div>
                          ))}
                        </dl>
                      </>
                    ) : (
                      <p>{m.previewHint}</p>
                    )}
                  </aside>
                )}
              </div>
            </>
          )}
          {(pages.length > 1 || result.cursor !== null) && (
            <nav aria-label={m.pages}>
              <button
                type="button"
                disabled={pages.length === 1}
                onClick={() =>
                  change({ filters, pages: pages.slice(0, -1) }, true)
                }
              >
                {m.previous}
              </button>
              <span>
                {m.page} {pages.length}
              </span>
              <button
                type="button"
                disabled={result.cursor === null}
                onClick={() => {
                  if (result.cursor !== null)
                    change({ filters, pages: [...pages, result.cursor] }, true);
                }}
              >
                {m.next}
              </button>
            </nav>
          )}
          {!facets && selected && (
            <output>
              {m.selected} {names[selected.provider]} · {title(selected)} ·{" "}
              {m.revision} {selected.revision} · {m.latest}{" "}
              {date(selected.lastActivity)}
            </output>
          )}
        </>
      )}
    </section>
  );
}

function Excerpt({ row, detail }: { row: Key; detail: Detail }) {
  const { m } = useLocale();
  const [result, set] = useState<
    { text?: string; goal: boolean; choice?: Answer } | "loading" | "failed"
  >("loading");
  useEffect(() => {
    let active = true;
    const { id, revision, provider } = row;
    const key = { id, revision, provider };
    detail(key)
      .then((r) => {
        if (!active) return;
        if (!r.ok || !matches(key, r.value)) {
          set("failed");
          return;
        }
        const prompt = r.value.log?.events.find(
          (e) =>
            e.agent === null &&
            e.confidence === "observed" &&
            (e.kind === "prompt" || e.kind === "goal") &&
            e.text.trim(),
        );
        const choice = r.value.answers?.find(
          (a) =>
            a.status === "choice" &&
            a.question.agent === null &&
            a.question.confidence === "observed" &&
            a.reply?.agent === null &&
            a.reply.confidence === "observed" &&
            a.selected !== null &&
            a.question.options[a.selected] === a.reply.text,
        );
        set({
          text: prompt?.text,
          goal: prompt?.kind === "goal",
          choice,
        });
      })
      .catch(() => {
        if (active) set("failed");
      });
    return () => {
      active = false;
    };
  }, [row, detail]);
  if (result === "loading") return <p>{m.loadingEvents}</p>;
  if (result === "failed") return <p>{m.previewUnavailable}</p>;
  return (
    <>
      <h3>{result.goal ? m.logGoal : m.logPrompt}</h3>
      {result.text ? (
        <blockquote>{result.text}</blockquote>
      ) : (
        <p>{m.noPrompt}</p>
      )}
      <h3>{m.logChoice}</h3>
      {result.choice ? (
        <>
          <p>{result.choice.question.text}</p>
          <ul className={styles.options}>
            {result.choice.question.options.map((option, index) => (
              <li key={JSON.stringify([index, option])}>
                {result.choice?.selected === index ? (
                  <strong>
                    <span>✓ {m.logChoice} · </span>
                    <bdi>{option}</bdi>
                  </strong>
                ) : (
                  <bdi>{option}</bdi>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>{m.noChoice}</p>
      )}
    </>
  );
}

function Toolbar({
  expanded,
  setExpanded,
  facets,
  filters,
  filter,
  directories,
}: {
  facets: boolean;
  filters: Filters;
  filter: (v: Filters) => void;
  expanded: boolean;
  setExpanded: (open: boolean) => void;
  directories: NonNullable<SessionPage["directories"]>;
}) {
  const { m } = useLocale();
  const directoryInput = useRef<HTMLSelectElement>(null);
  const [draft, setDraft] = useState<string>();
  const composing = useRef(false);
  const advanced = (
    <>
      <label>
        {m.provider}
        <select
          value={filters.provider ?? ""}
          onChange={(e) =>
            filter({
              ...filters,
              provider: (e.target.value as Filters["provider"]) || undefined,
            })
          }
        >
          <option value="">{m.allProviders}</option>
          <option value="codex">Codex</option>
          <option value="claude">Claude Code</option>
        </select>
      </label>
      <label>
        {m.from}
        <input
          type="date"
          value={filters.from ?? ""}
          onChange={(e) =>
            filter({ ...filters, from: e.target.value || undefined })
          }
        />
      </label>
      <label>
        {m.through}
        <input
          type="date"
          value={filters.to ?? ""}
          onChange={(e) =>
            filter({ ...filters, to: e.target.value || undefined })
          }
        />
      </label>
    </>
  );
  const conditions = [
    ["keyword", filters.keyword],
    ["provider", filters.provider && names[filters.provider]],
    ["from", filters.from && m.from + " " + filters.from],
    ["to", filters.to && m.through + " " + filters.to],
  ] as const;
  return (
    <>
      {filters.dateMode === "activity" && (
        <p className="context">{m.anyEvent}</p>
      )}
      <div className={facets ? styles.toolbar : styles.filters}>
        <label>
          {facets && (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="10" cy="10" r="7" />
              <path d="m15 15 6 6" />
            </svg>
          )}{" "}
          {m.keyword}
          <input
            type="search"
            placeholder={m.search}
            value={draft ?? filters.keyword ?? ""}
            onCompositionStart={(e) => {
              composing.current = true;
              setDraft(e.currentTarget.value);
            }}
            onCompositionEnd={(e) => {
              composing.current = false;
              setDraft(undefined);
              filter({
                ...filters,
                keyword: e.currentTarget.value || undefined,
              });
            }}
            onChange={(e) => {
              if (composing.current) setDraft(e.target.value);
              else filter({ ...filters, keyword: e.target.value || undefined });
            }}
          />
        </label>
        {facets && (
          <label>
            {m.directory}
            <select
              ref={directoryInput}
              value={filters.directory ?? ""}
              onChange={(e) =>
                filter({ ...filters, directory: e.target.value || undefined })
              }
            >
              <option value="">{m.allDirectories}</option>
              {filters.directory &&
                !directories?.some((d) => d.key === filters.directory) && (
                  <option value={filters.directory}>{m.unknown}</option>
                )}
              {directories?.map((d) => (
                <option key={d.key} value={d.key}>
                  {safeDirectory(d, m.unknown)}
                </option>
              ))}
            </select>
          </label>
        )}
        {facets ? (
          <details
            className={styles.advanced}
            open={expanded}
            onToggle={(event) => setExpanded(event.currentTarget.open)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing)
                return;
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.open = false;
              setExpanded(false);
              event.currentTarget.querySelector("summary")?.focus();
            }}
          >
            <summary>{m.advancedFilters}</summary>
            <div>{advanced}</div>
          </details>
        ) : (
          advanced
        )}
      </div>
      {(filters.directory ||
        filters.hour !== undefined ||
        (facets && conditions.some(([, value]) => value))) && (
        <div className={styles.removable}>
          {facets &&
            conditions.map(
              ([key, value]) =>
                value && (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      filter({ ...filters, [key]: undefined });
                      directoryInput.current?.focus();
                    }}
                  >
                    {m.remove} · {value} ×
                  </button>
                ),
            )}
          {facets && (
            <button
              type="button"
              onClick={() => {
                filter({});
                directoryInput.current?.focus();
              }}
            >
              {m.clear}
            </button>
          )}
          {filters.directory && (
            <button
              type="button"
              onClick={() => {
                filter({ ...filters, directory: undefined });
                directoryInput.current?.focus();
              }}
            >
              {m.remove} ·{" "}
              {filters.directory === "unknown"
                ? m.unknown
                : safeDirectory(
                    directories.find((d) => d.key === filters.directory),
                    m.missingDirectory,
                  )}{" "}
              ×
            </button>
          )}
          {filters.hour !== undefined && (
            <button
              type="button"
              onClick={() => {
                filter({ ...filters, hour: undefined });
                directoryInput.current?.focus();
              }}
            >
              {m.remove} · {String(filters.hour).padStart(2, "0")}:00 UTC ×
            </button>
          )}
        </div>
      )}
    </>
  );
}
