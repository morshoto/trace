import type { LocalClient, Send } from "./bridge.js";
import { demoSearch, demoDetail } from "./demo-search.js";
import type { Scenario } from "./scenarios.js";
declare const __SYNTHETIC_CASES__: Scenario[];
declare const __QA__: boolean;
function waitForProbe() {
  const probe = window as Window & {
    holdSample?: boolean;
    releaseSample?: () => void;
  };
  return new Promise<void>((resolve) => {
    if (probe.holdSample) probe.releaseSample = resolve;
    else resolve();
  });
}
import { createRoot } from "react-dom/client";
import { ThemePicker, readPreference } from "./theme.js";

import { Shell } from "./shell.js";
const root = document.getElementById("root");
if (!root) throw new Error("Dashboard root missing");
document.documentElement.dataset.theme = readPreference();
const host = window as Window & {
  traceRequest?: Send;
  traceWrite?: LocalClient["writeShare"];
  tracePresent?: (
    key: import("@trace-internal/sdk").Key,
    receipt: import("@trace-internal/sdk").ShareReceipt,
    theme: string,
    language: string,
  ) => ReturnType<NonNullable<LocalClient["present"]>>;
  traceLocal?: LocalClient;
};
const send = host.traceRequest;
if (send)
  host.traceLocal = {
    writeShare: host.traceWrite,
    present:
      host.tracePresent &&
      ((key, receipt) =>
        host.tracePresent?.(
          key,
          receipt,
          getComputedStyle(document.documentElement).colorScheme === "dark" ||
            (readPreference() === "system" &&
              matchMedia("(prefers-color-scheme: dark)").matches)
            ? "dark"
            : "light",
          document.documentElement.lang,
        ) ?? Promise.resolve({ ok: false as const, error: "denied" as const })),
    share: (key, action) => send({ op: "share", key, action }),
    evaluation: (key, action) => send({ op: "evaluation", key, action }),
    readBriefing: (key) => send({ op: "read-briefing", key }),
    editBriefing: (key, edit) => send({ op: "edit-briefing", key, edit }),
    briefing: (key, selection) => send({ op: "briefing", key, selection }),
    save: (key, edit) => send({ op: "correct", key, edit }),
    review: (key) => send({ op: "review", key }),
    growth: (query) => send({ op: "growth", query }),
    stats: (filters) => send({ op: "stats", filters }),
    search: (query) => send({ op: "search", query }),
    detail: (key) => send({ op: "detail", key }),
  };
const local = host.traceLocal;
createRoot(root).render(
  <Shell
    local={local}
    settings={<ThemePicker />}
    explorer={() => local ?? demoClient()}
    session={
      local
        ? undefined
        : { rows: __SYNTHETIC_CASES__, wait: __QA__ ? waitForProbe : undefined }
    }
  />,
);
function demoClient() {
  const probe = window as Window & {
    searchProbe?: typeof demoSearch;
    detailProbe?: typeof demoDetail;
  };
  return {
    search: (__QA__ && probe.searchProbe) || demoSearch,
    detail:
      __QA__ && probe.searchProbe
        ? probe.detailProbe
        : (__QA__ && probe.detailProbe) || demoDetail,
  };
}
