import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  analyzeSession,
  localRubric,
  readBriefing,
  runEvaluation,
  syncSessions,
} from "../../../packages/sdk/dist/index.js";
import { openDashboard } from "../dist/launcher.js";

const fixture = (path) =>
  readFileSync(
    new URL("../../../fixtures/synthetic/" + path, import.meta.url),
    "utf8",
  );
function normal(provider, date) {
  const rows = fixture("v1/" + provider + "-normal.jsonl")
    .trim()
    .split("\n")
    .map(JSON.parse);
  if (date) rows[2].timestamp = date + "T00:00:00Z";
  return rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
}

export async function mentoringWorkspace(t, dated) {
  const dir = mkdtempSync(join(tmpdir(), "trace-mentoring-"));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  const files = {
    "codex-log.jsonl": fixture("v3/codex-log.jsonl"),
    "codex-normal.jsonl": normal("codex", "2026-01-26"),
    "claude-normal.jsonl": normal("claude", dated ? "2026-02-02" : null),
  };
  const views = [],
    unexpected = new Set();
  t.after(async () => {
    try {
      await Promise.all(views.map((view) => view.close()));
      assert.deepEqual([...unexpected], []);
      assert.deepEqual(readdirSync(root).sort(), Object.keys(files).sort());
      for (const [name, content] of Object.entries(files))
        assert.ok(
          readFileSync(join(root, name)).equals(Buffer.from(content)),
          "Synthetic source changed",
        );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  mkdirSync(root);
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(root, name), content);
  syncSessions(cache, root, () => {});
  const codex = { provider: "codex", id: "codex-normal", revision: 1 };
  const claude = { provider: "claude", id: "claude-normal", revision: 1 };
  for (const key of [codex, codex, claude]) {
    const attempt = await runEvaluation(cache, root, key, {
      evaluator: localRubric,
    });
    assert.equal(attempt.status, "complete");
  }
  if (dated) {
    const profileFile = join(dir, "team.yaml");
    writeFileSync(join(dir, "rubric.md"), fixture("profiles/rubric.md"));
    writeFileSync(
      profileFile,
      fixture("profiles/team.yaml").replace(/weight: (60|40)/g, "weight: 50"),
    );
    // Equal coverage, disjoint observed metrics. Persist through the same SDK as the local evaluator.
    for (const [key, observed, score] of [
      [codex, "validation", 20],
      [claude, "risk", 80],
    ]) {
      const attempt = await runEvaluation(cache, root, key, {
        profileFile,
        force: true,
        evaluator: {
          mode: "local",
          model: "synthetic-mentor",
          async evaluate({ metrics, evidence }) {
            return metrics.map(({ id }) => ({
              id,
              score: id === observed ? score : null,
              evidence: id === observed ? [evidence[0].id] : [],
              explanation: "OMIT_EXPLANATION",
            }));
          },
        },
      });
      assert.equal(attempt.status, "complete");
    }
  }
  return {
    async launch() {
      const view = await openDashboard(cache, root, true);
      views.push(view);
      view.page.setDefaultTimeout(7000);
      for (const event of [
        "console",
        "pageerror",
        "download",
        "websocket",
        "request",
      ])
        view.page.on(event, () => unexpected.add(event));
      return view;
    },
    growth(period) {
      const cli = fileURLToPath(
        new URL("../../cli/dist/index.js", import.meta.url),
      );
      const result = spawnSync(
        process.execPath,
        [
          cli,
          "growth",
          "--cache",
          cache,
          "--root",
          root,
          "--period",
          period,
          "--json",
        ],
        { cwd: dir, env: { HOME: dir }, encoding: "utf8", timeout: 10000 },
      );
      assert.equal(result.status, 0);
      assert.ok(
        !result.stderr &&
          !result.stdout.includes(dir) &&
          !/OMIT_|I chose|We could|午後|\.jsonl|explanation|evidence|correctionScope|promptFile|Boundary check|個人メモ/i.test(
            result.stdout,
          ),
        "Unexpected CLI output",
      );
      return JSON.parse(result.stdout);
    },
    read: (key) => readBriefing(cache, root, key),
    review: async (key) => (await analyzeSession(cache, root, key)).decisions,
  };
}
