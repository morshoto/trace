import { Explorer } from "./explorer.js";
import { demoSearch } from "./demo-search.js";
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
createRoot(root).render(
  <Shell
    explorer={
      <Explorer
        search={
          __QA__
            ? (query) =>
                (
                  (window as Window & { searchProbe?: typeof demoSearch })
                    .searchProbe ?? demoSearch
                )(query)
            : demoSearch
        }
      />
    }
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
  />,
);
