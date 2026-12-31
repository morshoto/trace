import { constants as limits } from "node:buffer";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { Provider, Report } from "./ports.js";

type Input = { provider: Provider; raw: string };

export function* discover(root: string, report: Report): Generator<Input> {
  for (const { provider, bytes } of sources(root, report)) {
    try {
      yield {
        provider,
        raw: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      };
    } catch {
      report("unreadable", provider);
    }
  }
}

type Source = { provider: Provider; bytes: Buffer };
export function* sources(
  root: string,
  report: Report,
  size?: number,
): Generator<Source> {
  if (!root || root.includes("\0")) {
    report("malformed");
    return;
  }
  const seen = new Set<string>();
  function* walk(dir: string, owner?: Provider): Generator<Source> {
    const names = readdirSync(dir).sort();
    for (const name of names) {
      const path = join(dir, name);
      try {
        const info = lstatSync(path);
        if (size !== undefined && info.isFile() && info.size !== size) continue;
        if (info.isSymbolicLink() || realpathSync(path) !== path) {
          report("unsafe", owner);
          continue;
        }
        if (info.isDirectory()) {
          const child = name === "claude" || name === "codex" ? name : owner;
          if (owner && child !== owner) {
            report("malformed", owner);
            continue;
          }
          yield* walk(path, child);
          continue;
        }
        if (!name.endsWith(".jsonl")) continue;
        const rollout =
          /^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jsonl$/i.test(
            name,
          );
        const prefix =
          name.startsWith("codex-") || rollout
            ? "codex"
            : name.startsWith("claude-")
              ? "claude"
              : undefined;
        const provider = owner ?? prefix;
        if (!provider) continue;
        if (prefix && owner && prefix !== owner) {
          report("malformed", owner);
          continue;
        }
        if (!info.isFile()) {
          report("unsafe", provider);
          continue;
        }
        const key = info.dev + ":" + info.ino;
        if (seen.has(key)) continue;
        const fd = openSync(
          path,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        );
        let bytes: Buffer;
        try {
          const opened = fstatSync(fd);
          if (
            !opened.isFile() ||
            opened.dev !== info.dev ||
            opened.ino !== info.ino ||
            realpathSync(path) !== path
          ) {
            report("unsafe", provider);
            continue;
          }
          if (rollout && opened.size > limits.MAX_STRING_LENGTH) {
            report("partial", provider);
            continue;
          }
          bytes = readFileSync(fd);
        } finally {
          closeSync(fd);
        }
        seen.add(key);
        yield { provider, bytes };
      } catch {
        report("unreadable", owner);
      }
    }
  }
  try {
    const absolute = resolve(root);
    const canonical = realpathSync(absolute);
    // macOS exposes system temporary directories through /var and /tmp.
    const expected =
      process.platform === "darwin"
        ? absolute.replace(/^\/(var|tmp)(?=\/|$)/, "/private/$1")
        : absolute;
    if (canonical !== expected || lstatSync(absolute).isSymbolicLink()) {
      report("unsafe");
      return;
    }
    if (!lstatSync(canonical).isDirectory()) {
      report("malformed");
      return;
    }
    yield* walk(canonical);
  } catch (error) {
    report(
      (error as NodeJS.ErrnoException).code === "ENOENT"
        ? "missing"
        : "unreadable",
    );
  }
}
