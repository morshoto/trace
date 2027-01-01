import { directoryLabels, permitted, preview } from "./facets.js";
import { realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Result } from "../../../contracts/v2/client.mjs";
import { sourceWatch, type Witness } from "./source-watch.js";
import { sources } from "./discovery.js";
import { pinCheckpoints, type Checkpoint } from "./local.js";
import { snapshot, type Reader, type Key } from "./ports.js";
import type { SessionQuery, SessionSearch } from "./search.js";
import {
  aggregate,
  validStatsFilters,
  type StatsFilters,
  type SessionStats,
  type IndexCoverage,
} from "./stats.js";
import { fold, possible, utcDay, type Projected } from "./summary.js";
import { hash, hashPrefix, readSource, replayDigest } from "./sync.js";
import { openingLabel } from "./preview-title.js";

export type Inspection = Extract<ReturnType<Reader["read"]>, { ok: true }>;
const identity = ({ provider, id, revision }: Key) =>
  JSON.stringify([provider, id, revision]);
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const latest = (files: Checkpoint[]) => snapshot(files.map((f) => f.row));

function planScan<T>(
  root: string,
  files: Checkpoint[],
  keys: Key[],
  project: (file: Checkpoint, bytes: Buffer) => T,
  monitor?: ReturnType<typeof sourceWatch>,
) {
  const wanted = new Set(keys.map(identity));
  const byHash = new Map(
    files
      .filter((f) => wanted.has(identity(f.row)))
      .map((f) => [f.fingerprint, f]),
  );
  const result = new Map<string, T>();
  // An incomplete tail participates in the fingerprint. Its full length
  // is unknown, so any such checkpoint disables the length filter.
  const only = byHash.size === 1 ? byHash.values().next().value : undefined;
  const size = [...byHash.values()].every((f) => f.complete === f.fingerprint)
    ? new Set([...byHash.values()].map((f) => f.offset))
    : undefined;
  return {
    result,
    only,
    inputs: wanted.size
      ? sources(root, () => {}, size, only?.position, !!monitor)
      : [],
    accept(fingerprint: string, bytes: Buffer, witness?: Witness) {
      const file = byHash.get(fingerprint);
      if (file) {
        if (witness) monitor?.record(fingerprint, witness);
        result.set(identity(file.row), project(file, bytes));
      }
      return result.size === wanted.size;
    },
  };
}

// Keep small records synchronous. For larger inputs overlap at most 24
// SHA-256 jobs, consuming results in discovery order. WebCrypto copies its
// input, so cap queued source bytes and hash oversized files in place.
async function projections(
  root: string,
  files: Checkpoint[],
  keys: Key[],
  project: (file: Checkpoint, bytes: Buffer) => Checkpoint,
  monitor?: ReturnType<typeof sourceWatch>,
  reusable: (file: Checkpoint) => boolean = () => true,
  includeTitles = false,
) {
  // Resolve only during a verified query. Never attach source text to a
  // pinned checkpoint, watcher, cursor or keyword cache.
  function projectRow(file: Checkpoint, bytes: Buffer) {
    const size = includeTitles && file.summary.opening;
    return size && size <= file.offset
      ? { ...file, derived: openingLabel(file.row, bytes.subarray(0, size)) }
      : file;
  }
  const cached = new Map<string, Checkpoint>();
  if (monitor) {
    const listings = new Map<string, Set<string>>();
    const wanted = new Set(keys.map(identity));
    for (const file of files) {
      const id = identity(file.row);
      if (!wanted.has(id) || !reusable(file)) continue;
      const size = includeTitles && file.summary.opening;
      const prefix =
        size && size <= file.offset ? Buffer.alloc(size) : undefined;
      if (monitor.valid(file.fingerprint, listings, prefix))
        cached.set(id, prefix ? projectRow(file, prefix) : file);
    }
  }
  const remaining = cached.size
    ? keys.filter((k) => !cached.has(identity(k)))
    : keys;
  const { result, inputs, accept } = planScan(
    root,
    files,
    remaining,
    (file, bytes) => projectRow(project(file, bytes), bytes),
    monitor,
  );
  function finish() {
    if (!cached.size) return result;
    const merged = new Map<string, Checkpoint>();
    for (const file of files) {
      const id = identity(file.row);
      const found = cached.get(id) ?? result.get(id);
      if (found) merged.set(id, found);
    }
    return merged;
  }
  const pending: {
    bytes: Buffer;
    fingerprint: Promise<string | null> | string;
    witness?: Witness;
  }[] = [];
  const budget = 128 * 1024 * 1024;
  let queued = 0;
  async function consume() {
    const next = pending.shift();
    if (!next) throw Error("missing source");
    queued -= next.bytes.length;
    const key = await next.fingerprint;
    if (key === null) throw Error("verification failed");
    return accept(key, next.bytes, next.witness);
  }
  for (const { provider, bytes, witness } of inputs) {
    while (pending.length && queued + bytes.length > budget)
      if (await consume()) return finish();
    const parallel =
      keys.length > 1 && bytes.length >= 256 * 1024 && bytes.length <= budget;
    if (!parallel && !pending.length) {
      if (accept(hash(provider, bytes), bytes, witness)) return finish();
      continue;
    }
    const fingerprint = parallel
      ? crypto.subtle
          .digest(
            "SHA-256",
            Buffer.concat([Buffer.from(hashPrefix(provider)), bytes]),
          )
          .then(
            (value) => Buffer.from(value).toString("hex"),
            () => null,
          )
      : hash(provider, bytes);
    pending.push({ bytes, fingerprint, witness });
    queued += bytes.length;
    if (pending.length === 24 && (await consume())) return finish();
  }
  while (pending.length) if (await consume()) break;
  return finish();
}

