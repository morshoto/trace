import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("single-session analysis survives an interrupted replacement", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-cli-analysis-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, ".trace"),
    file = join(root, "codex-harbor.jsonl");
  mkdirSync(root);
  const fixture = readFileSync(
    new URL("../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  writeFileSync(file, fixture);
  const key = ["--provider", "codex", "--id", "harbor", "--revision", "2"];
  const run = (command, args = [], node = []) =>
    spawnSync(
      process.execPath,
      [
        ...node,
        fileURLToPath(new URL("./dist/index.js", import.meta.url)),
        command,
        "--root",
        root,
        "--cache",
        cache,
        "--json",
        ...args,
      ],
      { encoding: "utf8", cwd: dir, env: { HOME: dir }, timeout: 10000 },
    );
  const digest = (path) =>
    createHash("sha256").update(readFileSync(path)).digest("hex");
  const before = digest(file);
  assert.ok([0, 3].includes(run("sync").status));
  for (const args of [[], key.slice(0, 4), [...key, "--limit", "3"]])
    assert.equal(run("analyze", args).status, 2);
  const first = run("analyze", key);
  assert.equal(first.status, 0, first.stderr);
  const fresh = JSON.parse(first.stdout);
  assert.equal(fresh.cache, "miss");
  assert.equal(fresh.decisions.length, 4);
  for (const op of ["analyze", "decisions"])
    assert.deepEqual(JSON.parse(run(op, key).stdout), {
      ...fresh,
      cache: "hit",
    });
  assert.equal(digest(file), before);
  const { readCorrections, writeCorrection } = await import(
    "@trace-internal/sdk"
  );
  const session = fresh.provenance.key;
  const { scope } = await readCorrections(cache, root, session);
  const edit = {
    scope,
    decisionId: fresh.decisions[0].id,
    expectedRevision: 0,
  };
  await writeCorrection(cache, root, session, {
    ...edit,
    op: "replace",
    text: "Synthetic correction",
  });
  const corrected = JSON.parse(run("decisions", key).stdout);
  assert.equal(corrected.cache, "miss");
  assert.equal(
    corrected.decisions[0].correctedRationale,
    "Synthetic correction",
  );
  await writeCorrection(cache, root, session, {
    ...edit,
    expectedRevision: 1,
    op: "exclude",
  });
  const selected = JSON.parse(run("analyze", key).stdout);
  assert.deepEqual(selected.decisions, fresh.decisions.slice(1));
  assert.deepEqual(selected.verifications, fresh.verifications.slice(1));
  await writeCorrection(cache, root, session, {
    ...edit,
    expectedRevision: 2,
    op: "undo",
  });
  assert.deepEqual(
    JSON.parse(run("decisions", key).stdout).decisions,
    corrected.decisions,
  );
  assert.equal(digest(file), before);
  const entry = join(
    cache,
    readdirSync(cache).find((n) => n.startsWith("analysis-")),
  );
  const prior = digest(entry);
  writeFileSync(file, fixture.replaceAll("Later", "Early"));
  const changed = digest(file);
  const stale = run("decisions", key);
  assert.equal(stale.status, 1);
  assert.equal(stale.stdout, "");
  assert.match(stale.stderr, /evidence unavailable/i);
  assert.doesNotMatch(stale.stderr, /harbor|Early|OMIT/);
  assert.ok([0, 3].includes(run("sync").status));
  // Stop the actual CLI at the atomic publish boundary.
  const preload =
    'import fs from "node:fs";import {syncBuiltinESMExports} from "node:module";fs.renameSync=()=>{process.kill(process.pid,"SIGINT");throw Error()};syncBuiltinESMExports()';
  const stopped = run("analyze", key, [
    "--import",
    "data:text/javascript," + encodeURIComponent(preload),
  ]);
  assert.equal(stopped.signal, "SIGINT");
  assert.equal(digest(entry), prior);
  assert.equal(digest(file), changed);
  assert.equal(JSON.parse(run("analyze", key).stdout).cache, "miss");
});
