import { createRoot } from "react-dom/client";

import { Shell } from "./shell.js";
const root = document.getElementById("root");
if (!root) throw new Error("Dashboard root missing");
createRoot(root).render(<Shell />);
