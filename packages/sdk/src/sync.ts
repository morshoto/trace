import { createHash } from "node:crypto";
import { claudeReader } from "./claude.js";
import { codexReader } from "./codex.js";
import { sources } from "./discovery.js";
import { localIndex, type Checkpoint } from "./local.js";
import { snapshot, type Report, type Provider } from "./ports.js";

const hash = (provider: Provider, input: Buffer | string) =>
  createHash("sha256").update(provider).update(input).digest("hex");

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

export function syncSessions(cache: string, root: string, report: Report) {
  const index = localIndex(cache, root);
  const previous = new Map(index.checkpoints().map((f) => [f.fingerprint, f]));
  const files: Checkpoint[] = [];
  const seen = new Map<string, string>();
  let warnings = 0,
    failed = false;
  const warn: Report = (code, provider) => {
    warnings++;
    if (code === "unreadable" || code === "missing") failed = true;
    report(code, provider);
  };
  for (const { provider, bytes } of sources(root, warn)) {
    const fingerprint = hash(provider, bytes);
    let file = previous.get(fingerprint);
    if (!file) {
      const offset = completeOffset(bytes);
      const prefix = bytes.subarray(0, offset);
      const prior = previous.get(hash(provider, prefix));
      if (prior && prior.offset === offset) {
        file = { ...prior, fingerprint };
      } else {
        let raw: string;
        try {
          raw = new TextDecoder("utf-8", { fatal: true }).decode(prefix);
        } catch {
          warn("unreadable", provider);
          continue;
        }
        const result = (provider === "codex" ? codexReader : claudeReader).read(
          raw,
        );
        if (!result.ok) {
          warn(result.error, provider);
          continue;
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
          offset,
          row,
          digest: hash(provider, JSON.stringify([session, activity])),
          partial: result.warnings.includes("partial"),
        };
      }
    }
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
