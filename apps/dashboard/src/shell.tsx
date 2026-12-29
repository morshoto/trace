import type { LocalClient } from "./bridge.js";
import type { StatsFilters } from "@trace-internal/sdk";
import {
  type ReactNode,
  useLayoutEffect,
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
const titles = {
  overview: "Overview",
  session: "Session sample",
  explorer: "Session Explorer",
  missing: "Page not found",
} satisfies Record<Route, string>;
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
  const [filters, change] = useState<StatsFilters>({});
  const [selection, select] =
    useState<SessionExplorerProps["initialFilters"]>();
  function open(next: StatsFilters) {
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
    explorer: <pages.explorer {...explorer()} initialFilters={selection} />,
    missing: <pages.missing />,
  };
  return (
    <PageFrame current={current} settings={settings} local={!!local}>
      {views[current]}
    </PageFrame>
  );
}

export function PageFrame({
  current,
  settings,
  local,
  children,
}: {
  current: keyof typeof titles;
  settings?: ReactNode;
  local?: boolean;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(current);
  useLayoutEffect(() => {
    document.title = `${titles[current]} · Trace`;
    if (previous.current !== current) heading.current?.focus();
    previous.current = current;
  }, [current]);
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
          <nav aria-label="Dashboard">
            {(local
              ? (["overview", "explorer"] as const)
              : (["overview", "session"] as const)
            ).map((id) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={current === id ? "page" : undefined}
              >
                {titles[id]}
              </a>
            ))}
          </nav>
          {settings}
        </div>
      </header>
      <main key={current}>
        <p className="context">
          {local
            ? "Local workspace · Private"
            : "Synthetic workspace · Private"}
        </p>
        <h1 ref={heading} tabIndex={-1}>
          {titles[current]}
        </h1>
        {children}
      </main>
    </>
  );
}
