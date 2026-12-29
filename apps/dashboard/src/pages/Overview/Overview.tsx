import { useLocale } from "../../locale.js";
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
  open: (next: StatsFilters & { directory?: string; hour?: number }) => void;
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
  const { m } = useLocale();
  if (indexed) return <IndexedActivity {...indexed} />;
  return (
    <>
      {!local && <Activity samples={samples} />}
      <nav className={styles.actions} aria-label={m.sessionNav}>
        <a href="#explorer">{m.explorer}</a>
        {!local && (
          <>
            {" "}
            · <a href="#session">{m.openSample}</a>
          </>
        )}
      </nav>
    </>
  );
}

function IndexedActivity({ stats, detail, filters, change, open }: Indexed) {
  const { m, date, eventLabel } = useLocale();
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
      <div className={styles.recentDetail}>
        <SessionDetail
          onDirectory={(directory) => open({ ...filters, directory })}
          sessionKey={selected}
          close={close}
          detail={detail}
        />
      </div>
    );
  return (
    <section className={styles.indexed} aria-label={m.workspaceActivity}>
      <div className={styles.filters}>
        <label>
          {m.provider}
          <select
            value={filters.provider ?? ""}
            onChange={(e) =>
              apply({
                ...filters,
                provider: e.target.value as StatsFilters["provider"],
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
            onChange={(e) => apply({ ...filters, from: e.target.value })}
          />
        </label>
        <label>
          {m.through}
          <input
            type="date"
            value={filters.to ?? ""}
            onChange={(e) => apply({ ...filters, to: e.target.value })}
          />
        </label>
        <button type="button" onClick={() => apply({})}>
          {m.clear}
        </button>
      </div>
      {invalid ? (
        <p role="alert">{m.invalidRange}</p>
      ) : result === "loading" ? (
        <output>{m.loadingActivity}</output>
      ) : result === "failed" ? (
        <p role="alert">{m.unavailable}</p>
      ) : (
        <>
          <ActivityChart
            label={m.daily}
            sessions={result.sessions}
            unknown={result.unknownDates}
            days={result.daily.map((d) => [d.date, d.events])}
            stats={result}
            open={(date) => open({ ...filters, from: date, to: date })}
          />
          {result.sessions ? (
            <>
              <div className="preview-title">
                <h2>{m.recent}</h2>
                <button type="button" onClick={() => open(filters)}>
                  {m.viewMatches}
                </button>
              </div>
              <ul ref={list} aria-label={m.recent}>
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
                          ? m.unknownDate
                          : date(
                              new Date(row.lastActivity)
                                .toISOString()
                                .slice(0, 10),
                            )}
                      </span>
                      <span>{eventLabel(row.count, true)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <output>
              {Object.keys(filters).length ? m.noMatches : m.noIndex}
            </output>
          )}
        </>
      )}
    </section>
  );
}
