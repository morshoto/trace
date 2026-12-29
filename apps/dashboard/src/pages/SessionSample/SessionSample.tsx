import { useLocale } from "../../locale.js";
import { useState, useEffect } from "react";
import { Panel, type State } from "../../checkpoint.js";
import { sampleClient } from "../../sample.js";
import type { Provider, Scenario } from "../../scenarios.js";
import styles from "./SessionSample.module.scss";

export type SessionSampleProps = {
  rows: Scenario[];
  initialName?: string;
  wait?: () => Promise<void>;
};
export function SessionSample({
  rows,
  initialName = "unevaluated",
  wait,
}: SessionSampleProps) {
  const { m, value } = useLocale();
  const [client] = useState(() => sampleClient(rows, wait));
  const [provider, setProvider] = useState<Provider>("codex");
  const [name, setName] = useState(initialName);
  const [state, show] = useState<State>(initialName ? "loading" : "empty");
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
    <section aria-label={m.sample}>
      <div className={styles.selectors}>
        <label>
          {m.provider}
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
          {m.scenario}
          <select
            value={name}
            onChange={(e) => {
              if (e.currentTarget.value === name) return;
              show(e.target.value ? "loading" : "empty");
              setName(e.target.value);
            }}
          >
            <option value="">{m.chooseSample}</option>
            {rows
              .filter((row) => row.provider === provider)
              .map((row) => (
                <option key={row.name} value={row.name}>
                  {value(row.name)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <p className={styles.scope}>{m.nothingShared}</p>
      <div aria-live="polite">
        <Panel state={state} />
      </div>
    </section>
  );
}
