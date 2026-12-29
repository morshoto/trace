import { parseArgs } from "node:util";
import { briefingSelectionSchema, createBriefing } from "@trace-internal/sdk";

export const briefingUsage =
  "briefing --root DIR --cache DIR --provider codex|claude --id ID --revision N [--scope HASH --correction-revision N --decision ID ...] [--json]";
function parse(args: string[]) {
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      root: { type: "string" },
      cache: { type: "string" },
      provider: { type: "string" },
      id: { type: "string" },
      revision: { type: "string" },
      scope: { type: "string" },
      "correction-revision": { type: "string" },
      decision: { type: "string", multiple: true },
      json: { type: "boolean" },
    },
  });
  const { root, cache, provider, id, revision, scope, decision, json } = values;
  const correction = values["correction-revision"];
  if (
    !root ||
    !cache ||
    (provider !== "codex" && provider !== "claude") ||
    !id ||
    !/^[a-zA-Z0-9_-]+$/.test(id) ||
    !revision ||
    !/^[1-9]\d*$/.test(revision) ||
    !Number.isSafeInteger(Number(revision)) ||
    tokens.length !== Object.keys(values).length + (decision?.length ?? 1) - 1
  )
    throw Error();
  const key = { provider, id, revision: Number(revision) } as const;
  if (!decision) {
    if (scope !== undefined || correction !== undefined) throw Error();
    return { root, cache, key, json };
  }
  if (!correction || !/^(0|[1-9]\d*)$/.test(correction)) throw Error();
  const selection = briefingSelectionSchema.parse({
    scope,
    correctionRevision: Number(correction),
    decisionIds: decision,
  });
  return { root, cache, key, json, selection };
}
export async function briefingCommand(args: string[]) {
  let input: ReturnType<typeof parse>;
  try {
    input = parse(args);
  } catch {
    console.error("Usage: trace-mentor " + briefingUsage);
    return 2;
  }
  const { root, cache, key, json, selection } = input;
  try {
    const draft = await createBriefing(cache, root, key, selection);
    if (json) console.log(JSON.stringify(draft));
    else {
      console.log("Private draft · Suggested discussion questions");
      if (!draft.items.length)
        console.log("No topics selected. Private memo only.");
      for (const item of draft.items)
        console.log([item.decisionId, item.topic, item.question].join("\t"));
    }
    return 0;
  } catch {
    console.error(
      "Private briefing unavailable. Refresh the session and selection.",
    );
    return 1;
  }
}
