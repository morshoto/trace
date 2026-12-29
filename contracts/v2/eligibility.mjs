import { Session } from "../v1/session.mjs";
import { Review } from "../v1/evaluation.mjs";
import codex from "../../fixtures/synthetic/v1/golden/codex-normal.dashboard.json" with {
  type: "json",
};
import claude from "../../fixtures/synthetic/v1/golden/claude-normal.dashboard.json" with {
  type: "json",
};

const controls = new Set(
  [codex, claude].map((d) => JSON.stringify(Session.parse(d.review.session))),
);
const inspect = (reason) => ({ tier: "view_only", reason });
export function capability(input) {
  const parsed = Session.safeParse(input);
  if (!parsed.success) return { tier: "unsupported", reason: "invalid" };
  const { providerVersion, events } = parsed.data;
  if (providerVersion !== "synthetic-1") return inspect("version");
  if (events.some((e) => e.source.agent)) return inspect("child");
  if (events.some((e) => e.kind === "tool")) return inspect("tool");
  if (
    events.some(
      (e) => e.kind === "gap" || ["context", "unknown"].includes(e.speaker),
    )
  )
    return inspect("ambiguous");
  return controls.has(JSON.stringify(parsed.data))
    ? { tier: "supported", reason: "reviewed" }
    : inspect("unverified");
}
export function evaluate(input, scorer) {
  const session = Session.parse(input);
  if (capability(session).tier !== "supported") throw Error("ineligible");
  const run = scorer(structuredClone(session));
  return Review.parse({
    version: 1,
    session,
    runs: [run],
    decisions: [],
    corrections: [],
  }).runs[0];
}
