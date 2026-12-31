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
test("interim shell responses and orphan results are not completions", () => {
  const append = (payload: object) =>
    raw.trim() + "\n" + JSON.stringify({ type: "response_item", payload });
  for (const payload of [
    {
      call_id: "f",
      type: "function_call_output",
      output: "Process running with session ID 31",
    },
    {
      call_id: "f",
      type: "function_call_output",
      status: "in_progress",
      output: "",
    },
    { call_id: "f", type: "function_call_output" },
    { call_id: "orphan", type: "function_call_output", output: "CANARY" },
  ])
    expect(ledger(append(payload))).toEqual(golden);
});
test("count one match per execution with observed and heuristic provenance", () => {
  const rows = ledger(
    raw +
      JSON.stringify({
        type: "event_msg",
        payload: {
          type: "exec_command_end",
          call_id: "argv",
          command: ["cat", "/fiction/skills/checked/SKILL.md"],
        },
      }),
  );
  expect(producer.commandCounts(rows)).toEqual([
    { name: "cat", count: 2, heuristic: 1 },
    { name: "git", count: 1, heuristic: 1 },
    { name: "rg", count: 1, heuristic: 1 },
  ]);
  expect(rows?.at(-1)?.skills).toEqual([{ name: "checked", pattern: false }]);
  expect(producer.commandCounts(null)).toBeNull();
  expect(producer.commandCounts([])).toEqual([]);
});

test("native command completions count once and exclude arguments and pending records", () => {
  const meta = {
    type: "session_meta",
    payload: { id: "orchard", cli_version: "0.169.1" },
  };
  const done = (id: string, status: string) => ({
    type: "event_msg",
    payload: {
      type: "item_completed",
      turn_id: "turn",
      item: {
        type: "CommandExecution",
        id,
        status,
        command: ["/bin/zsh", "-lc", "git status CANARY"],
        exit_code: status === "failed" ? 1 : 0,
        duration: { secs: 1, nanos: 0 },
      },
    },
  });
  const rows = [
    meta,
    done("a", "completed"),
    done("a", "completed"),
    done("b", "failed"),
    done("c", "in_progress"),
    {
      type: "event_msg",
      payload: {
        type: "exec_command_end",
        call_id: "a",
        command: ["git", "status"],
      },
    },
  ];
  const result = codexReader.read(
    rows.map((r) => JSON.stringify(r)).join("\n"),
  );
  if (!result.ok) throw Error("fixture");
  expect(result.log?.executions).toMatchObject([
    {
      kind: "shell",
      event: "line2",
      names: ["git"],
      exit: 0,
      durationMs: 1000,
    },
    { kind: "shell", event: "line4", names: ["git"], exit: 1 },
  ]);
  expect(JSON.stringify(result.log?.executions)).not.toContain("CANARY");
});
