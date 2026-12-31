import type {
  Key,
  Reader,
  SessionSearch,
  SessionStats,
  StatsFilters,
} from "@trace-internal/sdk";
import {
  briefingEditSchema,
  briefingSelectionSchema,
  commandCounts,
  type GrowthQuery,
  type GrowthReport,
  growthQuery,
  matchReplies,
  readReplay,
} from "@trace-internal/sdk";
import { z } from "zod";
import type { Result } from "../../../contracts/v2/client.mjs";
import { privateDetail } from "../../../contracts/v2/detail.mjs";
import { type LoadBriefing, scopedBriefing } from "./briefing.js";
import type { EvaluationClient, RunRecord } from "./evaluation.js";
import {
  type EditBriefing,
  type ReadBriefing,
  scopedDraft,
} from "./private-drafts.js";
import { type LoadReview, type SaveCorrection, sameKey } from "./review.js";
import { type ShareClient, shareAction } from "./share.js";

type Replay = Extract<ReturnType<Reader["read"]>, { ok: true }> & {
  answers?: ReturnType<typeof matchReplies>;
  commandCounts?: ReturnType<typeof commandCounts>;
};
type SessionBrowser = {
  share?: ShareClient;
  evaluation?: EvaluationClient;
  review?: LoadReview;
  briefing?: LoadBriefing;
  readBriefing?: ReadBriefing;
  editBriefing?: EditBriefing;
  save?: SaveCorrection;
  growth?: LocalClient["growth"];
  stats?: LocalClient["stats"];
  search: SessionSearch;
  inspect: (key: Key) => Promise<Result<Replay>>;
};

const provider = z.enum(["codex", "claude"]);
const cursor = z.string().min(1).optional();
export const key = z.strictObject({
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
const target = {
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  expectedRevision: z.int().nonnegative(),
  decisionId: z.string().min(1),
};
const edit = z.discriminatedUnion("op", [
  z.strictObject({
    ...target,
    op: z.literal("replace"),
    text: z.string().trim().min(1).max(4000),
  }),
  z.strictObject({ ...target, op: z.literal("exclude") }),
  z.strictObject({ ...target, op: z.literal("undo") }),
]);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const job = z.uuid();
const evaluator = z.enum(["local", "codex"]);
const action = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("open") }),
  z.strictObject({
    type: z.literal("preview"),
    slot: z.enum(["default", "team"]),
    evaluator,
    job,
  }),
  z.strictObject({ type: z.literal("dismiss"), job }),
  z.strictObject({ type: z.literal("cancel"), job }),
  z.strictObject({ type: z.literal("progress"), job }),
  z.strictObject({
    type: z.literal("weights"),
    id: z.uuid(),
    weights: z.record(
      z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
      z.number().min(0).max(100),
    ),
  }),
  z.strictObject({
    type: z.literal("run"),
    evaluator,
    job,
    slot: z.enum(["default", "team"]),
    expected: z.strictObject({
      model: z.string().min(1).max(96),
      configHash: hash,
      promptHash: hash,
      source: hash,
      replay: hash,
      correctionScope: hash,
      correctionRevision: z.int().nonnegative(),
    }),
  }),
]);
const request = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("share"), key, action: shareAction }),
  z.strictObject({ op: z.literal("evaluation"), key, action }),
  z.strictObject({
    op: z.literal("growth"),
    query: growthQuery,
  }),
  z.strictObject({
    op: z.literal("stats"),
    filters: query.pick({
      facets: true,
      directory: true,
      provider: true,
      from: true,
      to: true,
    }),
  }),
  z.strictObject({ op: z.literal("review"), key }),
  z.strictObject({
    op: z.literal("briefing"),
    key,
    selection: briefingSelectionSchema.optional(),
  }),
  z.strictObject({ op: z.literal("read-briefing"), key }),
  z.strictObject({
    op: z.literal("edit-briefing"),
    key,
    edit: briefingEditSchema,
  }),
  z.strictObject({ op: z.literal("correct"), key, edit }),
  z.strictObject({ op: z.literal("list"), cursor }),
  z.strictObject({ op: z.literal("detail"), key }),
  z.strictObject({ op: z.literal("search"), query }),
]);
export type Request = z.infer<typeof request>;
export type LocalClient = {
  writeShare?: import("./pages/ExportStudio/index.js").ExportStudioProps["write"];
  present?: import("./pages/ExportStudio/index.js").ExportStudioProps["present"];
  share?: ShareClient;
  evaluation?: EvaluationClient;
  skills?: import("./skills.js").LoadSkills;
  review?: LoadReview;
  briefing?: LoadBriefing;
  readBriefing?: ReadBriefing;
  editBriefing?: EditBriefing;
  save?: SaveCorrection;
  search: SessionSearch;
  detail: SessionBrowser["inspect"];
  growth?: (query: GrowthQuery) => Promise<Result<GrowthReport>>;
  stats: (filters: StatsFilters) => Promise<Result<SessionStats>>;
};

