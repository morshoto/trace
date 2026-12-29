import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir, cpus, totalmem, platform, arch } from "node:os";
import { join } from "node:path";
import { raw, command, digest, encode } from "./support.mjs";

const n = 20;
const dir = mkdtempSync(join(tmpdir(), "trace-measure-"));
const root = join(dir, "input");
const file = (i) =>
  join(root, (i % 2 ? "claude" : "codex") + "-" + i + ".jsonl");
const cache = join(dir, ".trace");
const samples = [];
function measure(count) {
  const before = digest(root);
  const start = performance.now();
  const result = command(dir, "sync");
  const elapsed = performance.now() - start;
  assert.deepEqual(result, { count, warnings: 0 });
  assert.equal(digest(root), before);
  samples.push(elapsed);
}
function report(count, bytes, events) {
  const ordered = [...samples].sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      count,
      bytes,
      events,
      n,
      median: (ordered[9] + ordered[10]) / 2,
      p95: ordered[18],
      samples,
    }),
  );
  samples.length = 0;
}
try {
  console.log(
    JSON.stringify({
      node: process.version,
      platform: platform(),
      arch: arch(),
      cpu: cpus()[0].model,
      memory: totalmem(),
    }),
  );
  mkdirSync(root);
  let bytes = 0;
  for (let i = 0; i < 1000; i++) {
    const provider = i % 2 ? "claude" : "codex";
    const rows = raw(provider);
    const id = "synthetic-" + i;
    if (i % 2) {
      for (const row of rows) row.sessionId = id;
    } else rows[0].payload.id = id;
    const data = encode(rows);
    writeFileSync(file(i), data);
    bytes += Buffer.byteLength(data);
    if (i === 99) {
      for (let j = 0; j < n; j++) {
        rmSync(cache, { recursive: true, force: true });
        measure(100);
      }
      report(100, bytes, 300);
    }
  }
  const original = readFileSync(file(0), "utf8");
  const append = encode([
    {
      type: "session_meta",
      payload: { id: "synthetic-0", cli_version: "synthetic-1", revision: 2 },
    },
    {
      type: "event_msg",
      payload: { type: "agent_message", message: "appended" },
    },
  ]);
  for (let i = 0; i < n; i++) {
    writeFileSync(file(0), original);
    assert.deepEqual(command(dir, "sync"), { count: 1000, warnings: 0 });
    writeFileSync(file(0), original + append);
    measure(1000);
    const rows = command(dir, "sessions");
    assert.equal(rows.length, 1000);
    assert.equal(
      rows.filter(
        (r) => r.revision === 2 && r.count === 4 && r.id === "synthetic-0",
      ).length,
      1,
    );
  }
  report(1000, bytes + Buffer.byteLength(append), 3001);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
