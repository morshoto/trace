import { randomUUID } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

// The worker has validated the disjoint cache and source roots. Pin the
// canonical parent too, so a later symlink cannot redirect a settings write.
export function languageSetting(cache: string) {
  const path = resolve(cache);
  const directory = join(realpathSync(dirname(path)), basename(path));
  const file = join(directory, "locale");
  function safe() {
    if (
      realpathSync(directory) !== directory ||
      !lstatSync(directory).isDirectory()
    )
      return false;
    const entry = lstatSync(file, { throwIfNoEntry: false });
    return !entry || (entry.isFile() && entry.nlink === 1 && entry.size === 2);
  }
  return {
    read() {
      try {
        if (safe()) {
          const value = readFileSync(file, "utf8");
          if (value === "ja" || value === "en") return value;
        }
      } catch {}
      return null;
    },
    write(value: unknown) {
      if (value !== "ja" && value !== "en") return;
      try {
        if (!safe()) return;
        const temporary = join(directory, ".locale-" + randomUUID());
        writeFileSync(temporary, value, { flag: "wx", mode: 0o600 });
        try {
          renameSync(temporary, file);
        } catch {
          unlinkSync(temporary);
        }
      } catch {
        /* Preferences are optional on read-only caches. */
      }
    },
  };
}
