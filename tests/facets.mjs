import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { startWorker } from "../apps/dashboard/dist/launcher.js";

test("CLI and worker share UTC facets across a daylight saving transition", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-facets-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const fixture = (file) =>
    readFileSync(
      new URL(`../fixtures/synthetic/v3/${file}`, import.meta.url),
      "utf8",
    );
  const source = fixture("codex-facets.jsonl");
  const file = join(root, "codex-facets.jsonl");
  writeFileSync(file, source + source);
  const expected = JSON.parse(fixture("facets.json"));
  const run = (command, ...args) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../apps/cli/dist/index.js", import.meta.url)),
        command,
        "--root",
        root,
        "--cache",
        cache,
        "--json",
        ...args,
      ],
      { encoding: "utf8", cwd: dir, env: { HOME: dir } },
    );
  assert.ok([0, 3].includes(run("sync").status));
  const worker = await startWorker(cache, root);
  t.after(() => worker.close());
  const stats = run("stats", "--facets");
  assert.equal(stats.status, 0);
  assert.doesNotMatch(stats.stdout, /EXCLUDED/);
  const value = JSON.parse(stats.stdout);
  assert.deepEqual(value.coverage, expected.coverage);
  assert.deepEqual(
    await worker.request({ op: "stats", filters: { facets: true } }),
    { ok: true, value },
  );
  const {
    hours,
    directories: [directory],
  } = value.workspace;
  assert.deepEqual(
    hours.map((h) => [h.hour, h.count]),
    expected.hours,
  );
  assert.deepEqual(
    [directory.label, directory.output, directory.coverage],
    expected.directory,
  );
  for (const { hour } of hours) {
    const result = run(
      "sessions",
      "--directory",
      directory.key,
      "--hour",
      String(hour),
      "--keyword",
      "確認",
    );
    assert.equal(result.status, 0);
    assert.doesNotMatch(result.stdout, /EXCLUDED/);
    const page = JSON.parse(result.stdout);
    const [row] = page.items;
    assert.deepEqual(
      [row.id, row.label, row.labelSource, row.executionCount],
      expected.row,
    );
    assert.deepEqual(
      await worker.request({
        op: "search",
        query: { limit: 25, directory: directory.key, hour, keyword: "確認" },
      }),
      { ok: true, value: page },
    );
  }
  assert.equal(run("sessions", "--hour", "").status, 2);
  assert.equal(run("sessions", "--hour", "24").status, 2);
  assert.equal(
    (
      await worker.request({
        op: "search",
        query: { limit: 1, directory: "/EXCLUDED" },
      })
    ).ok,
    false,
  );
  assert.equal(readFileSync(file, "utf8"), source + source);
});
