import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { z } from "zod";
import { createSessionBrowser, type Inspection } from "./browser.js";
import { analysisFile, localIndex } from "./local.js";
import { analyzeDecisions } from "./decisions.js";
import { replayDigest } from "./sync.js";
import type { Key } from "./ports.js";

const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const target = {
  decisionId: z.string().min(1),
  scope: z.string().regex(/^[0-9a-f]{64}$/),
  expectedRevision: z.int().nonnegative(),
};
const edit = z.discriminatedUnion("op", [
  z.strictObject({
    ...target,
    op: z.literal("replace"),
    text: z.string().trim().min(1).max(4000),
  }),
  z.strictObject({ ...target, op: z.literal("exclude") }),
  z.strictObject({ ...target, op: z.literal("undo") }),
]);
export type CorrectionEdit = z.infer<typeof edit>;
type Entry = { decisionId: string; text?: string; excluded?: boolean };
export type CorrectionOverlay = {
  key: Key;
  scope: string;
  revision: number;
  entries: Entry[];
};
const stored = z.strictObject({
  version: z.literal(1),
  history: z.array(edit).nonempty(),
  checksum: z.string(),
});

function view(
  key: Key,
  scope: string,
  history: CorrectionEdit[],
): CorrectionOverlay {
  const stacks = new Map<string, Entry[]>();
  for (const [i, e] of history.entries()) {
    if (e.scope !== scope || e.expectedRevision !== i)
      throw Error("Stale correction");
    const { decisionId } = e;
    const stack = stacks.get(decisionId) ?? [];
    if (stack.at(-1)?.excluded && e.op !== "undo")
      throw Error("Undo the exclusion before editing");
    if (e.op === "undo") {
      if (!stack.pop()) throw Error("No correction to undo");
    } else
      stack.push(
        e.op === "exclude"
          ? { ...stack.at(-1), decisionId, excluded: true }
          : { decisionId, text: e.text },
      );
    stacks.set(decisionId, stack);
  }
  return {
    key,
    scope,
    revision: history.length,
    entries: [...stacks.values()].flatMap((stack) => stack.slice(-1)),
  };
}

// Bind edits to the exact replay and source even after a same-key resync.
// A restored source sees its own history. A new snapshot starts independently.
export function correctionStore(cache: string, root: string, item: Inspection) {
  if (!item.log) throw Error("Missing evidence");
  const key = item.log.key;
  const index = localIndex(cache, root);
  const sources = () =>
    digest(
      index
        .checkpoints()
        .filter(
          ({ row }) =>
            row.provider === key.provider &&
            row.id === key.id &&
            row.revision === key.revision,
        )
        .map((f) => f.fingerprint)
        .sort(),
    );
  const source = sources(),
    replay = replayDigest(item),
    extractor = "decisions-v1";
  const scope = digest([
    realpathSync(cache),
    realpathSync(root),
    key,
    source,
    replay,
    extractor,
  ]);
  function checkSource() {
    if (sources() !== source) throw Error("Stale evidence");
  }
  const file = analysisFile(cache, root, scope, checkSource, "corrections");
  const bytes = file.read();
  let history: CorrectionEdit[] = [];
  if (bytes !== undefined) {
    const parsed = stored.safeParse(JSON.parse(bytes));
    if (!parsed.success || digest(parsed.data.history) !== parsed.data.checksum)
      throw Error("Invalid corrections");
    history = parsed.data.history;
  }
  const overlay = view(key, scope, history);
  return {
    overlay,
    source,
    replay,
    extractor,
    check() {
      checkSource();
      if (file.read() !== bytes) throw Error("Stale corrections");
    },
    apply(change: CorrectionEdit) {
      const next = [...history, change];
      const updated = view(key, scope, next);
      file.replace(
        bytes,
        JSON.stringify({ version: 1, history: next, checksum: digest(next) }),
      );
      return updated;
    },
  };
}
async function current(cache: string, root: string, key: Key) {
  const browser = createSessionBrowser(cache, root);
  const read = await browser.inspect(key);
  if (!read.ok || !read.value.log) throw Error("Missing evidence");
  return {
    browser,
    log: read.value.log,
    store: correctionStore(cache, root, read.value),
  };
}
export async function readCorrections(cache: string, root: string, key: Key) {
  return (await current(cache, root, key)).store.overlay;
}
export async function writeCorrection(
  cache: string,
  root: string,
  key: Key,
  input: CorrectionEdit,
) {
  const parsed = edit.safeParse(input);
  if (!parsed.success) throw Error("Invalid correction");
  const { browser, log, store } = await current(cache, root, key);
  const change = parsed.data;
  if (!analyzeDecisions(log).some((d) => d.id === change.decisionId))
    throw Error("Missing decision");
  // The session can change between initial display and publication.
  if (!(await browser.inspect(log.key)).ok) throw Error("Stale evidence");
  return store.apply(change);
}