export interface Send {
  (request: Extract<Request, { op: "share" }>): ReturnType<ShareClient>;
  (
    request: Extract<Request, { op: "evaluation" }>,
  ): ReturnType<EvaluationClient>;
  (request: Extract<Request, { op: "briefing" }>): ReturnType<LoadBriefing>;
  (
    request: Extract<Request, { op: "read-briefing" }>,
  ): ReturnType<ReadBriefing>;
  (
    request: Extract<Request, { op: "edit-briefing" }>,
  ): ReturnType<EditBriefing>;
  (request: Extract<Request, { op: "correct" }>): ReturnType<SaveCorrection>;
  (request: Extract<Request, { op: "review" }>): ReturnType<LoadReview>;
  (request: Extract<Request, { op: "growth" }>): Promise<Result<GrowthReport>>;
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

function scopedAttempt(key: Key, run: RunRecord) {
  const original = run.key;
  if (
    original.id !== key.id ||
    original.provider !== key.provider ||
    original.revision > key.revision ||
    original.revision < 1 ||
    !Number.isSafeInteger(original.revision)
  )
    return false;
  if (
    run.scores &&
    (!sameKey(original, run.scores.key) ||
      run.scores.metrics.some((metric) =>
        metric.evidence.some((span) => !sameKey(original, span)),
      ))
  )
    return false;
  if (run.evidenceAvailable && !sameKey(key, original)) return false;
  return (
    !run.report ||
    (sameKey(original, run.report.key) &&
      run.report.metrics.every((metric) =>
        metric.evidence.every(
          (citation) =>
            run.evidenceAvailable && sameKey(original, citation.evidence),
        ),
      ))
  );
}

export async function dispatch(
  browser: SessionBrowser,
  input: unknown,
  details?: ReturnType<typeof workerDetails>,
) {
  try {
    const parsed = request.safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" } as const;
    const q = parsed.data;
    if (q.op === "share")
      return browser.share
        ? await browser.share(q.key, q.action)
        : ({ ok: false, error: "invalid" } as const);
    if (q.op === "evaluation") {
      if (!browser.evaluation) return { ok: false, error: "invalid" } as const;
      const result = await browser.evaluation(q.key, q.action);
      if (
        result.ok &&
        (!sameKey(q.key, result.value.key) ||
          (result.value.eligibility &&
            !sameKey(q.key, result.value.eligibility.key)) ||
          (result.value.preview &&
            (q.action.type !== "preview" ||
              q.action.job !== result.value.preview.job ||
              q.action.evaluator !== result.value.preview.evaluator ||
              q.action.slot !== result.value.preview.slot)) ||
          result.value.reports.some((r) => !scopedAttempt(q.key, r)) ||
          (result.value.redraw && !sameKey(q.key, result.value.redraw.key)))
      )
        return { ok: false, error: "conflict" } as const;
      return result;
    }
    if (q.op === "read-briefing" || q.op === "edit-briefing") {
      const result =
        q.op === "read-briefing"
          ? await browser.readBriefing?.(q.key)
          : await browser.editBriefing?.(q.key, q.edit);
      if (!result) return { ok: false, error: "invalid" } as const;
      if (
        result.ok &&
        !scopedDraft(
          q.key,
          result.value,
          q.op === "edit-briefing" ? q.edit : undefined,
        )
      )
        return { ok: false, error: "conflict" } as const;
      return result;
    }
    if (q.op === "briefing") {
      if (!browser.briefing) return { ok: false, error: "invalid" } as const;
      const result = await browser.briefing(q.key, q.selection);
      if (result.ok && !scopedBriefing(q.key, q.selection, result.value))
        return { ok: false, error: "conflict" } as const;
      return result;
    }
    if (q.op === "correct") {
      if (!browser.save) return { ok: false, error: "invalid" } as const;
      const result = await browser.save(q.key, q.edit);
      if (
        result.ok &&
        (!sameKey(q.key, result.value.key) ||
          q.edit.scope !== result.value.scope ||
          q.edit.expectedRevision + 1 !== result.value.revision)
      )
        return { ok: false, error: "conflict" } as const;
      return result;
    }
    if (q.op === "review") {
      if (!browser.review) return { ok: false, error: "invalid" } as const;
      const result = await browser.review(q.key);
      if (
        result.ok &&
        (!sameKey(q.key, result.value.key) ||
          (result.value.overlay && !sameKey(q.key, result.value.overlay.key)))
      )
        return { ok: false, error: "conflict" } as const;
      return result;
    }
    if (q.op === "growth")
      return browser.growth
        ? await browser.growth(q.query)
        : ({ ok: false, error: "invalid" } as const);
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
    return await (details?.inspect === browser.inspect
      ? details.read(q.key)
      : readDetail(browser, q.key));
  } catch {
    return { ok: false, error: "failed" } as const;
  }
}

async function readDetail(browser: SessionBrowser, requested: Key) {
  const result = await browser.inspect(requested);
  if (!result.ok) return result;
  const { session, activity, ...metadata } = result.value;
  const detail = privateDetail(
    requested,
    { version: 1, session, decisions: [], corrections: [], runs: [] },
    activity,
  );
  if (!detail.ok) return detail;
  if (metadata.log !== undefined)
    metadata.log = readReplay(requested, metadata.log);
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
}

// The worker posts a structured clone. Never share this object with callers
// that can mutate the stored response, or with other workers or workspaces.
export function workerDetails(
  browser: SessionBrowser & { verifySource: (key: Key) => boolean },
) {
  type Detail = Extract<Awaited<ReturnType<typeof readDetail>>, { ok: true }>;
  const lifetime = 30000;
  const entries = new Map<
    Detail,
    { expires: number; timer: ReturnType<typeof setTimeout>; json: string }
  >();
  let generation = 0;
  function drop(result: Detail) {
    clearTimeout(entries.get(result)?.timer);
    entries.delete(result);
  }
  function clear() {
    generation++;
    for (const result of entries.keys()) drop(result);
  }
  async function read(key: Key) {
    for (const [result, entry] of entries) {
      if (performance.now() >= entry.expires) {
        drop(result);
        continue;
      }
      if (!sameKey(result.value.key, key)) continue;
      if (!browser.verifySource(key)) {
        clear();
        return { ok: false, error: "stale" } as const;
      }
      entries.delete(result);
      entries.set(result, entry);
      return result;
    }
    const ticket = ++generation;
    const result = await readDetail(browser, key);
    if (ticket === generation && result.ok) {
      const json = JSON.stringify(result);
      if (Buffer.byteLength(json) <= 48 * 1024 * 1024) {
        for (const oldest of entries.keys()) {
          if (entries.size < 2) break;
          drop(oldest);
        }
        const timer = setTimeout(() => drop(result), lifetime);
        timer.unref();
        entries.set(result, {
          expires: performance.now() + lifetime,
          timer,
          json,
        });
      }
    }
    return result;
  }
  function encoded(response: unknown) {
    for (const [result, entry] of entries)
      if (response === result) return entry.json;
    return undefined;
  }
  return { inspect: browser.inspect, read, clear, encoded };
}
