import { fileRequest, type FileRequest } from "./export-file.js";
import { shareWorker } from "./share-worker.js";
import { evaluationWorker } from "./evaluation-worker.js";
import { reviewSession } from "./review-worker.js";
import { parentPort, workerData } from "node:worker_threads";
import {
  createSessionBrowser,
  createBriefing,
  readBriefing,
  editBriefing,
  BriefingConflict,
  type Key,
  type BriefingEdit,
  writeCorrection,
  readGrowth,
  readIndexedSessions,
  sessionStats,
  validStatsFilters,
} from "@trace-internal/sdk";
import { dispatch, type Request, type LocalClient } from "./bridge.js";

const port = parentPort;
if (!port) throw Error("Worker only");
const browser = createSessionBrowser(workerData.cache, workerData.root);
const { share, gate } = shareWorker(
  workerData.cache,
  workerData.root,
  browser.inspect,
);
let resetEvaluation: () => void;
const evaluation = evaluationWorker(
  workerData.cache,
  workerData.root,
  browser.inspect,
  workerData.profileFile,
  undefined,
  (reset) => {
    resetEvaluation = reset;
  },
);
const stats: LocalClient["stats"] = async (filters) => {
  if (!validStatsFilters(filters)) return { ok: false, error: "invalid" };
  // Keep statistics on the worker's pinned snapshot, including during a resync.
  const before = await browser.search({ limit: 1 });
  if (!before.ok) return before;
  const value = sessionStats(
    readIndexedSessions(workerData.cache, workerData.root),
    filters,
  );
  const after = await browser.search({ limit: 1 });
  return after.ok ? { ok: true, value } : after;
};
async function privateDraft(key: Key, edit?: BriefingEdit) {
  const check = await browser.inspect(key);
  if (!check.ok && edit && check.error === "stale")
    return { ok: false, error: "conflict" } as const;
  if (!check.ok) return check;
  try {
    const value = edit
      ? await editBriefing(workerData.cache, workerData.root, key, edit)
      : await readBriefing(workerData.cache, workerData.root, key);
    return { ok: true, value } as const;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof BriefingConflict ? "conflict" : "failed",
    } as const;
  }
}
type Incoming =
  | { id: number; file: FileRequest }
  | { id: number; input: Request }
  | { revoke: true };
port.on("message", async (message: Incoming) => {
  if ("revoke" in message) {
    gate.revoke();
    resetEvaluation();
    return;
  }
  if ("file" in message) {
    port.postMessage({
      id: message.id,
      result: await fileRequest(gate, message.file),
    });
    return;
  }
  const { id, input } = message;
  port.postMessage({
    id,
    result: await dispatch(
      {
        ...browser,
        evaluation,
        share,
        growth: async (query) => {
          const before = await browser.search({ limit: 1 });
          if (!before.ok) return before;
          const value = readGrowth(workerData.cache, workerData.root, query);
          const after = await browser.search({ limit: 1 });
          return after.ok ? { ok: true, value } : after;
        },
        stats,
        readBriefing: privateDraft,
        editBriefing: privateDraft,
        briefing: async (key, selection) => {
          const before = await browser.inspect(key);
          if (!before.ok) return before;
          const value = await createBriefing(
            workerData.cache,
            workerData.root,
            key,
            selection,
          );
          const after = await browser.inspect(key);
          return after.ok ? { ok: true, value } : after;
        },
        save: async (key, edit) => {
          const check = await browser.inspect(key);
          if (!check.ok) return check;
          const value = await writeCorrection(
            workerData.cache,
            workerData.root,
            key,
            edit,
          );
          return { ok: true, value };
        },
        review: (key) =>
          reviewSession(
            workerData.cache,
            workerData.root,
            key,
            browser.inspect,
          ),
      },
      input,
    ),
  });
});
port.postMessage({ ready: true });
