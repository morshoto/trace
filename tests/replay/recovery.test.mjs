import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cli, command, digest, raw, encode } from "./support.mjs";

test("cancellation before rename preserves the old snapshot and sources", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-interrupt-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input");
  const cache = join(dir, ".trace");
  const file = join(cache, "index.json");
  mkdirSync(root);
  const first = encode(raw("codex"));
  writeFileSync(join(root, "codex-first.jsonl"), first);
  writeFileSync(join(root, "codex-copy.jsonl"), first);
  writeFileSync(join(root, "claude-bad.jsonl"), "secret");
  const before = digest(root);
  assert.deepEqual(command(dir, "sync", 3), { count: 1, warnings: 1 });
  assert.equal(digest(root), before);
  const previous = readFileSync(file);
  writeFileSync(join(root, "claude-bad.jsonl"), encode(raw("claude")));
  const next = digest(root);
  const hook =
    'import fs from "node:fs";import {syncBuiltinESMExports} from "node:module";fs.renameSync=()=>{process.kill(process.pid,"SIGKILL")};syncBuiltinESMExports();';
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      new URL("offline.mjs", import.meta.url).href,
      "--import",
      "data:text/javascript," + encodeURIComponent(hook),
      cli,
      "sync",
      "--root",
      root,
      "--cache",
      cache,
      "--json",
    ],
    { cwd: dir, env: { HOME: dir }, encoding: "utf8" },
  );
  assert.equal(result.signal, "SIGKILL");
  assert.equal(result.stdout + result.stderr, "");
  assert.deepEqual(readFileSync(file), previous);
  assert.equal(command(dir, "sessions").length, 1);
  writeFileSync(file, "corrupt");
  assert.equal(command(dir, "sync").count, 2);
  const rebuilt = command(dir, "sessions");
  rmSync(cache, { recursive: true });
  assert.equal(command(dir, "sync").count, 2);
  assert.deepEqual(command(dir, "sessions"), rebuilt);
  assert.equal(digest(root), next);
});
