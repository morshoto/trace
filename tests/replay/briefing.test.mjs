import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { startWorker } from "../../apps/dashboard/dist/launcher.js";
import {
  syncSessions,
  writeCorrection,
} from "../../packages/sdk/dist/index.js";
import { Briefing, Share } from "../../contracts/v1/sharing.mjs";

const key = { provider: "codex", id: "harbor", revision: 2 };
const quiet = { ...key, id: "codex-normal", revision: 1 };
const ids = ["d_line5_2", "d_line5_0"];
async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "trace-agenda-"));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const inputs = ["v3/codex-log.jsonl", "v1/codex-normal.jsonl"].map((name) => {
    const data = readFileSync(
      new URL(`../../fixtures/synthetic/${name}`, import.meta.url),
    );
    const file = join(root, name.slice(3));
    writeFileSync(file, data);
    return { data, file };
  });
  syncSessions(cache, root, () => {});
  const { request, close } = await startWorker(cache, root);
  t.after(async () => {
    await close();
    try {
      for (const { data, file } of inputs)
        assert.deepEqual(readFileSync(file), data);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  const cli = (command, k, ...args) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../../apps/cli/dist/index.js", import.meta.url)),
        command,
        "--root",
        root,
        "--cache",
        cache,
        "--provider",
        k.provider,
        "--id",
        k.id,
        "--revision",
        String(k.revision),
        "--json",
        ...args,
      ],
      { encoding: "utf8", cwd: dir, env: { HOME: dir } },
    );
  return { cli, request, cache, root };
}
test("CLI and worker preserve selected order and private references, rejecting stale and excluded IDs", async (t) => {
  const { cli, request, cache, root } = await setup(t);
  const review = await request({ op: "review", key });
  const { scope, revision: correctionRevision } = review.value.overlay;
  const { provenance } = JSON.parse(cli("decisions", key).stdout);
  assert.equal(provenance.correctionScope, scope);
  assert.equal(provenance.correctionRevision, correctionRevision);
  const selection = { scope, correctionRevision, decisionIds: ids };
  const args = [
    "--scope",
    scope,
    "--correction-revision",
    "0",
    ...ids.flatMap((id) => ["--decision", id]),
  ];
  const result = cli("briefing", key, ...args);
  assert.equal(result.status, 0);
  const draft = JSON.parse(result.stdout);
  const input = { op: "briefing", key, selection };
  assert.deepEqual(await request(input), { ok: true, value: draft });
  assert.deepEqual(
    draft.items.map((i) => i.decisionId),
    ids,
  );
  assert.deepEqual(
    draft.items.map((i) => i.source),
    [2, 0].map((i) => review.value.items[i].proposal.evidence),
  );
  assert.equal(Share.safeParse(draft).success, false);
  assert.doesNotMatch(result.stdout, /OMIT|When|Notes|午後|Later|codex-normal/);
  await writeCorrection(cache, root, key, {
    scope,
    expectedRevision: 0,
    decisionId: ids[1],
    op: "exclude",
  });
  for (const revision of [0, 1]) {
    args[3] = String(revision);
    selection.correctionRevision = revision;
    assert.equal(cli("briefing", key, ...args).status, 1);
    assert.equal((await request(input)).ok, false);
  }
});
test("a session without structured decisions opens privately and cannot be shared", async (t) => {
  const { cli, request } = await setup(t);
  assert.equal(JSON.parse(cli("decisions", quiet).stdout).decisions.length, 0);
  const result = cli("briefing", quiet);
  assert.equal(result.status, 0);
  const blank = JSON.parse(result.stdout);
  assert.deepEqual(await request({ op: "briefing", key: quiet }), {
    ok: true,
    value: blank,
  });
  assert.deepEqual(blank.items, []);
  assert.equal(blank.memo, "");
  assert.equal(Briefing.safeParse(blank).success, false);
  assert.equal(Share.safeParse(blank).success, false);
});
test("the CLI and worker reject missing scope and unexpected private fields without echoing arguments", async (t) => {
  const { cli, request } = await setup(t);
  for (const args of [
    ["--decision", "OMIT_ID"],
    ["--id", "OMIT_DUPLICATE"],
    ["--memo", "OMIT_PRIVATE"],
    ["--scope", "OMIT_SCOPE"],
  ]) {
    const failure = cli("briefing", key, ...args);
    assert.equal(failure.status, 2);
    assert.equal(failure.stdout, "");
    assert.doesNotMatch(failure.stderr, /OMIT/);
  }
  assert.deepEqual(await request({ op: "briefing", key, memo: "OMIT" }), {
    ok: false,
    error: "invalid",
  });
});
