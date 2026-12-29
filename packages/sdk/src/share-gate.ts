import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { Key } from "./ports.js";
import {
  listShareChoices,
  previewShare,
  shareSelectionSchema,
  shareFormatSchema,
  shareProjectionSchema,
  type ShareFormat,
  type ShareProjection,
  type ShareSelection,
} from "./share.js";

export const shareReceiptSchema = z.strictObject({
  id: z.uuid(),
  format: shareFormatSchema,
});
export type ShareReceipt = z.infer<typeof shareReceiptSchema>;
export type SharePreview = ShareReceipt & { projection: ShareProjection };
export const sharePreviewSchema = shareReceiptSchema
  .extend({ projection: z.unknown() })
  .refine(
    ({ format, projection }) =>
      shareProjectionSchema(format).safeParse(projection).success,
  ) as z.ZodType<SharePreview>;

declare const brand: unique symbol;
export type ApprovedShare<F extends ShareFormat> = {
  readonly [brand]: F;
  readonly version: 1;
  readonly items: ReadonlyArray<Readonly<ShareProjection<F>["items"][number]>>;
};
type Lease = { format: ShareFormat; check: () => Promise<void> };
// Neither a serialized document nor a previously retained writer argument is a capability.
const leases = new WeakMap<object, Lease>();
function requireCurrent(ok: boolean): asserts ok {
  if (!ok) throw Error("Share approval unavailable");
}

export async function assertApproved(share: unknown, format: ShareFormat) {
  const lease = leases.get(share as object);
  requireCurrent(!!lease && lease.format === format);
  await lease.check();
  requireCurrent(leases.get(share as object) === lease);
}

type Snapshot = { key: Key; selection: ShareSelection; preview: SharePreview };
type Approval = Snapshot & { receipt: ShareReceipt };
export function createShareGate(
  cache: string,
  root: string,
  inspect?: (key: Key) => Promise<{ ok: boolean }>,
) {
  let epoch = 0;
  let pending: Snapshot | undefined;
  let active: Approval | undefined;

  function revoke() {
    epoch++;
    pending = undefined;
    active = undefined;
  }
  async function pinned(key: Key) {
    if (inspect) requireCurrent((await inspect({ ...key })).ok);
  }
  async function options(key: Key) {
    revoke();
    const ticket = epoch;
    const scope = { ...key };
    const choices = await listShareChoices(cache, root, scope);
    await pinned(scope);
    requireCurrent(ticket === epoch);
    return choices;
  }
  async function preview(
    key: Key,
    input: ShareSelection,
  ): Promise<SharePreview> {
    revoke();
    const ticket = epoch;
    const selection = shareSelectionSchema.safeParse(input);
    requireCurrent(selection.success);
    const scope = { ...key };
    const projection = await previewShare(cache, root, scope, selection.data);
    await pinned(scope);
    requireCurrent(ticket === epoch);
    const value = {
      id: randomUUID(),
      format: selection.data.format,
      projection,
    };
    pending = { key: scope, selection: selection.data, preview: value };
    return structuredClone(value);
  }
  async function refresh(snapshot: Snapshot) {
    const { key, selection, preview } = snapshot;
    try {
      const current = await previewShare(cache, root, key, selection);
      await pinned(key);
      requireCurrent(isDeepStrictEqual(current, preview.projection));
      return current;
    } catch {
      // A late failed read must never revoke a subsequent session's approval.
      if (active === snapshot) revoke();
      throw Error("Share approval unavailable");
    }
  }
  async function approve(key: Key, displayed: unknown): Promise<ShareReceipt> {
    const snapshot = pending;
    requireCurrent(
      !!snapshot &&
        isDeepStrictEqual(snapshot.key, key) &&
        isDeepStrictEqual(snapshot.preview, displayed),
    );
    pending = undefined;
    const ticket = epoch;
    await refresh(snapshot);
    requireCurrent(ticket === epoch);
    const receipt = { id: randomUUID(), format: snapshot.preview.format };
    active = { ...snapshot, receipt };
    return { ...receipt };
  }
  async function render<F extends ShareFormat, T>(
    key: Key,
    receipt: unknown,
    format: F,
    writer: (share: ApprovedShare<F>) => T | Promise<T>,
  ): Promise<T> {
    const approval = active;
    requireCurrent(
      !!approval &&
        approval.receipt.format === format &&
        isDeepStrictEqual(approval.receipt, receipt) &&
        isDeepStrictEqual(approval.key, key),
    );
    const check = async () => {
      requireCurrent(active === approval);
      await refresh(approval);
      requireCurrent(active === approval);
    };
    const projection = await refresh(approval);
    requireCurrent(active === approval);
    for (const item of projection.items) Object.freeze(item);
    Object.freeze(projection.items);
    const share = Object.freeze(projection) as unknown as ApprovedShare<F>;
    leases.set(share, { format, check });
    let result: T;
    try {
      result = await writer(share);
    } finally {
      leases.delete(share);
    }
    await check();
    requireCurrent(active === approval);
    return result;
  }
  return { options, preview, approve, render, revoke };
}
