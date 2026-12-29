import { z } from "zod";
import { Dashboard as Legacy } from "../v1/golden.mjs";
import { Review } from "../v1/evaluation.mjs";
import { Briefing, approve, preview, project } from "../v1/sharing.mjs";

import { createHash } from "node:crypto";
function bind(review, s) {
  const { digest } = approve(review, s.briefing);
  return {
    version: 2,
    digest: createHash("sha256")
      .update(JSON.stringify([2, s.generation, digest]))
      .digest("hex"),
  };
}
const generation = z.int().nonnegative();
const Sharing = z.strictObject({
  state: z.enum(["private", "draft", "approved", "revoked"]),
  generation,
  briefing: Briefing.nullable(),
  receipt: z
    .strictObject({
      generation,
      approval: z.strictObject({
        version: z.literal(2),
        digest: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    })
    .nullable(),
});
export const Dashboard = z
  .strictObject({ version: z.literal(2), review: Review, sharing: Sharing })
  .refine(({ review, sharing: s }) => {
    if (
      (s.state === "private") !== !s.briefing ||
      (s.state === "approved") !== !!s.receipt
    )
      return false;
    try {
      if (s.briefing) preview(review, s.briefing);
      if (s.receipt) {
        if (s.receipt.generation !== s.generation) return false;
        return bind(review, s).digest === s.receipt.approval.digest;
      }
      return true;
    } catch {
      return false;
    }
  }, "invalid selection or stale approval");

export function migrate(input) {
  const { review } = Legacy.parse(input);
  return Dashboard.parse({
    version: 2,
    review,
    sharing: { state: "private", generation: 0, briefing: null, receipt: null },
  });
}
export function display(input) {
  const {
    review: { runs },
  } = Dashboard.parse(input);
  return {
    status: runs.at(-1)?.status ?? "unevaluated",
    lastSuccess: runs.findLast((r) => r.status === "complete") ?? null,
  };
}
export function transition(input, action, selection) {
  const copy = Dashboard.parse(input);
  const s = copy.sharing;
  if (action === "approve" && s.state === "draft") {
    s.receipt = {
      generation: s.generation,
      approval: bind(copy.review, s),
    };
    s.state = "approved";
  } else if (
    action === "edit" ||
    (action === "revoke" && s.state === "approved")
  ) {
    s.generation++;
    s.receipt = null;
    if (action === "edit") {
      s.state = "draft";
      s.briefing = Briefing.parse(selection);
    } else s.state = "revoked";
  } else throw Error("invalid consent transition");
  return Dashboard.parse(copy);
}
export function projection(input, others = []) {
  const { review, sharing: s } = Dashboard.parse(input);
  return s.receipt
    ? project([...others, review], s.briefing, approve(review, s.briefing))
    : null;
}
