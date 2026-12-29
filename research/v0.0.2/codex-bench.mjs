import {
  appendFileSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { probe } from "./codex.mjs";

function message(sessionId, i) {
  return (
    JSON.stringify({
      type: "event_msg",
      payload: { type: "user_message", message: "synthetic " + i },
    }) + "\n"
  );
}

export function sample(coldCount = 100, count = 1000, size = 20) {
  const dir = mkdtempSync(join(tmpdir(), "trace-codex-"));
  try {
    const paths = Array.from({ length: count }, (_, i) => {
      const id = String(i);
      const path = join(dir, id + ".jsonl");
      const header =
        JSON.stringify({
          type: "session_meta",
          payload: { id, cli_version: "1.0", source: "cli" },
        }) + "\n";
      writeFileSync(
        path,
        header +
          Array.from({ length: size }, (_, j) => message(id, j)).join(""),
      );
      return path;
    });
    const index = new Map();
    function refresh(files) {
      const start = performance.now();
      for (const path of files) {
        const result = probe([path]);
        if (result.gaps.length) throw Error("Synthetic replay contains gaps");
        index.set(path, result.events);
      }
      const ms = performance.now() - start;
      return {
        ms,
        sessions: index.size,
        filesRead: files.length,
        bytes: files.reduce((n, path) => n + statSync(path).size, 0),
        events: Array.from(index.values()).reduce(
          (n, events) => n + events.length,
          0,
        ),
      };
    }
    const initial = refresh(paths.slice(0, coldCount));
    refresh(paths.slice(coldCount));
    appendFileSync(paths[0], message("0", size));
    const update = refresh([paths[0]]);
    return { initial, update };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

export function summarize(times) {
  const sorted = times.toSorted((a, b) => a - b);
  const n = sorted.length;
  return {
    n,
    median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95: sorted[Math.ceil(n * 0.95) - 1],
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const runs = Array.from({ length: 20 }, () => sample());
  for (const key of ["initial", "update"]) {
    const { ms, ...work } = runs[0][key];
    console.log(key, work, summarize(runs.map((run) => run[key].ms)));
  }
  console.log("Max RSS KiB", process.resourceUsage().maxRSS, process.version);
}
