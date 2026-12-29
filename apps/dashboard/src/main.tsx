import type { LocalClient, Send } from "./bridge.js";
import { Explorer } from "./explorer.js";
import { demoSearch, demoDetail } from "./demo-search.js";
import { Checkpoint } from "./checkpoint.js";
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
import { Activity, demo } from "./activity.js";
import { createRoot } from "react-dom/client";
import { ThemePicker, readPreference } from "./theme.js";

import { Shell } from "./shell.js";
const root = document.getElementById("root");
if (!root) throw new Error("Dashboard root missing");
document.documentElement.dataset.theme = readPreference();
const host = window as Window & {
  traceRequest?: Send;
  traceLocal?: LocalClient;
};
const send = host.traceRequest;
if (send)
  host.traceLocal = {
    search: (query) => send({ op: "search", query }),
    detail: (key) => send({ op: "detail", key }),
  };
const local = host.traceLocal;
createRoot(root).render(
  local ? (
    <Shell
      local
      settings={<ThemePicker />}
      explorer={<Explorer {...local} />}
      overview={<a href="#explorer">Session Explorer</a>}
    />
  ) : (
    <Shell
      explorer={<DemoExplorer />}
      session={
        <Checkpoint
          wait={__QA__ ? waitForProbe : undefined}
          rows={__SYNTHETIC_CASES__}
        />
      }
      overview={
        <>
          <Activity samples={demo} />
          <a href="#explorer">Session Explorer</a> ·{" "}
          <a href="#session">Open session sample</a>
        </>
      }
      settings={<ThemePicker />}
    />
  ),
);

function DemoExplorer() {
  const probe = window as Window & {
    searchProbe?: typeof demoSearch;
    detailProbe?: typeof demoDetail;
  };
  return (
    <Explorer
      search={(__QA__ && probe.searchProbe) || demoSearch}
      detail={
        __QA__ && probe.searchProbe
          ? probe.detailProbe
          : (__QA__ && probe.detailProbe) || demoDetail
      }
    />
  );
}
