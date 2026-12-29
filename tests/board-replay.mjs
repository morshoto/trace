import { Parser, Lexer, Evaluator, data } from "@actions/expressions";
import { parse } from "yaml";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const jobs = parse(
  readFileSync(new URL("./old.yml", import.meta.url), "utf8"),
).jobs;
const convert = (x) =>
  typeof x === "string"
    ? new data.StringData(x)
    : new data.Dictionary(
        ...Object.entries(x).map(([key, value]) => ({
          key,
          value: convert(value),
        })),
      );
for (const [event_name, action, name, source, enabled, expected] of [
  ["issues", "opened", "", "", "false", 0],
  ["issues", "labeled", "Status: Done", "", "false", 0],
  ["issues", "labeled", "unrelated", "", "false", -1],
  ["issues", "edited", "", "", "true", -1],
  ["workflow_dispatch", "", "", "issue", "false", 0],
  ["workflow_dispatch", "", "", "pull-request", "true", 1],
  ["workflow_dispatch", "", "", "pull-request", "false", -1],
  ["pull_request", "opened", "", "", "true", -1],
]) {
  const context = {
    github: { event_name, event: { action, label: { name } } },
    inputs: { source },
    vars: { ENABLE_PR_PROJECT_SYNC: enabled },
  };
  const matched = Object.values(jobs).map((job) => {
    const expr = new Parser(
      new Lexer(job.if).lex().tokens,
      Object.keys(context),
      [],
    ).parse();
    return (
      new Evaluator(expr, convert(context)).evaluate().coerceString() === "true"
    );
  });
  assert.deepEqual(matched, [expected === 0, expected === 1]);
  console.log(event_name, action, source, matched);
}
