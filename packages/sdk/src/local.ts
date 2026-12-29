import { createHash, randomUUID } from "node:crypto";
import {
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { snapshot, type SessionIndex, type SessionRow } from "./ports.js";

function validate(row: SessionRow) {
  const { provider, id, revision, count, startedAt, lastActivity } = row;
  const date = (t: number | null) =>
    t === null || (Number.isSafeInteger(t) && Math.abs(t) <= 8640000000000000);
  if (
    !["codex", "claude"].includes(provider) ||
    typeof id !== "string" ||
    !/^[a-zA-Z0-9_-]+$/.test(id) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    !date(startedAt) ||
    !date(lastActivity) ||
    (startedAt !== null && (lastActivity === null || lastActivity < startedAt))
  )
    throw Error("invalid row");
}
export function localIndex(
  cache: string,
  source: string,
  beforeCommit?: () => void,
): SessionIndex {
  if (!cache || !source) throw Error("missing");
  const path = resolve(source);
  const root = realpathSync(path);
  const expected =
    process.platform === "darwin"
      ? path.replace(/^\/(var|tmp)(?=\/|$)/, "/private/$1")
      : path;
  if (root !== expected || lstatSync(path).isSymbolicLink())
    throw Error("unsafe");
  const binding = createHash("sha256").update(root).digest("hex");
  const absolute = resolve(cache);
  const parent = realpathSync(dirname(absolute));
  const dir = join(parent, basename(absolute));
  const file = join(dir, "index.json");
  function check() {
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (info && (!info.isDirectory() || realpathSync(dir) !== dir))
      throw Error("unsafe");
    const entry = lstatSync(file, { throwIfNoEntry: false });
    if (entry && (!entry.isFile() || entry.nlink !== 1)) throw Error("unsafe");
    return !!entry;
  }
  // Reject overlapping trees, including case aliases on macOS.
  const left = (root + sep).toLowerCase();
  const right = (dir + sep).toLowerCase();
  if (
    left.startsWith(right) ||
    right.startsWith(left) ||
    !lstatSync(root).isDirectory()
  )
    throw Error("unsafe");
  function readSnapshot() {
    if (!check()) return;
    const bytes = readFileSync(file, "utf8");
    let data: { binding?: unknown; version?: unknown; rows?: unknown } | null;
    try {
      data = JSON.parse(bytes);
    } catch {
      // Only explicit replacement may recover unreadable JSON.
      return null;
    }
    if (data?.binding !== undefined && data.binding !== binding)
      throw Error("source mismatch");
    return data;
  }
  function encode(rows: SessionRow[]) {
    return JSON.stringify({ version: 2, binding, rows });
  }
  return {
    list() {
      const data = readSnapshot();
      if (data === undefined) return [];
      if (data?.version !== 2 || !Array.isArray(data.rows))
        throw Error("invalid cache");
      data.rows.forEach(validate);
      const rows = snapshot(data.rows);
      if (encode(rows) !== JSON.stringify(data)) throw Error("invalid cache");
      return rows;
    },
    replace(input) {
      input.forEach(validate);
      const rows = snapshot(input);
      readSnapshot();
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const temporary = join(dir, randomUUID() + ".tmp");
      try {
        writeFileSync(temporary, encode(rows), {
          mode: 0o600,
          flag: "wx",
          flush: true,
        });
        beforeCommit?.();
        // Recheck after staging. Claim a new cache without clobbering a concurrent creator.
        if (readSnapshot() === undefined) linkSync(temporary, file);
        else renameSync(temporary, file);
      } finally {
        rmSync(temporary, { force: true });
      }
    },
  };
}
