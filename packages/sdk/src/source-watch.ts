import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  realpathSync,
  readdirSync,
  readSync,
  watch,
  type FSWatcher,
} from "node:fs";

import { basename, dirname } from "node:path";

export function fileStamp(fd: number) {
  const s = fstatSync(fd, { bigint: true });
  // Aliases can change discovery ownership. A coarse change clock cannot
  // distinguish immediate equal-length rewrites before an event arrives.
  if (s.nlink !== 1n || s.ctimeNs % 1000000n === 0n) return undefined;
  return [
    s.dev,
    s.ino,
    s.birthtimeNs,
    s.ctimeNs,
    s.mtimeNs,
    s.size,
    s.mode,
    s.uid,
    s.gid,
    s.nlink,
  ].join(":");
}
export type Witness = { root: string; path: string; stamp: string };

// Only hold hashes and watches inside a running dashboard worker. A watch
// alone can be delayed. Check the opened file again even without an event.
export function sourceWatch() {
  const pins = new Map<string, Witness & { watcher: FSWatcher }>();
  function release(key: string) {
    const entry = pins.get(key);
    pins.delete(key);
    entry?.watcher.close();
  }
  function valid(
    key: string,
    listings = new Map<string, Set<string>>(),
    prefix?: Buffer,
  ) {
    const entry = pins.get(key);
    if (!entry) return false;
    try {
      // Opening by known name requires only search permission. Match discovery
      // by checking every listing, with reuse limited to this synchronous scan.
      let child = entry.path;
      while (child !== entry.root) {
        const parent = dirname(child);
        if (parent === child) throw Error("outside source");
        let names = listings.get(parent);
        if (!names) {
          names = new Set(readdirSync(parent));
          listings.set(parent, names);
        }
        if (!names.has(basename(child))) throw Error("missing entry");
        child = parent;
      }
      const fd = openSync(
        entry.path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        if (
          fileStamp(fd) === entry.stamp &&
          realpathSync.native(entry.path) === entry.path
        ) {
          if (!prefix) return true;
          if (
            readSync(fd, prefix, 0, prefix.length, 0) === prefix.length &&
            fileStamp(fd) === entry.stamp
          )
            return true;
        }
      } finally {
        closeSync(fd);
      }
    } catch {
      /* A missing or replaced source must go through discovery again. */
    }
    release(key);
    return false;
  }
  function record(key: string, source: Witness) {
    release(key);
    if (pins.size >= 1024) return;
    try {
      const watcher = watch(source.path, { persistent: false });
      const invalidate = () => {
        if (pins.get(key)?.watcher === watcher) release(key);
      };
      watcher
        .on("error", invalidate)
        .on("change", invalidate)
        .on("close", invalidate);
      pins.set(key, { ...source, watcher });
    } catch {
      /* Watch limits or unsupported filesystems fall back to hashing. */
    }
  }
  return {
    valid,
    // Discovery has just checked the opened descriptor before and after
    // reading. Reuse only the hash witnessed for this exact file and root.
    matches(key: string, source: Witness) {
      const entry = pins.get(key);
      return (
        entry?.root === source.root &&
        entry.path === source.path &&
        entry.stamp === source.stamp
      );
    },
    record,
    close() {
      for (const key of pins.keys()) release(key);
    },
  };
}
