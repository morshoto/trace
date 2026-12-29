import { sameKey, type LoadReview } from "./review.js";
import { commandCounts, matchReplies, readReplay } from "@trace-internal/sdk";
import type {
  Key,
  Reader,
  SessionSearch,
  SessionStats,
  StatsFilters,
} from "@trace-internal/sdk";
import { z } from "zod";
import type { Result } from "../../../contracts/v2/client.mjs";
import { privateDetail } from "../../../contracts/v2/detail.mjs";

type Replay = Extract<ReturnType<Reader["read"]>, { ok: true }> & {
  answers?: ReturnType<typeof matchReplies>;
  commandCounts?: ReturnType<typeof commandCounts>;
};
type SessionBrowser = {
  review?: LoadReview;
  stats?: LocalClient["stats"];
  search: SessionSearch;
  inspect: (key: Key) => Promise<Result<Replay>>;
};

const provider = z.enum(["codex", "claude"]);
const cursor = z.string().min(1).optional();
const key = z.strictObject({
  provider,
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  revision: z.int().positive(),
});
const query = z.strictObject({
  provider: provider.optional(),
  facets: z.boolean().optional(),
  directory: z
    .string()
    .regex(/^(unknown|dir_[0-9a-f]{64})$/)
    .optional(),
  hour: z.int().min(0).max(23).optional(),
  keyword: z.string().optional(),
  dateMode: z.literal("activity").optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  cursor,
  limit: z.int().positive(),
});
const request = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("stats"),
    filters: query.pick({ facets: true, provider: true, from: true, to: true }),
  }),
  z.strictObject({ op: z.literal("review"), key }),
  z.strictObject({ op: z.literal("list"), cursor }),
  z.strictObject({ op: z.literal("detail"), key }),
  z.strictObject({ op: z.literal("search"), query }),
]);
export type Request = z.infer<typeof request>;
export type LocalClient = {
  review?: LoadReview;
  search: SessionSearch;
  detail: SessionBrowser["inspect"];
  stats: (filters: StatsFilters) => Promise<Result<SessionStats>>;
};

export interface Send {
  (request: Extract<Request, { op: "review" }>): ReturnType<LoadReview>;
  (
    request: Extract<Request, { op: "stats" }>,
  ): ReturnType<LocalClient["stats"]>;
  (
    request: Extract<Request, { op: "search" }>,
  ): ReturnType<LocalClient["search"]>;
  (
    request: Extract<Request, { op: "detail" }>,
  ): ReturnType<LocalClient["detail"]>;
}

export async function dispatch(browser: SessionBrowser, input: unknown) {
  try {
    const parsed = request.safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" } as const;
    const q = parsed.data;
    if (q.op === "review") {
      if (!browser.review) return { ok: false, error: "invalid" } as const;
      const result = await browser.review(q.key);
      if (result.ok && !sameKey(q.key, result.value.key))
        return { ok: false, error: "conflict" } as const;
      return result;
    }
    if (q.op === "stats")
      return browser.stats
        ? await browser.stats(q.filters)
        : ({ ok: false, error: "invalid" } as const);
    if (q.op === "search") return await browser.search(q.query);
    if (q.op === "list") {
      const page = await browser.search({
        limit: 1,
        ...(q.cursor ? { cursor: q.cursor } : {}),
      });
      if (!page.ok) return page;
      const items = page.value.items.map(({ provider, id, revision }) => ({
        provider,
        id,
        revision,
      }));
      return { ok: true, value: { items, cursor: page.value.cursor } } as const;
    }
    const result = await browser.inspect(q.key);
    if (!result.ok) return result;
    const { session, activity, ...metadata } = result.value;
    const detail = privateDetail(
      q.key,
      { version: 1, session, decisions: [], corrections: [], runs: [] },
      activity,
    );
    if (!detail.ok) return detail;
    if (metadata.log !== undefined)
      metadata.log = readReplay(q.key, metadata.log);
    const { key, capability } = detail.value;
    return {
      ok: true,
      value: {
        ...metadata,
        ...(metadata.log
          ? {
              answers: matchReplies(metadata.log),
              commandCounts: commandCounts(metadata.log.executions),
            }
          : {}),
        session,
        activity,
        key,
        capability,
      },
    } as const;
  } catch {
    return { ok: false, error: "failed" } as const;
  }
}
