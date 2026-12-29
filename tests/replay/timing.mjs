import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cli } from "./support.mjs";

const parent = mkdtempSync(join(tmpdir(), "trace-timing-"));
function workload(n) {
  const root = join(parent, "input" + n);
  const cache = join(parent, "cache" + n);
  mkdirSync(root);
  const paths = [];
  let bytes = 0;
  for (let i = 0; i < n; i++) {
    const provider = i % 2 ? "claude" : "codex";
    const file = join(root, provider + "-" + i + ".jsonl");
    const name = provider + "-normal";
    const source = readFileSync(
      new URL(
        "../../fixtures/synthetic/v1/" + name + ".jsonl",
        import.meta.url,
      ),
      "utf8",
    );
    writeFileSync(file, source.replaceAll(name, "demo" + i));
    paths.push(file);
    bytes += statSync(file).size;
  }
  function run(command) {
    const start = performance.now();
    const r = spawnSync(
      process.execPath,
      [cli, command, "--root", root, "--cache", cache, "--json"],
      { encoding: "utf8", timeout: 30000, cwd: parent, env: { HOME: parent } },
    );
    const ms = performance.now() - start;
    assert.equal(r.status, 0);
    assert.equal(r.stderr, "");
    return { ms, data: JSON.parse(r.stdout) };
  }
  function measure(appends) {
    const { ms, data } = run("sync");
    assert.deepEqual(data, { count: n, warnings: 0 });
    const rows = run("sessions").data;
    assert.equal(rows.length, n);
    assert.equal(new Set(rows.map((r) => r.id)).size, n);
    for (const row of rows)
      assert.equal(row.count, row.id === "demo0" ? 3 + appends : 3);
    return ms;
  }
  return { bytes, cache, measure, file: paths[0] };
}

function report(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    n: samples.length,
    min: sorted[0],
    median: (sorted[9] + sorted[10]) / 2,
    p95: sorted[18],
    max: sorted[19],
    samples,
  };
}
try {
  const small = workload(100),
    large = workload(1000);
  const cold = [],
    warm = [];
  const line =
    JSON.stringify({
      type: "event_msg",
      payload: { type: "agent_message", message: "additional observation" },
    }) + "\n";
  large.measure(0);
  for (let i = 1; i <= 20; i++) {
    rmSync(small.cache, { recursive: true, force: true });
    cold.push(small.measure(0));
    appendFileSync(large.file, line);
    warm.push(large.measure(i));
  }
  console.log(
    JSON.stringify({
      runtime: process.version,
      coldBytes: small.bytes,
      warmInitialBytes: large.bytes,
      appendBytes: Buffer.byteLength(line),
      cold100: report(cold),
      append1000: report(warm),
    }),
  );
} finally {
  rmSync(parent, { recursive: true, force: true });
}
