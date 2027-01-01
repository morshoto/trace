import { safeDirectory } from "./session-title.js";
import type { commandCounts, ReplayV3 } from "@trace-internal/sdk";
import {
  type MouseEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useLocale } from "./locale.js";
import styles from "./pages/SessionExplorer/SessionExplorer.module.scss";

const rankLimit = 3;
type Panel = "models" | "usage" | "history";
type Props = {
  sessionTitle?: string;
  actions?: React.ReactNode;
  compact?: boolean;
  log: ReplayV3;
  targets: Set<string>;
  jump: (event: string) => void;
  counts?: ReturnType<typeof commandCounts>;
  onDirectory?: (directory: string) => void;
};
export function SessionSummary({
  sessionTitle,
  actions,
  compact,
  log,
  counts,
  onDirectory,
  targets,
  jump,
}: Props) {
  const { m, number } = useLocale();
  const { key, directory, executions, usage } = log;
  const model = usage?.models.at(-1)?.model ?? m.unknown;
  const [panel, setPanel] = useState<Panel>();
  const [expanded, setExpanded] = useState(false);
  const ranksId = useId();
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

  const references = executions?.flatMap((e) =>
    e.skills.map((s) => ({ ...s, event: e.event })),
  );
  const label = safeDirectory(directory, m.missingDirectory, key.id);
  const title =
    panel === "models"
      ? m.summaryModels
      : panel === "usage"
        ? m.summaryUsage
        : m.summaryHistory;
  return (
    <div className={styles.summary}>
      <div className={styles.crumb}>
        {!compact && (
          <>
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
            <h2>{sessionTitle ?? m.untitledSession}</h2>
          </>
        )}
        <span>{key.provider}</span>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={m.summaryModels + " · " + model}
          onClick={(e) => open(e, "models")}
        >
          {m.summaryModel} · {model} ↗
        </button>
        {actions}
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
              {bins.length > 0 && (
                <Intervals
                  provider={key.provider}
                  usage={usage}
                  targets={targets}
                  jump={jump}
                />
              )}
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
              <div className={styles.ranks} id={ranksId}>
                {(expanded ? counts : counts.slice(0, rankLimit)).map((c) => (
                  <button
                    type="button"
                    key={c.name}
                    onClick={(e) => open(e, "history", c.name)}
                  >
                    <span>
                      {c.name}{" "}
                      {c.heuristic > 0 && <small>{m.summaryEstimate}</small>}
                    </span>{" "}
                    <b>{number(c.count)}</b>
                    <meter
                      aria-hidden="true"
                      min="0"
                      max={counts[0].count}
                      value={c.count}
                    />
                  </button>
                ))}
              </div>
              <div className={styles.rankFooter}>
                <small>{m.commandOverlap}</small>
                {counts.length > rankLimit && (
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={ranksId}
                    onClick={() => setExpanded((value) => !value)}
                  >
                    {expanded ? m.commandsLess : m.commandsAll}
                  </button>
                )}
              </div>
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

function Intervals({
  provider,
  usage,
  targets,
  jump,
}: {
  provider: ReplayV3["key"]["provider"];
  usage: NonNullable<ReplayV3["usage"]>;
  targets: Set<string>;
  jump: (event: string) => void;
}) {
  const { m, number } = useLocale();
  const { bins, samples } = usage;
  const peak = Math.max(1, ...bins.map((b) => b.output));
  const [active, highlight] = useState<number>();
  const [selected, select] = useState<number>();
  const [tab, setTab] = useState(0);
  const id = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const touchPreview = useRef(false);
  const focused = useRef<number | undefined>(undefined);
  const visible = active !== undefined;
  useLayoutEffect(() => {
    if (!visible) return;
    function dismiss(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      focused.current = undefined;
      highlight(undefined);
    }
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [visible]);
  const intervals = useMemo(
    () =>
      bins.map(({ start, end, output }) => {
        const rows = samples.slice(start, end);
        const destinations = rows.map((row) =>
          provider === "claude" ? row.event : row.target,
        );
        const first = destinations[0];
        const event =
          first &&
          targets.has(first) &&
          destinations.every((id) => id === first)
            ? first
            : undefined;
        const range =
          number(start + 1) + (end > start + 1 ? "–" + number(end) : "");
        const times = rows.flatMap((row) =>
          row.time === null ? [] : [new Date(row.time).toISOString()],
        );
        const stamp = times.length
          ? " · " + times[0] + (times.length > 1 ? " – " + times.at(-1) : "")
          : "";
        const label =
          m.summarySample +
          " " +
          range +
          " · " +
          m.summaryOutput +
          " " +
          number(output) +
          stamp +
          (usage.coverage === "partial" ? " · " + m.summaryPartial : "") +
          (!event ? " · " + m.noIntervalTarget : "");
        return { label, event, output };
      }),
    [bins, samples, targets, m, number, usage.coverage, provider],
  );
  return (
    <div className={styles.intervals}>
      <fieldset className={styles.bins} aria-label={m.summaryBins}>
        {intervals.map(({ label, event, output }, i) => (
          <button
            key={bins[i].start}
            type="button"
            ref={(node) => {
              buttons.current[i] = node;
            }}
            aria-label={label}
            aria-disabled={!event}
            aria-pressed={i === selected}
            tabIndex={i === tab ? 0 : -1}
            aria-describedby={active === i ? id : undefined}
            onPointerDown={(e) => {
              touchPreview.current = e.pointerType === "touch" && active !== i;
            }}
            // Commit before the current frame paints, even on continuous pointer input.
            onMouseEnter={() => flushSync(() => highlight(i))}
            onMouseLeave={() => highlight(focused.current)}
            onFocus={() => {
              focused.current = i;
              setTab(i);
              highlight(i);
            }}
            onBlur={() => {
              focused.current = undefined;
              highlight(undefined);
            }}
            onKeyDown={(e) => {
              touchPreview.current = false;
              const delta =
                e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (delta) {
                e.preventDefault();
                buttons.current[
                  (i + delta + bins.length) % bins.length
                ]?.focus();
              }
            }}
            onClick={() => {
              if (!event || touchPreview.current) {
                touchPreview.current = false;
                highlight(i);
                return;
              }
              select(i);
              highlight(undefined);
              jump(event);
            }}
          >
            <span
              style={{
                height: output
                  ? Math.max(4, (output / peak) * 100) + "%"
                  : "2px",
              }}
            />
          </button>
        ))}
      </fieldset>
      {active !== undefined && (
        <div className={styles.intervalHint} role="tooltip" id={id}>
          {intervals[active].label}
        </div>
      )}
    </div>
  );
}