function decode(file: Checkpoint, bytes: Buffer) {
  const { provider } = file.row;
  const item = readSource(provider, bytes.subarray(0, file.offset));
  if (
    !item.ok ||
    identity(item.session) !== identity(file.row) ||
    replayDigest(item) !== file.digest
  )
    throw Error("stale");
  // Verify the original digest before dropping private provider wrappers.
  if (provider === "codex" && item.log) {
    const kinds = new Map(item.log.events.map((e) => [e.event, e.kind]));
    for (const e of item.session.events) {
      const kind = kinds.get(e.id);
      if (
        e.kind === "message" &&
        (e.speaker === "context" ||
          kind === "reply" ||
          kind === "goal" ||
          kind === "gap")
      ) {
        e.speaker = "context";
        e.text = "[omitted]";
      }
      if (e.kind === "tool" && (kind === "gap" || kind === "question"))
        e.output = "";
    }
  }
  return item;
}
function load(
  root: string,
  files: Checkpoint[],
  keys: Key[],
  monitor?: ReturnType<typeof sourceWatch>,
) {
  const { result, inputs, accept, only } = planScan(
    root,
    files,
    keys,
    decode,
    monitor,
  );
  for (const { provider, bytes, witness } of inputs) {
    if (
      only &&
      only.row.provider === provider &&
      witness &&
      monitor?.matches(only.fingerprint, witness)
    ) {
      // Rebuild the expired projection and check its replay digest. No
      // payload or encoded response survives in the watcher.
      if (accept(only.fingerprint, bytes)) break;
    } else if (accept(hash(provider, bytes), bytes, witness)) break;
  }
  return result;
}

export function readIndexedSessions(cache: string, root: string): Inspection[] {
  const { files, current } = pinCheckpoints(cache, root);
  const rows = latest(files);
  const found = load(root, files, rows);
  if (!current()) throw Error("stale");
  return rows.map((row) => {
    const item = found.get(identity(row));
    if (!item) throw Error("stale");
    return item;
  });
}

