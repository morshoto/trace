import type { SessionPage } from "@trace-internal/sdk";
import type { Locale } from "./locale.js";

type Row = Pick<
  SessionPage["items"][number],
  "label" | "labelSource" | "id" | "directory" | "startedAt" | "lastActivity"
>;

function readable(text: string) {
  return (
    /[\p{L}\p{N}]/u.test(text) &&
    !/[\p{Cc}\p{Cf}\\/]|[\[\]{}]|\S+@\S+/u.test(text) &&
    !/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|\b[\da-f]{24,}\b/i.test(
      text,
    ) &&
    !/^(?:untitled|無題|undefined|null|true|false|\d+)$/i.test(text) &&
    !/^(?:tool[_ -]?(?:output|result|call)|function_call_output|stdout|stderr|exit code|command output)\b/i.test(
      text,
    ) &&
    !/(?:api[_-]?key|token|password|secret)\s*[:=]|bearer\s+|sk-[\w-]{8,}/i.test(
      text,
    )
  );
}

export function sessionTitle(row: Row, locale: Locale, untitled: string) {
  const label = row.label?.trim();
  if (
    (row.labelSource === "recorded" || row.labelSource === "derived") &&
    label &&
    label !== row.id &&
    readable(label)
  ) {
    const chars = Array.from(label);
    return chars.length > 72 ? chars.slice(0, 71).join("") + "…" : label;
  }
  const directory = row.directory;
  const project =
    directory && directory.key !== "unknown" && readable(directory.label)
      ? directory.label
      : untitled;
  const time = row.startedAt ?? row.lastActivity;
  if (time == null || !Number.isFinite(new Date(time).getTime()))
    return project;
  const local = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return project + " · " + local.format(time);
}
