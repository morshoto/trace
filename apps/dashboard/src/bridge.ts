import type { Key, Reader, SessionSearch } from "@trace-internal/sdk";
import { z } from "zod";
import type { Result } from "../../../contracts/v2/client.mjs";
import { privateDetail } from "../../../contracts/v2/detail.mjs";

type Replay = Extract<ReturnType<Reader["read"]>, { ok: true }>;
type SessionBrowser = {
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
  keyword: z.string().optional(),
  dateMode: z.literal("activity").optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  cursor,
  limit: z.int().positive(),
});
const request = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("list"), cursor }),
  z.strictObject({ op: z.literal("detail"), key }),
  z.strictObject({ op: z.literal("search"), query }),
]);
export type Request = z.infer<typeof request>;
export type LocalClient = {
  search: SessionSearch;
  detail: SessionBrowser["inspect"];
};

export interface Send {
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
    const { key, capability } = detail.value;
    return {
      ok: true,
      value: { ...metadata, session, activity, key, capability },
    } as const;
  } catch {
    return { ok: false, error: "failed" } as const;
  }
}
