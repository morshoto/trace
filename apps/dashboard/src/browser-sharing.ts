import { createServer } from "node:http";
import { shareReceiptSchema } from "@trace-internal/sdk";
import { key } from "./bridge.js";
import type { startWorker } from "./launcher.js";
import {
  asset,
  authorized,
  capability,
  listen,
  protect,
  reject,
  shutdown,
} from "./server.js";

const denied = { ok: false, error: "denied" } as const;
type WorkerClient = Awaited<ReturnType<typeof startWorker>>;
export function browserSharing(worker: WorkerClient) {
  let generation = 0;
  let saving = false;
  let retire: (() => Promise<void>) | undefined;
  function clear() {
    generation++;
    const close = retire;
    retire = undefined;
    return close?.();
  }
  async function deliver(input: {
    key: unknown;
    receipt: unknown;
    locale: unknown;
    theme: unknown;
    op: string;
  }) {
    const ticket = generation;
    const session = key.safeParse(input.key);
    const receipt = shareReceiptSchema.safeParse(input.receipt);
    if (!session.success || !receipt.success) return denied;
    const request = { key: session.data, receipt: receipt.data };
    if (input.op === "download") {
      if (saving) return denied;
      saving = true;
      try {
        const result = await worker.file({ ...request, download: true });
        return ticket === generation && result.ok && result.encoded
          ? { ok: true, encoded: result.encoded }
          : denied;
      } finally {
        saving = false;
      }
    }
    if (receipt.data.format !== "presentation") return denied;
    const locale = input.locale === "ja" ? "ja" : "en";
    const theme = input.theme === "dark" ? "dark" : "light";
    await clear();
    const current = generation;
    const secret = capability();
    async function projection() {
      const result = await worker.request({
        op: "share",
        key: request.key,
        action: { type: "present", receipt: request.receipt },
      });
      if (
        current !== generation ||
        !result.ok ||
        !result.value ||
        typeof result.value !== "object" ||
        !("projection" in result.value)
      )
        return;
      return result.value.projection;
    }
    if (!(await projection())) return denied;
    const server = createServer((req, res) => {
      protect(res);
      if (req.headers.host !== "127.0.0.1:" + req.socket.localPort)
        return reject(res);
      if (req.url !== "/view") return void asset(req, res, "presentation");
      if (!authorized(req, secret)) return reject(res);
      void projection()
        .then((value) => {
          if (!value) return reject(res);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ projection: value, locale, theme }));
        })
        .catch(() => reject(res));
    });
    const origin = await listen(server);
    if (generation !== current) {
      await shutdown(server);
      return denied;
    }
    retire = () => shutdown(server);
    return { ok: true, url: origin + "/#" + secret };
  }
  return { clear, deliver };
}
