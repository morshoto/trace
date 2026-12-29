import { createHash } from "node:crypto";
import { z } from "zod";
import { analysisFile } from "./local.js";
import { createSessionBrowser } from "./browser.js";
import { correctionStore } from "./corrections.js";
import { analyzeDecisions } from "./decisions.js";
import { briefingSelectionSchema, type PrivateBriefing } from "./briefing.js";
import type { Key } from "./ports.js";

const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
const text = z.string().refine((v) => v.trim().length > 0);
const item = z.strictObject({ decisionId: text, topic: text, question: text });
const fields = {
  memo: z.string(),
  items: z
    .array(item)
    .refine(
      (items) => new Set(items.map((i) => i.decisionId)).size === items.length,
    ),
};
const nonempty = (v: { memo: string; items: unknown[] }) =>
  v.items.length > 0 || v.memo.trim().length > 0;
const identity = {
  scope: briefingSelectionSchema.shape.scope,
  correctionRevision: briefingSelectionSchema.shape.correctionRevision,
  generation: z.int().nonnegative(),
};
export const briefingEditSchema = z.discriminatedUnion("op", [
  z.strictObject({ ...identity, op: z.literal("discard") }),
  z
    .strictObject({ ...identity, op: z.literal("save"), ...fields })
    .refine(nonempty),
]);
export type BriefingEdit = z.infer<typeof briefingEditSchema>;
export type BriefingState = {
  draft: PrivateBriefing;
  generation: number;
  saved: boolean;
  blocked: string[];
  needsReview: boolean;
  approvalKey: string | null;
};
export class BriefingConflict extends Error {
  constructor() {
    super("Private briefing conflict");
  }
}
const snapshot = z.strictObject({
  version: z.literal(1),
  ...identity,
  generation: z.int().positive(),
  content: z.strictObject(fields).refine(nonempty).nullable(),
});
type Snapshot = z.infer<typeof snapshot>;
const record = z.strictObject({ value: snapshot, checksum: z.string() });

async function access(
  cache: string,
  root: string,
  key: Key,
  input?: BriefingEdit,
): Promise<BriefingState> {
  const browser = createSessionBrowser(cache, root);
  const read = await browser.inspect({ ...key });
  if (
    !read.ok &&
    input &&
    (read.error === "stale" || read.error === "conflict")
  )
    throw new BriefingConflict();
  if (!read.ok || !read.value.log) throw Error();
  const log = read.value.log;
  const store = correctionStore(cache, root, read.value);
  const { scope, revision: correctionRevision, entries } = store.overlay;
  const check = () => {
    try {
      store.check();
    } catch {
      throw new BriefingConflict();
    }
  };
  const file = analysisFile(cache, root, scope, check, "briefings");
  const bytes = file.read();
  let saved: Snapshot | undefined;
  if (bytes !== undefined) {
    const { value, checksum } = record.parse(JSON.parse(bytes));
    if (
      value.scope !== scope ||
      value.correctionRevision > correctionRevision ||
      digest(value) !== checksum
    )
      throw Error();
    saved = value;
  }
  const generation = saved?.generation ?? 0;
  if (input) {
    if (
      input.generation !== generation ||
      input.scope !== scope ||
      input.correctionRevision !== correctionRevision
    )
      throw new BriefingConflict();
    // Retain a generation after discard so an older client can never recreate
    // the deleted text with its previous generation.
    saved = snapshot.parse({
      version: 1,
      generation: generation + 1,
      scope,
      correctionRevision,
      content:
        input.op === "save" ? { memo: input.memo, items: input.items } : null,
    });
  }
  const content = saved?.content;
  const selections = content?.items ?? [];
  const removed = new Set(
    entries.filter((e) => e.excluded).map((e) => e.decisionId),
  );
  const blocked = selections
    .filter((i) => removed.has(i.decisionId))
    .map((i) => i.decisionId);
  if (input && blocked.length) throw new BriefingConflict();
  // Only editable fields are stored. Rebuild private links from the matching
  // replay, including blocked rows so their user-authored text is recoverable.
  const decisions = new Map(
    (selections.length ? analyzeDecisions(log) : []).map((d) => [d.id, d]),
  );
  const draft: PrivateBriefing = {
    version: 1,
    key: log.key,
    scope,
    correctionRevision,
    memo: content?.memo ?? "",
    items: selections.map((i) => {
      const source = decisions.get(i.decisionId);
      if (!source) throw Error();
      return { ...i, suggestion: source.state, source: source.proposal };
    }),
  };
  if (!(await browser.inspect(log.key)).ok) throw new BriefingConflict();
  check();
  if (input && saved) {
    try {
      file.replace(
        bytes,
        JSON.stringify({ value: saved, checksum: digest(saved) }),
      );
    } catch (error) {
      if (
        file.read() !== bytes ||
        (error as NodeJS.ErrnoException).code === "EEXIST"
      )
        throw new BriefingConflict();
      throw error;
    }
  } else if (file.read() !== bytes) throw new BriefingConflict();
  const needsReview =
    selections.length > 0 && saved?.correctionRevision !== correctionRevision;
  // A freshness binding for future review, never an approval or export.
  const approvalKey =
    selections.length && !blocked.length && !needsReview
      ? digest([scope, saved?.generation, correctionRevision, selections])
      : null;
  return {
    draft,
    generation: saved?.generation ?? 0,
    saved: !!content,
    blocked,
    needsReview,
    approvalKey,
  };
}
async function guarded(
  cache: string,
  root: string,
  key: Key,
  edit?: BriefingEdit,
) {
  try {
    return await access(cache, root, key, edit);
  } catch (error) {
    if (error instanceof BriefingConflict) throw error;
    throw Error("Private briefing unavailable");
  }
}
export function readBriefing(cache: string, root: string, key: Key) {
  return guarded(cache, root, key);
}
export async function editBriefing(
  cache: string,
  root: string,
  key: Key,
  input: BriefingEdit,
) {
  const edit = briefingEditSchema.safeParse(input);
  if (!edit.success) throw Error("Invalid private briefing edit");
  return guarded(cache, root, key, edit.data);
}
