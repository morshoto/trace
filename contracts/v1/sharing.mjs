import { createHash } from "node:crypto";
import { z } from "zod";
import { Id } from "./session.mjs";
import { Review } from "./evaluation.mjs";

const prose = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[\p{L}\p{M}\p{N} .,?!'’()。、「」？！-]+$/u);
const safe = z.union([prose, z.literal("[redacted]")]);
const clean = (value) =>
  /(?:token|password|secret|api[_-]?key)\s*[:=]|bearer\s+|sk-[a-z0-9]{8,}/i.test(
    value,
  )
    ? "[redacted]"
    : safe.parse(value);
export const Briefing = z.strictObject({
  version: z.literal(1),
  provider: z.enum(["codex", "claude"]),
  session: Id,
  revision: z.int().positive(),
  items: z
    .array(
      z.strictObject({
        decision: Id,
        question: z.string().min(1),
        topic: z.string().min(1).optional(),
      }),
    )
    .min(1),
});
export const Share = z.strictObject({
  version: z.literal(1),
  items: z.array(z.strictObject({ topic: safe, question: safe })).min(1),
});
const Approval = z.strictObject({
  version: z.literal(1),
  approved: z.literal(true),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});
const matches = (s, d) =>
  s.id === d.session && s.provider === d.provider && s.revision === d.revision;

function prepare(input, draft) {
  const review = Review.parse(input),
    selection = Briefing.parse(draft);
  if (!matches(review.session, selection))
    throw Error("briefing.session mismatch");
  const seen = new Set();
  const items = selection.items.map(({ decision, question, topic }, i) => {
    const source = review.decisions.find((d) => d.id === decision);
    const edit = review.corrections.find((c) => c.decision === decision);
    if (!source || edit?.action === "exclude" || seen.has(decision))
      throw Error("briefing.items[" + i + "].decision invalid");
    seen.add(decision);
    return {
      topic: clean(topic ?? edit?.rationale ?? source.rationale),
      question: clean(question),
    };
  });
  const preview = Share.parse({ version: 1, items });
  const digest = createHash("sha256")
    .update(JSON.stringify([selection, preview, review]))
    .digest("hex");
  return { preview, digest };
}

export function preview(review, draft) {
  const { items } = prepare(review, draft).preview;
  return { status: "draft", items };
}

// Invoke only in response to explicit approval of the private preview.
export function approve(review, draft) {
  return { version: 1, approved: true, digest: prepare(review, draft).digest };
}
export function project(reviews, draft, approval) {
  const receipt = Approval.parse(approval);
  const selected = reviews.filter((r) => matches(r.session, draft));
  if (selected.length !== 1) throw Error("briefing.session must resolve once");
  const { preview, digest } = prepare(selected[0], draft);
  if (receipt.digest !== digest) throw Error("approval.digest stale");
  return preview;
}
export function serialize(reviews, draft, approval, format) {
  z.enum(["html", "markdown", "png", "mermaid", "presentation"]).parse(format);
  const share = project(reviews, draft, approval);
  if (format === "mermaid")
    share.items = share.items.map(({ topic }) => ({ topic }));
  return JSON.stringify(share);
}
