import { useLocale } from "./locale.js";
import type { SessionStats } from "@trace-internal/sdk";
import { useState } from "react";
import type { Key } from "../../../contracts/v2/client.mjs";
import "./activity.css";

type Observation = { key: Key; events: { time: number | null }[] };
const day = 86400000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
export function summarize(samples: Observation[]) {
  const winners = new Map<string, Observation>();
  const conflicts = new Set<string>();
  for (const observation of samples) {
    const { key, events } = observation;
    const identity = JSON.stringify([key.provider, key.id]);
    const current = winners.get(identity);
    if (!current || key.revision > current.key.revision) {
      winners.set(identity, observation);
      conflicts.delete(identity);
    } else if (
      key.revision === current.key.revision &&
      (events.length !== current.events.length ||
        events.some(({ time }, i) => time !== current.events[i].time))
    ) {
      conflicts.add(identity);
    }
  }
  // Reject conflicting ordered times only if no newer revision superseded them.
  if (conflicts.size)
    throw new Error("Conflicting activity at latest revision");
  const counts = new Map<number, number>();
  let unknown = 0;
  for (const { events } of winners.values()) {
    for (const { time } of events) {
      if (time === null) {
        unknown++;
        continue;
      }
      const date = Math.floor(time / day) * day;
      counts.set(date, (counts.get(date) ?? 0) + 1);
    }
  }
  const dates = [...counts.keys()].sort((a, b) => a - b);
  const days: [string, number][] = [];
  // Only fill short gaps in this preview. Sparse dates can be years apart.
  for (const [index, date] of dates.entries()) {
    const previous = dates[index - 1];
    if (date - previous <= 14 * day) {
      for (let gap = previous + day; gap < date; gap += day)
        days.push([iso(gap), 0]);
    }
    days.push([iso(date), counts.get(date) ?? 0]);
  }
  return { sessions: winners.size, unknown, days };
}

// Invented chart examples are independent of the 22 replay variants.
export const demo: Observation[] = [
  12, 18, 9, 26, 20, 5, 7, 16, 23, 14, 32, 25, 8, 13,
].map((count, i) => ({
  key: { provider: i % 2 ? "claude" : "codex", id: `demo-${i}`, revision: 1 },
  events: Array.from({ length: count }, () => ({
    time: Date.UTC(2026, 5, i + 1),
  })),
}));
demo[0].events.push({ time: null }, { time: null });
export function Activity({
  samples,
  label,
}: {
  samples: Observation[];
  label?: string;
}) {
  const { m } = useLocale();
  return <ActivityChart {...summarize(samples)} label={label ?? m.daily} />;
}

export function ActivityChart({
  sessions,
  unknown,
  days,
  label,
  stats,
  open,
}: {
  sessions: number;
  unknown: number;
  days: [string, number][];
  label: string;
  stats?: SessionStats;
  open?: (date: string) => void;
}) {
  const {
    m,
    eventLabel,
    date: formatDate,
    coverage,
    count: display,
  } = useLocale();
  const [selected, select] = useState("");
  const peak = days.reduce((max, [, n]) => Math.max(max, n), 1);
  const count = days.reduce((sum, d) => sum + d[1], 0);
  const active = days.find((d) => d[0] === selected) ?? days.at(-1);
  return (
    <section
      className="activity"
      aria-label={stats ? m.indexedActivity : m.syntheticActivity}
    >
      <div className="preview-title">
        <h2>{label}</h2>
        <span>{stats ? m.utcActivity : m.example}</span>
      </div>
      <dl className="totals">
        <div>
          <dt>{m.sessions}</dt>
          <dd>{display(sessions)}</dd>
        </div>
        <div>
          <dt>{stats ? m.events : m.datedEvents}</dt>
          <dd>{display(stats?.events ?? count)}</dd>
        </div>
        <div>
          <dt>{m.unknownDate}</dt>
          <dd>{display(unknown)}</dd>
        </div>
        {stats && (
          <>
            <div>
              <dt>{m.tokens}</dt>
              <dd>
                {stats.tokens === null ? m.unknown : display(stats.tokens)}
              </dd>
            </div>
            <div>
              <dt>{m.usage}</dt>
              <dd>{coverage(stats.observedSessions, sessions)}</dd>
            </div>
          </>
        )}
      </dl>
      {active ? (
        <>
          <div className="period">
            <span>
              {formatDate(days[0][0])} – {formatDate(days[days.length - 1][0])}{" "}
              UTC
            </span>
            {open ? (
              <output>{m.exploreDay}</output>
            ) : (
              <output>
                {formatDate(active[0])} · {eventLabel(active[1])}
              </output>
            )}
          </div>
          <div className="plot">
            {days.map(([date, n]) => (
              <button
                key={date}
                type="button"
                aria-label={`${formatDate(date)} UTC, ${eventLabel(n)}`}
                title={
                  stats
                    ? `${formatDate(date)} UTC, ${eventLabel(n)}`
                    : undefined
                }
                aria-pressed={open ? undefined : active[0] === date}
                onClick={() => (open ?? select)(date)}
              >
                {stats ? (
                  <>
                    <span className="date">{formatDate(date)}</span>
                    <span
                      className="bar"
                      style={{
                        width: n ? "max(2px, " + (n / peak) * 100 + "%)" : "0",
                      }}
                    />
                    <span className="value">{display(n)}</span>
                  </>
                ) : (
                  <>
                    <span
                      className="bar"
                      style={{ height: `${(n / peak) * 75}%` }}
                    >
                      <span>{display(n)}</span>
                    </span>
                    <span className="date">{date.slice(-2)}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          <details>
            <summary>{m.dailyValues}</summary>
            <table>
              <thead>
                <tr>
                  <th>{m.date}</th>
                  <th>{m.events}</th>
                </tr>
              </thead>
              <tbody>
                {days.map(([date, n]) => (
                  <tr key={date}>
                    <th scope="row">{formatDate(date)}</th>
                    <td>{display(n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : stats && !sessions ? null : (
        <p>{unknown ? m.noDated : m.noActivity}</p>
      )}
      <p className="note">{stats ? m.usageNote : m.unknownUsage}</p>
    </section>
  );
}
