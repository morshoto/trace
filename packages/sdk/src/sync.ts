import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { claudeReader } from "./claude.js";
import { codexReader, readCodexBytes } from "./codex.js";
import { summarize } from "./summary.js";
import { sources } from "./discovery.js";
import { type Checkpoint, localIndex } from "./local.js";
import { type Provider, type Reader, type Report, snapshot } from "./ports.js";
import {
  openingLength,
  projectOpening,
  recordedForDigest,
} from "./preview-title.js";

// Bump when a reader changes the projection of previously indexed bytes.
const readerEpoch = "replay-v3.11-turn-counter-targets";
export const hashPrefix = (provider: Provider) => readerEpoch + provider;
export const hash = (provider: Provider, input: Buffer | string) =>
  createHash("sha256").update(hashPrefix(provider)).update(input).digest("hex");

export function replayDigest(
  item: Extract<ReturnType<Reader["read"]>, { ok: true }>,
) {
  return hash(
    item.session.provider,
    JSON.stringify([
      item.session,
      item.activity,
      item.details ?? null,
      item.log ?? null,
      recordedForDigest(item),
    ]),
  );
}

export function readSource(provider: Provider, bytes: Buffer) {
  if (provider === "codex" && bytes.length >= 1024 * 1024) {
    if (!isUtf8(bytes)) throw Error("unreadable");
    return readCodexBytes(bytes);
  }
  const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const item = (provider === "codex" ? codexReader : claudeReader).read(raw);
  // TextDecoder removes a leading BOM. Recheck its actual on-disk byte cost
  // before using the end position with a verified source descriptor.
  if (item.ok && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    projectOpening(item, bytes, recordedForDigest(item) ?? undefined);
  return item;
}

// Check the final record separately. A valid JSON record needs no trailing LF.
function completeOffset(bytes: Buffer) {
  const start = bytes.lastIndexOf(10) + 1;
  if (start === bytes.length || !start) return bytes.length;
  try {
    const tail = new TextDecoder("utf-8", { fatal: true }).decode(
      bytes.subarray(start),
    );
    if (tail.trim()) JSON.parse(tail);
    return bytes.length;
  } catch {
    return start;
  }
}

function checkpoint(
  provider: Provider,
  bytes: Buffer,
  position: number[],
  previous: Map<string, Checkpoint>,
  prefixes: Map<string, Checkpoint>,
  warn: Report,
): Checkpoint | undefined {
  const fingerprint = hash(provider, bytes);
  let file = previous.get(fingerprint);
  if (!file) {
    const offset = completeOffset(bytes);
    const prefix = bytes.subarray(0, offset);
    const complete =
      offset === bytes.length ? fingerprint : hash(provider, prefix);
    const prior = prefixes.get(complete);
    if (prior && prior.offset === offset) {
      file = { ...prior, fingerprint };
    } else {
      let result: ReturnType<Reader["read"]>;
      try {
        result = readSource(provider, prefix);
      } catch {
        warn("unreadable", provider);
        return;
      }
      if (!result.ok) {
        if (result.error === "conflict") throw Error("conflict");
        warn(result.error, provider);
        return;
      }
      const { session, activity } = result;
      const { id, revision } = session;
      const row = {
        provider,
        id,
        revision,
        count: session.events.length,
        startedAt: activity.startedAt,
        lastActivity: activity.lastActivity,
      };
      file = {
        fingerprint,
        complete,
        offset,
        row,
        digest: replayDigest(result),
        partial: result.warnings.includes("partial"),
        summary: {
          ...summarize(result),
          opening: openingLength(result),
        },
        position,
      };
    }
  }
  return { ...file, position };
}

export function syncSessions(cache: string, root: string, report: Report) {
  const index = localIndex(cache, root);
  // v4 summaries originally lacked the bounded opening locator.
  const checkpoints = index
    .checkpoints()
    .filter((file) => file.summary.opening !== undefined);
  const previous = new Map(checkpoints.map((f) => [f.fingerprint, f]));
  const prefixes = new Map(checkpoints.map((f) => [f.complete, f]));
  const files: Checkpoint[] = [];
  const seen = new Map<string, string>();
  let warnings = 0,
    failed = false;
  const warn: Report = (code, provider) => {
    warnings++;
    if (code === "unreadable" || code === "missing") failed = true;
    report(code, provider);
  };
  for (const { provider, bytes, position } of sources(root, warn)) {
    const file = checkpoint(
      provider,
      bytes,
      position,
      previous,
      prefixes,
      warn,
    );
    if (!file) continue;
    if (file.partial || file.offset < bytes.length) warn("partial", provider);
    const key = JSON.stringify([provider, file.row.id, file.row.revision]);
    if (seen.has(key) && seen.get(key) !== file.digest) throw Error("conflict");
    seen.set(key, file.digest);
    files.push(file);
  }
  const count = snapshot(files.map((f) => f.row)).length;
  if (!failed && (count || !warnings)) index.publish(files);
  return { count, warnings };
}
