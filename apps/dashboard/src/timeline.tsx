import type {
  Activity,
  Answer,
  EvidenceSpan,
  Key,
  LogEvent,
  ReplayEvent,
  ReplayV3,
  Session,
} from "@trace-internal/sdk";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Result } from "../../../contracts/v2/client.mjs";
import { EvidenceContext } from "./evidence.js";
import { ExportContext } from "./export-context.js";
import { useLocale } from "./locale.js";
import { sameKey } from "./review.js";
import { safeDirectory } from "./session-title.js";
import { SkillContext } from "./skills.js";
import "./timeline.css";
import { SessionSummary } from "./session-summary.js";

type Replay = {
  answers?: Answer[];
  commandCounts?: ReturnType<
    typeof import("@trace-internal/sdk").commandCounts
  >;
  log?: ReplayV3;
  session: Session;
  activity: Activity;
  details?: {
    id: string;
    parentUuid?: string | null;
    tool?: { kind: "call" | "result"; callId: string };
  }[];
};
export type Detail = (key: Key) => Promise<Result<Replay>>;

export function matches(key: Key, value: Replay) {
  const { session, activity } = value;
  return (
    [session, activity, ...(value.log ? [value.log.key] : [])].every(
      (k) =>
        k.provider === key.provider &&
        k.id === key.id &&
        k.revision === key.revision,
    ) &&
    session.events.length === activity.events.length &&
    session.events.every((event, i) => event.id === activity.events[i].id)
  );
}

export type ReviewAnchor = Pick<EvidenceSpan, "event" | "item">;
type OpenReview = (key: Key, anchor?: ReviewAnchor) => void;
export const ReadingPanel = createContext<{
  key: Key;
  anchor?: ReviewAnchor;
  content: ReactNode;
  detach: () => void;
} | null>(null);
export type ActiveDetail = {
  close: () => void;
  directory?: string;
  sessionTitle?: string;
  openDirectory?: () => void;
};
export const DetailContext = createContext<
  ((active: ActiveDetail | undefined) => void) | undefined
