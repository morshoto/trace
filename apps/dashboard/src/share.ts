import { z } from "zod";
import {
  shareSelectionSchema,
  sharePreviewSchema,
  shareReceiptSchema,
  type Key,
  type ShareChoice,
  type SharePreview,
  type ShareReceipt,
  type ShareProjection,
} from "@trace-internal/sdk";
import type { Result } from "../../../contracts/v2/client.mjs";

export const shareAction = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("options") }),
  z.strictObject({
    type: z.literal("preview"),
    selection: shareSelectionSchema,
  }),
  z.strictObject({ type: z.literal("approve"), preview: sharePreviewSchema }),
  z.strictObject({ type: z.literal("revoke") }),
  z.strictObject({ type: z.literal("present"), receipt: shareReceiptSchema }),
]);
export type ShareAction = z.infer<typeof shareAction>;
export type ShareResponse =
  | { type: "options"; choices: ShareChoice[] }
  | { type: "preview"; preview: SharePreview }
  | { type: "approve"; receipt: ShareReceipt }
  | { type: "revoke" }
  | { type: "present"; projection: ShareProjection<"presentation"> };
export type ShareClient = (
  key: Key,
  action: ShareAction,
) => Promise<Result<ShareResponse>>;
