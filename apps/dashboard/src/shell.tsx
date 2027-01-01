import type {
  Key,
  PrivateBriefing,
  ReplayV3,
  StatsFilters,
} from "@trace-internal/sdk";
import {
  type ReactNode,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { LocalClient } from "./bridge.js";
import { EvidenceContext, matchesCitation } from "./evidence.js";
import { ExportContext } from "./export-context.js";
import {
  LanguagePicker,
  type Locale,
  LocaleProvider,
  useLocale,
} from "./locale.js";
import { pages, type Route } from "./pages/index.js";
import type { SessionExplorerProps } from "./pages/SessionExplorer/index.js";
import type { SessionSampleProps } from "./pages/SessionSample/index.js";
import type { Citation } from "./review.js";
import { SkillContext } from "./skills.js";
import {
  type ActiveDetail,
  DetailContext,
  ReadingPanel,
  type ReviewAnchor,
  ReviewContext,
} from "./timeline.js";
import "./shell.css";

export function route(hash: string): Route {
  if (!hash || hash === "#" || hash === "#overview") return "overview";
  if (hash === "#oneOnOne") return "oneOnOne";
  if (hash === "#growth") return "growth";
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
  const editor = useMemo(
    () =>
      local?.readBriefing && local.editBriefing
        ? {
            search: local.search,
            readBriefing: local.readBriefing,
            editBriefing: local.editBriefing,
          }
        : undefined,
    [local],
  );
  const current =
    (local && routeKey === "session") ||
    (!editor && routeKey === "oneOnOne") ||
    (routeKey === "growth" && !local?.growth)
      ? "missing"
      : routeKey;
  const skillsHeading = useRef<HTMLHeadingElement>(null);
  const [review, showReview] = useState<{
    key: Key;
    owner: Route;
    client: LocalClient;
    anchor?: ReviewAnchor;
    skillLog?: ReplayV3;
    studio?: boolean;
  }>();
  const restore = useRef<{ trigger: HTMLElement; top: number } | null>(null);
  const reviewing = review?.owner === current && review.client === local;
  const [agenda, present] = useState<{
    draft: PrivateBriefing;
    trigger: HTMLElement;
    top: number;
  }>();
  const agendaOrigin = useRef<
    { trigger: HTMLElement; top: number } | undefined
  >(undefined);
  function openAgenda(draft: PrivateBriefing) {
    if (document.activeElement instanceof HTMLElement) {
      generation.current++;
      present({ draft, trigger: document.activeElement, top: window.scrollY });
    }
  }
  function closeAgenda() {
    agendaOrigin.current = agenda;
    present(undefined);
  }
  useLayoutEffect(() => {
    if (!reviewing) {
      present(undefined);
      agendaOrigin.current = undefined;
    } else if (agenda) window.scrollTo(0, 0);
    else if (agendaOrigin.current) {
      agendaOrigin.current.trigger.focus({ preventScroll: true });
      window.scrollTo(0, agendaOrigin.current.top);
      agendaOrigin.current = undefined;
    }
  }, [agenda, reviewing]);
  const [jump, visit] = useState<Citation | "missing">();
  const origin = useRef<{ trigger: HTMLElement; top: number } | null>(null);
  const generation = useRef(0);
  const onTarget = useCallback((found: boolean) => {
    if (!found) visit("missing");
  }, []);
  const detach = useCallback(() => {
    generation.current++;
    origin.current = null;
    restore.current = null;
    visit(undefined);
    present(undefined);
    showReview(undefined);
  }, []);
  function returnToReview() {
    generation.current++;
    visit(undefined);
  }
  useLayoutEffect(() => {
    if (!reviewing || !jump || agenda) return;
    function exitCitation(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        event.stopImmediatePropagation();
        generation.current++;
        visit(undefined);
      }
    }
    window.addEventListener("keydown", exitCitation, true);
    return () => window.removeEventListener("keydown", exitCitation, true);
  }, [reviewing, jump, agenda]);
  async function openEvidence(c: Citation) {
    if (!review || !reviewing) return;
    const ticket = ++generation.current;
    const trigger = document.activeElement;
    const top = window.scrollY;
    const result = await review.client.detail(review.key).catch(() => null);
    if (ticket !== generation.current || !trigger?.isConnected) return;
    if (trigger instanceof HTMLElement) origin.current = { trigger, top };
    visit(result?.ok && matchesCitation(result.value.log, c) ? c : "missing");
  }
  useLayoutEffect(() => {
    if (!reviewing) {
      generation.current++;
      origin.current = null;
      visit(undefined);
    } else if (!jump && origin.current) {
      origin.current.trigger.focus({ preventScroll: true });
      window.scrollTo(0, origin.current.top);
      origin.current = null;
    }
  }, [reviewing, jump]);
  function openReview(
    key: Key,
    skillLog?: ReplayV3,
    studio = false,
    anchor?: ReviewAnchor,
  ) {
    if (!local || (studio ? !local.share : !skillLog && !local.review)) return;
    if (document.activeElement instanceof HTMLElement)
      restore.current = {
        trigger: document.activeElement,
        top: window.scrollY,
      };
    showReview({
      key,
      anchor,
      owner: current,
      client: local,
      skillLog,
      studio,
    });
  }
  useLayoutEffect(() => {
    if (reviewing) {
      if (review.studio) window.scrollTo(0, 0);
      else if (review.skillLog) skillsHeading.current?.focus();
    } else if (review) {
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
  const explorerState = useMemo<SessionExplorerProps["memory"]>(
    () => (local ? {} : undefined),
    [local],
  );
  function open(next: StatsFilters & { hour?: number; directory?: string }) {
    if (explorerState) explorerState.current = undefined;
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
    growth: local?.growth ? (
      <pages.growth load={local.growth} detail={local.detail} />
    ) : null,
    explorer: (
      <pages.explorer
        {...explorer()}
        facets={!!local}
        memory={explorerState}
        initialFilters={selection}
      />
    ),
    missing: <pages.missing />,
    oneOnOne:
      reviewing && agenda ? (
        <pages.oneOnOne
          client={editor}
          draft={agenda.draft}
          back={closeAgenda}
        />
      ) : editor ? (
        <pages.oneOnOne client={editor} />
      ) : null,
    presentation: null,
    studio:
      reviewing && review.studio && local?.share ? (
        <pages.studio
          sessionKey={review.key}
          share={local.share}
          write={local.writeShare}
          present={local.present}
          back={() => showReview(undefined)}
        />
      ) : null,
    review:
      reviewing && !review.studio && !review.skillLog && local?.review ? (
        <pages.review
          sessionKey={review.key}
          embedded
          key={JSON.stringify([review.anchor?.event, review.anchor?.item])}
          anchor={review.anchor}
          load={local.review}
          suspended={!!agenda && !!editor}
          briefing={local.briefing}
          onAgenda={openAgenda}
          save={local.save}
          onEvidence={openEvidence}
          back={
            agenda
              ? closeAgenda
              : jump
                ? returnToReview
                : () => showReview(undefined)
          }
        />
      ) : null,
    skills:
      reviewing && review.skillLog ? (
        <pages.skills
          sessionKey={review.key}
          embedded
          suspended={!!jump}
          log={review.skillLog}
          load={review.client.skills}
          evaluation={review.client.evaluation}
          onEvidence={openEvidence}
          back={jump ? returnToReview : () => showReview(undefined)}
        />
      ) : null,
  };
  return (
    <PageFrame
      current={current}
      settings={settings}
      local={!!local}
      reviewing={
        reviewing && (review.studio || agenda)
          ? review.studio
            ? "studio"
            : "oneOnOne"
          : undefined
      }
      exitReview={() => showReview(undefined)}
    >
      <SkillContext.Provider value={local ? openReview : undefined}>
        <ReviewContext.Provider
          value={
            local?.review
              ? (key, anchor) => openReview(key, undefined, false, anchor)
              : undefined
          }
        >
          <EvidenceContext.Provider
            value={
              reviewing && jump
                ? {
                    target: jump === "missing" ? undefined : jump.evidence,
                    onTarget,
                    fromSkills: !!review.skillLog,
                    back: returnToReview,
                  }
                : undefined
            }
          >
            <ExportContext.Provider
              value={
                local?.share
                  ? (key) => openReview(key, undefined, true)
                  : undefined
              }
            >
              <ReadingPanel.Provider
                value={
                  reviewing && !review.studio
                    ? {
                        key: review.key,
                        anchor: review.anchor,
                        detach,
                        content: (
                          <div
                            className="reading-panel"
                            hidden={!!jump || !!agenda}
                          >
                            {views.review}
                            {views.skills && (
                              <>
                                <SkillsHeading
                                  heading={skillsHeading}
                                  back={() => showReview(undefined)}
                                />
                                {views.skills}
                              </>
                            )}
                          </div>
                        ),
                      }
                    : null
                }
              >
                <div hidden={reviewing && (review.studio || !!agenda)}>
                  {views[current]}
                </div>
              </ReadingPanel.Provider>
            </ExportContext.Provider>
          </EvidenceContext.Provider>
          {reviewing && agenda && views.oneOnOne}
          {views.studio}
        </ReviewContext.Provider>
      </SkillContext.Provider>
    </PageFrame>
  );
}

function SkillsHeading({
  heading,
  back,
}: {
  heading: React.Ref<HTMLHeadingElement>;
  back: () => void;
}) {
  const { m } = useLocale();
  return (
    <div className="reading-heading">
      <button type="button" onClick={back}>
        ← {m.reviewBack}
      </button>
      <h2 ref={heading} tabIndex={-1}>
        {m.skills}
      </h2>
    </div>
  );
}

type FrameProps = {
  current: Route;
  settings?: ReactNode;
  local?: boolean;
  children: ReactNode;
  previewLocale?: Locale;
  reviewing?: "review" | "skills" | "oneOnOne" | "studio";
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
  const current = reviewing ?? owner;
  const { m } = useLocale();
  const pickerId = useId();
  const picker = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [detail, setDetail] = useState<ActiveDetail>();
  const showingDetail = Boolean(
    detail &&
      !reviewing &&
      (owner === "overview" || owner === "explorer" || owner === "growth"),
  );
  const activeDetail = showingDetail && detail?.sessionTitle;
  const title = showingDetail ? m.detailHeading : m[current];
  const previous = useRef(current);
  useLayoutEffect(() => {
    document.title = `${title} · Trace`;
    if (
      previous.current !== current &&
      (previous.current !== "review" || current === "oneOnOne") &&
      (previous.current !== "oneOnOne" || current !== "review") &&
      previous.current !== "studio" &&
      previous.current !== "skills"
    )
      heading.current?.focus();
    previous.current = current;
  }, [current, title]);
  return (
    <div className={local ? "workspace-shell" : undefined}>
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
            {local && (
              <span className="workspace-group">{m.workspaceGroup}</span>
            )}
            {(local
              ? (["overview", "explorer", "growth", "oneOnOne"] as const)
              : (["overview", "session"] as const)
            ).map((id) => (
              <a
                onClick={(event) => {
                  if (
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  if (reviewing) exitReview?.();
                  if (owner === id && detail) {
                    // Same-fragment links do not dispatch hashchange.
                    event.preventDefault();
                    detail.close();
                  }
                }}
                key={id}
                href={`#${id}`}
                aria-current={
                  current === id && !activeDetail ? "page" : undefined
                }
              >
                {local && (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path
                      d={
                        id === "overview"
                          ? "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"
                          : id === "oneOnOne"
                            ? "M4 4h16v12H9l-5 4V4zM8 8h8M8 12h5"
                            : id === "growth"
                              ? "M3 4v16h18M6 15l5-6 4 3 6-8"
                              : "M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12"
                      }
                    />
                  </svg>
                )}
                {m[id]}
              </a>
            ))}
            {activeDetail && (
              <button
                type="button"
                className="detail-nav"
                aria-current="page"
                onClick={() => heading.current?.focus()}
              >
                {m.detailHeading}
              </button>
            )}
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
        <div className="breadcrumb">
          {local && (
            <div className="crumbs">
              <span>Trace</span>
              {showingDetail && (
                <button type="button" onClick={detail?.close}>
                  {m[owner]}
                </button>
              )}
              {showingDetail &&
                detail?.directory &&
                (detail.openDirectory ? (
                  <button type="button" onClick={detail.openDirectory}>
                    <bdi>{detail.directory}</bdi>
                  </button>
                ) : (
                  <bdi>{detail.directory}</bdi>
                ))}
              <span aria-current="page">
                {showingDetail && detail?.sessionTitle
                  ? detail.sessionTitle
                  : title}
              </span>
            </div>
          )}
          <p className="context">
            {local && <span className="local-status">{m.localOnly}</span>}
            {local &&
            !(
              typeof document !== "undefined" &&
              document.querySelector('meta[name="trace-synthetic"]')
            )
              ? m.localWorkspace
              : m.syntheticWorkspace}
          </p>
        </div>
        <h1
          data-detail={showingDetail || undefined}
          ref={heading}
          tabIndex={-1}
        >
          {title}
        </h1>
        <DetailContext.Provider value={setDetail}>
          {children}
        </DetailContext.Provider>
      </main>
      <footer ref={picker} className="language">
        <LanguagePicker id={pickerId} />
      </footer>
    </div>
  );
}
