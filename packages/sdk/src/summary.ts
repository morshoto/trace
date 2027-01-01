import { z } from "zod";
import type { Inspection } from "./browser.js";
import type { SessionRow, Usage } from "./ports.js";
import { permitted } from "./facets.js";
import { readReplay } from "./replay-v3.js";
import { maxOpening } from "./preview-title.js";

const count = z.int().nonnegative();
const label = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[^/\\\p{Cc}\p{Cf}]+$/u);
const date = z.iso.date();
export const summarySchema = z.strictObject({
  directory: z
    .strictObject({ key: z.string().regex(/^dir_[a-f0-9]{64}$/), label })
    .nullable(),
  title: label.nullable(),
  opening: count.max(maxOpening).nullable().optional(),
  days: z.array(
    z.strictObject({ date, events: count, tokens: count.nullable() }),
  ),
  unknownDates: count,
  unknownTokens: count.nullable(),
  activity: z.array(date),
  outputs: z.array(z.tuple([date.nullable(), count])),
  complete: z.boolean(),
  hours: z.array(z.tuple([date, count.max(23), count])).nullable(),
  undatedShell: count,
  search: z
    .string()
    .length(344)
    .regex(/^[a-zA-Z0-9+/]{342}==$/),
});
export type Summary = z.infer<typeof summarySchema>;
export type Projected = { row: SessionRow; summary: Summary; derived?: string };
export function add(current: number | null, delta: number) {
  const value = (current ?? 0) + delta;
  if (!Number.isSafeInteger(value) || delta < 0) throw Error("invalid usage");
  return value;
}
export function utcDay(time: number | null) {
  if (time === null) return null;
  const date = new Date(time);
  const year = date.getUTCFullYear();
  return year >= 0 && year <= 9999 ? date.toISOString().slice(0, 10) : null;
}
export const fold = (s: string) => s.normalize("NFC").toLowerCase();

// A missing trigram rules a record out. Collisions can only trigger extra
// replay verification. Use the same eligible fields and folding as search.
function everyGram(
  text: string,
  visit: (byte: number, mask: number) => boolean,
) {
  for (let i = 2; i < text.length; i++) {
    const gram =
      (text.charCodeAt(i - 2) * 65599 + text.charCodeAt(i - 1)) * 65599 +
      text.charCodeAt(i);
    const bit = Math.imul(gram, 0x9e3779b1) >>> 21;
    if (!visit(bit >>> 3, 1 << (bit & 7))) return false;
  }
  return true;
}
function searchFilter(item: Inspection) {
  const bits = Buffer.alloc(256);
  permitted(item, (text) => {
    everyGram(fold(text), (byte, mask) => {
      bits[byte] |= mask;
      return true;
    });
    return false;
  });
  return bits.toString("base64");
}
export function possible(summary: Summary, keyword: string) {
  const bits = Buffer.from(summary.search, "base64");
  return everyGram(keyword, (byte, mask) => (bits[byte] & mask) !== 0);
}
export function summarize(item: Inspection): Summary {
  const { session, activity, details } = item;
  const log = item.log && readReplay(session, item.log);
  const days = new Map<string, Summary["days"][number]>();
  const toolUsage = new Map(details?.map((d) => [d.id, d.usage]));
  let previous = 0,
    unknownDates = 0,
    unknownTokens: number | null = null;
  // Compute deltas in record order before grouping resumed activity by UTC day.
  function delta(usage?: Usage) {
    if (usage?.scope !== "cumulative") return usage?.tokens;
    const n = usage.tokens >= previous ? usage.tokens - previous : usage.tokens;
    previous = usage.tokens;
    return n;
  }
  for (const event of session.events) {
    const n = delta(
      event.kind === "message" ? event.usage : toolUsage.get(event.id),
    );
    const date = utcDay(activity.events[event.order].time);
    if (date === null) {
      unknownDates++;
      if (n !== undefined) unknownTokens = add(unknownTokens, n);
      continue;
    }
    const bucket = days.get(date) ?? { date, events: 0, tokens: null };
    bucket.events++;
    if (n !== undefined) bucket.tokens = add(bucket.tokens, n);
    days.set(date, bucket);
  }
  const active = new Set(days.keys());
  for (const e of log?.events ?? []) {
    const d = utcDay(e.time);
    if (d) active.add(d);
  }
  const outputs = new Map<string | null, number>();
  for (const sample of log?.usage?.samples ?? []) {
    const d = utcDay(sample.time);
    outputs.set(d, add(outputs.get(d) ?? null, sample.output));
  }
  const hours = new Map<string, [string, number, number]>();
  let undatedShell = 0;
  for (const e of log?.executions ?? []) {
    if (e.kind !== "shell") continue;
    const d = utcDay(e.time);
    if (e.time === null || d === null) {
      undatedShell++;
      continue;
    }
    const h = new Date(e.time).getUTCHours(),
      key = d + ":" + h;
    hours.set(key, [d, h, (hours.get(key)?.[2] ?? 0) + 1]);
  }
  return {
    directory: log?.directory ?? null,
    title: item.title ?? null,
    days: [...days.values()],
    unknownDates,
    unknownTokens,
    activity: [...active],
    outputs: [...outputs],
    complete: log?.usage?.coverage === "complete",
    hours: log?.executions ? [...hours.values()] : null,
    undatedShell,
    search: searchFilter(item),
  };
}
