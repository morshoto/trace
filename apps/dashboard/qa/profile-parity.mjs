import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  localRubric,
  readEvaluations,
  runEvaluation,
} from "../../../packages/sdk/dist/index.js";
import { enterMap, evaluationSession, normal } from "./evaluation-fixture.mjs";

test("CLI, persisted history and offline Skill Map agree after a cancelled and a failed rerun", async (t) => {
  const { page, root, cache, profile, dir } = await evaluationSession(t);
  const other = { provider: "claude", id: "claude-normal", revision: 1 };
  const sources = () =>
    [normal, other].map((k) => readFileSync(join(root, k.id + ".jsonl")));
  const original = sources();
  const external = [];
  page.on("request", (r) => {
    if (
      new URL(r.url()).origin !== "https://trace.invalid" ||
      r.method() !== "GET"
    )
      external.push("request");
  });
  page.on("websocket", () => external.push("socket"));
  page.on("download", () => external.push("download"));
  const cli = (command, key, ...args) => {
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url)),
        command,
        "--cache",
        cache,
        "--root",
        root,
        "--provider",
        key.provider,
        "--id",
        key.id,
        "--revision",
        String(key.revision),
        "--json",
        ...args,
      ],
      { cwd: dir, env: { HOME: dir }, encoding: "utf8", timeout: 10000 },
    );
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
    assert.ok(
      !result.stdout.includes(dir) &&
        !result.stdout.includes("OMIT_LOCAL_DIAGNOSTIC") &&
        !result.stdout.includes("I chose to test the boundary."),
    );
    return JSON.parse(result.stdout);
  };
  const evaluate = (key, ...args) =>
    cli("evaluate", key, "--evaluator", localRubric.model, ...args);
  evaluate(other);
  const historyFiles = () =>
    readdirSync(cache).filter((name) => name.startsWith("evaluations-"));
  assert.equal(historyFiles().length, 1);
  const bFile = join(cache, historyFiles()[0]);
  const bBytes = readFileSync(bFile);
  const untouched = cli("history", other);
  const baseline = evaluate(normal);
  const team = evaluate(normal, "--profile", profile);
  assert.deepEqual(
    [
      baseline.scores.total,
      baseline.scores.coverage,
      team.scores.total,
      team.scores.coverage,
    ],
    [50, 1 / 6, null, 0],
  );
  const abort = new AbortController();
  let release;
  const cancelled = await runEvaluation(cache, root, normal, {
    force: true,
    signal: abort.signal,
    evaluator: {
      ...localRubric,
      async evaluate(payload) {
        const late = new Promise((resolve) => {
          release = () => resolve(localRubric.evaluate(payload));
        });
        abort.abort();
        return late;
      },
    },
  });
  const failure = await runEvaluation(cache, root, normal, {
    force: true,
    evaluator: {
      ...localRubric,
      async evaluate() {
        throw Error("OMIT_LOCAL_DIAGNOSTIC");
      },
    },
  });
  release();
  const attempts = [failure, cancelled, team, baseline];
  assert.deepEqual(
    attempts.map((a) => a.status),
    ["failed", "cancelled", "insufficient", "complete"],
  );
  assert.deepEqual(
    attempts.slice(0, 2).map((a) => a.scores),
    [null, null],
  );
  const verify = () => {
    assert.deepEqual(readEvaluations(cache, root, normal), attempts);
    assert.deepEqual(cli("history", normal).attempts, attempts);
    assert.deepEqual(cli("history", other), untouched);
    assert.deepEqual(readFileSync(bFile), bBytes);
    assert.equal(historyFiles().length, 2);
    for (const name of historyFiles()) {
      const data = readFileSync(join(cache, name), "utf8");
      for (const omitted of [
        dir,
        "OMIT_LOCAL_DIAGNOSTIC",
        "I chose to test the boundary.",
        "We could test the boundary.",
        readFileSync(join(dir, "rubric.md"), "utf8").trim(),
      ])
        assert.ok(!data.includes(omitted));
    }
    assert.deepEqual(sources(), original);
  };
  verify();
  await page.reload();
  await enterMap(page);
  const history = page.getByRole("region", { name: "Evaluation history" });
  await history.waitFor();
  assert.equal(await history.getByRole("listitem").count(), 4);
  const check = async (attempt) => {
    assert.equal(
      await page.locator("[data-applied]").getAttribute("data-applied"),
      attempt.id,
    );
    const scores = attempt.scores;
    const table = page.getByRole("table", { name: "Scores and evidence" });
    const groups = table.locator("tbody");
    assert.equal(await groups.count(), scores.metrics.length);
    for (const [i, m] of scores.metrics.entries()) {
      const group = groups.nth(i);
      const text = await group.innerText();
      assert.ok(text.includes(m.label) && text.includes(m.explanation));
      assert.equal(
        await group.locator("tr").first().locator("td").last().innerText(),
        m.score === null ? "Insufficient evidence" : String(m.score),
      );
      assert.equal(await group.getByRole("button").count(), m.evidence.length);
    }
    const values = await page.locator("main dl:visible dd").allInnerTexts();
    assert.deepEqual(values, [
      scores.total === null ? "Insufficient evidence" : String(scores.total),
      new Intl.NumberFormat("en", {
        style: "percent",
        maximumFractionDigits: 2,
      }).format(scores.coverage),
      scores.observed + " / " + scores.metrics.length,
    ]);
  };
  await check(team);
  await history.getByRole("button").last().press("Enter");
  await check(baseline);
  await page.getByRole("figure").getByRole("button").press("Enter");
  await page
    .locator('[data-event="line3"][data-item="0"][aria-pressed=true]')
    .waitFor();
  await page.locator(".language select").selectOption("ja");
  await page.keyboard.press("Escape");
  await page.getByRole("region", { name: "評価履歴" }).waitFor();
  assert.equal(
    await page.locator("[data-applied]").getAttribute("data-applied"),
    baseline.id,
  );
  assert.equal(
    await page
      .getByRole("figure")
      .getByRole("button")
      .evaluate((el) => document.activeElement === el),
    true,
  );
  verify();
  assert.deepEqual(external, []);
});

