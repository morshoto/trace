import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("./dist/index.js", import.meta.url));
const fixture = new URL("../../fixtures/synthetic/profiles/", import.meta.url);
const yaml = readFileSync(new URL("team.yaml", fixture), "utf8");
function example(t) {
  const cwd = mkdtempSync(join(tmpdir(), "trace-team-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const root = join(cwd, "team");
  mkdirSync(root);
  const config = join(root, "team.yaml");
  const prompt = join(root, "rubric.md");
  copyFileSync(new URL("rubric.md", fixture), prompt);
  function run(source, args = ["--profile", config]) {
    writeFileSync(config, source);
    const result = spawnSync(
      process.execPath,
      [entry, "profile", ...args, "--json"],
      { cwd, env: { HOME: cwd }, encoding: "utf8" },
    );
    assert.ok(
      ![result.stdout, result.stderr].some(
        (s) => s.includes(cwd) || /OMIT_|rubric\.md|観察できる行動/.test(s),
      ),
    );
    return result;
  }
  return { root, prompt, run };
}
test("the built CLI loads the default or a multilingual team profile without echoing the prompt", (t) => {
  const { run, prompt } = example(t);
  const read = (...args) => {
    const r = run(...args);
    assert.equal(r.status, 0);
    assert.equal(r.stderr, "");
    return JSON.parse(r.stdout);
  };
  assert.equal(read(yaml, []).id, "trace-default");
  const initial = read(yaml);
  assert.equal(initial.label, "庭のレビュー");
  assert.equal(initial.version, "1.2.0");
  assert.deepEqual(
    initial.metrics.map((m) => [m.id, m.label, m.weight]),
    [
      ["validation", "検証 / Validation", 60],
      ["risk", "リスク", 40],
    ],
  );
  assert.match(initial.promptHash, /^[a-f0-9]{64}$/);
  assert.match(initial.configHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(
    read("# note\n" + yaml.replace("min: 0, max: 100", "max: 100, min: 0")),
    initial,
  );
  const reweighted = read(yaml.replace("weight: 60", "weight: 20"));
  assert.notEqual(reweighted.configHash, initial.configHash);
  assert.equal(reweighted.promptHash, initial.promptHash);
  writeFileSync(prompt, "OMIT_UPDATED");
  const changed = read(yaml);
  assert.equal(changed.configHash, initial.configHash);
  assert.notEqual(changed.promptHash, initial.promptHash);
});
test("invalid profiles fail with scoped diagnostics and no input fragments", (t) => {
  const { run } = example(t);
  for (const [source, expected] of [
    [yaml.replace("id: risk", "id: validation"), /duplicate.*metric/i],
    [
      yaml.replace("observed-weight", "OMIT_EXEC()"),
      /aggregation.*observed-weight/i,
    ],
    [yaml.replace("max: 100", "max: 0"), /scale/i],
    [yaml + "label: OMIT_DUPLICATE\n", /yaml/i],
    [yaml + "---\nlabel: OMIT_DOCUMENT\n", /yaml/i],
    [yaml.replace("庭のレビュー", "!custom OMIT_TAG"), /yaml/i],
    [
      yaml.replace("庭のレビュー", "&a OMIT_ANCHOR").replace("リスク", "*a"),
      /yaml/i,
    ],
    [yaml + "execute: OMIT_EXEC\n", /profile/i],
  ]) {
    const r = run(source);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, expected);
  }
});
test("a prompt must be a bounded regular Markdown file within the profile directory", (t) => {
  const { root, run, prompt } = example(t);
  writeFileSync(join(root, "..", "outside.md"), "OMIT_OUTSIDE");
  symlinkSync("../outside.md", join(root, "escape.md"));
  symlinkSync("..", join(root, "link"));
  linkSync(join(root, "..", "outside.md"), join(root, "hard.md"));
  mkdirSync(join(root, "folder.md"));
  writeFileSync(join(root, "oversize.md"), "x".repeat(200000));
  writeFileSync(join(root, "invalid.md"), Buffer.from([255]));
  for (const path of [
    "../outside.md",
    prompt,
    "escape.md",
    "link/outside.md",
    "hard.md",
    "folder.md",
    "oversize.md",
    "invalid.md",
    "missing.md",
    "team.yaml",
    "https://example.invalid/OMIT_.md",
  ]) {
    const r = run(yaml.replace("rubric.md", JSON.stringify(path)));
    assert.equal(r.status, 1);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /prompt/i);
  }
});
