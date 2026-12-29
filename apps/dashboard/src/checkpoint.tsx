import { useEffect, useState } from "react";
import { type Sample, sampleClient } from "./sample.js";
import type { Provider, Scenario } from "./scenarios.js";
import "./checkpoint.css";

const messages = {
  loading: "Loading sample…",
  empty: "Choose a synthetic sample.",
  failed: "Sample could not be loaded.",
  conflict: "Unsupported · Conflicting records. No session opened.",
};
type State = Sample | keyof typeof messages;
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

export function Checkpoint({
  rows,
  wait,
}: {
  rows: Scenario[];
  wait?: () => Promise<void>;
}) {
  const [client] = useState(() => sampleClient(rows, wait));
  const [provider, setProvider] = useState<Provider>("codex");
  const [name, setName] = useState("unevaluated");
  const [state, show] = useState<State>("loading");
  useEffect(() => {
    if (!name) return;
    let alive = true;
    const handle = client.select(provider, name);
    client
      .detail(handle)
      .then((result) => {
        if (alive) show(result.ok ? result.value : "conflict");
      })
      .catch(() => {
        if (alive) show("failed");
      });
    return () => {
      alive = false;
    };
  }, [client, provider, name]);
  return (
    <section aria-label="Synthetic sample">
      <div className="selectors">
        <label>
          Provider
          <select
            value={provider}
            onChange={(e) => {
              if (e.currentTarget.value === provider) return;
              show("loading");
              setProvider(e.target.value === "codex" ? "codex" : "claude");
              setName("unevaluated");
            }}
          >
            <option value="codex">Codex</option>
            <option value="claude">Claude Code</option>
          </select>
        </label>
        <label>
          Test scenario
          <select
            value={name}
            onChange={(e) => {
              if (e.currentTarget.value === name) return;
              show(e.target.value ? "loading" : "empty");
              setName(e.target.value);
            }}
          >
            <option value="">Choose a sample</option>
            {rows
              .filter((row) => row.provider === provider)
              .map((row) => (
                <option key={row.name} value={row.name}>
                  {row.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      <p className="scope">Synthetic data only. Nothing is shared.</p>
      <div aria-live="polite">
        <Panel state={state} />
      </div>
    </section>
  );
}
