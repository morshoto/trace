import { createContext, useContext } from "react";
import { useLocale } from "./locale.js";
import type {
  Activity,
  Key,
  ReplayEvent,
  Session,
  ReplayV3,
} from "@trace-internal/sdk";
import type { Result } from "../../../contracts/v2/client.mjs";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./timeline.css";
import { SessionSummary } from "./session-summary.js";

type Replay = {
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

type OpenReview = (key: Key) => void;
export const ReviewContext = createContext<OpenReview | undefined>(undefined);
type DetailProps = {
  onReview?: OpenReview;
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
  onReview,
  onDirectory,
  sessionKey,
  detail,
  close,
}: DetailProps) {
  const { m } = useLocale();
  const review = useContext(ReviewContext);
  const open = onReview ?? review;
  const [state, setState] = useState<Replay | "loading" | "failed">("loading");
  const [source, bind] = useState(() => detail);
  if (source !== detail) {
    bind(() => detail);
    setState("loading");
  }
  const back = useRef<HTMLButtonElement>(null);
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
        if (active)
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
  return (
    <section className="timeline" aria-label={m.detail}>
      <button ref={back} type="button" onClick={close}>
        {m.back}
      </button>
      {open && typeof state !== "string" && (
        <button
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
      {typeof state !== "string" && state.log ? (
        <SessionSummary
          log={state.log}
          counts={state.commandCounts}
          onDirectory={onDirectory}
        />
      ) : (
        <>
          <h2>{sessionKey.id}</h2>
          <p>
            {sessionKey.provider} · {m.revision} {sessionKey.revision}
          </p>
        </>
      )}
      {state === "loading" ? (
        <output>{m.loadingEvents}</output>
      ) : state === "failed" ? (
        <p role="alert">{m.sessionUnavailable}</p>
      ) : state.session.events.length ? (
        <Timeline replay={state} />
      ) : (
        <output>{m.noEvents}</output>
      )}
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
      stamp: time === null ? null : new Date(time).toISOString(),
    };
  });
  return { rows, pairs, firstChild, previousSibling, nextSibling };
}
function content(event: ReplayEvent) {
  return event.kind === "gap"
    ? event.reason
    : event.kind === "message"
      ? event.text
      : event.output;
}

const height = 96;
function Timeline({ replay }: { replay: Replay }) {
  const { m, number, value } = useLocale();
  function describe(label: string) {
    return label === "gap" || label === "toolCall" || label === "toolResult"
      ? m[label]
      : value(label);
  }
  const { rows, pairs, firstChild, previousSibling, nextSibling } = useMemo(
    () => linkEvents(replay),
    [replay],
  );
  const [index, select] = useState(0);
  const [top, setTop] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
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
  const start = Math.max(0, Math.floor(top / height) - 3);
  // Pin the selected button so scrolling cannot unmount keyboard focus.
  const visible = Array.from(
    { length: Math.min(14, rows.length - start) },
    (_, j) => start + j,
  );
  if (index < start) visible.unshift(index);
  else if (index >= start + visible.length) visible.push(index);
  function jump(i: number) {
    const box = viewport.current;
    if (!box || !rows[i]) return;
    const y = i * height;
    if (y < box.scrollTop || y + height > box.scrollTop + box.clientHeight)
      box.scrollTop = Math.max(0, y - (box.clientHeight - height) / 2);
    setTop(box.scrollTop);
    if (index === i && active.current) {
      active.current.focus();
      return;
    }
    pending.current = true;
    select(i);
  }
  useLayoutEffect(() => {
    if (pending.current && active.current) {
      active.current.focus();
      pending.current = false;
    }
  });
  return (
    <>
      <div className="jump">
        <h3>
          {number(rows.length)} {m.timelineCount}
        </h3>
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
      </div>
      <div
        className="viewport"
        ref={viewport}
        onScroll={(e) => setTop(e.currentTarget.scrollTop)}
      >
        <ol aria-label={m.timeline} style={{ height: rows.length * height }}>
          {visible.map((i) => {
            const { event: row, label, stamp } = rows[i];
            return (
              <li
                key={row.id}
                style={{ top: i * height, height }}
                aria-posinset={i + 1}
                aria-setsize={rows.length}
              >
                <button
                  type="button"
                  ref={i === index ? active : undefined}
                  data-event={row.id}
                  tabIndex={i === index ? 0 : -1}
                  aria-pressed={i === index}
                  onClick={() => jump(i)}
                  onKeyDown={(e) => {
                    const target = {
                      ArrowDown: i + 1,
                      ArrowUp: i - 1,
                      Home: 0,
                      End: rows.length - 1,
                    }[e.key];
                    if (target !== undefined) {
                      e.preventDefault();
                      jump(target);
                    }
                  }}
                >
                  <strong>
                    {i + 1} · {describe(label)}
                  </strong>
                  <span>{stamp ?? m.unknownDate}</span>
                  <span>{content(row)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <article aria-label={m.selectedEvent}>
        <h3>
          {index + 1} · {describe(current.label)}
        </h3>
        <p>
          {current.stamp ?? m.unknownDate} · {event.id}
        </p>
        <p>
          {m.segment} {event.source.segment} · {m.line} {event.source.line}
          {event.source.block !== undefined &&
            ` · ${m.block} ${event.source.block}`}
          {event.kind === "tool" && ` · ${m.callId} ${event.callId}`}
          {event.source.agent && ` · ${m.agent} ${event.source.agent}`}
          {parentUuid && ` · ${m.parent} ${parentUuid}`}
        </p>
        <p className="event-content">{content(event)}</p>
        {links.map(
          ([label, target]) =>
            target !== undefined && (
              <button key={label} type="button" onClick={() => jump(target)}>
                {m[label]}
              </button>
            ),
        )}
      </article>
    </>
  );
}
