import { createRoot } from "react-dom/client";
import { ThemePicker, readPreference } from "./theme.js";

const root = document.getElementById("root");
if (!root) throw new Error("Dashboard root missing");
document.documentElement.dataset.theme = readPreference();
createRoot(root).render(
  <main>
    <h1>Trace</h1>
    <ThemePicker />
    <p>Synthetic workspace · Private</p>
  </main>,
);
