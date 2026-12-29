import { createRoot } from "react-dom/client";
import {
  Presentation,
  type PresentationProps,
} from "./pages/Presentation/index.js";
import "./theme.css";
const root = document.getElementById("root");
if (!root) throw Error("Missing presentation root");
window.addEventListener("pagehide", () => root.replaceChildren());
window.addEventListener(
  "presentation",
  (event) => {
    const data = (event as CustomEvent<PresentationProps>).detail;
    document.documentElement.lang = data.locale;
    document.documentElement.dataset.route = "presentation";
    createRoot(root).render(<Presentation {...data} />);
  },
  { once: true },
);
