import { realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Result } from "../../../contracts/v2/client.mjs";
import { claudeReader } from "./claude.js";
import { codexReader } from "./codex.js";
import { sources } from "./discovery.js";
import { localIndex, type Checkpoint } from "./local.js";
import { snapshot, type Reader, type Key } from "./ports.js";
import type { SessionQuery, SessionSearch } from "./search.js";
import { hash, replayDigest } from "./sync.js";

export type Inspection = Extract<ReturnType<Reader["read"]>, { ok: true }>;
const identity = ({ provider, id, revision }: Key) =>
  JSON.stringify([provider, id, revision]);
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fold = (s: string) => s.normalize("NFC").toLowerCase();
const latest = (files: Checkpoint[]) => snapshot(files.map((f) => f.row));

function load(root: string, files: Checkpoint[], keys: Key[]) {
  const wanted = new Set(keys.map(identity));
  const byHash = new Map(
    files
      .filter((f) => wanted.has(identity(f.row)))
      .map((f) => [f.fingerprint, f]),
  );
  const result = new Map<string, Inspection>();
  if (wanted.size)
    for (const { provider, bytes } of sources(root, () => {})) {
      const file = byHash.get(hash(provider, bytes));
      if (!file) continue;
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(0, file.offset),
      );
      const item = (provider === "codex" ? codexReader : claudeReader).read(
        raw,
      );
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
      result.set(identity(file.row), item);
      if (result.size === wanted.size) break;
    }
  return result;
}

export function readIndexedSessions(cache: string, root: string): Inspection[] {
  const files = localIndex(cache, root).checkpoints();
  const rows = latest(files);
  const found = load(root, files, rows);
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
    (q.keyword === undefined || typeof q.keyword === "string") &&
    (q.cursor === undefined || typeof q.cursor === "string") &&
    [q.from, q.to].every(
      (s) => s === undefined || (typeof s === "string" && validDate(s)),
    ) &&
    !(q.from && q.to && q.from > q.to)
  );
}

export function createSessionBrowser(cache: string, root: string) {
  const index = localIndex(cache, root);
  const files = index.checkpoints();
  const rows = latest(files);
  const scope = digest(realpathSync(root));
  const pin = digest(files);
  const current = () => digest(index.checkpoints()) === pin;
  const search: SessionSearch = async (q) => {
    if (!validQuery(q)) return { ok: false, error: "invalid" };
    try {
      if (!current()) return { ok: false, error: "stale" };
      const { provider, from, to, limit, dateMode } = q;
      const keyword = fold(q.keyword ?? "");
      const cursor = (start: number) =>
        start +
        "." +
        digest([
          scope,
          pin,
          provider,
          from,
          to,
          limit,
          dateMode,
          keyword,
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
      const inRange = (ms: number | null) => {
        if (!from && !to) return true;
        if (ms === null) return false;
        const day = new Date(ms).toISOString().slice(0, 10);
        return (!from || day >= from) && (!to || day <= to);
      };
      const candidates = rows.filter(
        (r) =>
          (!provider || r.provider === provider) &&
          (dateMode || inRange(r.startedAt)),
      );
      const need = !!(keyword || dateMode);
      const found = load(root, files, need ? candidates : []);
      const incomplete = need && found.size !== candidates.length;
      if (incomplete && start) return { ok: false, error: "stale" };
      const matches = candidates.filter((r) => {
        if (!need) return true;
        const item = found.get(identity(r));
        if (!item) return false;
        if (
          dateMode &&
          (from || to) &&
          !item.activity.events.some((e) => inRange(e.time))
        )
          return false;
        return (
          fold(r.id).includes(keyword) ||
          item.session.events.some(
            (e) => e.kind === "message" && fold(e.text).includes(keyword),
          )
        );
      });
      if (!current() || (start > 0 && start >= matches.length))
        return { ok: false, error: "stale" };
      return {
        ok: true,
        value: {
          items: matches.slice(start, start + limit).map((r) => ({ ...r })),
          cursor:
            !incomplete && start + limit < matches.length
              ? cursor(start + limit)
              : null,
          partial:
            files.some((f) => f.partial || f.fingerprint !== f.complete) ||
            incomplete,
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
      const item = load(root, files, [key]).get(identity(key));
      return item && current()
        ? { ok: true, value: item }
        : { ok: false, error: "stale" };
    } catch {
      return { ok: false, error: "failed" };
    }
  }
  return { search, inspect };
}
