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
  label = "Daily activity",
}: {
  samples: Observation[];
  label?: string;
}) {
  return <ActivityChart {...summarize(samples)} label={label} />;
}

function eventLabel(count: number) {
  return `${count} ${count === 1 ? "event" : "events"}`;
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
  const [selected, select] = useState("");
  const peak = days.reduce((max, [, n]) => Math.max(max, n), 1);
  const count = days.reduce((sum, d) => sum + d[1], 0);
  const active = days.find((d) => d[0] === selected) ?? days.at(-1);
  return (
    <section
      className="activity"
      aria-label={stats ? "Indexed activity" : "Synthetic activity"}
    >
      <div className="preview-title">
        <h2>{label}</h2>
        <span>{stats ? "UTC activity" : "Synthetic example"}</span>
      </div>
      <dl className="totals">
        <div>
          <dt>Sessions</dt>
          <dd>{sessions}</dd>
        </div>
        <div>
          <dt>{stats ? "Events" : "Dated events"}</dt>
          <dd>{stats?.events ?? count}</dd>
        </div>
        <div>
          <dt>Unknown date</dt>
          <dd>{unknown}</dd>
        </div>
        {stats && (
          <>
            <div>
              <dt>Tokens</dt>
              <dd>{stats.tokens ?? "Unknown"}</dd>
            </div>
            <div>
              <dt>Usage observed</dt>
              <dd>
                {stats.observedSessions} of {sessions}
              </dd>
            </div>
          </>
        )}
      </dl>
      {active ? (
        <>
          <div className="period">
            <span>
              {days[0][0]} – {days.at(-1)?.[0]} UTC
            </span>
            {open ? (
              <output>Select a day to explore sessions</output>
            ) : (
              <output>
                {active[0]} · {eventLabel(active[1])}
              </output>
            )}
          </div>
          <div className="plot">
            {days.map(([date, n]) => (
              <button
                key={date}
                type="button"
                aria-label={`${date} UTC, ${eventLabel(n)}`}
                title={stats ? `${date} UTC, ${eventLabel(n)}` : undefined}
                aria-pressed={open ? undefined : active[0] === date}
                onClick={() => (open ?? select)(date)}
              >
                {stats ? (
                  <>
                    <span className="date">{date}</span>
                    <span
                      className="bar"
                      style={{
                        width: n ? "max(2px, " + (n / peak) * 100 + "%)" : "0",
                      }}
                    />
                    <span className="value">{n}</span>
                  </>
                ) : (
                  <>
                    <span
                      className="bar"
                      style={{ height: `${(n / peak) * 75}%` }}
                    >
                      <span>{n}</span>
                    </span>
                    <span className="date">{date.slice(-2)}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          <details>
            <summary>Daily values (UTC)</summary>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Events</th>
                </tr>
              </thead>
              <tbody>
                {days.map(([date, n]) => (
                  <tr key={date}>
                    <th scope="row">{date}</th>
                    <td>{n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      ) : stats && !sessions ? null : (
        <p>{unknown ? "No dated activity" : "No activity"}</p>
      )}
      <p className="note">
        {stats
          ? "Daily bars exclude unknown dates. Usage counts sessions with at least one token observation."
          : "Unknown usage · Token counts are unavailable."}
      </p>
    </section>
  );
}
