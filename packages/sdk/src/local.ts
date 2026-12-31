import { createHash, randomUUID } from "node:crypto";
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
import { summarySchema, type Summary } from "./summary.js";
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
    throw new IndexError("invalid row");
}
class IndexError extends Error {}
function sanitized<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof IndexError) throw error;
    throw new Error("index unavailable");
  }
}
export type Checkpoint = {
  fingerprint: string;
  complete: string;
  offset: number;
  digest: string;
  row: SessionRow;
  partial: boolean;
  summary: Summary;
  position: number[];
};
type Local = SessionIndex & {
  checkpoints(): Checkpoint[];
  publish(files: Checkpoint[]): void;
};
function normalized(files: Checkpoint[]) {
  return files.map(
    ({
      fingerprint,
      complete,
      offset,
      digest,
      row,
      partial,
      summary,
      position,
    }) => {
      if (
        ![fingerprint, complete, digest].every(
          (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v),
        ) ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        !Array.isArray(position) ||
        !position.length ||
        !position.every((v) => Number.isSafeInteger(v) && v >= 0) ||
        typeof partial !== "boolean"
      )
        throw new IndexError("invalid cache");
      validate(row);
      return {
        fingerprint,
        complete,
        offset,
        digest,
        row: snapshot([row])[0],
        partial,
        summary: summarySchema.parse(summary),
        position,
      };
    },
  );
}

export function localIndex(
  cache: string,
  source: string,
  beforeCommit?: () => void,
): Local {
  const index = sanitized(() => openIndex(cache, source, beforeCommit));
  return {
    checkpoints: () => sanitized(() => index.checkpoints()),
    publish: (files) => sanitized(() => index.publish(files)),
    list: () => sanitized(() => index.list()),
    replace: (rows) => sanitized(() => index.replace(rows)),
  };
}
type Kind =
  | "consent"
  | "analysis"
  | "corrections"
  | "evaluations"
  | "briefings";
