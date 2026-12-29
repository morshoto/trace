import type { Key, SessionStats, StatsFilters } from "@trace-internal/sdk";
import {
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useState,
} from "react";
import type { LocalClient } from "../../bridge.js";
import { ActivityChart } from "../../activity.js";
import { SessionDetail } from "../../timeline.js";
import type { ComponentProps } from "react";
import { Activity, demo } from "../../activity.js";
import styles from "./Overview.module.scss";

type Indexed = {
  stats: LocalClient["stats"];
  detail: LocalClient["detail"];
  filters: StatsFilters;
  change: (filters: StatsFilters) => void;
  open: (next: StatsFilters) => void;
};
export type OverviewProps = {
  indexed?: Indexed;
  samples?: ComponentProps<typeof Activity>["samples"];
  local?: boolean;
};
export function Overview({
  samples = demo,
  local = false,
  indexed,
}: OverviewProps) {
  if (indexed) return <IndexedActivity {...indexed} />;
  return (
    <>
      {!local && <Activity samples={samples} />}
      <nav className={styles.actions} aria-label="Session navigation">
        <a href="#explorer">Session Explorer</a>
        {!local && (
          <>
            {" "}
            · <a href="#session">Open session sample</a>
          </>
        )}
      </nav>
    </>
  );
}

function IndexedActivity({ stats, detail, filters, change, open }: Indexed) {
  const [result, setResult] = useState<SessionStats | "loading" | "failed">(
    "loading",
  );
  const [selected, select] = useState<Key>();
  const close = useCallback(() => select(undefined), []);
  const restore = useRef<{ index: number; top: number } | undefined>(undefined);
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (!selected && restore.current) {
      const { index, top } = restore.current;
      list.current
        ?.querySelectorAll("button")
        [index]?.focus({ preventScroll: true });
      window.scrollTo(0, top);
      restore.current = undefined;
    }
  }, [selected]);
  const invalid = Boolean(
    filters.from && filters.to && filters.from > filters.to,
  );
  useEffect(() => {
    if (invalid) return;
    let current = true;
    stats(filters)
      .then((r) => {
        if (current) setResult(r.ok ? r.value : "failed");
      })
      .catch(() => {
        if (current) setResult("failed");
      });
    return () => {
      current = false;
    };
  }, [stats, filters, invalid]);
  function apply(next: StatsFilters) {
    setResult("loading");
    change(Object.fromEntries(Object.entries(next).filter(([, v]) => v)));
  }
  if (selected)
    return (
      <SessionDetail sessionKey={selected} close={close} detail={detail} />
    );
  return (
    <section className={styles.indexed} aria-label="Workspace activity">
      <div className={styles.filters}>
        <label>
          Provider
          <select
            value={filters.provider ?? ""}
            onChange={(e) =>
              apply({
                ...filters,
                provider: e.target.value as StatsFilters["provider"],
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
            onChange={(e) => apply({ ...filters, from: e.target.value })}
          />
        </label>
        <label>
          Through (UTC)
          <input
            type="date"
            value={filters.to ?? ""}
            onChange={(e) => apply({ ...filters, to: e.target.value })}
          />
        </label>
        <button type="button" onClick={() => apply({})}>
          Clear filters
        </button>
      </div>
      {invalid ? (
        <p role="alert">Choose a start date on or before the end date.</p>
      ) : result === "loading" ? (
        <output>Loading activity…</output>
      ) : result === "failed" ? (
        <p role="alert">
          Activity unavailable. Sync and reopen this workspace.
        </p>
      ) : (
        <>
          <ActivityChart
            label="Daily activity"
            sessions={result.sessions}
            unknown={result.unknownDates}
            days={result.daily.map((d) => [d.date, d.events])}
            stats={result}
            open={(date) => open({ ...filters, from: date, to: date })}
          />
          {result.sessions ? (
            <>
              <div className="preview-title">
                <h2>Recent sessions</h2>
                <button type="button" onClick={() => open(filters)}>
                  View matching sessions
                </button>
              </div>
              <ul ref={list} aria-label="Recent sessions">
                {result.recent.map((row, index) => (
                  <li key={JSON.stringify([row.provider, row.id])}>
                    <button
                      type="button"
                      onClick={() => {
                        restore.current = { index, top: window.scrollY };
                        select(row);
                      }}
                    >
                      <strong>{row.id}</strong>
                      <span>
                        {row.provider === "codex" ? "Codex" : "Claude Code"}
                      </span>
                      <span>
                        {row.lastActivity === null
                          ? "Unknown date"
                          : new Date(row.lastActivity)
                              .toISOString()
                              .slice(0, 10)}
                      </span>
                      <span>
                        {row.count} total {row.count === 1 ? "event" : "events"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <output>
              {Object.keys(filters).length
                ? "No matching sessions."
                : "No indexed sessions."}
            </output>
          )}
        </>
      )}
    </section>
  );
}
