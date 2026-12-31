import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

test("the guide's synthetic exercise runs outside the checkout with the built CLI", (t) => {
  const guide = readFileSync("docs/candidate.md", "utf8");
  const section = guide
    .split("<!-- exercise:start -->")[1]
    .split("<!-- exercise:end -->")[0];
  const blocks = [...section.matchAll(/```sh\n([\s\S]*?)\n```/g)].map(
    (m) => m[1],
  );
  assert.ok(blocks.length >= 2);
  const dir = mkdtempSync(join(tmpdir(), "trace-guide-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const output = execFileSync("sh", ["-eu"], {
    cwd: dir,
    env: {
      HOME: dir,
      PATH: process.env.PATH,
      TRACE: resolve("apps/cli/dist/index.js"),
      NODE: process.execPath,
    },
    input: 'trace() { "$NODE" "$TRACE" "$@"; }\n' + blocks.join("\n"),
    encoding: "utf8",
  });
  const results = output
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const [
    sync,
    sessions,
    inspection,
    profile,
    policy,
    preview,
    attempt,
    history,
  ] = results;
  assert.deepEqual(sync, { count: 2, warnings: 0 });
  assert.equal(sessions.length, 2);
  assert.ok(inspection);
  assert.equal(profile.id, "garden");
  assert.equal(policy.tier, "supported");
  assert.equal(policy.key.id, "garden-a");
  assert.equal(preview.payload.evidence.length, policy.eligible);
  assert.equal(attempt.scores.total, 100);
  assert.equal(history.attempts.length, 1);
  assert.equal(history.attempts[0].id, attempt.id);
  assert.doesNotMatch(
    JSON.stringify([preview, attempt, history]),
    /SENTINEL_B/,
  );
});

test("the public walkthrough offers only local evaluation and documents lifecycle limits", () => {
  const guide = readFileSync("docs/candidate.md", "utf8");
  for (const phrase of [
    "trace-mentor-0.1.0.tgz",
    "--evaluator local-rubric-v1",
    "trace dashboard --root",
    "Claude Code is experimental",
    "Save file",
    "npm uninstall --offline",
  ])
    assert.ok(guide.includes(phrase), phrase);
  assert.doesNotMatch(
    guide,
    /TRACE_CODEX|OpenAI Responses|opt-in-codex|0\.0\.11/,
  );
});
