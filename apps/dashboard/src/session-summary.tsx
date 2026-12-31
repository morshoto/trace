import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import type { ReplayV3, commandCounts } from "@trace-internal/sdk";
import { useLocale } from "./locale.js";
import styles from "./pages/SessionExplorer/SessionExplorer.module.scss";

type Panel = "models" | "usage" | "history";
type Props = {
  log: ReplayV3;
  counts?: ReturnType<typeof commandCounts>;
  onDirectory?: (directory: string) => void;
};
export function SessionSummary({ log, counts, onDirectory }: Props) {
  const { m, number } = useLocale();
  const { key, directory, executions, usage } = log;
  const model = usage?.models.at(-1)?.model ?? m.unknown;
  const [panel, setPanel] = useState<Panel>();
  const [filter, choose] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function open(e: MouseEvent<HTMLButtonElement>, next: Panel, name = "") {
    trigger.current = e.currentTarget;
    choose(name);
    setPanel(next);
  }
  function close() {
    dialog.current?.close?.();
    setPanel(undefined);
    trigger.current?.focus();
  }
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!panel || !node) return;
    if (node.showModal) node.showModal();
    else {
      node.setAttribute("open", "");
      node.querySelector("button")?.focus();
    }
    return () => node.close?.();
  }, [panel]);
  const format = (n: number | null) => (n === null ? m.unknown : number(n));
  const bins = usage?.bins ?? [];
  const peak = Math.max(1, ...bins.map((b) => b.output));
  const references = executions?.flatMap((e) =>
    e.skills.map((s) => ({ ...s, event: e.event })),
  );
  const label = directory?.label ?? m.missingDirectory;
  const title =
    panel === "models"
      ? m.summaryModels
      : panel === "usage"
        ? m.summaryUsage
        : m.summaryHistory;
  return (
    <div className={styles.summary}>
      <div className={styles.crumb}>
        {onDirectory ? (
          <button
            type="button"
            onClick={() => onDirectory(directory?.key ?? "unknown")}
          >
            {label}
          </button>
        ) : (
          <span>{label}</span>
        )}
        <span aria-hidden="true">/</span>
        <h2>
          {key.id.length > 16
            ? key.id.slice(0, 8) + "…" + key.id.slice(-4)
            : key.id}
        </h2>
        <span>{key.provider}</span>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={m.summaryModels + " · " + model}
          onClick={(e) => open(e, "models")}
        >
          {m.summaryModel} · {model} ↗
        </button>
      </div>
      <div className={styles.panels}>
        <section>
          <header>
            <h3>{m.summaryOutput}</h3>
            {usage && usage.coverage !== "unknown" && (
              <button type="button" onClick={(e) => open(e, "usage")}>
                {m.summaryUsage}
              </button>
            )}
          </header>
          {usage && usage.output !== null ? (
            <div className={styles.metric}>
              <b>{number(usage.output)}</b>
              <div className={styles.bins} aria-hidden="true">
                {bins.map((b) => (
                  <span
                    key={b.start}
                    style={{
                      height:
                        (b.output ? Math.max(3, (b.output / peak) * 100) : 0) +
                        "%",
                    }}
                  />
                ))}
              </div>
              {usage.coverage === "partial" && (
                <small>{m.summaryPartial}</small>
              )}
            </div>
          ) : (
            <p>{m.unknownUsage}</p>
          )}
        </section>
        <section>
          <header>
            <h3>{m.summaryCommands}</h3>
            {executions && (
              <strong>
                {m.shellRuns} ·{" "}
                {number(
                  executions.filter((run) => run.kind === "shell").length,
                )}
              </strong>
            )}
            {!!executions?.length && (
              <button type="button" onClick={(e) => open(e, "history")}>
                {m.summaryHistory}
              </button>
            )}
          </header>
          {counts?.length ? (
            <>
              <div className={styles.ranks}>
                {counts.slice(0, 4).map((c) => (
                  <button
                    type="button"
                    key={c.name}
                    onClick={(e) => open(e, "history", c.name)}
                  >
                    <span>{c.name}</span> <b>{number(c.count)}</b>
                    <meter
                      aria-hidden="true"
                      min="0"
                      max={counts[0].count}
                      value={c.count}
                    />
                    {c.heuristic > 0 && <small>{m.summaryEstimate}</small>}
                  </button>
                ))}
              </div>
              <small>{m.commandOverlap}</small>
            </>
          ) : (
            <p>
              {!executions
                ? m.summaryMissing
                : executions.length
                  ? m.summaryNames
                  : m.summaryNone}
            </p>
          )}
        </section>
      </div>
      {panel && (
        <dialog
          ref={dialog}
          aria-label={title}
          className={styles.summaryDialog}
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        >
          <header>
            <h3>{title}</h3>
            <button type="button" onClick={close}>
              {m.summaryClose}
            </button>
          </header>
          {panel === "usage" && usage && (
            <>
              <dl>
                {(
                  [
                    [m.summaryInput, usage.input],
                    [m.summaryCached, usage.cachedInput],
                    [m.summaryOutput, usage.output],
                    [m.summaryTotal, usage.total],
                  ] as const
                ).map(([name, count]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{format(count)}</dd>
                  </div>
                ))}
              </dl>
              <p>{m.summaryBins}</p>
              <table>
                <thead>
                  <tr>
                    <th>{m.summarySample}</th>
                    <th>{m.summaryOutput}</th>
                  </tr>
                </thead>
                <tbody>
                  {bins.map((b) => (
                    <tr key={b.start}>
                      <td>
                        {b.start + 1 === b.end
                          ? number(b.end)
                          : number(b.start + 1) + "–" + number(b.end)}
                      </td>
                      <td>{number(b.output)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {panel === "models" && (
            <>
              <p>
                {key.provider} · {m.revision} {key.revision}
              </p>
              <h4>{m.summaryModelNote}</h4>
              {usage?.models.length ? (
                usage.models.map((turn, i) => (
                  <p key={turn.event}>
                    {number(i + 1)} · {turn.model ?? m.unknown}
                  </p>
                ))
              ) : (
                <p>{m.unknown}</p>
              )}
              <h4>{m.summarySkills}</h4>
              <p>{m.summarySkillNote}</p>
              {references?.length ? (
                references.map((ref) => (
                  <p key={JSON.stringify(ref)}>
                    {ref.name} {ref.pattern && m.summaryPattern} ·{" "}
                    {m.summarySource} {ref.event}
                  </p>
                ))
              ) : (
                <p>{references ? m.summaryEmpty : m.unknown}</p>
              )}
            </>
          )}
          {panel === "history" && (
            <>
              <p>{m.summaryCounts}</p>
              <label>
                {m.summaryCommands}
                <select
                  value={filter}
                  onChange={(e) => choose(e.currentTarget.value)}
                >
                  <option value="">{m.summaryAll}</option>
                  {counts?.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} · {number(c.count)}
                    </option>
                  ))}
                </select>
              </label>
              {executions
                ?.filter((e) => !filter || e.names.includes(filter))
                .map((e) => (
                  <div className={styles.execution} key={e.id}>
                    <b>{e.names.join(" · ") || m.unknown}</b> ·{" "}
                    {m.executionKind[e.kind]}{" "}
                    {e.match === "heuristic" && m.summaryEstimate}
                    <div>
                      {e.time === null
                        ? m.unknownDate
                        : new Date(e.time)
                            .toISOString()
                            .replace("T", " ")
                            .replace("Z", " UTC")}
                    </div>
                    {m.summaryDuration}{" "}
                    {e.durationMs === null
                      ? m.unknown
                      : number(e.durationMs) + " ms"}{" "}
                    · {m.summaryExit} {format(e.exit)}
                  </div>
                ))}
            </>
          )}
        </dialog>
      )}
    </div>
  );
}
