import { parentPort, workerData } from "node:worker_threads";
import { createSessionBrowser } from "@trace-internal/sdk";
import { dispatch, type Request } from "./bridge.js";

const port = parentPort;
if (!port) throw Error("Worker only");
const browser = createSessionBrowser(workerData.cache, workerData.root);
port.on("message", async ({ id, input }: { id: number; input: Request }) => {
  port.postMessage({ id, result: await dispatch(browser, input) });
});
port.postMessage({ ready: true });
