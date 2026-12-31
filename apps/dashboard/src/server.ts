import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { browserSharing } from "./browser-sharing.js";
import { languageSetting } from "./language-setting.js";
import { startWorker } from "./launcher.js";

type Development = (server: Server) => Promise<{
  handle: (req: IncomingMessage, res: ServerResponse) => void;
  close: () => Promise<void>;
}>;
export const capability = () => randomBytes(32).toString("hex");
export function protect(res: ServerResponse, dev = false) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; connect-src 'self'${dev ? " ws://127.0.0.1:" + res.socket?.localPort : ""}`,
  );
}
export function reject(res: ServerResponse, status = 403) {
  res.writeHead(status).end();
}
export function authorized(req: IncomingMessage, secret: string) {
  return (
    req.method === "POST" &&
    req.headers.origin === "http://127.0.0.1:" + req.socket.localPort &&
    req.headers.authorization === "Bearer " + secret &&
    req.headers["content-type"] === "application/json"
  );
}
export async function asset(
  req: IncomingMessage,
  res: ServerResponse,
  folder: "web" | "presentation",
) {
  const name =
    req.url === "/"
      ? folder === "web"
        ? "index.html"
        : "presentation.html"
      : /^\/assets\/[\w.-]+\.(js|css|woff2)$/.test(req.url ?? "")
        ? req.url?.slice(1)
        : null;
  if (req.method !== "GET" || !name) return reject(res, 404);
  try {
    const body = await readFile(
      new URL("./" + folder + "/" + name, import.meta.url),
    );
    const types: Record<string, string> = {
      js: "text/javascript",
      css: "text/css",
      woff2: "font/woff2",
      html: "text/html; charset=utf-8",
    };
    res.setHeader("Content-Type", types[name.split(".").pop()!]);
    if (name === "index.html")
      res.end(
        body
          .toString()
          .replace("<head>", '<head><meta name="trace-connected" content="1">'),
      );
    else res.end(body);
  } catch {
    reject(res, 404);
  }
}
export async function listen(server: Server, port = 0) {
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  return "http://127.0.0.1:" + address.port;
}
export function shutdown(server: Server) {
  return new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
export async function serveDashboard(
  cache: string,
  root: string,
  profile?: string,
  port = 0,
  development?: Development,
) {
  const worker = await startWorker(cache, root, profile);
  const sharing = browserSharing(worker);
  const secret = capability();
  const language = languageSetting(cache);
  let dev: Awaited<ReturnType<Development>> | undefined;
  async function handle(req: IncomingMessage, res: ServerResponse) {
    protect(res, !!dev);
    if (req.headers.host !== "127.0.0.1:" + req.socket.localPort)
      return reject(res);
    if (req.url !== "/api") {
      if (dev) return dev.handle(req, res);
      return asset(req, res, "web");
    }
    if (!authorized(req, secret)) return reject(res);
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 2097152) return reject(res, 413);
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString());
    let result: unknown;
    if (
      ["share", "correct", "edit-briefing", "retire", "connect"].includes(
        input?.op,
      )
    )
      await sharing.clear();
    if (input?.op === "download" || input?.op === "presentation")
      result = await sharing.deliver(input);
    else if (input?.op === "retire") {
      worker.revoke();
      result = { ok: true };
    } else if (input?.op === "connect") {
      worker.revoke();
      result = { ok: true, locale: language.read() };
    } else if (input?.op === "locale") {
      language.write(input.value);
      result = { ok: true };
    } else if (input?.op === "detail") result = await worker.detailJSON(input);
    else result = await worker.request(input);
    res.setHeader("Content-Type", "application/json");
    res.end(input?.op === "detail" ? result : JSON.stringify(result));
  }
  const server = createServer((req, res) => {
    handle(req, res).catch(() => reject(res, 400));
  });
  let closing: Promise<void> | undefined;
  const closed = new Promise<void>((resolve) => server.once("close", resolve));
  function close() {
    closing ??= Promise.all([
      sharing.clear(),
      worker.close(),
      dev?.close(),
      shutdown(server),
    ]).then(() => {});
    return closing;
  }
  try {
    dev = await development?.(server);
    const origin = await listen(server, port);
    void worker.stopped.then(close);
    return { url: origin + "/#" + secret, close, closed };
  } catch (error) {
    await close();
    throw error;
  }
}
