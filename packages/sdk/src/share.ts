import { createHash } from "node:crypto";
import { z } from "zod";
import { Share } from "../../../contracts/v1/sharing.mjs";
import { createSessionBrowser } from "./browser.js";
import { correctionStore } from "./corrections.js";
import { analyzeDecisions } from "./decisions.js";
import { readBriefing } from "./private-drafts.js";
import { suggestion } from "./briefing.js";
import type { Key } from "./ports.js";

const keySchema = z.strictObject({
  provider: z.enum(["codex", "claude"]),
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  revision: z.int().positive(),
});
export const shareFormatSchema = z.enum([
  "html",
  "markdown",
  "png",
  "mermaid",
  "presentation",
]);
export type ShareFormat = z.infer<typeof shareFormatSchema>;
const fields = z.strictObject({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  topic: z.string().optional(),
  question: z.string().optional(),
});
export const shareSelectionSchema = z
  .strictObject({
    format: shareFormatSchema,
    items: z.array(fields).min(1),
  })
  .refine(
    ({ format, items }) =>
      new Set(items.map((i) => i.token)).size === items.length &&
      items.every(
        (i) =>
          (!("topic" in i) || i.topic !== undefined) &&
          (!("question" in i) ||
            (format !== "mermaid" && i.question !== undefined)),
      ),
  );
export type ShareSelection = z.infer<typeof shareSelectionSchema>;
export type ShareChoice = Required<ShareSelection["items"][number]>;
type Pair = { topic: string; question: string };
export type ShareProjection<F extends ShareFormat = ShareFormat> = {
  version: 1;
  items: (F extends "mermaid" ? Pick<Pair, "topic"> : Pair)[];
};

const mask = "[redacted]";
function sensitive(value: string) {
  const text = value.normalize("NFKC");
  return (
    text.toUpperCase().includes("-----BEGIN") ||
    /(?:token|password|secret|api[ _-]?key)\s*[:=]|bearer\s+/i.test(text) ||
    /sk[-_][a-z0-9_-]{8,}|gh[pousr]_[a-z0-9]{12,}|github_pat_|xox[baprs]-[a-z0-9-]{8,}|AKIA[A-Z0-9]{16}|\b[a-f0-9]{64}\b/i.test(
      text,
    ) ||
    /\\|(?:^|[^<])\/|(?:^|\s)\.env(?:\.|\s|$)/u.test(text)
  );
}
// The frozen contract defines plain prose. Check it even for diagram topics,
// which have no question field in the final allowlist.
const prose = z.string().refine((value) => {
  if (sensitive(value)) return false;
  const result = Share.safeParse({
    version: 1,
    items: [{ topic: value, question: "?" }],
  });
  return result.success && result.data.items[0].topic === value;
});
const pair = z.strictObject({ topic: prose, question: prose });
const diagram = z.strictObject({
  version: z.literal(1),
  items: z.array(pair.pick({ topic: true })).min(1),
});
const standard = z.strictObject({
  version: z.literal(1),
  items: z.array(pair).min(1),
});
export function shareProjectionSchema<F extends ShareFormat>(
  format: F,
): z.ZodType<ShareProjection<F>>;
export function shareProjectionSchema(
  format: ShareFormat,
): z.ZodType<ShareProjection> {
  return shareFormatSchema.parse(format) === "mermaid" ? diagram : standard;
}
function clean(input: string, saved = false) {
  if (sensitive(input)) return mask;
  const text = input.trim();
  if (saved && !prose.safeParse(text).success) return mask;
  return prose.parse(text);
}

async function choices(
  cache: string,
  root: string,
  input: Key,
): Promise<ShareChoice[]> {
  const key = keySchema.parse(input);
  const source = await createSessionBrowser(cache, root).inspect(key);
  if (!source.ok || !source.value.log) throw Error();
  const store = correctionStore(cache, root, source.value);
  const { scope, revision, entries } = store.overlay;
  const excluded = new Set(
    entries.filter((e) => e.excluded).map((e) => e.decisionId),
  );
  const decisions = analyzeDecisions(source.value.log).filter(
    (d) => !excluded.has(d.id),
  );
  // The final draft read rechecks current source bytes and draft generation.
  const { draft, generation, needsReview } = await readBriefing(
    cache,
    root,
    key,
  );
  store.check();
  if (draft.scope !== scope || draft.correctionRevision !== revision)
    throw Error();
  const edits = new Map(
    (needsReview ? [] : draft.items).map((i) => [i.decisionId, i]),
  );
  return decisions.map(({ id, state }, index) => {
    const { topic, question } = edits.get(id) ?? suggestion(state, index);
    return {
      token: createHash("sha256")
        .update(JSON.stringify([scope, generation, revision, id]))
        .digest("hex"),
      topic: clean(topic, true),
      question: clean(question, true),
    };
  });
}

export async function listShareChoices(cache: string, root: string, key: Key) {
  try {
    return await choices(cache, root, key);
  } catch {
    throw Error("Share preview unavailable");
  }
}

// Private review only. Tokens bind candidates to local state, never consent.
export async function previewShare(
  cache: string,
  root: string,
  key: Key,
  input: ShareSelection,
): Promise<ShareProjection> {
  try {
    const { format, items } = shareSelectionSchema.parse(input);
    const available = new Map(
      (await choices(cache, root, key)).map((c) => [c.token, c]),
    );
    return shareProjectionSchema(format).parse({
      version: 1,
      items: items.map((edit) => {
        const choice = available.get(edit.token);
        if (!choice) throw Error();
        const topic = clean(edit.topic ?? choice.topic);
        return format === "mermaid"
          ? { topic }
          : { topic, question: clean(edit.question ?? choice.question) };
      }),
    });
  } catch {
    throw Error("Share preview unavailable");
  }
}
