// Compare offline-installed launchers, alternating which one runs first.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { digest, encode } from "./support.mjs";

const bins = process.argv.slice(2).map((path) => resolve(path));
assert.ok(bins.length === 1 || bins.length === 2);
const dir = mkdtempSync(join(tmpdir(), "trace-inspect-"));
const root = join(dir, "input");
const sides = bins.map((bin, i) => ({
  bin,
  cache: join(dir, `cache-${i}`),
  append: [],
  repeat: [],
}));
const target = join(root, "claude-999.jsonl");
const prompt = (j) =>
  `Inspect synthetic example ${j}${j < 6 ? " and verify changes." : " and report errors."}`;
const event = (i, j) => ({
  type: "user",
  sessionId: `synthetic-${i}`,
  version: "2.1.231",
  uuid: `u${j}`,
  parentUuid: j ? `u${j - 1}` : null,
  message: { role: "user", content: prompt(j) },
});
function run(side, command, ...args) {
  const argv = [
    command,
    "--root",
    root,
    "--cache",
    side.cache,
    "--json",
    ...args,
  ];
  const options = {
    cwd: dir,
    env: { HOME: dir, PATH: process.env.PATH },
    encoding: "utf8",
    timeout: 30000,
  };
  const start = performance.now();
  const result = spawnSync(side.bin, argv, options);
  const ms = performance.now() - start;
  assert.equal(result.status, 0, "CLI did not exit successfully");
  assert.equal(result.stderr, "");
  return { ms, data: JSON.parse(result.stdout) };
}
function sync(side) {
  assert.deepEqual(run(side, "sync").data, { count: 1000, warnings: 0 });
}
try {
  mkdirSync(root);
  let bytes = 0;
  for (let i = 0; i < 1000; i++) {
    const events = Array.from({ length: 10 }, (_, j) =>
      i % 2
        ? event(i, j)
        : {
            type: "event_msg",
            payload: {
              type: "user_message",
              message: prompt(j),
            },
          },
    );
    if (!(i % 2))
      events.unshift({
        type: "session_meta",
        payload: { id: `synthetic-${i}`, cli_version: "0.169.1" },
      });
    const data = encode(events);
    writeFileSync(
      join(root, `${(i % 2 ? "claude-" : "codex-") + i}.jsonl`),
      data,
    );
    bytes += Buffer.byteLength(data);
  }
  assert.equal(bytes, 1510895);
  console.log({
    bytes,
    node: process.version,
    cores: cpus().length,
    load: loadavg(),
  });
  for (const side of sides) sync(side);
  for (let revision = 11; revision <= 30; revision++) {
    appendFileSync(target, encode([event(999, revision - 1)]));
    const before = digest(root);
    let reference;
    for (const side of revision % 2 ? sides : [...sides].reverse()) {
      sync(side);
      for (const path of ["append", "repeat"]) {
        const { ms, data } = run(
          side,
          "inspect",
          "--provider",
          "claude",
          "--id",
          "synthetic-999",
          "--revision",
          String(revision),
        );
        assert.equal(data.session.id, "synthetic-999");
        assert.equal(data.session.provider, "claude");
        assert.equal(data.session.revision, revision);
        assert.equal(data.session.events.length, revision);
        assert.equal(
          data.session.events.at(-1).text,
          event(999, revision - 1).message.content,
        );
        reference ??= data;
        assert.deepEqual(data, reference);
        side[path].push(ms);
      }
      assert.equal(digest(root), before);
    }
  }
  for (const [i, side] of sides.entries()) {
    for (const path of ["append", "repeat"]) {
      const samples = side[path];
      const ordered = [...samples].sort((a, b) => a - b);
      console.log(
        JSON.stringify({
          i,
          path,
          median: (ordered[9] + ordered[10]) / 2,
          p95: ordered[18],
          misses: samples.filter((ms) => ms > 100).length,
          samples,
          load: loadavg(),
        }),
      );
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
