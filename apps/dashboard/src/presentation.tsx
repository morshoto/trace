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

async function watchProjection(element: HTMLElement) {
  const secret = location.hash.slice(1);
  history.replaceState(null, "", "/");
  let rendered = false;
  async function refresh() {
    try {
      const response = await fetch("/view", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + secret,
        },
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!rendered) {
        document.documentElement.dataset.theme = data.theme;
        window.dispatchEvent(new CustomEvent("presentation", { detail: data }));
        rendered = true;
      }
      setTimeout(refresh, 750);
    } catch {
      element.replaceChildren();
      window.close();
    }
  }
  await refresh();
}
if (
  location.protocol === "http:" &&
  location.hostname === "127.0.0.1" &&
  /^#[a-f0-9]{64}$/.test(location.hash)
)
  void watchProjection(root);
