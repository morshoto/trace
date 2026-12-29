import { ReviewContext } from "./timeline.js";
import {
  useLocale,
  LocaleProvider,
  LanguagePicker,
  type Locale,
} from "./locale.js";
import type { LocalClient } from "./bridge.js";
import type { Key, StatsFilters } from "@trace-internal/sdk";
import {
  type ReactNode,
  useLayoutEffect,
  useId,
  useState,
  useRef,
  useSyncExternalStore,
} from "react";
import { pages, type Route } from "./pages/index.js";
import type { SessionExplorerProps } from "./pages/SessionExplorer/index.js";
import type { SessionSampleProps } from "./pages/SessionSample/index.js";
import "./shell.css";

export function route(hash: string): Route {
  if (!hash || hash === "#" || hash === "#overview") return "overview";
  if (hash === "#explorer") return "explorer";
  return hash === "#session" ? "session" : "missing";
}
function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}
export function Shell({
  local,
  settings,
  session,
  explorer,
}: {
  local?: LocalClient;
  settings?: ReactNode;
  session?: SessionSampleProps;
  explorer: () => SessionExplorerProps;
}) {
  const routeKey = useSyncExternalStore(subscribe, () => route(location.hash));
  const current = local && routeKey === "session" ? "missing" : routeKey;
  const [review, showReview] = useState<{
    key: Key;
    owner: Route;
    client: LocalClient;
  }>();
  const restore = useRef<{ trigger: HTMLElement; top: number } | null>(null);
  const reviewing = review?.owner === current && review.client === local;
  function openReview(key: Key) {
    if (!local?.review) return;
    if (document.activeElement instanceof HTMLElement)
      restore.current = {
        trigger: document.activeElement,
        top: window.scrollY,
      };
    showReview({ key, owner: current, client: local });
  }
  useLayoutEffect(() => {
    if (reviewing) window.scrollTo(0, 0);
    else if (review) {
      restore.current = null;
      showReview(undefined);
    } else if (restore.current) {
      restore.current.trigger.focus({ preventScroll: true });
      window.scrollTo(0, restore.current.top);
      restore.current = null;
    }
  }, [reviewing, review]);
  const [filters, change] = useState<StatsFilters>({});
  const [selection, select] =
    useState<SessionExplorerProps["initialFilters"]>();
  function open(next: StatsFilters & { hour?: number; directory?: string }) {
    select({ ...next, dateMode: "activity" });
    location.hash = "explorer";
  }
  const views: Record<Route, ReactNode> = {
    overview: (
      <pages.overview
        local={!!local}
        indexed={
          local && {
            stats: local.stats,
            detail: local.detail,
            filters,
            change,
            open,
          }
        }
      />
    ),
    session:
      local || !session ? (
        <pages.overview local />
      ) : (
        <pages.session {...session} />
      ),
    explorer: (
      <pages.explorer
        {...explorer()}
        facets={!!local}
        initialFilters={selection}
      />
    ),
    missing: <pages.missing />,
    review:
      reviewing && local?.review ? (
        <pages.review
          sessionKey={review.key}
          load={local.review}
          save={local.save}
          back={() => showReview(undefined)}
        />
      ) : null,
  };
  return (
    <PageFrame
      current={current}
      settings={settings}
      local={!!local}
      reviewing={reviewing}
      exitReview={() => showReview(undefined)}
    >
      <ReviewContext.Provider value={local?.review ? openReview : undefined}>
        <div hidden={reviewing}>{views[current]}</div>
        {views.review}
      </ReviewContext.Provider>
    </PageFrame>
  );
}

type FrameProps = {
  current: Route;
  settings?: ReactNode;
  local?: boolean;
  children: ReactNode;
  previewLocale?: Locale;
  reviewing?: boolean;
  exitReview?: () => void;
};
export function PageFrame({ previewLocale, ...props }: FrameProps) {
  return (
    <LocaleProvider initial={previewLocale}>
      <Frame {...props} />
    </LocaleProvider>
  );
}
function Frame({
  current: owner,
  settings,
  local,
  children,
  reviewing,
  exitReview,
}: FrameProps) {
  const current = reviewing ? "review" : owner;
  const { m } = useLocale();
  const pickerId = useId();
  const picker = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(current);
  useLayoutEffect(() => {
    document.title = `${m[current]} · Trace`;
    if (previous.current !== current) heading.current?.focus();
    previous.current = current;
  }, [current, m]);
  return (
    <>
      <header className="mast">
        <div>
          <strong className="wordmark">
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M2 7h10l4-4h6M2 12h12l4-4h4M2 17h8l4 4h8"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              />
            </svg>
            Trace
          </strong>
          <nav aria-label={m.dashboard}>
            {(local
              ? (["overview", "explorer"] as const)
              : (["overview", "session"] as const)
            ).map((id) => (
              <a
                onClick={reviewing ? exitReview : undefined}
                key={id}
                href={`#${id}`}
                aria-current={current === id ? "page" : undefined}
              >
                {m[id]}
              </a>
            ))}
          </nav>
          {settings}
        </div>
      </header>
      <a
        href={"#" + pickerId}
        className="language-skip"
        onClick={(event) => {
          event.preventDefault();
          picker.current?.querySelector("select")?.focus();
        }}
      >
        {m.language}
      </a>
      <main key={owner}>
        <p className="context">
          {local ? m.localWorkspace : m.syntheticWorkspace}
        </p>
        <h1 ref={heading} tabIndex={-1}>
          {m[current]}
        </h1>
        {children}
      </main>
      <footer ref={picker} className="language">
        <LanguagePicker id={pickerId} />
      </footer>
    </>
  );
}
