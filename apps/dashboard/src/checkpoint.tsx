import { useLocale } from "./locale.js";
import type { Sample } from "./sample.js";
import "./checkpoint.css";

export type State = Sample | "loading" | "empty" | "failed" | "conflict";
export function Panel({ state }: { state: State }) {
  const { m, value } = useLocale();
  if (typeof state === "string") return <output>{m[state]}</output>;
  const { key, events, capability, status, lastSuccess, sharing } = state;
  return (
    <article className="checkpoint">
      <h2>{key.id}</h2>
      <dl>
        <div>
          <dt>{m.provider}</dt>
          <dd>{key.provider}</dd>
        </div>
        <div>
          <dt>{m.revision}</dt>
          <dd>{key.revision}</dd>
        </div>
        <div>
          <dt>{m.eligibility}</dt>
          <dd>{value(capability.tier)}</dd>
        </div>
        <div>
          <dt>{m.reason}</dt>
          <dd>{value(capability.reason)}</dd>
        </div>
        <div>
          <dt>{m.latestAttempt}</dt>
          <dd>{value(status)}</dd>
        </div>
        <div>
          <dt>{m.lastSuccess}</dt>
          <dd>{lastSuccess ?? m.noEvaluation}</dd>
        </div>
        <div>
          <dt>{m.consent}</dt>
          <dd>{value(sharing)}</dd>
        </div>
      </dl>
      {capability.tier === "view_only" && <p>{m.viewOnly}</p>}
      <h3>{m.order}</h3>
      <ol>
        {events.map((e) => (
          <li key={e.id}>
            <code>{e.id}</code>
            <span>{e.speaker ? value(e.speaker) : m.unknown}</span>
            {e.time === null ? (
              <span>{m.unknownDate}</span>
            ) : (
              <time>{new Date(e.time).toISOString()}</time>
            )}
          </li>
        ))}
      </ol>
    </article>
  );
}