import { copyFileSync } from "node:fs";
import {
  createSessionBrowser,
  readCorrections,
  scoringEvidence,
} from "../../../packages/sdk/dist/index.js";
import { decisionFixture } from "./decision-fixture.mjs";

test("assistant-only input stays unscored across locale changes and CLI refusal", async (t) => {
  const id = "codex-insufficient",
    key = { provider: "codex", id, revision: 1 };
  const { page, root, cache, run } = await decisionFixture(t, (root) => {
    copyFileSync(
      new URL(
        "../../../fixtures/synthetic/v1/codex-insufficient.jsonl",
        import.meta.url,
      ),
      join(root, id + ".jsonl"),
    );
  });
  const file = join(root, id + ".jsonl"),
    before = readFileSync(file);
  const read = await createSessionBrowser(cache, root).inspect(key);
  assert.ok(read.ok && read.value.log);
  assert.deepEqual(
    scoringEvidence(read.value.log, await readCorrections(cache, root, key)),
    [],
  );
  await page.locator('nav a[href="#explorer"]').click();
  await page
    .getByRole("button", { name: /^Untitled session .*Codex/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Skill Map", exact: true }).click();
  await page
    .getByText("No session evaluation has been recorded.", { exact: true })
    .waitFor();
  for (const locale of ["en", "ja", "en"]) {
    await page.locator(".language select").selectOption(locale);
    assert.equal(await page.getByRole("meter").count(), 0);
    assert.equal(
      await page.getByRole("button", { name: /^Evaluate$|^評価する$/ }).count(),
      0,
    );
    assert.equal(await page.getByRole("figure").getByRole("button").count(), 0);
  }
  const denied = run(
    "evaluate",
    "--provider",
    key.provider,
    "--id",
    id,
    "--revision",
    "1",
    "--evaluator",
    localRubric.model,
  );
  assert.equal(denied.status, 1);
  assert.equal(denied.stdout, "");
  assert.deepEqual(readEvaluations(cache, root, key), []);
  assert.deepEqual(readFileSync(file), before);
});
