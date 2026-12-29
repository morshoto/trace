import { Activity, demo } from "./activity.js";
import { createRoot } from "react-dom/client";
import { ThemePicker, readPreference } from "./theme.js";

import { Shell } from "./shell.js";
const root = document.getElementById("root");
if (!root) throw new Error("Dashboard root missing");
document.documentElement.dataset.theme = readPreference();
createRoot(root).render(
  <Shell
    overview={
      <>
        <Activity samples={demo} />
        <a href="#session">Open session sample</a>
      </>
    }
    settings={<ThemePicker />}
  />,
);
