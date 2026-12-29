import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page } from "playwright";
import type { Key, ShareReceipt } from "@trace-internal/sdk";
import type { startWorker } from "./launcher.js";

const origin = "https://presentation.invalid";
const denied = { ok: false, error: "denied" } as const;
export async function bindPresentation(
  browser: Browser,
  owner: Page,
  worker: Awaited<ReturnType<typeof startWorker>>,
) {
  let generation = 0;
  let active: BrowserContext | undefined;
  function clear() {
    generation++;
    const context = active;
    active = undefined;
    return context?.close().catch(() => {});
  }
  owner.on("framenavigated", (frame) => {
    if (frame === owner.mainFrame()) {
      worker.revoke();
      void clear();
    }
  });
  await owner.exposeBinding(
    "tracePresent",
    async (
      { frame },
      key: Key,
      receipt: ShareReceipt,
      theme: unknown,
      locale: unknown,
    ) => {
      if (
        frame !== owner.mainFrame() ||
        new URL(frame.url()).origin !== "https://trace.invalid" ||
        (theme !== "light" && theme !== "dark") ||
        (locale !== "en" && locale !== "ja")
      )
        return denied;
      const closing = clear();
      const ticket = generation;
      async function validate() {
        const result = await worker.request({
          op: "share",
          key,
          action: { type: "present", receipt },
        });
        const value = result.ok ? result.value : null;
        if (
          ticket !== generation ||
          !value ||
          typeof value !== "object" ||
          !("type" in value) ||
          value.type !== "present" ||
          !("projection" in value)
        )
          throw Error("Presentation unavailable");
        return value.projection;
      }
      try {
        await closing;
        await validate();
        const context = await browser.newContext({
          colorScheme: theme,
          offline: true,
          serviceWorkers: "block",
          acceptDownloads: false,
        });
        if (ticket !== generation) {
          await context.close();
          return denied;
        }
        active = context;
        const retire = () => {
          if (ticket === generation) void clear();
        };
        await context.routeWebSocket("**/*", (socket) => socket.close());
        let initial = true;
        await context.route("**/*", async (route) => {
          const req = route.request(),
            url = new URL(req.url());
          const document =
            initial && req.isNavigationRequest() && url.href === origin + "/";
          if (
            req.method() !== "GET" ||
            url.origin !== origin ||
            url.search ||
            (!document &&
              (req.isNavigationRequest() ||
                !/^\/assets\/[\w.-]+\.(js|css|woff2)$/.test(url.pathname)))
          ) {
            if (req.isNavigationRequest()) retire();
            return route.abort();
          }
          if (document) initial = false;
          const name = document ? "presentation.html" : url.pathname.slice(1);
          await route.fulfill({
            path: fileURLToPath(
              new URL("./presentation/" + name, import.meta.url),
            ),
            headers: {
              "Cache-Control": "no-store",
              "Content-Security-Policy":
                "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            },
          });
        });
        const page = await context.newPage();
        page.on("close", retire);
        await Promise.all([
          page.waitForURL(origin + "/"),
          page.evaluate((url) => location.replace(url), origin + "/"),
        ]);
        page.on("framenavigated", retire);
        const projection = await validate();
        await page.evaluate(
          (data) =>
            window.dispatchEvent(
              new CustomEvent("presentation", { detail: data }),
            ),
          { locale, projection },
        );
        await page.locator("article").first().waitFor({ timeout: 4000 });
        await validate();
        // Observe external source or draft changes even when the owner is idle.
        let next: ReturnType<typeof setTimeout>;
        async function watch() {
          const limit = setTimeout(retire, 3000);
          try {
            await validate();
            next = setTimeout(watch, 1000);
          } catch {
            retire();
          } finally {
            clearTimeout(limit);
          }
        }
        next = setTimeout(watch, 1000);
        context.once("close", () => clearTimeout(next));
        return { ok: true, value: "saved" } as const;
      } catch {
        if (ticket === generation) await clear();
        return denied;
      }
    },
  );
  return clear;
}
