import { createHash } from "node:crypto";
import type { ProjectionInput } from "./projection.js";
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
