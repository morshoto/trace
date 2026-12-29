import { useState } from "react";
import type { Key } from "../../../contracts/v2/client.mjs";
import "./activity.css";

type Observation = { key: Key; events: { time: number | null }[] };
const day = 86400000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
export function summarize(samples: Observation[]) {
  const seen = new Set<string>();
  const counts = new Map<number, number>();
  let unknown = 0;
  for (const { key, events } of samples) {
    const identity = JSON.stringify([key.provider, key.id]);
    if (seen.has(identity)) continue;
    seen.add(identity);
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
  return { sessions: seen.size, unknown, days };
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
  const { sessions, unknown, days } = summarize(samples);
  const [selected, select] = useState("");
  const peak = Math.max(1, ...days.map((d) => d[1]));
  const count = days.reduce((sum, d) => sum + d[1], 0);
  const active = days.find((d) => d[0] === selected) ?? days.at(-1);
  return (
    <section className="activity" aria-label="Synthetic activity">
      <div className="preview-title">
        <h2>{label}</h2>
        <span>Synthetic example</span>
      </div>
      <dl className="totals">
        <div>
          <dt>Sessions</dt>
          <dd>{sessions}</dd>
        </div>
        <div>
          <dt>Dated events</dt>
          <dd>{count}</dd>
        </div>
        <div>
          <dt>Unknown date</dt>
          <dd>{unknown}</dd>
        </div>
      </dl>
      {active ? (
        <>
          <div className="period">
            <span>
              {days[0][0]} – {days.at(-1)?.[0]} UTC
            </span>
            <output>
              {active[0]} · {active[1]} events
            </output>
          </div>
          <div className="plot">
            {days.map(([date, n]) => (
              <button
                key={date}
                type="button"
                aria-label={`${date} UTC, ${n} events`}
                aria-pressed={active[0] === date}
                onClick={() => select(date)}
              >
                <span className="bar" style={{ height: `${(n / peak) * 75}%` }}>
                  <span>{n}</span>
                </span>
                <span className="date">{date.slice(-2)}</span>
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
      ) : (
        <p>{unknown ? "No dated activity" : "No activity"}</p>
      )}
      <p className="note">Unknown usage · Token counts are unavailable.</p>
    </section>
  );
}