type AnalysisFile = {
  read(): string | undefined;
  write(bytes: string): void;
  replace(expected: string | undefined, bytes: string): void;
};
export function analysisFile(
  cache: string,
  root: string,
  id: string,
  beforeCommit: () => void,
  kind: Kind = "analysis",
) {
  return openIndex(cache, root, beforeCommit).analysis(id, kind);
}
export function pinCheckpoints(cache: string, root: string) {
  return sanitized(() => openIndex(cache, root).pin());
}
function openIndex(
  cache: string,
  source: string,
  beforeCommit?: () => void,
): Local & {
  analysis(id: string, kind: Kind): AnalysisFile;
  pin(): { files: Checkpoint[]; checksum: string; current(): boolean };
} {
  if (!cache || !source) throw new IndexError("missing");
  const path = resolve(source);
  const absolute = resolve(cache);
  if (dirname(path) === path || dirname(absolute) === absolute)
    throw new IndexError("unsafe");
  const root = realpathSync(path);
  const expected =
    process.platform === "darwin"
      ? path.replace(/^\/(var|tmp)(?=\/|$)/, "/private/$1")
      : path;
  if (root !== expected || lstatSync(path).isSymbolicLink())
    throw new IndexError("unsafe");
  const binding = createHash("sha256").update(root).digest("hex");
  const parent = realpathSync(dirname(absolute));
  const dir = join(parent, basename(absolute));
  const file = join(dir, "index.json");
  function check() {
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (info && (!info.isDirectory() || realpathSync(dir) !== dir))
      throw new IndexError("unsafe");
    const entry = lstatSync(file, { throwIfNoEntry: false });
    if (entry && (!entry.isFile() || entry.nlink !== 1))
      throw new IndexError("unsafe");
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
    throw new IndexError("unsafe");
  function readBytes() {
    return check() ? readFileSync(file) : null;
  }
  function readSnapshot(bytes = readBytes()) {
    if (bytes === null) return;
    let data: {
      binding?: unknown;
      version?: unknown;
      rows?: unknown;
      files?: unknown;
      checksum?: unknown;
    } | null;
    try {
      data = JSON.parse(bytes.toString("utf8"));
    } catch {
      // Only explicit replacement may recover unreadable JSON.
      return null;
    }
    if (data?.binding !== undefined && data.binding !== binding)
      throw new IndexError("source mismatch");
    return data;
  }
  function encode(rows: SessionRow[]) {
    return JSON.stringify({ version: 2, binding, rows });
  }
  function encodeFiles(files: Checkpoint[]) {
    const payload = JSON.stringify(files);
    const checksum = createHash("sha256")
      .update(binding)
      .update(payload)
      .digest("hex");
    // Both interpolated digests are lowercase hex. Encode the potentially
    // large projection array just once, including during pin validation.
    return `{"version":4,"binding":"${binding}","files":${payload},"checksum":"${checksum}"}`;
  }
  function checkpoints(data = readSnapshot(), canonical?: Buffer) {
    if (data?.version !== 4) return [];
    if (!Array.isArray(data.files)) throw new IndexError("invalid cache");
    const files = normalized(data.files);
    if (
      encodeFiles(files) !==
      (canonical?.toString("utf8") ?? JSON.stringify(data))
    )
      throw new IndexError("invalid cache");
    return files;
  }
  function commit(bytes: string, target = file, guard = () => {}) {
    readSnapshot();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const temporary = join(dir, randomUUID() + ".tmp");
    try {
      writeFileSync(temporary, bytes, {
        mode: 0o600,
        flag: "wx",
        flush: true,
      });
      beforeCommit?.();
      readSnapshot();
      guard();
      renameSync(temporary, target);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  return {
    checkpoints,
    pin() {
      // Bind validation to the exact bytes read. Every comparison rechecks the
      // cache path and file, even for a same-size replacement.
      const bytes = readBytes();
      const data = readSnapshot(bytes);
      if (bytes !== null && data?.version !== 4)
        throw new IndexError("invalid cache");
      const files = bytes === null ? [] : checkpoints(data, bytes);
      return {
        files,
        checksum: typeof data?.checksum === "string" ? data.checksum : "",
        current: () =>
          sanitized(() => {
            const next = readBytes();
            return bytes === null
              ? next === null
              : next !== null && bytes.equals(next);
          }),
      };
    },
    analysis(id, kind) {
      if (!/^[a-f0-9]{64}$/.test(id)) throw new IndexError("invalid key");
      const path = join(dir, `${kind}-${id}.json`);
      function guard() {
        if (!readSnapshot()) throw new IndexError("missing index");
        const info = lstatSync(path, { throwIfNoEntry: false });
        if (info && (!info.isFile() || info.nlink !== 1))
          throw new IndexError("unsafe");
        return !!info;
      }
      return {
        read: () => (guard() ? readFileSync(path, "utf8") : undefined),
        replace(expected, bytes) {
          guard();
          const lock = `${path}.lock`;
          writeFileSync(lock, "", { flag: "wx", mode: 0o600 });
          try {
            if (this.read() !== expected) throw new IndexError("stale");
            this.write(bytes);
          } finally {
            rmSync(lock, { force: true });
          }
        },
        write(bytes) {
          guard();
          commit(bytes, path, guard);
        },
      };
    },
    publish(input) {
      const files = normalized(input);
      snapshot(files.map((f) => f.row));
      commit(encodeFiles(files));
    },
    list() {
      const data = readSnapshot();
      if (data === undefined) return [];
      if (data?.version === 4)
        return snapshot(checkpoints(data).map((f) => f.row));
      if (data?.version !== 2 || !Array.isArray(data.rows))
        throw new IndexError("invalid cache");
      data.rows.forEach(validate);
      const rows = snapshot(data.rows);
      if (encode(rows) !== JSON.stringify(data))
        throw new IndexError("invalid cache");
      return rows;
    },
    replace(input) {
      input.forEach(validate);
      commit(encode(snapshot(input)));
    },
  };
}
