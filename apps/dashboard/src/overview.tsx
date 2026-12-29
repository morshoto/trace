import type {
  Key,
  SessionQuery,
  SessionStats,
  StatsFilters,
} from "@trace-internal/sdk";
import {
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useState,
} from "react";
import type { LocalClient } from "./bridge.js";
import { ActivityChart } from "./activity.js";
import { Explorer } from "./explorer.js";
import { SessionDetail } from "./timeline.js";
import { Shell } from "./shell.js";
import { ThemePicker } from "./theme.js";

type Selection = Omit<SessionQuery, "cursor" | "limit">;
export function LocalWorkspace({ client }: { client: LocalClient }) {
  const [selection, setSelection] = useState<Selection>({});
  const [filters, setFilters] = useState<StatsFilters>({});
  function open(next: Selection) {
    setSelection({ ...next, dateMode: "activity" });
    location.hash = "explorer";
  }
  return (
    <Shell
      local
      settings={<ThemePicker />}
      explorer={<Explorer {...client} initialFilters={selection} />}
      overview={
        <Overview
          stats={client.stats}
          detail={client.detail}
          filters={filters}
          change={setFilters}
          open={open}
        />
      }
    />
  );
}
function Overview({
  stats,
  detail,
  filters,
  change,
  open,
}: {
  stats: LocalClient["stats"];
  detail: LocalClient["detail"];
  filters: StatsFilters;
  change: (filters: StatsFilters) => void;
  open: (next: Selection) => void;
}) {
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
    <section className="explorer indexed" aria-label="Workspace activity">
      <div className="filters">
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
