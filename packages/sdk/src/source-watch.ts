import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  realpathSync,
  watch,
  type FSWatcher,
} from "node:fs";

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
export type Witness = { path: string; stamp: string };

// Only hold hashes and watches inside a running dashboard worker. A watch
// alone can be delayed. Check the opened file again even without an event.
export function sourceWatch() {
  const pins = new Map<string, Witness & { watcher: FSWatcher }>();
  function release(key: string) {
    const entry = pins.get(key);
    pins.delete(key);
    entry?.watcher.close();
  }
  function valid(key: string) {
    const entry = pins.get(key);
    if (!entry) return false;
    try {
      const fd = openSync(
        entry.path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        if (
          fileStamp(fd) === entry.stamp &&
          realpathSync.native(entry.path) === entry.path
        )
          return true;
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
      valid(key);
    } catch {
      /* Watch limits or unsupported filesystems fall back to hashing. */
    }
  }
  return {
    valid,
    record,
    close() {
      for (const key of pins.keys()) release(key);
    },
  };
}
