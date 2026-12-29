import { z } from "zod";
import { isDeepStrictEqual } from "node:util";

export const Id = z.string().regex(/^[A-Za-z0-9_-]+$/);
const base = {
  id: Id,
  order: z.int().nonnegative(),
  parent: Id.optional(),
  source: z.strictObject({
    segment: z.int().positive(),
    line: z.int().positive(),
    providerId: Id.optional(),
    agent: Id.optional(),
    block: z.int().nonnegative().optional(),
  }),
};
export const Message = z
  .strictObject({
    ...base,
    kind: z.literal("message"),
    speaker: z.enum(["developer", "assistant", "context", "unknown"]),
    text: z.string().min(1),
    model: z.string().optional(),
    usage: z
      .strictObject({
        tokens: z.int().nonnegative(),
        scope: z.enum(["message", "cumulative"]),
      })
      .optional(),
  })
  .superRefine(({ source, speaker }, ctx) => {
    if (source.agent && speaker === "developer")
      problem(
        ctx,
        ["speaker"],
        "child messages cannot supply developer evidence",
      );
  });
export const ToolEvent = z.strictObject({
  ...base,
  kind: z.literal("tool"),
  speaker: z.literal("tool"),
  callId: Id,
  output: z.string(),
});
const Gap = z.strictObject({
  ...base,
  kind: z.literal("gap"),
  reason: z.enum(["unknown", "partial", "missing-parent", "compacted"]),
});
const Event = z.discriminatedUnion("kind", [Message, ToolEvent, Gap]);
export function problem(ctx, path, message) {
  ctx.addIssue({ code: "custom", path, message });
}
export const Session = z
  .strictObject({
    version: z.literal(1),
    id: Id,
    revision: z.int().positive(),
    provider: z.enum(["codex", "claude"]),
    providerVersion: z.string().min(1).nullable(),
    events: z.array(Event),
  })
  .superRefine(({ events }, ctx) => {
    const seen = new Set(),
      sources = new Set();
    events.forEach((event, i) => {
      if (event.order !== i)
        problem(
          ctx,
          ["events", i, "order"],
          "expected contiguous source order",
        );
      if (event.parent && !seen.has(event.parent))
        problem(
          ctx,
          ["events", i, "parent"],
          "expected earlier event in this session",
        );
      if (seen.has(event.id))
        problem(ctx, ["events", i, "id"], "duplicate event");
      const { agent, providerId, segment, line, block } = event.source;
      const sourceKey = JSON.stringify([
        agent,
        providerId ?? [segment, line],
        block ?? 0,
      ]);
      if (sources.has(sourceKey))
        problem(ctx, ["events", i, "source"], "duplicate source identity");
      sources.add(sourceKey);
      seen.add(event.id);
    });
  });
export function normalize(input) {
  const unique = new Map();
  for (const event of input.events) {
    if (unique.has(event.id) && !isDeepStrictEqual(unique.get(event.id), event))
      throw Error("conflicting event identity");
    unique.set(event.id, event);
  }
  return Session.parse({ ...input, events: [...unique.values()] });
}
