import { createRoot } from "react-dom/client";

const root = document.getElementById("root");
if (!root) throw new Error("Dashboard root missing");
createRoot(root).render(
  <main>
    <h1>Trace</h1>
    <p>Synthetic workspace · Private</p>
  </main>,
);
