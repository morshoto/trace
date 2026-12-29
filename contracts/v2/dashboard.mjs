import { z } from "zod";
import { Dashboard as Legacy } from "../v1/golden.mjs";
import { Review } from "../v1/evaluation.mjs";
import { Briefing, approve, preview, project } from "../v1/sharing.mjs";

const generation = z.int().nonnegative();
const Sharing = z.strictObject({
  state: z.enum(["private", "draft", "approved", "revoked"]),
  generation,
  briefing: Briefing.nullable(),
  receipt: z
    .strictObject({ generation, approval: Legacy.shape.approval.unwrap() })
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
        project([review], s.briefing, s.receipt.approval);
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
      approval: approve(copy.review, s.briefing),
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
export function projection(input) {
  const { review, sharing: s } = Dashboard.parse(input);
  return s.receipt ? project([review], s.briefing, s.receipt.approval) : null;
}
