import type { Send } from "./bridge.js";
import { deliveries } from "./browser-export.js";

export async function connect(disconnected: () => void) {
  const key = "trace.launch";
  function consumeLink() {
    const fragment = location.hash.slice(1);
    if (/^[a-f0-9]{64}$/.test(fragment)) {
      history.replaceState(null, "", "/#explorer");
      sessionStorage.setItem(key, fragment);
      return true;
    }
    return false;
  }
  window.addEventListener("hashchange", () => {
    if (consumeLink()) location.reload();
  });
  consumeLink();
  const token = sessionStorage.getItem(key);
  if (!token) throw Error();
  let controller = new AbortController();
  async function post(input: unknown, keepalive = false) {
    if (
      input &&
      typeof input === "object" &&
      "op" in input &&
      ["share", "correct", "edit-briefing", "retire"].includes(String(input.op))
    ) {
      controller.abort();
      controller = new AbortController();
    }
    try {
      const response = await fetch("/api", {
        method: "POST",
        keepalive,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(input),
      });
      if (!response.ok) throw Error();
      return await response.json();
    } catch {
      disconnected();
      return { ok: false, error: "failed" };
    }
  }
  const hello = await post({ op: "connect" });
  if (!hello.ok) throw Error();
  if (hello.locale)
    try {
      localStorage.setItem("trace.locale", hello.locale);
    } catch {}
  window.addEventListener("pagehide", () => {
    void post({ op: "retire" }, true);
  });
  return {
    ...deliveries(post, () => controller.signal),
    traceRequest: post as Send,
    traceLanguage: async (value: string) => {
      await post({ op: "locale", value });
    },
  };
}
