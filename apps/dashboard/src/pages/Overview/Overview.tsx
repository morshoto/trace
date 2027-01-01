import { safeDirectory, sessionTitle } from "../../session-title.js";
import { useLocale } from "../../locale.js";
import type { SessionStats, StatsFilters } from "@trace-internal/sdk";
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
  open: (next: StatsFilters & { hour?: number; directory?: string }) => void;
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
  const { m, locale, date, eventLabel, number } = useLocale();
  const [result, setResult] = useState<
    SessionStats | "loading" | "failed" | "stale"
  >("loading");
  const [choices, setChoices] = useState<{ key: string; label: string }[]>([]);
  const [selected, select] = useState<SessionStats["recent"][number]>();
  const close = useCallback(() => select(undefined), []);
  const restore = useRef<{ index: number; top: number } | undefined>(undefined);
  const [source, setSource] = useState({ stats, detail, filters });
  if (
    source.stats !== stats ||
    source.detail !== detail ||
    source.filters !== filters
  ) {
    if (source.stats !== stats || source.detail !== detail) {
      select(undefined);
      restore.current = undefined;
    }
    setSource({ stats, detail, filters });
    setResult("loading");
    if (source.stats !== stats || source.filters.provider !== filters.provider)
      setChoices([]);
  }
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
    const { stats, filters } = source;
    stats({ ...filters, facets: true })
      .then((r) => {
        if (!current) return;
        const scope = r.ok && r.value.workspace;
        const keys = new Set(scope ? scope.directories.map((d) => d.key) : []);
        if (
          scope &&
          (scope.fromDate !== (filters.from ?? null) ||
            scope.toDate !== (filters.to ?? null) ||
            scope.timezone !== "UTC" ||
            (filters.directory &&
              scope.directories.some((d) => d.key !== filters.directory)) ||
            scope.hours.some((h) => !keys.has(h.directory)) ||
            (filters.provider &&
              scope.directories.some((d) =>
                d.sessions.some((k) => k.provider !== filters.provider),
              )))
        )
          return setResult("failed");
        if (scope && (!filters.directory || scope.directories.length))
          setChoices((previous) =>
            filters.directory &&
            previous.some((d) => d.key === filters.directory)
              ? previous
              : scope.directories.map((d) => ({
                  key: d.key,
                  label: directoryLabel(d, ""),
                })),
          );
        setResult(r.ok ? r.value : r.error === "stale" ? "stale" : "failed");
      })
      .catch(() => {
        if (current) setResult("failed");
      });
    return () => {
      current = false;
    };
  }, [source, invalid]);
  function apply(next: StatsFilters) {
    setResult("loading");
    change(Object.fromEntries(Object.entries(next).filter(([, v]) => v)));
  }
  const coverage = typeof result === "string" ? undefined : result.coverage;
  const unavailable = coverage && coverage.indexed > 0 && !coverage.available;
  if (selected)
    return (
      <div className={styles.recentDetail}>
        <SessionDetail
          onDirectory={(directory) => open({ ...filters, directory })}
          sessionTitle={sessionTitle(selected, locale, m.untitledSession)}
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
          {m.directory}
          <select
            value={filters.directory ?? ""}
            onChange={(e) => apply({ ...filters, directory: e.target.value })}
          >
            <option value="">{m.allDirectories}</option>
            {filters.directory &&
              !choices.some((d) => d.key === filters.directory) && (
                <option value={filters.directory}>{m.unknown}</option>
              )}
            {choices.map((d) => (
              <option key={d.key} value={d.key}>
                {safeDirectory(d, m.unknown)}
              </option>
            ))}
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
        <button
          type="button"
          disabled={invalid || result === "loading"}
          onClick={() => {
            setResult("loading");
            setSource({ stats, detail, filters });
          }}
        >
          {m.refresh}
        </button>
        <button type="button" onClick={() => apply({})}>
          {m.clear}
        </button>
      </div>
      {coverage && (coverage.unavailable > 0 || coverage.partial > 0) && (
        <p role="alert" className={styles.warning}>
          {m.indexCoverage(
            number(coverage.available),
            number(coverage.indexed),
            number(coverage.unavailable),
            number(coverage.partial),
          )}
          {unavailable && " " + m.repairIndex}
        </p>
      )}
      {invalid ? (
        <p role="alert">{m.invalidRange}</p>
      ) : result === "loading" ? (
        <output>{m.loadingActivity}</output>
      ) : result === "stale" ? (
        <p role="alert">{m.staleIndex}</p>
      ) : result === "failed" ? (
        <p role="alert">{m.unavailable}</p>
      ) : unavailable ? null : (
        <>
          {result.sessions ? (
            <>
              {result.workspace && (
                <DirectoryActivity
                  data={result.workspace}
                  coverage={result.executionCoverage}
                  open={(facet) => open({ ...filters, ...facet })}
                />
              )}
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
                      <RecentTitle row={row} />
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
          <ActivityChart
            label={m.daily}
            sessions={result.sessions}
            unknown={result.unknownDates}
            days={result.daily.map((d) => [d.date, d.events])}
            stats={result}
            open={(date) => open({ ...filters, from: date, to: date })}
          />
        </>
      )}
    </section>
  );
}

function RecentTitle({ row }: { row: SessionStats["recent"][number] }) {
  const { m, locale } = useLocale();
  const title = sessionTitle(row, locale, m.untitledSession);
  return (
    <div className={styles.title}>
      <strong>{title}</strong>
      {row.labelSource === "derived" && title === row.label?.trim() && (
        <span>{m.derived}</span>
      )}
      {row.directory && (
        <span>{safeDirectory(row.directory, m.unknown, row.id)}</span>
      )}
      <span>
        {m.revision} {row.revision}
      </span>
    </div>
  );
}
type Workspace = NonNullable<SessionStats["workspace"]>;
function directoryLabel(d: Workspace["directories"][number], fallback: string) {
  if (d.sessions.some((session) => session.id === d.label.trim()))
    return fallback;
  return safeDirectory(d, fallback);
}

function DirectoryActivity({
  data,
  coverage,
  open,
}: {
  data: Workspace;
  coverage: SessionStats["executionCoverage"];
  open: (facet: { hour: number } | { directory: string }) => void;
}) {
  const { m, date, number } = useLocale();
  const [hint, setHint] = useState("");
  const dirs = data.directories.map((d, i) => ({
    ...d,
    name: directoryLabel(d, m.unknown),
    color:
      "light-dark(hsl(" +
      ((161 + i * 137.508) % 360) +
      " 56% 35%), hsl(" +
      ((161 + i * 137.508) % 360) +
      " 60% 69%))",
  }));
  const byKey = new Map(dirs.map((d) => [d.key, d]));
  const groups = Array.from({ length: 24 }, (_, hour) => {
    const parts = data.hours
      .filter((h) => h.hour === hour && h.count > 0)
      .flatMap((h) => {
        const dir = byKey.get(h.directory);
        return dir ? [{ ...h, dir }] : [];
      });
    return { hour, parts, total: parts.reduce((n, p) => n + p.count, 0) };
  }).filter((h) => h.total > 0);
  const peak = Math.max(...groups.map((g) => g.total), 1);
  const total = groups.reduce((n, g) => n + g.total, 0);
  const output = dirs.reduce((n, d) => n + (d.output ?? 0), 0);
  const shares = dirs
    .filter((d) => d.output)
    .map((d) => ({ ...d, percent: (100 * (d.output ?? 0)) / output }));
  let start = 0;
  function percentage(n: number) {
    const part = (100 * n) / output;
    if (part > 0 && part < 0.1) return "<0.1%";
    if (part < 100 && part > 99.9) return ">99.9%";
    return number(Math.round(part * 10) / 10) + "%";
  }
  const status = (s: typeof coverage) =>
    s === "complete"
      ? m.completeCoverage
      : s === "partial"
        ? m.incomplete
        : m.unknown;
  const range =
    !data.fromDate && !data.toDate
      ? m.allDates
      : (data.fromDate ? date(data.fromDate) : m.rangeStart) +
        " – " +
        (data.toDate ? date(data.toDate) : m.rangeEnd);
  const known = dirs.some((d) => d.output !== null);
  const period = (hour: number) => String(hour).padStart(2, "0") + ":00 UTC";
  return (
    <>
      <div className={styles.panels}>
        <section aria-label={m.hourly}>
          <h2>{m.hourly}</h2>
          <p className={styles.scope}>
            {range} · UTC · {m.chartHelp}
          </p>
          {coverage === "unknown" || !coverage ? (
            <p>{m.noExecutions}</p>
          ) : (
            <>
              <p>
                {number(total)} · {status(coverage)}
              </p>
              {!groups.length ? (
                <p>{m.zeroExecutions}</p>
              ) : (
                <>
                  <div className={styles.chart}>
                    {groups.map(({ hour, parts, total }) => {
                      const summary = parts
                        .map((p) => p.dir.name + " " + number(p.count))
                        .join(", ");
                      return (
                        <button
                          type="button"
                          key={hour}
                          onClick={() => open({ hour })}
                          aria-label={
                            period(hour) +
                            ", " +
                            m.executionLabel(total) +
                            ", " +
                            summary
                          }
                          onFocus={() =>
                            setHint(period(hour) + " · " + summary)
                          }
                          onBlur={() => setHint("")}
                          onMouseEnter={() =>
                            setHint(period(hour) + " · " + summary)
                          }
                          onMouseLeave={() => setHint("")}
                          title={summary}
                        >
                          <span>{period(hour).slice(0, 5)}</span>
                          <span className={styles.track}>
                            {parts.map((p) => (
                              <i
                                key={p.directory}
                                style={{
                                  background: p.dir.color,
                                  width: (p.count / peak) * 100 + "%",
                                }}
                              />
                            ))}
                          </span>
                          <b>{number(total)}</b>
                        </button>
                      );
                    })}
                  </div>
                  <div className={styles.hint}>{hint}</div>
                  <details>
                    <summary>{m.breakdown}</summary>
                    {groups.map(({ hour, parts }) => (
                      <p key={hour}>
                        <b>{period(hour)}</b> ·{" "}
                        {parts
                          .map((p) => p.dir.name + " " + number(p.count))
                          .join(", ")}
                      </p>
                    ))}
                  </details>
                </>
              )}
            </>
          )}
        </section>
        <section aria-label={m.outputByFolder}>
          <h2>{m.outputByFolder}</h2>
          <p>
            {known
              ? number(output) +
                " · " +
                (dirs.every((d) => d.coverage === "complete")
                  ? m.completeCoverage
                  : m.incomplete)
              : m.unknown}
          </p>
          <div className={styles.distribution}>
            {output > 0 && (
              <figure>
                <svg
                  viewBox="0 0 100 100"
                  role="img"
                  aria-label={m.recordedShare}
                >
                  <title>{m.recordedShare}</title>
                  {shares.map((d) => {
                    const offset = start;
                    start += d.percent;
                    return (
                      <circle
                        key={d.key}
                        cx="50"
                        cy="50"
                        r="40"
                        pathLength="100"
                        fill="none"
                        stroke={d.color}
                        strokeWidth="16"
                        strokeDasharray={d.percent + " " + (100 - d.percent)}
                        strokeDashoffset={-offset}
                        transform="rotate(-90 50 50)"
                      />
                    );
                  })}
                </svg>
                <figcaption>{m.recordedShare}</figcaption>
              </figure>
            )}
            <div className={styles.legend}>
              {dirs.map((d) => (
                <button
                  type="button"
                  key={d.key}
                  onClick={() => open({ directory: d.key })}
                >
                  <i style={{ background: d.color }} />
                  <span>{d.name}</span>
                  <b>
                    {d.output === null
                      ? m.unknown
                      : number(d.output) +
                        (output > 0 ? " · " + percentage(d.output) : "")}
                    {d.output !== null && d.coverage === "partial" && (
                      <small>{m.incomplete}</small>
                    )}
                  </b>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
