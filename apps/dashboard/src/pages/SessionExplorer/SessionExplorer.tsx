import { useLocale } from "../../locale.js";
import { SessionDetail, type Detail } from "../../timeline.js";
import type {
  SessionQuery,
  SessionSearch,
  SessionPage,
  SessionRow,
} from "@trace-internal/sdk";
import {
  useCallback,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
} from "react";
import styles from "./SessionExplorer.module.scss";

type Filters = Omit<SessionQuery, "cursor" | "limit">;
type Request = { filters: Filters; pages: (string | undefined)[] };
const initial: Request = { filters: {}, pages: [undefined] };
const names = { claude: "Claude Code", codex: "Codex" };
export type SessionExplorerProps = {
  search: SessionSearch;
  detail?: Detail;
  initialFilters?: Filters;
};
export function SessionExplorer({
  search,
  detail,
  initialFilters,
}: SessionExplorerProps) {
  const { m, date: formatDate, eventLabel, pageCount } = useLocale();
  function date(time: number | null) {
    return time === null
      ? m.unknownDate
      : formatDate(new Date(time).toISOString().slice(0, 10));
  }

  const [request, setRequest] = useState<Request>(() => ({
    ...initial,
    filters: initialFilters ?? {},
  }));
  const { filters, pages } = request;
  const [result, show] = useState<SessionPage | "loading" | "failed" | "stale">(
    "loading",
  );
  const [selected, select] = useState<SessionRow>();
  const [opened, open] = useState(false);
  const restore = useRef<{ index: number; top: number } | undefined>(undefined);
  const close = useCallback(() => open(false), []);
  const section = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!opened && restore.current) {
      const { index, top } = restore.current;
      section.current
        ?.querySelectorAll<HTMLButtonElement>("li button")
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
  useEffect(() => {
    if (invalid) return;
    let active = true;
    const cursor = request.pages.at(-1);
    search({ ...request.filters, limit: 25, ...(cursor ? { cursor } : {}) })
      .then((response) => {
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
  }, [request, invalid, search]);
  useEffect(() => {
    if (focusPage.current && typeof result !== "string") {
      first.current?.focus();
      focusPage.current = false;
    }
  }, [result]);

  if (opened && selected && detail)
    return (
      <SessionDetail sessionKey={selected} detail={detail} close={close} />
    );
  return (
    <section ref={section} className={styles.explorer} aria-label={m.search}>
      {filters.dateMode === "activity" && (
        <p className="context">{m.anyEvent}</p>
      )}
      <div className={styles.filters}>
        <label>
          {m.keyword}
          <input
            type="search"
            placeholder={m.search}
            value={filters.keyword ?? ""}
            onChange={(e) =>
              filter({ ...filters, keyword: e.target.value || undefined })
            }
          />
        </label>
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
      </div>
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
          <button type="button" onClick={() => filter(filters)}>
            {m.restart}
          </button>
        </p>
      ) : (
        <>
          {result.partial && (
            <p role="alert">
              {m.partial}{" "}
              <button type="button" onClick={() => filter(filters)}>
                {m.refresh}
              </button>
            </p>
          )}
          {!result.items.length && !result.partial && (
            <>
              <output>{m.noMatches}</output>
              <button type="button" onClick={() => filter({})}>
                {m.clear}
              </button>
            </>
          )}
          {!!result.items.length && (
            <>
              <output>{pageCount(result.items.length)}</output>
              <ul aria-label={m.sessions}>
                {result.items.map((row, i) => (
                  <li
                    key={JSON.stringify([row.provider, row.id, row.revision])}
                  >
                    <button
                      ref={i === 0 ? first : undefined}
                      type="button"
                      aria-pressed={selected === row}
                      onClick={() => {
                        select(row);
                        if (detail) {
                          restore.current = { index: i, top: window.scrollY };
                          open(true);
                        }
                      }}
                    >
                      <strong>{row.id}</strong>
                      <span>{names[row.provider]}</span>
                      <span>{date(row.startedAt)}</span>
                      <span>{eventLabel(row.count)}</span>
                    </button>
                  </li>
                ))}
              </ul>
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
          {selected && (
            <output>
              {m.selected} {names[selected.provider]} · {selected.id} ·{" "}
              {m.revision} {selected.revision} · {m.latest}{" "}
              {date(selected.lastActivity)}
            </output>
          )}
        </>
      )}
    </section>
  );
}
