import { z } from "zod";
import { Id } from "../v1/session.mjs";
import { preview } from "../v1/sharing.mjs";
import { migrate, transition, projection, display } from "./dashboard.mjs";
import { capability, evaluate } from "./eligibility.mjs";
import { growth } from "./growth.mjs";
import { activity } from "./activity.mjs";
import codex from "../../fixtures/synthetic/v1/golden/codex-normal.dashboard.json" with {
  type: "json",
};
import claude from "../../fixtures/synthetic/v1/golden/claude-normal.dashboard.json" with {
  type: "json",
};

const key = z.strictObject({
  provider: z.enum(["codex", "claude"]),
  id: Id,
  revision: z.int().positive(),
});
const request = z.union([
  z.strictObject({
    op: z.literal("list"),
    cursor: z.literal("snapshot2").optional(),
  }),
  z.strictObject({ op: z.enum(["sync", "growth"]) }),
  z.strictObject({ op: z.enum(["detail", "review"]), key }),
  z.strictObject({ op: z.enum(["evaluate", "cancel"]), key, job: Id }),
  z.strictObject({
    op: z.enum(["approve", "revoke", "export"]),
    key,
    generation: z.int().nonnegative(),
  }),
  z.strictObject({
    op: z.literal("preview"),
    key,
    generation: z.int().nonnegative(),
    question: z.string().min(1).optional(),
  }),
]);
const success = (value) => ({ ok: true, value: structuredClone(value) });
const fail = (error) => ({ ok: false, error });
export function createClient(wait = async () => {}) {
  const rows = [claude, codex].map((source) => {
    const state = migrate(source);
    const { provider, id, revision } = state.review.session;
    return {
      key: { provider, id, revision },
      state,
      briefing: structuredClone(source.briefing),
      activity: activity(state.review.session),
      used: new Set(["r1"]),
      active: null,
      progress: "complete",
    };
  });
  return async (input) => {
    try {
      const parsed = request.safeParse(input);
      if (!parsed.success) return fail("invalid");
      const q = parsed.data;
      if (q.op === "sync") return success({ count: rows.length });
      if (q.op === "list")
        return success({
          items: [rows[q.cursor ? 1 : 0].key],
          cursor: q.cursor ? null : "snapshot2",
        });
      if (q.op === "growth")
        return success(
          growth(
            rows.map((r) => ({ review: r.state.review, activity: r.activity })),
          ),
        );
      const row = rows.find(
        (r) => r.key.id === q.key.id && r.key.provider === q.key.provider,
      );
      if (!row) return fail("missing");
      if (row.key.revision !== q.key.revision) return fail("conflict");
      const { review, sharing } = row.state;
      const { session, runs } = review;
      if (q.op === "detail")
        return success({
          key: row.key,
          activity: row.activity,
          capability: capability(session),
          progress: row.progress,
          lastSuccess: display(row.state).lastSuccess?.id ?? null,
          generation: sharing.generation,
          sharing: sharing.state,
        });
      if (q.op === "review")
        return success({ decisions: review.decisions.map((d) => d.id) });
      if (q.op === "cancel") {
        if (row.active !== q.job) return fail("stale");
        row.active = null;
        row.progress = "cancelled";
        return success({ job: q.job });
      }
      if (q.op === "evaluate") {
        if (row.used.has(q.job)) return fail("conflict");
        if (capability(session).tier !== "supported") return fail("denied");
        row.used.add(q.job);
        row.active = q.job;
        row.progress = "running";
        try {
          await wait();
          if (row.active !== q.job) return fail("stale");
          const run = evaluate(session, () => ({
            ...runs[0],
            id: q.job,
            time: runs.length + 1,
          }));
          row.state = {
            ...row.state,
            review: { ...review, runs: [...runs, run] },
            sharing: {
              state: "private",
              generation: row.state.sharing.generation + 1,
              briefing: null,
              receipt: null,
            },
          };
          row.progress = "complete";
          return success({ job: q.job });
        } catch {
          if (row.active !== q.job) return fail("stale");
          row.progress = "error";
          return fail("failed");
        } finally {
          if (row.active === q.job) row.active = null;
        }
      }
      if (q.generation !== sharing.generation) return fail("conflict");
      if (q.op === "export") {
        const share = projection(row.state);
        return share ? success(share) : fail("denied");
      }
      if (q.op === "preview") {
        const draft = structuredClone(row.briefing);
        if (q.question) draft.items[0].question = q.question;
        const items = preview(review, draft).items;
        row.state = transition(row.state, "edit", draft);
        return success({ generation: row.state.sharing.generation, items });
      }
      row.state = transition(row.state, q.op);
      return success({ generation: row.state.sharing.generation });
    } catch {
      return fail("invalid");
    }
  };
}
