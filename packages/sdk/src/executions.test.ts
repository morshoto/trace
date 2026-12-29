import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { codexReader, legacyReplay, readReplay } from "./index.js";
import * as producer from "./executions.js";
const read = (file: string) =>
  readFileSync(
    new URL(`../../../fixtures/synthetic/v3/${file}`, import.meta.url),
    "utf8",
  );
const raw = read("codex-ledger.jsonl");
const golden = JSON.parse(read("executions.json"));
function ledger(input: string) {
  const record = codexReader.read(input);
  if (!record.ok) throw Error("fixture");
  const rows = input
    .trim()
    .split("\n")
    .map((s, i) => ({
      line: i + 1,
      segment: 1,
      raw: JSON.parse(s),
      supported: record.session.providerVersion === "synthetic-1",
      child: false,
    }));
  const executions = producer.executions({ ...record, rows });
  const base = legacyReplay(record.session, record.activity);
  return readReplay(base.key, { ...base, executions }).executions;
}
test("completed records supersede wrappers and repeated IDs once per revision", () => {
  const output = ledger(raw);
  expect(output).toEqual(golden);
  expect(JSON.stringify(output)).not.toMatch(
    /CANARY|private|\.md|secret|\/bin/,
  );
  expect(ledger(raw.replace("synthetic-1", "unreviewed"))).toBeNull();
});
test("only literal command positions contribute names and bounded references", () => {
  const inspect = (cmd: string) => producer.summarizeCommand(cmd);
  expect(inspect("git status | git diff && rg 'a; cat'").names).toEqual([
    "git",
    "rg",
  ]);
  expect(inspect("echo 'cat /skills/example/SKILL.md'").skills).toEqual([]);
  expect(inspect("cat '/fiction/skills/checked/SKILL.md'").skills).toEqual([
    { name: "checked", pattern: false },
  ]);
  for (const cmd of [
    "git $(cat hidden)",
    "git `rg secret`",
    "cat 'unclosed",
    "x".repeat(8193),
    "git;".repeat(200),
    "echo a # comment; git",
    "cat <<EOF\ngit\nEOF",
  ]) {
    expect(inspect(cmd)).toMatchObject({
      names: [],
      skills: [],
      match: "unknown",
    });
  }
});
