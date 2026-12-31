import { z } from "zod";
import type { Inspection } from "./browser.js";
import type { SessionRow, Usage } from "./ports.js";
import { readReplay } from "./replay-v3.js";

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
});
export type Summary = z.infer<typeof summarySchema>;
export type Projected = { row: SessionRow; summary: Summary };
export function add(current: number | null, delta: number) {
  const value = (current ?? 0) + delta;
  if (!Number.isSafeInteger(value) || delta < 0) throw Error("invalid usage");
  return value;
}
function day(time: number | null) {
  return time === null ? null : new Date(time).toISOString().slice(0, 10);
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
    const date = day(activity.events[event.order].time);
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
    const d = day(e.time);
    if (d) active.add(d);
  }
  const outputs = new Map<string | null, number>();
  for (const sample of log?.usage?.samples ?? []) {
    const d = day(sample.time);
    outputs.set(d, add(outputs.get(d) ?? null, sample.output));
  }
  const hours = new Map<string, [string, number, number]>();
  let undatedShell = 0;
  for (const e of log?.executions ?? []) {
    if (e.kind !== "shell") continue;
    if (e.time === null) {
      undatedShell++;
      continue;
    }
    const d = day(e.time)!,
      h = new Date(e.time).getUTCHours(),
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
  };
}
