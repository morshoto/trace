import { z } from "zod";
import { createSessionBrowser } from "./browser.js";
import { correctionStore } from "./corrections.js";
import { analyzeDecisions, type Decision } from "./decisions.js";
import type { Key } from "./ports.js";

export const briefingSelectionSchema = z.strictObject({
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  correctionRevision: z.int().nonnegative(),
  decisionIds: z
    .array(z.string().min(1))
    .refine((ids) => new Set(ids).size === ids.length),
});
export type BriefingSelection = z.infer<typeof briefingSelectionSchema>;

// A local editing model. Neither the memo nor proposal coordinates belong
// to the allowlisted Share v1 projection.
export type PrivateBriefing = {
  version: 1;
  key: Key;
  scope: string;
  correctionRevision: number;
  memo: string;
  items: {
    decisionId: string;
    topic: string;
    question: string;
    suggestion: Decision["state"];
    source: Decision["proposal"];
  }[];
};

const prompts = {
  proposal: ["Open proposal", "What would help us assess this proposal?"],
  adoption: ["Choosing an approach", "What alternatives should we compare?"],
  revision: [
    "Revising an approach",
    "What would lead us to change direction again?",
  ],
  deferral: ["Revisiting a decision", "When should we revisit this proposal?"],
  verification: [
    "Checking an outcome",
    "What evidence would strengthen this check?",
  ],
} as const;

export function suggestion(state: Decision["state"], index: number) {
  const [title, question] = prompts[state];
  return { topic: `${title} ${index + 1}`, question };
}

export async function createBriefing(
  cache: string,
  root: string,
  key: Key,
  input?: BriefingSelection,
): Promise<PrivateBriefing> {
  const selection = briefingSelectionSchema.optional().parse(input);
  const browser = createSessionBrowser(cache, root);
  const read = await browser.inspect({ ...key });
  if (!read.ok || !read.value.log) throw Error("Briefing source unavailable");
  const log = read.value.log;
  const store = correctionStore(cache, root, read.value);
  const { scope, revision, entries } = store.overlay;
  if (
    selection &&
    (selection.scope !== scope || selection.correctionRevision !== revision)
  )
    throw Error("Stale briefing selection");
  const draft: PrivateBriefing = {
    version: 1,
    key: log.key,
    scope,
    correctionRevision: revision,
    memo: "",
    items: [],
  };
  if (selection?.decisionIds.length) {
    const decisions = new Map(analyzeDecisions(log).map((d) => [d.id, d]));
    for (const entry of entries)
      if (entry.excluded) decisions.delete(entry.decisionId);
    draft.items = selection.decisionIds.map((decisionId, index) => {
      const decision = decisions.get(decisionId);
      if (!decision) throw Error("Unavailable briefing decision");
      return {
        decisionId,
        ...suggestion(decision.state, index),
        suggestion: decision.state,
        source: decision.proposal,
      };
    });
  }
  if (!(await browser.inspect(log.key)).ok)
    throw Error("Stale briefing source");
  store.check();
  return draft;
}