function validDate(s: string) {
  const time = Date.parse(s);
  return (
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === s
  );
}
export function validQuery(q: SessionQuery) {
  return (
    !!q &&
    Object.keys(q).every((k) =>
      [
        "provider",
        "keyword",
        "directory",
        "facets",
        "hour",
        "from",
        "to",
        "cursor",
        "limit",
        "dateMode",
      ].includes(k),
    ) &&
    Number.isSafeInteger(q.limit) &&
    q.limit >= 1 &&
    q.limit <= 100 &&
    (q.provider === undefined ||
      q.provider === "codex" ||
      q.provider === "claude") &&
    (q.dateMode === undefined || q.dateMode === "activity") &&
    (q.hour === undefined ||
      (Number.isInteger(q.hour) && q.hour >= 0 && q.hour < 24)) &&
    (q.directory === undefined ||
      (typeof q.directory === "string" &&
        /^(unknown|dir_[0-9a-f]{64})$/.test(q.directory))) &&
    (q.facets === undefined || typeof q.facets === "boolean") &&
    (q.keyword === undefined || typeof q.keyword === "string") &&
    (q.cursor === undefined || typeof q.cursor === "string") &&
    [q.from, q.to].every(
      (s) => s === undefined || (typeof s === "string" && validDate(s)),
    ) &&
    !(q.from && q.to && q.from > q.to)
  );
}

