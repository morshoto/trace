import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { type Browser, chromium } from "playwright";
import type { dispatch, Request } from "./bridge.js";
import { childEnvironment } from "./child-environment.js";
import type { FileRequest, fileRequest } from "./export-file.js";
import { languageSetting } from "./language-setting.js";
import { bindPresentation } from "./presentation-window.js";
import {
  bindSaveDialog,
  chooseDestination,
  type DestinationPicker,
} from "./save-dialog.js";

type Response =
  | Awaited<ReturnType<typeof dispatch>>
  | { ok: false; error: "stale" };

type WireResponse = Response | Awaited<ReturnType<typeof fileRequest>>;

export async function startWorker(
  cache: string,
  root: string,
  profileFile?: string,
) {
  const worker = new Worker(new URL("./worker.js", import.meta.url), {
    workerData: { cache, root, profileFile, encodedDetails: true },
    env: childEnvironment(),
  });
  const pending = new Map<number, (response: WireResponse | string) => void>();
  let sequence = 0;
  let closing: Promise<number> | undefined;
  const stale = { ok: false, error: "stale" } as const;
  function close() {
    if (!closing) {
      closing = worker.terminate();
      for (const resolve of pending.values()) resolve(stale);
      pending.clear();
    }
    return closing;
  }
  const stopped = new Promise<void>((resolve) =>
    worker.once("exit", () => {
      close();
      resolve();
    }),
  );
  worker.on("error", close);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(close, 30000);
    worker.on("message", ({ ready, id, result, json }) => {
      if (ready) {
        clearTimeout(timer);
        resolve();
        return;
      }
      pending.get(id)?.(json ?? result);
      pending.delete(id);
    });
    stopped.then(() => {
      clearTimeout(timer);
      reject(Error("Worker unavailable"));
    });
  });
  function send(message: { input: Request }): Promise<Response | string>;
  function send(message: {
    file: FileRequest;
  }): Promise<Awaited<ReturnType<typeof fileRequest>> | typeof stale>;
  function send(
    message: { input: Request } | { file: FileRequest },
  ): Promise<WireResponse | string> {
    if (closing) return Promise.resolve(stale);
    return new Promise((resolve) => {
      const id = ++sequence;
      pending.set(id, resolve);
      try {
        worker.postMessage({ id, ...message });
      } catch {
        pending.delete(id);
        resolve({ ok: false, error: "invalid" });
      }
    });
  }
  return {
    request: async (input: Request): Promise<Response> => {
      const response = await send({ input });
      return typeof response === "string" ? JSON.parse(response) : response;
    },
    detailJSON: async (input: Extract<Request, { op: "detail" }>) => {
      const response = await send({ input });
      return typeof response === "string" ? response : JSON.stringify(response);
    },
    file: (file: FileRequest) => send({ file }),
    close,
    stopped,
    revoke: () => {
      if (!closing) worker.postMessage({ revoke: true });
    },
  };
}

// A synthetic origin lets Chromium load ES modules without a listening socket.
const origin = "https://trace.invalid";
export async function openDashboard(
  cache: string,
  root: string,
  headless = false,
  profileFile?: string,
  picker: DestinationPicker = headless ? async () => null : chooseDestination,
) {
  const worker = await startWorker(cache, root, profileFile);
  let browser: Browser | undefined;
  let cleanup: Promise<void> | undefined;
  function close() {
    cleanup ??= Promise.all([worker.close(), browser?.close()]).then(() => {});
    return cleanup;
  }
  try {
    browser = await chromium.launch({
      env: childEnvironment(),
      headless,
      handleSIGINT: false,
      handleSIGTERM: false,
    });
    const setting = languageSetting(cache);
    const saved = setting.read();
    const context = await browser.newContext({
      storageState: {
        cookies: [],
        origins: saved
          ? [{ origin, localStorage: [{ name: "trace.locale", value: saved }] }]
          : [],
      },

      offline: true,
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    await context.routeWebSocket("**/*", (socket) => socket.close());
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        request.method() !== "GET" ||
        url.origin !== origin ||
        url.search ||
        !(
          url.pathname === "/" ||
          /^\/assets\/[\w.-]+\.(js|css|woff2)$/.test(url.pathname)
        )
      )
        return route.abort();
      const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      await route.fulfill({
        path: fileURLToPath(new URL("./web/" + name, import.meta.url)),
        headers: {
          "Cache-Control": "no-store",
          "Content-Security-Policy":
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        },
      });
    });
    const page = await context.newPage();
    const cancelSave = await bindSaveDialog(page, worker, picker);
    const clearPresentation = await bindPresentation(browser, page, worker);
    await page.exposeBinding("traceLanguage", ({ frame }, value: unknown) => {
      if (
        frame === page.mainFrame() &&
        frame.url().split("#")[0] === origin + "/"
      )
        setting.write(value);
    });
    await page.exposeBinding("traceRequest", ({ frame }, input: Request) => {
      if (
        frame !== page.mainFrame() ||
        frame.url().split("#")[0] !== origin + "/"
      )
        return { ok: false, error: "denied" };
      if (
        (input?.op === "share" && input.action?.type !== "present") ||
        input?.op === "correct" ||
        input?.op === "edit-briefing"
      ) {
        cancelSave();
        void clearPresentation();
      }
      return worker.request(input);
    });
    const closed = Promise.race([
      worker.stopped,
      new Promise<void>((resolve) => page.once("close", () => resolve())),
    ]).then(close);
    await page.goto(origin + "/#explorer");
    await page.locator("main input[type=search]").waitFor({ timeout: 10000 });
    return { page, close, closed };
  } catch {
    await close();
    throw Error("Dashboard unavailable");
  }
}

export { openBrowser } from "./open-browser.js";
export { serveDashboard } from "./server.js";
