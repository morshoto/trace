import { fileStamp, type Witness } from "./source-watch.js";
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

type Source = {
  provider: Provider;
  bytes: Buffer;
  position: number[];
  witness?: Witness;
};
export function* sources(
  root: string,
  report: Report,
  size?: number | ReadonlySet<number>,
  preferred?: readonly number[],
  observe = false,
): Generator<Source> {
  if (!root || root.includes("\0")) {
    report("malformed");
    return;
  }
  const seen = new Set<string>();
  function* walk(
    dir: string,
    owner?: Provider,
    position: number[] = [],
    hint = preferred,
    origin = dir,
  ): Generator<Source> {
    const names = readdirSync(dir).sort();
    // A directory ordinal only changes scan order. Always use names from
    // the current listing and fall back to every other entry on a miss.
    const first = hint?.[0] ?? -1;
    const prioritize = first >= 0 && first < names.length;
    for (let order = prioritize ? -1 : 0; order < names.length; order++) {
      if (order === first) continue;
      const index = order < 0 ? first : order;
      const name = names[index];
      const path = join(dir, name);
      try {
        const info = lstatSync(path);
        if (
          size !== undefined &&
          info.isFile() &&
          (typeof size === "number" ? info.size !== size : !size.has(info.size))
        )
          continue;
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
          yield* walk(
            path,
            child,
            [...position, index],
            index === first ? hint?.slice(1) : [],
            origin,
          );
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
        let witness: Witness | undefined;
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
          const before = observe ? fileStamp(fd) : undefined;
          bytes = readFileSync(fd);
          if (before && before === fileStamp(fd))
            witness = { root: origin, path, stamp: before };
        } finally {
          closeSync(fd);
        }
        seen.add(key);
        yield {
          provider,
          bytes,
          ...(witness ? { witness } : {}),
          position: [...position, index],
        };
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
