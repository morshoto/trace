import type { Sample } from "./sample.js";
import "./checkpoint.css";

const messages = {
  loading: "Loading sample…",
  empty: "Choose a synthetic sample.",
  failed: "Sample could not be loaded.",
  conflict: "Unsupported · Conflicting records. No session opened.",
};
export type State = Sample | keyof typeof messages;
export function Panel({ state }: { state: State }) {
  if (typeof state === "string") return <output>{messages[state]}</output>;
  const { key, events, capability, status, lastSuccess, sharing } = state;
  return (
    <article className="checkpoint">
      <h2>{key.id}</h2>
      <dl>
        <div>
          <dt>Provider</dt>
          <dd>{key.provider}</dd>
        </div>
        <div>
          <dt>Revision</dt>
          <dd>{key.revision}</dd>
        </div>
        <div>
          <dt>Eligibility</dt>
          <dd>{capability.tier}</dd>
        </div>
        <div>
          <dt>Reason</dt>
          <dd>{capability.reason}</dd>
        </div>
        <div>
          <dt>Latest attempt</dt>
          <dd>{status}</dd>
        </div>
        <div>
          <dt>Last success</dt>
          <dd>{lastSuccess ?? "No completed evaluation"}</dd>
        </div>
        <div>
          <dt>Sample consent</dt>
          <dd>{sharing}</dd>
        </div>
      </dl>
      {capability.tier === "view_only" && (
        <p>View only · This sample cannot be evaluated.</p>
      )}
      <h3>Event order · UTC</h3>
      <ol>
        {events.map((e) => (
          <li key={e.id}>
            <code>{e.id}</code>
            <span>{e.speaker ?? "Unknown"}</span>
            {e.time === null ? (
              <span>Unknown date</span>
            ) : (
              <time>{new Date(e.time).toISOString()}</time>
            )}
          </li>
        ))}
      </ol>
    </article>
  );
}
