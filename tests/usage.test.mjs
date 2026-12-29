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
import { join, resolve } from "node:path";
import test from "node:test";
import { startWorker } from "../apps/dashboard/dist/launcher.js";
import { codexReader, claudeReader } from "../packages/sdk/dist/index.js";

test("usage goldens agree across SDK, CLI and the pinned worker", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-usage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const cases = JSON.parse(
    readFileSync("fixtures/synthetic/v3/usage.json", "utf8"),
  );
  const path = (c) => join(root, c.provider + "-" + c.name + ".jsonl");
  for (const c of cases)
    writeFileSync(
      path(c),
      c.records.map((r) => JSON.stringify(r)).join("\n") + "\n",
    );
  function run(op, ...args) {
    const result = spawnSync(
      process.execPath,
      [
        resolve("apps/cli/dist/index.js"),
        op,
        "--root",
        root,
        "--cache",
        cache,
        "--json",
        ...args,
      ],
      { encoding: "utf8", cwd: dir, env: { HOME: dir } },
    );
    assert.ok(result.status === 0 || (op === "sync" && result.status === 3));
    assert.ok(
      ![result.stdout, result.stderr].some(
        (s) => s.includes(dir) || s.includes("EXCLUDED"),
      ),
    );
    return JSON.parse(result.stdout);
  }
  assert.equal(run("sync").count, cases.length);
  const worker = await startWorker(cache, root);
  try {
    for (const c of cases) {
      const raw = readFileSync(path(c), "utf8");
      const sdk = (c.provider === "codex" ? codexReader : claudeReader).read(
        raw,
      );
      assert.ok(sdk.ok);
      const { id, provider, revision } = sdk.session;
      const key = { id, provider, revision };
      const cli = run(
        "inspect",
        "--provider",
        provider,
        "--id",
        id,
        "--revision",
        String(revision),
      );
      const reply = await worker.request({ op: "detail", key });
      assert.ok(reply.ok);
      for (const item of [sdk, cli, reply.value])
        assert.deepEqual(item.log.usage, c.expected);
      assert.equal(readFileSync(path(c), "utf8"), raw);
      assert.equal(
        (
          await worker.request({
            op: "detail",
            key: { ...key, revision: revision + 1 },
          })
        ).ok,
        false,
      );
    }
    rmSync(path(cases[0]));
    run("sync");
    assert.deepEqual(
      await worker.request({
        op: "detail",
        key: { provider: "codex", id: "mixed", revision: 2 },
      }),
      { ok: false, error: "stale" },
    );
  } finally {
    await worker.close();
  }
});