>(undefined);
export const ReviewContext = createContext<OpenReview | undefined>(undefined);
type DetailProps = {
  sessionTitle?: string;
  backLabel?: string;
  onReview?: OpenReview;
  target?: EvidenceSpan;
  onTarget?: (found: boolean) => void;
  sessionKey: Key;
  detail: Detail;
  close: () => void;
  onDirectory?: (directory: string) => void;
};
export function SessionDetail(props: DetailProps) {
  const { provider, id, revision } = props.sessionKey;
  return (
    <ScopedDetail key={JSON.stringify([provider, id, revision])} {...props} />
  );
}
function ScopedDetail({
  sessionTitle,
  backLabel,
  onReview,
  target,
  onTarget,
  onDirectory,
  sessionKey,
  detail,
  close,
}: DetailProps) {
  const { m } = useLocale();
  const setDetail = useContext(DetailContext);
  const visit = useContext(EvidenceContext);
  const studio = useContext(ExportContext);
  const skills = useContext(SkillContext);
  const reading = useContext(ReadingPanel);
  const panel =
    reading && sameKey(sessionKey, reading.key) ? reading.content : null;
  const owner = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    owner.current = reading?.detach;
  }, [reading]);
  useLayoutEffect(() => () => owner.current?.(), []);
  const panelOpen = useRef(false);
  useLayoutEffect(() => {
    panelOpen.current = !!panel;
  }, [panel]);
  const review = useContext(ReviewContext);
  const open = onReview ?? review;
  const [state, setState] = useState<Replay | "loading" | "failed">("loading");
  const [interval, point] = useState<{ event: string }>();
  const targets = useMemo(() => {
    if (typeof state === "string" || !state.log) return new Set<string>();
    const ids = new Set(state.session.events.map((row) => row.id));
    return new Set(
      state.log.events
        .filter(
          (row) =>
            ids.has(row.event) &&
            row.role === "assistant" &&
            ["message", "progress", "final"].includes(row.kind) &&
            row.confidence === "observed" &&
            row.agent === null,
        )
        .map((row) => row.event),
    );
  }, [state]);
  const [source, bind] = useState(() => detail);
  if (source !== detail) {
    bind(() => detail);
    point(undefined);
    setState("loading");
  }
  const log = typeof state === "string" ? undefined : state.log;
  useLayoutEffect(() => {
    setDetail?.({
      close,
      directory:
        log && safeDirectory(log.directory, m.missingDirectory, log.key.id),
      openDirectory:
        log && onDirectory && !visit
          ? () => onDirectory(log.directory?.key ?? "unknown")
          : undefined,
      sessionTitle: sessionTitle ?? m.untitledSession,
    });
    return () => setDetail?.(undefined);
  }, [
    setDetail,
    close,
    log,
    onDirectory,
    visit,
    m.missingDirectory,
    sessionTitle,
    m.untitledSession,
  ]);
  const back = useRef<HTMLButtonElement>(null);
  // Loading controls move into the summary once a log is available.
  const restoreBack = useRef(false);
  useLayoutEffect(() => {
    if (log && restoreBack.current && document.activeElement === document.body)
      back.current?.focus({ preventScroll: true });
    restoreBack.current = false;
  }, [log]);
  useLayoutEffect(() => {
    if (visit && !visit.target && (log || state === "failed"))
      back.current?.focus({ preventScroll: true });
  }, [visit, log, state]);
  useLayoutEffect(() => {
    back.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    let active = true;
    const { provider, id, revision } = sessionKey;
    const key = { provider, id, revision };
    detail(key)
      .then((response) => {
        if (!active) return;
        restoreBack.current = document.activeElement === back.current;
        setState(
          response.ok && matches(key, response.value)
            ? response.value
            : "failed",
        );
      })
      .catch(() => {
        if (active) setState("failed");
      });
    const onEscape = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !panelOpen.current &&
        !e.defaultPrevented &&
        !document.querySelector("dialog[open]")
      )
        close();
    };
    window.addEventListener("keydown", onEscape);
    return () => {
      active = false;
      window.removeEventListener("keydown", onEscape);
    };
  }, [sessionKey, detail, close]);
  const exportAction = studio &&
    !visit &&
    !panel &&
    typeof state !== "string" &&
    state.log && (
      <button
        type="button"
        className="review-trigger"
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          const { provider, id, revision } = sessionKey;
          studio({ provider, id, revision });
        }}
      >
        {m.openStudio}
      </button>
    );
  const actions = (
    <div className="session-actions">
      <button ref={back} type="button" onClick={visit?.back ?? close}>
        {visit
          ? visit.fromSkills
            ? m.toSkills
            : m.toDecision
          : (backLabel ?? m.back)}
      </button>
      {visit && !visit.target && <p role="alert">{m.originalMissing}</p>}
      {open && typeof state !== "string" && (
        <button
          hidden={!!visit}
          disabled={!!panel}
          className="review-trigger"
          type="button"
          onClick={() => {
            const { provider, id, revision } = sessionKey;
            open({ provider, id, revision });
          }}
        >
          {m.review}
        </button>
      )}
      {skills && typeof state !== "string" && state.log && (
        <button
          hidden={!!visit}
          disabled={!!panel}
          type="button"
          className="review-trigger"
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            if (state.log) skills(state.log.key, state.log);
          }}
        >
          {m.skills}
        </button>
      )}
    </div>
  );
  return (
    <section className="session-reading" aria-label={m.detail}>
      <div className="timeline">
        {typeof state !== "string" && state.log ? (
          <SessionSummary
            sessionTitle={sessionTitle}
            actions={actions}
            compact={!!setDetail}
            log={state.log}
            targets={targets}
            jump={(event) => point({ event })}
            counts={state.commandCounts}
            onDirectory={visit ? undefined : onDirectory}
          />
        ) : (
          <>
            {actions}
            <h2>{sessionTitle ?? m.untitledSession}</h2>
            <p>
              {sessionKey.provider} · {m.revision} {sessionKey.revision}
            </p>
          </>
        )}
      </div>
      {panel}
      <div className="timeline">
        {state === "loading" ? (
          <output>{m.loadingEvents}</output>
        ) : state === "failed" ? (
          <p role="alert">{m.sessionUnavailable}</p>
        ) : state.session.events.length ? (
          <Timeline
            exportAction={exportAction}
            replay={state}
            interval={interval}
            target={visit?.target ?? target}
            onTarget={visit?.onTarget ?? onTarget}
          />
        ) : (
          <div className="timeline">
            {exportAction && <div className="jump">{exportAction}</div>}
            <output>{m.noEvents}</output>
          </div>
        )}
      </div>
    </section>
  );
}

