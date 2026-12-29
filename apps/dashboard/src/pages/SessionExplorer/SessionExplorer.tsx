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
function date(time: number | null) {
  return time === null
    ? "Unknown date"
    : new Date(time).toISOString().slice(0, 10);
}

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
    <section
      ref={section}
      className={styles.explorer}
      aria-label="Search sessions"
    >
      {filters.dateMode === "activity" && (
        <p className="context">Dates match any event in the session.</p>
      )}
      <div className={styles.filters}>
        <label>
          Keyword
          <input
            type="search"
            placeholder="Search sessions"
            value={filters.keyword ?? ""}
            onChange={(e) =>
              filter({ ...filters, keyword: e.target.value || undefined })
            }
          />
        </label>
        <label>
          Provider
          <select
            value={filters.provider ?? ""}
            onChange={(e) =>
              filter({
                ...filters,
                provider: (e.target.value as Filters["provider"]) || undefined,
              })
            }
          >
            <option value="">All providers</option>
            <option value="codex">Codex</option>
            <option value="claude">Claude Code</option>
          </select>
        </label>
        <label>
          From (UTC)
          <input
            type="date"
            value={filters.from ?? ""}
            onChange={(e) =>
              filter({ ...filters, from: e.target.value || undefined })
            }
          />
        </label>
        <label>
          Through (UTC)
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
        <p role="alert">Choose a start date on or before the end date.</p>
      ) : result === "loading" ? (
        <output>Searching…</output>
      ) : result === "failed" ? (
        <p role="alert">
          Search failed.{" "}
          <button type="button" onClick={() => change({ ...request })}>
            Retry search
          </button>
        </p>
      ) : result === "stale" ? (
        <p role="alert">
          The index changed.{" "}
          <button type="button" onClick={() => filter(filters)}>
            Restart search
          </button>
        </p>
      ) : (
        <>
          {result.partial && (
            <p role="alert">
              Some sessions are unavailable.{" "}
              <button type="button" onClick={() => filter(filters)}>
                Refresh results
              </button>
            </p>
          )}
          {!result.items.length && !result.partial && (
            <>
              <output>No matching sessions.</output>
              <button type="button" onClick={() => filter({})}>
                Clear filters
              </button>
            </>
          )}
          {!!result.items.length && (
            <>
              <output>
                {result.items.length}{" "}
                {result.items.length === 1 ? "session" : "sessions"} on this
                page
              </output>
              <ul aria-label="Sessions">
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
                      <span>
                        {row.count} {row.count === 1 ? "event" : "events"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {(pages.length > 1 || result.cursor !== null) && (
            <nav aria-label="Search pages">
              <button
                type="button"
                disabled={pages.length === 1}
                onClick={() =>
                  change({ filters, pages: pages.slice(0, -1) }, true)
                }
              >
                Previous page
              </button>
              <span>Page {pages.length}</span>
              <button
                type="button"
                disabled={result.cursor === null}
                onClick={() => {
                  if (result.cursor !== null)
                    change({ filters, pages: [...pages, result.cursor] }, true);
                }}
              >
                Next page
              </button>
            </nav>
          )}
          {selected && (
            <output>
              Selected {names[selected.provider]} · {selected.id} · Revision{" "}
              {selected.revision} · Latest activity{" "}
              {date(selected.lastActivity)}
            </output>
          )}
        </>
      )}
    </section>
  );
}
