import { assertApproved, createShareGate, type Key } from "@trace-internal/sdk";
import type { ShareClient } from "./share.js";

export function shareWorker(
  cache: string,
  root: string,
  inspect: (key: Key) => Promise<{ ok: boolean }>,
) {
  const gate = createShareGate(cache, root, inspect);
  const share: ShareClient = async (key, action) => {
    try {
      const { type } = action;
      switch (type) {
        case "revoke":
          gate.revoke();
          return { ok: true, value: { type } };
        case "options":
          return {
            ok: true,
            value: { type, choices: await gate.options(key) },
          };
        case "preview":
          return {
            ok: true,
            value: { type, preview: await gate.preview(key, action.selection) },
          };
        case "approve":
          return {
            ok: true,
            value: { type, receipt: await gate.approve(key, action.preview) },
          };
        case "present": {
          const projection = await gate.render(
            key,
            action.receipt,
            "presentation",
            async (approved) => {
              await assertApproved(approved, "presentation");
              return {
                version: approved.version,
                items: approved.items.map(({ topic, question }) => ({
                  topic,
                  question,
                })),
              };
            },
          );
          return { ok: true, value: { type, projection } };
        }
      }
    } catch {
      return { ok: false, error: "denied" };
    }
  };
  return { share, gate };
}