function linkEvents({ session, details, activity }: Replay) {
  const byId = new Map(details?.map((d) => [d.id, d]));
  const indices = new Map(session.events.map((event, i) => [event.id, i]));
  const firstChild = new Map<number, number>();
  const lastChild = new Map<number, number>();
  const previousSibling = new Map<number, number>();
  const nextSibling = new Map<number, number>();
  const calls = new Map<string, number>();
  const pairs = new Map<number, number>();
  const rows = session.events.map((event, i) => {
    const parent = event.parent ? indices.get(event.parent) : undefined;
    if (parent !== undefined) {
      const previous = lastChild.get(parent);
      if (previous === undefined) firstChild.set(parent, i);
      else {
        previousSibling.set(i, previous);
        nextSibling.set(previous, i);
      }
      lastChild.set(parent, i);
    }
    const detail = byId.get(event.id);
    const tool = detail?.tool;
    if (event.kind === "tool" && tool?.callId === event.callId) {
      const key = JSON.stringify([event.source.agent, event.callId]);
      if (tool.kind === "call") calls.set(key, i);
      else {
        const call = calls.get(key);
        if (call !== undefined) {
          pairs.set(i, call);
          pairs.set(call, i);
          calls.delete(key);
        }
      }
    }
    const time = activity.events[i].time;
    return {
      event,
      parent,
      parentUuid: detail?.parentUuid,
      label:
        event.kind === "gap"
          ? "gap"
          : event.kind === "tool" && tool
            ? tool.kind === "call"
              ? "toolCall"
              : "toolResult"
            : event.speaker,
      time,
    };
  });
  return {
    rows,
    pairs,
    firstChild,
    previousSibling,
    nextSibling,
    lookup: indices,
  };
}
function content(event: ReplayEvent) {
  return event.kind === "gap"
    ? event.reason
    : event.kind === "message"
      ? event.text
      : event.output;
}

import styles from "./pages/SessionExplorer/SessionExplorer.module.scss";

const identity = (e: { event: string; item: number }) => e.event + ":" + e.item;
function displayRows(replay: Replay) {
  const links = linkEvents(replay);
  const items = new Map<string, LogEvent[]>();
  for (const e of replay.log?.events ?? []) {
    const values = items.get(e.event) ?? [];
    values.push(e);
    items.set(e.event, values);
  }
  const answers = new Map<string, Answer>();
  for (const a of replay.answers ?? []) {
    answers.set(identity(a.question), a);
    if (a.reply) answers.set(identity(a.reply), a);
  }
  let previous: ReplayEvent | undefined;
  let group = -1;
  const groups = new Map<
    number,
    {
      labels: Map<string, number>;
      partial: boolean;
      names: Set<string>;
    }
  >();
  const commands = new Map<string, Set<string>>();
  for (const run of replay.log?.executions ?? []) {
    if (!run.names.length) continue;
    const names = commands.get(run.event) ?? new Set<string>();
    for (const name of run.names) {
      if (names.size === 3) break;
      names.add(name);
    }
    commands.set(run.event, names);
  }
  const jumps: { i: number; e: LogEvent }[] = [];
  const rows = links.rows.map((row, i) => {
    const contents = items.get(row.event.id) ?? [];
    for (const e of contents) {
      if (
        e.kind === "prompt" ||
        e.kind === "goal" ||
        e.kind === "question" ||
        e.kind === "reply" ||
        e.kind === "final"
      )
        jumps.push({ i, e });
    }
    const first = contents[0];
    // A physical tool row can carry multiple questions. Prefer the normalized
    // event and use only the recorded kind when the optional log is absent.
    const kind = first?.kind ?? row.event.kind;
    if (
      contents.length > 1 ||
      !(kind === "progress" || kind === "gap" || kind === "tool")
    ) {
      previous = undefined;
      return { ...row, contents, group: null };
    }
    if (
      !previous ||
      previous.source.agent !== row.event.source.agent ||
      previous.order + 1 !== row.event.order
    )
      group = i;
    previous = row.event;
    const summary = groups.get(group) ?? {
      labels: new Map<string, number>(),
      partial: false,
      names: new Set<string>(),
    };
    const label = kind === "tool" ? row.label : kind;
    summary.labels.set(label, (summary.labels.get(label) ?? 0) + 1);
    summary.partial ||=
      kind === "gap" &&
      (first?.text === "partial" ||
        (row.event.kind === "gap" && row.event.reason === "partial"));
    for (const name of commands.get(row.event.id) ?? [])
      if (summary.names.size < 3) summary.names.add(name);
    groups.set(group, summary);
    return { ...row, contents, group };
  });
  const firstTurn = rows.findIndex((r) => r.group === null);
  const opening = rows[firstTurn];
  const entry = opening?.contents[0];
  const recordedStart = entry
    ? entry.agent === null &&
      entry.confidence === "observed" &&
      (entry.kind === "goal" ||
        entry.kind === "prompt" ||
        (entry.kind === "message" && entry.role === "developer"))
    : !replay.log &&
      opening?.event.kind === "message" &&
      !opening.event.source.agent &&
      opening.event.speaker === "developer";
  // An observed prompt can itself follow a truncation. Check every preceding
  // row, including gaps that a disclosure hides behind an earlier tool.
  const missingStart =
    !recordedStart ||
    rows
      .slice(0, firstTurn)
      .some((r) => (r.contents[0]?.kind ?? r.event.kind) === "gap");
  return {
    ...links,
    rows,
    groups,
    answers,
    jumps,
    opening: Math.max(0, firstTurn),
    missingStart,
  };
}
type TimelineProps = Pick<DetailProps, "target" | "onTarget"> & {
  replay: Replay;
  exportAction?: React.ReactNode;
  interval?: { event: string };
};
function revealCitation(button: HTMLButtonElement) {
  const focus =
    button.querySelector<HTMLElement>('[data-citation="true"]') ?? button;
  const viewport = button.closest(".viewport");
  const oversized =
    focus.offsetHeight > (viewport?.clientHeight ?? window.innerHeight);
  focus.scrollIntoView?.({
    block: oversized ? "start" : "center",
    inline: "nearest",
  });
  if (oversized)
    viewport?.scrollIntoView?.({ block: "center", inline: "nearest" });
}
function revealEvent(button: HTMLButtonElement) {
  button.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}
