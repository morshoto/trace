import { createHash } from "node:crypto";
import type { ProjectionInput } from "./projection.js";
import type { Inspection } from "./browser.js";
import type { SessionRow, Key } from "./ports.js";
import { readWorkspace, readReplay, type WorkspaceV3 } from "./replay-v3.js";
import type { StatsFilters } from "./stats.js";
function safe(value: unknown) {
  return typeof value === "string" &&
    value.trim() &&
    value.length <= 200 &&
    !/[/\\\p{Cc}\p{Cf}]/u.test(value)
    ? value.trim()
    : undefined;
}
// Do not resolve, stat, persist or return a source path.
function directory(cwd: unknown) {
  if (
    typeof cwd !== "string" ||
    !cwd.startsWith("/") ||
    /[\\\p{Cc}\p{Cf}]/u.test(cwd)
  )
    return null;
  const parts = cwd.split("/").filter(Boolean);
  if (parts.some((p) => p === "." || p === "..")) return null;
  const label = safe(parts.at(-1));
  if (!label) return null;
  const key =
    "dir_" +
    createHash("sha256")
      .update("/" + parts.join("/"))
      .digest("hex");
  return { key, label };
}
export function facets(input: ProjectionInput) {
  let folder = null;
  let title: string | undefined;
  for (const { raw, supported, child } of input.rows) {
    if (!raw || !supported || child) continue;
    if (input.session.provider === "codex" && raw.type !== "session_meta")
      continue;
    const meta = input.session.provider === "codex" ? raw.payload : raw;
    if (!meta || typeof meta !== "object") continue;
    if ("cwd" in meta) folder ??= directory(meta.cwd);
    if ("title" in meta && input.session.provider === "codex")
      title = safe(meta.title);
  }
  return { directory: folder, title };
}

export type Directory = { key: string; label: string };
export type PreviewRow = SessionRow &
  Partial<{
    label: string;
    labelSource: "id" | "recorded" | "derived";
    directory: Directory;
    executionCount: number | null;
  }>;
const unknown = { key: "unknown", label: "Unknown" };
export function directoryLabels(items: Iterable<Inspection>) {
  const all = new Map<string, Directory>();
  const names = new Set<string>(),
    duplicates = new Set<string>();
  for (const item of items) {
    const d = item.log?.directory ?? unknown;
    if (all.has(d.key)) continue;
    all.set(d.key, d);
    if (names.has(d.label)) duplicates.add(d.label);
    names.add(d.label);
  }
  for (const [key, d] of all)
    if (key !== "unknown" && duplicates.has(d.label))
      all.set(key, { key, label: d.label + " · " + key.slice(4, 12) });
  return all;
}
function resolveDirectory(item: Inspection, dirs: Map<string, Directory>) {
  const directory = dirs.get(item.log?.directory?.key ?? "unknown");
  if (!directory) throw Error("Missing directory");
  return directory;
}
export function preview(
  item: Inspection | undefined,
  dirs: Map<string, Directory>,
) {
  if (!item) throw Error("Missing session");
  return {
    label: item.title ?? item.session.id,
    labelSource: item.title ? ("recorded" as const) : ("id" as const),
    directory: resolveDirectory(item, dirs),
    executionCount:
      item.log?.executions?.filter((e) => e.kind === "shell").length ?? null,
  };
}
export function permitted(item: Inspection, match: (text: string) => boolean) {
  return (
    item.log?.events.some((e) => {
      if (e.agent !== null || e.confidence !== "observed") return false;
      if (e.kind === "question")
        return [e.text, ...e.options, e.header, ...(e.descriptions ?? [])].some(
          (s) => typeof s === "string" && match(s),
        );
      return (
        (e.kind === "prompt" ||
          e.kind === "reply" ||
          (e.kind === "message" &&
            (e.role === "developer" || e.role === "assistant")) ||
          e.kind === "progress" ||
          e.kind === "final") &&
        match(e.text)
      );
    }) ?? false
  );
}
export function workspace(
  items: Inspection[],
  filters: StatsFilters,
  dirs: Map<string, Directory>,
) {
  const scope: Key[] = [];
  const groups = new Map<string, WorkspaceV3["directories"][number]>();
  const hours = new Map<string, WorkspaceV3["hours"][number]>();
  const incomplete = new Set<string>();
  const { from, to, provider } = filters;
  const within = (time: number | null) => {
    if (!from && !to) return true;
    if (time === null) return false;
    const date = new Date(time).toISOString().slice(0, 10);
    return (!from || date >= from) && (!to || date <= to);
  };
  let tracked = false,
    missing = false;
  for (const item of items) {
    const { session, activity } = item;
    if (provider && provider !== session.provider) continue;
    const key = {
      provider: session.provider,
      id: session.id,
      revision: session.revision,
    };
    scope.push(key);
    const log = item.log && readReplay(key, item.log);
    if (
      (from || to) &&
      !activity.events.some((e) => within(e.time)) &&
      !log?.events.some((e) => within(e.time))
    )
      continue;
    const directory = resolveDirectory(item, dirs);
    const d = groups.get(directory.key) ?? {
      ...directory,
      sessions: [] as Key[],
      output: null,
      coverage: "unknown" as const,
    };
    groups.set(d.key, d);
    d.sessions.push(key);
    const usage = log?.usage;
    if (
      usage?.coverage !== "complete" ||
      usage.samples.some((s) => s.time === null && (from || to))
    )
      incomplete.add(d.key);
    for (const s of usage?.samples ?? [])
      if (within(s.time)) d.output = (d.output ?? 0) + s.output;
    if (!log?.executions) {
      missing = true;
      continue;
    }
    tracked = true;
    const seen = new Set<number>();
    for (const e of log.executions) {
      if (e.kind !== "shell") continue;
      if (e.time === null) {
        missing = true;
        continue;
      }
      if (!within(e.time)) continue;
      const hour = new Date(e.time).getUTCHours();
      const id = d.key + ":" + hour;
      const b = hours.get(id) ?? {
        hour,
        directory: d.key,
        count: 0,
        sessions: [] as Key[],
      };
      hours.set(id, b);
      b.count++;
      if (!seen.has(hour)) b.sessions.push(key);
      seen.add(hour);
    }
  }
  for (const d of groups.values())
    d.coverage =
      d.output === null
        ? "unknown"
        : incomplete.has(d.key)
          ? "partial"
          : "complete";
  const executionCoverage: "unknown" | "partial" | "complete" = !tracked
    ? "unknown"
    : missing
      ? "partial"
      : "complete";
  return {
    executionCoverage,
    workspace: readWorkspace(scope, {
      version: 3,
      timezone: "UTC",
      fromDate: from ?? null,
      toDate: to ?? null,
      directories: [...groups.values()],
      hours: [...hours.values()].sort((a, b) => a.hour - b.hour),
    }),
  };
}
