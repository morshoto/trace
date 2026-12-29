import { randomUUID } from "node:crypto";
import {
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
  const root = realpathSync(source);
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
  return {
    list() {
      if (!check()) return [];
      const data = JSON.parse(readFileSync(file, "utf8"));
      if (data?.version !== 1 || !Array.isArray(data.rows))
        throw Error("invalid cache");
      data.rows.forEach(validate);
      const rows = snapshot(data.rows);
      if (JSON.stringify({ version: 1, rows }) !== JSON.stringify(data))
        throw Error("invalid cache");
      return rows;
    },
    replace(input) {
      input.forEach(validate);
      const rows = snapshot(input);
      check();
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const temporary = join(dir, randomUUID() + ".tmp");
      try {
        writeFileSync(temporary, JSON.stringify({ version: 1, rows }), {
          mode: 0o600,
          flag: "wx",
          flush: true,
        });
        beforeCommit?.();
        renameSync(temporary, file);
      } finally {
        rmSync(temporary, { force: true });
      }
    },
  };
}