function Timeline({
  replay,
  target,
  onTarget,
  interval,
  exportAction,
}: TimelineProps) {
  const { m, number, value } = useLocale();
  const review = useContext(ReviewContext);
  const citing = useContext(EvidenceContext);
  const reading = useContext(ReadingPanel);
  const key = replay.log?.key;
  const [expandedDetails, showDetails] = useState(false);
  const panelId = useId();
  const {
    rows,
    groups,
    opening,
    missingStart,
    answers,
    lookup,
    jumps,
    pairs,
    firstChild,
    previousSibling,
    nextSibling,
  } = useMemo(() => displayRows(replay), [replay]);
  function describe(label: string) {
    return label === "gap" || label === "toolCall" || label === "toolResult"
      ? m[label]
      : value(label);
  }
  const phases = {
    goal: m.logGoal,
    prompt: m.logPrompt,
    question: m.logQuestion,
    reply: m.logReply,
    progress: m.logProgress,
    final: m.logFinal,
  };
  function describeEntry(entry: LogEvent | undefined, label: string) {
    if (!entry || !(entry.kind in phases)) return describe(label);
    return (
      value(entry.role) + " · " + phases[entry.kind as keyof typeof phases]
    );
  }
  const statuses = {
    pending: m.logPending,
    choice: m.logChoice,
    ambiguous: m.logAmbiguous,
    "free-text": m.logFree,
  };
  const [index, select] = useState(opening),
    [item, selectItem] = useState(0);
  const [top, setTop] = useState(0);
  const [folded, fold] = useState<Set<number>>(() => new Set(groups.keys()));
  const [expanded, expand] = useState<Set<string>>(() => new Set());
  const viewport = useRef<HTMLDivElement>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const alignment = useRef<{
    button: HTMLButtonElement;
    reveal: (element: HTMLButtonElement) => void;
    scrollTop: number;
  } | null>(null);
  function releaseAlignment() {
    alignment.current = null;
  }
  const pending = useRef<{ index: number; item: number } | null>(null);
  const [sizes, resize] = useState(new Map<number, number>());
  const measured = useRef(sizes);
  const layout = useMemo(() => {
    const offsets: number[] = [],
      shown: number[] = [];
    let total = 0;
    for (const [i, row] of rows.entries()) {
      offsets.push(total);
      if (row.group !== null && row.group !== i && folded.has(row.group))
        continue;
      shown.push(i);
      total += sizes.get(i) ?? 96;
    }
    return { total, offsets, shown };
  }, [folded, rows, sizes]);
  const { shown, offsets, total } = layout;
  let lo = 0,
    hi = shown.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[shown[mid]] < top) lo = mid + 1;
    else hi = mid;
  }
  const start = Math.max(0, Math.min(lo - 1, shown.length - 11));
  const visible = shown.slice(start, start + 11);
  if (!visible.includes(index)) visible.push(index);
  visible.sort((a, b) => a - b);
  const current = rows[index];
  const { event, parent, parentUuid } = current;
  const pair = pairs.get(index);
  const links = [
    ["goParent", parent],
    ["firstChild", firstChild.get(index)],
    ["previousSibling", previousSibling.get(index)],
    ["nextSibling", nextSibling.get(index)],
    [pair !== undefined && pair < index ? "goCall" : "goResult", pair],
  ] as const;
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    [],
  );
  function stamp(time: number | null) {
    return time === null ? m.unknownDate : new Date(time).toISOString();
  }
  function jump(i: number, part = 0, full = false, reveal = true) {
    const row = rows[i];
    if (!row) return;
    const g = row.group;
    if (g !== null && reveal)
      fold((s) => {
        if (!s.has(g)) return s;
        const n = new Set(s);
        n.delete(g);
        return n;
      });
    if (full) expand((s) => new Set(s).add(row.event.id + ":" + part));
    pending.current = { index: i, item: part };
    select(i);
    selectItem(part);
    setTop(offsets[i]);
    if (
      i === index &&
      item === part &&
      !full &&
      (!reveal || g === null || !folded.has(g))
    ) {
      pending.current = null;
      viewport.current
        ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
        ?.focus();
    }
  }
  // A citation can virtualize the originating button out of the DOM.
  // Return by the original event and item, never by question text.
  const returnAnchor = useRef<ReviewAnchor | undefined>(undefined);
  const restoringTurn = useRef(false);
  const move = useRef(jump);
  move.current = jump;
  useLayoutEffect(() => {
    if (reading) {
      returnAnchor.current = reading.anchor;
      return;
    }
    const source = returnAnchor.current;
    returnAnchor.current = undefined;
    if (!source) return;
    const row = lookup.get(source.event);
    if (row === undefined) return;
    restoringTurn.current = true;
    move.current(row, source.item, true);
  }, [reading, lookup]);
  useLayoutEffect(() => {
    if (!interval) return;
    const i = lookup.get(interval.event);
    if (i !== undefined && rows[i].contents.length)
      move.current(i, rows[i].contents[0].item, true);
  }, [interval, lookup, rows]);
  useLayoutEffect(() => {
    if (!target) return;
    const { session } = replay;
    const i = lookup.get(target.event),
      entry =
        i === undefined
          ? undefined
          : rows[i].contents.find(
              (e) => e.item === target.item && e.agent === target.agent,
            );
    const text =
      target.option === null
        ? entry?.text
        : entry?.kind === "question"
          ? entry.options[target.option]
          : undefined;
    const valid =
      target.version === 3 &&
      target.id === session.id &&
      target.provider === session.provider &&
      target.revision === session.revision &&
      text !== undefined &&
      Number.isInteger(target.start) &&
      Number.isInteger(target.end) &&
      target.start >= 0 &&
      target.end > target.start &&
      target.end <= text.length &&
      !/\p{Surrogate}/u.test(text.slice(target.start, target.end));
    if (valid && i !== undefined) move.current(i, target.item, true);
    onTarget?.(valid);
  }, [target, replay, lookup, rows, onTarget]);
  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box) return;
    if (pending.current?.index === index && pending.current.item === item) {
      const button = box.querySelector<HTMLButtonElement>(
        '[aria-pressed="true"]',
      );
      if (button) {
        pending.current = null;
        const y =
          button.getBoundingClientRect().top -
          box.getBoundingClientRect().top +
          box.scrollTop;
        if (
          y < box.scrollTop ||
          y + button.offsetHeight > box.scrollTop + box.clientHeight
        )
          box.scrollTop = Math.max(0, y - 12);
        const trigger = restoringTurn.current
          ? button.parentElement?.querySelector<HTMLButtonElement>(
              "[data-review-turn]",
            )
          : undefined;
        restoringTurn.current = false;
        (trigger ?? button).focus({ preventScroll: true });
        const citation =
          (interval && button.dataset.event === interval.event) ||
          (target &&
            button.dataset.event === target.event &&
            button.dataset.item === String(target.item));
        const reveal = citation ? revealCitation : revealEvent;
        const focused = trigger ?? button;
        reveal(focused);
        alignment.current = {
          button: focused,
          reveal,
          scrollTop: box.scrollTop,
        };
        setTop(box.scrollTop);
      }
    }
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const changes = new Map<number, number>();
      let shift = 0;
      for (const { target: node } of entries) {
        const i = Number(node.getAttribute("data-position")),
          h = Math.ceil(node.getBoundingClientRect().height);
        const old = sizes.get(i) ?? 96;
        if (!h || old === h) continue;
        changes.set(i, h);
        if (offsets[i] + old <= box.scrollTop) shift += h - old;
      }
      if (changes.size) {
        resize((prev) => new Map([...prev, ...changes]));
        if (shift) {
          box.scrollTop += shift;
          if (alignment.current) alignment.current.scrollTop = box.scrollTop;
          setTop(box.scrollTop);
        }
      }
    });
    for (const node of box.querySelectorAll("[data-position]"))
      observer.observe(node);
    return () => observer.disconnect();
  });
  // The first jump can be clamped by the estimated list height. Reposition
  // after measured offsets are committed, until the user takes control.
  useLayoutEffect(() => {
    if (measured.current === sizes) return;
    measured.current = sizes;
    const pendingAlignment = alignment.current;
    if (
      !pendingAlignment ||
      document.activeElement !== pendingAlignment.button
    ) {
      releaseAlignment();
      return;
    }
    pendingAlignment.reveal(pendingAlignment.button);
    if (viewport.current)
      pendingAlignment.scrollTop = viewport.current.scrollTop;
  });
  function collapse(group: number) {
    const next = new Set(folded).add(group);
    pending.current = { index: group, item: 0 };
    select(group);
    selectItem(0);
    fold(next);
  }
  function activityLabel(i: number) {
    const summary = groups.get(i);
    if (!summary) return "";
    const show = folded.has(i);
    if (summary.labels.size === 1 && summary.labels.has("progress"))
      return (
        (show ? m.logShow : m.logHide) +
        " · " +
        number(summary.labels.get("progress") ?? 0)
      );
    const labels = [...summary.labels].map(
      ([label, count]) =>
        (label === "progress" ? m.logProgress : describe(label)) +
        " × " +
        number(count),
    );
    if (summary.partial) labels.push(m.incomplete);
    return [
      show ? m.showActivity : m.hideActivity,
      ...summary.names,
      ...labels,
    ].join(" · ");
  }
  const selected = current.contents.find((e) => e.item === item);
  const body = (entry: LogEvent | undefined, raw: ReplayEvent) => {
    if (entry?.kind === "gap")
      return entry.text === "partial" ? m.incomplete : m.gap;
    return entry && entry.kind !== "tool" ? entry.text : content(raw);
  };
  return (
    <>
      {missingStart && <p>{m.logMissing}</p>}
      <div className="jump">
        <h3>
          {number(rows.length)} {m.timelineCount(rows.length)}
        </h3>
        {groups.size > 1 && (
          <button
            type="button"
            onClick={() => {
              if (folded.size) fold(new Set());
              else {
                fold(new Set(groups.keys()));
                if (current.group !== null) {
                  select(current.group);
                  selectItem(0);
                }
              }
            }}
          >
            {folded.size ? m.logShowAll : m.logHideAll}
          </button>
        )}
        {jumps.length > 0 && (
          <select
            className={styles.jumpSelect}
            aria-label={m.logJump}
            value=""
            onChange={(e) => {
              const next = jumps[Number(e.target.value)];
              if (e.target.value && next) jump(next.i, next.e.item, true);
            }}
          >
            <option value="">{m.logJump}</option>
            {jumps.map(({ i, e }, n) => (
              <option value={n} key={identity(e)}>
                {i + 1} ·{" "}
                {e.kind in phases ? phases[e.kind as keyof typeof phases] : ""}{" "}
                · {e.text.slice(0, 48)}
              </option>
            ))}
          </select>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            jump(Number(new FormData(e.currentTarget).get("number")) - 1);
          }}
        >
          <label>
            {m.eventNumber}
            <input
              name="number"
              type="number"
              required
              min="1"
              max={rows.length}
            />
          </label>
          <button type="submit">{m.jump}</button>
        </form>
        {exportAction}
      </div>
      <div
        className={"viewport " + styles.reading}
        ref={viewport}
        onWheelCapture={releaseAlignment}
        onPointerDownCapture={releaseAlignment}
        onKeyDownCapture={releaseAlignment}
        onTouchMoveCapture={releaseAlignment}
        onScroll={(e) => {
          const { scrollTop } = e.currentTarget;
          if (alignment.current && alignment.current.scrollTop !== scrollTop)
            releaseAlignment();
          setTop(scrollTop);
        }}
      >
        <ol aria-label={m.timeline} style={{ height: total }}>
          {visible.map((i) => {
            const row = rows[i],
              g = row.group;
            return (
              <li
                key={row.event.id}
                data-position={i}
                style={{ top: offsets[i] }}
                aria-posinset={i + 1}
                aria-setsize={rows.length}
              >
                {g === i && !folded.has(i) && (
                  <button
                    className={styles.action}
                    type="button"
                    aria-expanded="true"
                    onClick={() => collapse(i)}
                  >
                    {activityLabel(i)}
                  </button>
                )}
                {(row.contents.length ? row.contents : [undefined]).map(
                  (entry) => {
                    const part = entry?.item ?? 0;
                    const k = row.event.id + ":" + part;
                    const text =
                      (entry?.kind ?? row.event.kind) === "tool"
                        ? m.logToolDetails
                        : body(entry, row.event);
                    const collapsed = g !== null && folded.has(g);
                    const long = text.length > 420;
                    const answer = answers.get(k);
                    const linked =
                      entry?.kind === "question"
                        ? answer?.reply
                        : entry?.kind === "reply"
                          ? answer?.question
                          : null;
                    const replyIndex =
                      entry?.kind === "question" && answer?.reply
                        ? lookup.get(answer.reply.event)
                        : undefined;
                    const replyTime =
                      replyIndex === undefined ? null : rows[replyIndex].time;
                    const active = i === index && part === item;
                    return (
                      <div key={k}>
                        <button
                          type="button"
                          data-event={row.event.id}
                          data-item={part}
                          data-speaker={entry?.role ?? "unknown"}
                          className={
                            collapsed ? styles.activity : styles.message
                          }
                          aria-expanded={collapsed ? false : undefined}
                          tabIndex={active || collapsed ? 0 : -1}
                          aria-pressed={active}
                          onPointerDown={(event) => {
                            pointerStart.current = {
                              x: event.clientX,
                              y: event.clientY,
                            };
                          }}
                          onClick={(event) => {
                            const start = pointerStart.current;
                            pointerStart.current = null;
                            const selection = window.getSelection();
                            if (
                              event.detail > 0 &&
                              start &&
                              Math.hypot(
                                start.x - event.clientX,
                                start.y - event.clientY,
                              ) > 2 &&
                              selection &&
                              !selection.isCollapsed &&
                              selection.containsNode(event.currentTarget, true)
                            )
                              return;
                            jump(i, part);
                          }}
                          onKeyDown={(e) => {
                            const pos = shown.indexOf(i);
                            if (
                              e.key === "ArrowDown" &&
                              part + 1 < row.contents.length
                            ) {
                              e.preventDefault();
                              jump(i, part + 1);
                              return;
                            }
                            if (e.key === "ArrowUp" && part > 0) {
                              e.preventDefault();
                              jump(i, part - 1);
                              return;
                            }
                            const dest = {
                              ArrowDown: shown[pos + 1],
                              ArrowUp: shown[pos - 1],
                              Home: 0,
                              End: shown.at(-1),
                            }[e.key];
                            if (dest !== undefined) {
                              e.preventDefault();
                              jump(
                                dest,
                                e.key === "ArrowUp" || e.key === "End"
                                  ? (rows[dest].contents.at(-1)?.item ?? 0)
                                  : 0,
                                false,
                                false,
                              );
                            }
                          }}
                        >
                          {collapsed ? (
                            <strong>{activityLabel(i)}</strong>
                          ) : (
                            <>
                              <span
                                aria-hidden="true"
                                className={styles.avatar}
                              >
                                {(entry?.role ?? "unknown") === "developer"
                                  ? "●"
                                  : (entry?.role ?? "unknown") === "assistant"
                                    ? "✦"
                                    : "·"}
                              </span>
                              <strong>
                                {i + 1} · {describeEntry(entry, row.label)}
                              </strong>
                              {row.time === null ? (
                                <span className={styles.stamp}>
                                  {m.unknownDate}
                                </span>
                              ) : (
                                <time className={styles.stamp}>
                                  {clock.format(row.time)}
                                </time>
                              )}
                            </>
                          )}
                          {!collapsed && (
                            <span className={styles.prose}>
                              {long && !expanded.has(k)
                                ? text.slice(0, 420) + "…"
                                : text}
                            </span>
                          )}
                          {!collapsed && entry?.kind === "question" && (
                            <>
                              {entry.header && <small>{entry.header}</small>}
                              {entry.options.map((option, n) => {
                                const chosen =
                                  answer?.status === "choice" &&
                                  answer.selected === n;
                                return (
                                  <span
                                    key={JSON.stringify([
                                      entry.event,
                                      entry.item,
                                      n,
                                    ])}
                                    data-chosen={chosen}
                                    data-citation={
                                      (active &&
                                        target?.event === row.event.id &&
                                        target.item === part &&
                                        target.option === n) ||
                                      undefined
                                    }
                                    className={styles.option}
                                  >
                                    {chosen && (
                                      <span className={styles.check}>
                                        ✓ {m.logChoice} ·{" "}
                                      </span>
                                    )}
                                    {option}
                                    {entry.descriptions?.[n] && (
                                      <small>{entry.descriptions[n]}</small>
                                    )}
                                  </span>
                                );
                              })}
                              <small>
                                {answer
                                  ? statuses[answer.status]
                                  : m.logPending}
                                {replyTime !== null && (
                                  <time> · {clock.format(replyTime)}</time>
                                )}
                              </small>
                            </>
                          )}
                          {entry?.kind === "reply" && !linked && (
                            <small>{m.logUnlinked}</small>
                          )}
                        </button>
                        {!collapsed &&
                          review &&
                          !citing &&
                          key &&
                          entry?.kind === "question" &&
                          entry.agent === null &&
                          entry.confidence === "observed" && (
                            <button
                              type="button"
                              className={styles.action}
                              data-review-turn=""
                              disabled={!!reading}
                              aria-label={m.review + " · " + entry.text}
                              onClick={(e) => {
                                e.currentTarget.focus({ preventScroll: true });
                                review(key, {
                                  event: entry.event,
                                  item: entry.item,
                                });
                              }}
                            >
                              {m.review}
                            </button>
                          )}
                        {long && !collapsed && (
                          <button
                            className={styles.action}
                            type="button"
                            aria-expanded={expanded.has(k)}
                            onClick={() =>
                              expand((s) => {
                                const copy = new Set(s);
                                if (!copy.delete(k)) copy.add(k);
                                return copy;
                              })
                            }
                          >
                            {expanded.has(k) ? m.logLess : m.logMore}
                          </button>
                        )}
                        {linked && (
                          <button
                            type="button"
                            className={styles.action}
                            onClick={() => {
                              const dest = lookup.get(linked.event);
                              if (dest !== undefined)
                                jump(dest, linked.item, true);
                            }}
                          >
                            {entry?.kind === "reply"
                              ? m.logOriginal
                              : m.logResponded}
                          </button>
                        )}
                      </div>
                    );
                  },
                )}
              </li>
            );
          })}
        </ol>
      </div>
      <article aria-label={m.selectedEvent}>
        <button
          type="button"
          className="diagnostics"
          aria-controls={panelId}
          aria-expanded={expandedDetails}
          onClick={() => showDetails((open) => !open)}
        >
          <span aria-hidden="true">{expandedDetails ? "−" : "+"}</span>{" "}
          {m.technicalDetails}
        </button>
        <div id={panelId} hidden={!expandedDetails}>
          {expandedDetails && (
            <>
              <h3>
                {index + 1} · {describeEntry(selected, current.label)}
              </h3>
              <p>
                {stamp(current.time)} · {event.id}
              </p>
              <p>
                {m.segment} {event.source.segment} · {m.line}{" "}
                {event.source.line}
                {event.source.block !== undefined &&
                  " · " + m.block + " " + event.source.block}
                {event.kind === "tool" && " · " + m.callId + " " + event.callId}
                {event.source.agent &&
                  " · " + m.agent + " " + event.source.agent}
                {parentUuid && " · " + m.parent + " " + parentUuid}
              </p>
              <p className="event-content">
                {event.kind === "gap" ? event.reason : body(selected, event)}
              </p>
              {links.map(
                ([label, dest]) =>
                  dest !== undefined && (
                    <button
                      key={label}
                      type="button"
                      onClick={() => jump(dest)}
                    >
                      {m[label]}
                    </button>
                  ),
              )}
            </>
          )}
        </div>
      </article>
    </>
  );
}
