import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { raw, encode, command, digest, run } from "./support.mjs";

const dir = mkdtempSync(join(tmpdir(), "trace-replay-"));
try {
  const [provider, name, copy] = process.argv.slice(2);
  assert.ok(
    ["claude", "codex"].includes(provider) &&
      ["unevaluated", "unknown_date", "view_only"].includes(name),
  );
  const root = join(dir, "input");
  mkdirSync(root);
  const rows = raw(provider);
  if (name !== "unknown_date")
    rows.slice(1).forEach((row, i) => {
      row.timestamp = i ? 1 : 0;
    });
  if (name === "view_only") {
    if (provider === "codex") rows[0].payload.cli_version = null;
    else for (const row of rows) row.version = null;
  }
  writeFileSync(join(root, provider + "-normal.jsonl"), encode(rows));
  const before = digest(root);
  assert.deepEqual(command(dir, "sync"), { count: 1, warnings: 0 });
  const list = command(dir, "sessions");
  assert.equal(list.length, 1);
  const [item] = list;
  const actual = run(
    dir,
    fileURLToPath(new URL("detail.mjs", import.meta.url)),
    [item.provider, item.id, String(item.revision)],
  );
  const fixture = JSON.parse(
    readFileSync(
      new URL(
        "../../fixtures/synthetic/v2/" + provider + ".json",
        import.meta.url,
      ),
    ),
  ).find((row) => row.name === name);
  const { session } = fixture.dashboard.review;
  const { startedAt, lastActivity } = fixture.activity;
  const key = {
    provider: session.provider,
    id: session.id,
    revision: session.revision,
  };
  assert.deepEqual(item, {
    ...key,
    count: session.events.length,
    startedAt,
    lastActivity,
  });
  assert.deepEqual(actual, {
    ...key,
    events: session.events.map(({ id, speaker }, i) => ({
      id,
      speaker,
      time: fixture.activity.events[i].time,
    })),
    capability:
      name === "view_only"
        ? { tier: "view_only", reason: "version" }
        : { tier: "supported", reason: "reviewed" },
  });
  assert.equal(digest(root), before);
  if (copy) assert.deepEqual(actual, JSON.parse(readFileSync(copy, "utf8")));
  console.log(JSON.stringify(actual));
} catch {
  console.error("comparison failed");
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