export function createSessionBrowser(
  cache: string,
  root: string,
  options?: { watchSources: boolean },
) {
  const monitor = options?.watchSources ? sourceWatch() : undefined;
  const { files, current, checksum: pin } = pinCheckpoints(cache, root);
  const rows = latest(files);
  const scope = digest(realpathSync(root));

  const partialKeys = new Set(
    files
      .filter((f) => f.partial || f.fingerprint !== f.complete)
      .map((f) => identity(f.row)),
  );
  function coverage(
    indexed: number,
    found: Map<string, Projected>,
    matched: number,
  ): IndexCoverage {
    return {
      version: 1,
      indexed,
      available: found.size,
      unavailable: indexed - found.size,
      partial: [...found.keys()].filter((k) => partialKeys.has(k)).length,
      matched,
    };
  }
  async function stats(input: StatsFilters): Promise<Result<SessionStats>> {
    const filters =
      input && !Array.isArray(input) && typeof input === "object"
        ? { ...input }
        : input;
    if (!validStatsFilters(filters)) return { ok: false, error: "invalid" };
    try {
      if (!current()) return { ok: false, error: "stale" };
      const scoped = rows.filter(
        (r) => !filters.provider || r.provider === filters.provider,
      );
      const found = await projections(
        root,
        files,
        scoped,
        (file) => file,
        monitor,
        undefined,
        filters.facets,
      );
      const value = aggregate([...found.values()], filters);
      value.coverage = coverage(scoped.length, found, value.sessions);
      return current() ? { ok: true, value } : { ok: false, error: "stale" };
    } catch {
      return { ok: false, error: "failed" };
    }
  }
  // Bound alternating searches by digest. Never retain text or decoded logs.
  const queries = new Map<string, Map<string, boolean>>();
  const search: SessionSearch = async (input) => {
    const q = { ...input };
    if (!validQuery(q)) return { ok: false, error: "invalid" };
    try {
      if (!current()) return { ok: false, error: "stale" };
      const { provider, from, to, limit, dateMode } = q;
      const keyword = fold(q.keyword ?? "");
      const inRange = (ms: number | null) => {
        if (!from && !to) return true;
        const day = utcDay(ms);
        if (day === null) return false;
        return (!from || day >= from) && (!to || day <= to);
      };
      const scoped = rows.filter((r) => !provider || r.provider === provider);
      const candidates = scoped.filter(
        (r) => q.hour !== undefined || dateMode || inRange(r.startedAt),
      );
      const rich = !!(q.facets || q.directory || q.hour !== undefined);
      const need = !!(keyword || dateMode || rich);
      const inputs = rich ? scoped : need ? candidates : [];
      const query = digest(keyword);
      const hits = queries.get(query) ?? new Map<string, boolean>();
      if (keyword) {
        queries.delete(query);
        queries.set(query, hits);
        for (const oldest of queries.keys()) {
          if (queries.size <= 4) break;
          queries.delete(oldest);
        }
      }
      function decided(file: Checkpoint) {
        if (!keyword || hits.has(file.fingerprint)) return true;
        if (
          q.directory &&
          (file.summary.directory?.key ?? "unknown") !== q.directory
        )
          return true;
        const idMatch = fold(file.row.id).includes(keyword);
        if (!idMatch && possible(file.summary, keyword)) return false;
        hits.set(file.fingerprint, idMatch);
        return true;
      }
      const found = await projections(
        root,
        files,
        inputs,
        (file, bytes) => {
          if (!decided(file)) {
            hits.set(
              file.fingerprint,
              permitted(decode(file, bytes), (s) => fold(s).includes(keyword)),
            );
          }
          return file;
        },
        monitor,
        decided,
        rich,
      );
      const within = (date: string) =>
        (!from || date >= from) && (!to || date <= to);
      const dirs = directoryLabels(found.values());
      const readable = digest(
        inputs.filter((r) => found.has(identity(r))).map(identity),
      );
      const cursor = (start: number) =>
        start +
        "." +
        digest([
          scope,
          pin,
          readable,
          provider,
          from,
          to,
          limit,
          dateMode,
          keyword,
          q.directory,
          q.hour,
          q.facets,
          start,
        ]);
      const start = q.cursor === undefined ? 0 : Number(q.cursor.split(".")[0]);
      if (
        q.cursor !== undefined &&
        (!Number.isSafeInteger(start) ||
          start <= 0 ||
          start % limit !== 0 ||
          q.cursor !== cursor(start))
      )
        return { ok: false, error: "stale" };
      const matches = candidates.filter((r) => {
        if (!need) return true;
        const item = found.get(identity(r));
        if (!item) return false;
        if (
          q.hour === undefined &&
          dateMode &&
          (from || to) &&
          !item.summary.activity.some(within)
        )
          return false;
        if (
          q.directory &&
          (item.summary.directory?.key ?? "unknown") !== q.directory
        )
          return false;
        if (
          q.hour !== undefined &&
          !item.summary.hours?.some(
            ([date, hour]) => within(date) && hour === q.hour,
          )
        )
          return false;
        return !keyword || hits.get(item.fingerprint);
      });
      if (!current() || (start > 0 && start >= matches.length))
        return { ok: false, error: "stale" };
      return {
        ok: true,
        value: {
          items: matches.slice(start, start + limit).map((r) => ({
            ...r,
            ...(rich ? preview(found.get(identity(r)), dirs) : {}),
          })),
          ...(rich
            ? {
                directories: [...dirs.values()],
                coverage: coverage(scoped.length, found, matches.length),
              }
            : {}),
          cursor: start + limit < matches.length ? cursor(start + limit) : null,
          partial:
            scoped.some((r) => partialKeys.has(identity(r))) ||
            found.size !== inputs.length,
        },
      };
    } catch {
      return { ok: false, error: "failed" };
    }
  };
  async function inspect(key: Key): Promise<Result<Inspection>> {
    if (
      !key ||
      Object.keys(key).length !== 3 ||
      !["codex", "claude"].includes(key.provider) ||
      typeof key.id !== "string" ||
      !Number.isSafeInteger(key.revision) ||
      key.revision < 1
    )
      return { ok: false, error: "invalid" };
    try {
      if (!current()) return { ok: false, error: "stale" };
      const match = rows.find(
        (r) => r.provider === key.provider && r.id === key.id,
      );
      if (!match) return { ok: false, error: "missing" };
      if (match.revision !== key.revision)
        return { ok: false, error: "conflict" };
      const item = load(root, files, [key], monitor).get(identity(key));
      return item && current()
        ? { ok: true, value: item }
        : { ok: false, error: "stale" };
    } catch {
      return { ok: false, error: "failed" };
    }
  }
  // Revalidate a previously inspected response against this exact pin.
  function verifySource(key: Key) {
    try {
      if (!current() || !rows.some((row) => identity(row) === identity(key)))
        return false;
      const pinned = files.find((f) => identity(f.row) === identity(key));
      if (pinned && monitor?.valid(pinned.fingerprint)) return current();
      const { inputs, accept } = planScan(
        root,
        files,
        [key],
        () => true,
        monitor,
      );
      for (const { provider, bytes, witness } of inputs)
        if (accept(hash(provider, bytes), bytes, witness)) return current();
    } catch {
      return false;
    }
    return false;
  }
  return {
    search,
    inspect,
    stats,
    verifySource,
    close: () => monitor?.close(),
  };
}
