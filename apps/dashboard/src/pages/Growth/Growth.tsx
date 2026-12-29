import type {
  GrowthPeriod,
  GrowthPoint,
  GrowthQuery,
  GrowthReport,
  GrowthSeries,
  Key,
} from "@trace-internal/sdk";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { LocalClient } from "../../bridge.js";
import { useLocale } from "../../locale.js";
import { SessionDetail } from "../../timeline.js";
import styles from "./Growth.module.scss";

export type GrowthProps = {
  load: NonNullable<LocalClient["growth"]>;
  detail: LocalClient["detail"];
};

export function Growth({ load, detail }: GrowthProps) {
  const { m } = useLocale();
  const [query, change] = useState<GrowthQuery>({ period: "week" });
  const [result, setResult] = useState<GrowthReport | "loading" | "failed">(
    "loading",
  );
  const [profileList, profiles] = useState<GrowthReport["profiles"]>([]);
  const [selection, select] = useState("");
  const [session, open] = useState<Key>();
  const origin = useRef<{ button: HTMLButtonElement; top: number } | null>(
    null,
  );
  const close = useCallback(() => open(undefined), []);
  useLayoutEffect(() => {
    if (!session && origin.current) {
      origin.current.button.focus({ preventScroll: true });
      window.scrollTo(0, origin.current.top);
      origin.current = null;
    }
  }, [session]);
  const invalid = !!(query.from && query.to && query.from > query.to);
  useEffect(() => {
    if (invalid) return;
    let active = true;
    void load(query)
      .then((response) => {
        if (!active) return;
        if (response.ok) {
          profiles(response.value.profiles);
          setResult(response.value);
        } else setResult("failed");
      })
      .catch(() => {
        if (active) setResult("failed");
      });
    return () => {
      active = false;
    };
  }, [query, load, invalid]);
  function update(changes: Partial<GrowthQuery>) {
    setResult("loading");
    change({ ...query, ...changes });
  }
  const series = typeof result === "string" ? [] : result.series;
  const current = series.find((s) => s.id === selection) ?? series[0];
  function visit(button: HTMLButtonElement, key: Key) {
    origin.current = { button, top: window.scrollY };
    open(key);
  }
  return (
    <>
      {session && (
        <SessionDetail
          sessionKey={session}
          detail={detail}
          close={close}
          backLabel={m.growthBack}
        />
      )}
      <div hidden={!!session} className={styles.growth}>
        <p>{m.growthDescription}</p>
        <div className={styles.filters}>
          <label>
            {m.growthPeriod}
            <select
              value={query.period}
              onChange={(e) =>
                update({
                  period: e.target.value === "month" ? "month" : "week",
                })
              }
            >
              <option value="week">{m.growthWeek}</option>
              <option value="month">{m.growthMonth}</option>
            </select>
          </label>
          <label>
            {m.evalProfile}
            <select
              value={query.profile ?? ""}
              onChange={(e) => {
                select("");
                update({ profile: e.target.value || undefined });
              }}
            >
              <option value="">{m.growthProfiles}</option>
              {[...new Map(profileList.map((p) => [p.id, p])).values()].map(
                (p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} · {p.id}
                  </option>
                ),
              )}
            </select>
          </label>
          {(["from", "to"] as const).map((field) => (
            <label key={field}>
              {field === "from" ? m.from : m.through}
              <input
                type="date"
                value={query[field] ?? ""}
                onChange={(e) =>
                  update({ [field]: e.target.value || undefined })
                }
              />
            </label>
          ))}
        </div>
        {invalid ? (
          <p role="alert">{m.invalidRange}</p>
        ) : result === "loading" ? (
          <output>{m.growthLoading}</output>
        ) : result === "failed" ? (
          <p role="alert">
            {m.growthFailed}{" "}
            <button type="button" onClick={() => update({})}>
              {m.growthRetry}
            </button>
          </p>
        ) : !current ? (
          <output>{m.growthEmpty}</output>
        ) : (
          <>
            {series.length > 1 && (
              <label>
                {m.growthSeries}
                <select
                  value={current.id}
                  onChange={(e) => select(e.target.value)}
                >
                  {series.map((s, i) => (
                    <option key={s.id} value={s.id}>
                      {i + 1} · {s.profile.label} {s.profile.version} ·{" "}
                      {s.model}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Results
              key={current.id}
              series={current}
              period={query.period}
              visit={visit}
            />
          </>
        )}
      </div>
    </>
  );
}

function Results({
  series,
  period,
  visit,
}: {
  series: GrowthSeries;
  period: GrowthQuery["period"];
  visit: (button: HTMLButtonElement, key: Key) => void;
}) {
  const { m, number, date } = useLocale();
  const [metric, setMetric] = useState("");
  const score = (p: GrowthPeriod | GrowthPoint) =>
    metric
      ? (p.metrics.find((row) => row.id === metric)?.score ?? null)
      : p.total;
  const display = (p: GrowthPeriod | GrowthPoint) => {
    const n = score(p);
    return n === null ? m.growthUnknown : number(n);
  };
  function session(p: GrowthPoint) {
    return (
      <button
        key={p.run}
        type="button"
        onClick={(e) => visit(e.currentTarget, p.key)}
      >
        {p.key.id}{" "}
        <span>
          {p.key.provider}{" "}
          <span>
            {m.revision} {number(p.key.revision)}
          </span>
        </span>
      </button>
    );
  }
  const values = series.periods.map((p) => ({
    start: p.start,
    value: score(p),
  }));
  return (
    <>
      <section className={styles.card}>
        <div className={styles.group}>
          <div>
            <h2>
              {series.profile.label} · {series.profile.version}
            </h2>
            <p>
              {series.model} · {m.growthCoverage}{" "}
              {number(series.coverage * 100)}%
            </p>
          </div>
          <label>
            {m.growthMetric}
            <select value={metric} onChange={(e) => setMetric(e.target.value)}>
              <option value="">{m.skillTotal}</option>
              {series.metrics.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!values.length ? (
          <p>{m.growthNoDate}</p>
        ) : values.every((p) => p.value === null) ? (
          <p>{m.growthNoScore}</p>
        ) : (
          <Chart values={values} period={period} />
        )}
      </section>
      {series.periods.length > 0 && (
        <table>
          <caption>{m.growthTable}</caption>
          <thead>
            <tr>
              <th scope="col">{m.growthStart}</th>
              <th scope="col">{m.growthSamples}</th>
              <th scope="col">{m.growthMean}</th>
              <th scope="col">{m.sessions}</th>
            </tr>
          </thead>
          <tbody>
            {series.periods.map((p) => (
              <tr key={p.start}>
                <th scope="row">{date(p.start)}</th>
                <td>{number(p.count)}</td>
                <td>{display(p)}</td>
                <td>
                  <div className={styles.links}>{p.points.map(session)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {series.undated.length > 0 && (
        <section className={styles.card}>
          <h2>
            {m.growthUndated} · {number(series.undated.length)}
          </h2>
          {series.undated.map((p) => (
            <div key={p.run} className={styles.group}>
              {session(p)}
              <span>
                {m.skillScore} · {display(p)}
              </span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function Chart({
  values,
  period,
}: {
  values: { start: string; value: number | null }[];
  period: GrowthQuery["period"];
}) {
  const { m, date } = useLocale();
  function index(iso: string) {
    const d = new Date(iso);
    return period === "week"
      ? d.valueOf() / 604800000
      : d.getUTCFullYear() * 12 + d.getUTCMonth();
  }
  const first = values[0].start,
    last = values[values.length - 1].start;
  const x = (start: string) =>
    first === last
      ? "50%"
      : (100 * (index(start) - index(first))) / (index(last) - index(first)) +
        "%";
  return (
    <figure aria-label={m.growthChart}>
      <div className={styles.plot}>
        {[100, 50, 0].map((n) => (
          <span key={n} style={{ top: 100 - n + "%" }}>
            {n}
          </span>
        ))}
        <svg width="100%" height="100%" aria-hidden="true">
          {values.map(({ start, value }, i) => {
            const prev = values[i - 1];
            return value !== null &&
              prev &&
              prev.value !== null &&
              index(start) - index(prev.start) === 1 ? (
              <line
                key={start}
                x1={x(prev.start)}
                y1={100 - prev.value + "%"}
                x2={x(start)}
                y2={100 - value + "%"}
              />
            ) : null;
          })}
          {values.map(
            ({ start, value }) =>
              value !== null && (
                <circle
                  key={start}
                  cx={x(start)}
                  cy={100 - value + "%"}
                  r="5"
                />
              ),
          )}
        </svg>
      </div>
      <div className={styles.dates}>
        {first === last ? (
          <span>{date(first)}</span>
        ) : (
          <>
            <span>{date(first)}</span>
            <span>{date(last)}</span>
          </>
        )}
      </div>
      <figcaption>{first === last ? m.growthSingle : m.growthGaps}</figcaption>
    </figure>
  );
}
