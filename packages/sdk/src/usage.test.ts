import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  codexReader,
  claudeReader,
  readReplay,
  sessionStats,
} from "./index.js";
const fixtures = JSON.parse(
  readFileSync(
    new URL("../../../fixtures/synthetic/v3/usage.json", import.meta.url),
    "utf8",
  ),
);
function inspect(records: unknown[], provider = "codex") {
  const result = (provider === "codex" ? codexReader : claudeReader).read(
    records.map((r) => JSON.stringify(r)).join("\n"),
  );
  if (!result.ok) throw Error(result.error);
  return result;
}
for (const { name, provider, records, expected } of fixtures) {
  test("revision-scoped usage: " + name, () => {
    const result = inspect(records, provider);
    expect(readReplay(result.session, result.log).usage).toEqual(expected);
    expect(JSON.stringify(result.log)).not.toContain("EXCLUDED");
    if (name === "cumulative")
      expect(sessionStats([result]).daily).toEqual([
        { date: "1970-01-01", events: 1, tokens: 9 },
        { date: "1970-01-02", events: 1, tokens: 1 },
      ]);
  });
}
const [header, assistant] = fixtures[1].records;
const record = (output_tokens: number) => ({
  type: "event_msg",
  payload: { type: "token_usage_record", usage: { output_tokens } },
});
test("partition 41 observations by index even with identical or missing times", () => {
  const rows = Array.from({ length: 41 }, (_, i) => record(i));
  const usage = inspect([header, ...rows]).log?.usage;
  expect(usage?.samples.length).toBe(41);
  expect(usage?.bins).toHaveLength(20);
  expect(usage?.bins.at(-1)).toEqual({ start: 38, end: 41, output: 117 });
  expect(usage?.output).toBe(820);
});
test("invalid counters and unsafe or missing models are never invented", () => {
  const rows = [
    header,
    { type: "turn_context", payload: { model: "/EXCLUDED/thing" } },
    assistant,
    record(-1),
    record(Number.MAX_SAFE_INTEGER + 1),
  ];
  const result = inspect(rows);
  expect(result.log?.usage).toMatchObject({
    coverage: "unknown",
    output: null,
    models: [{ event: "line2", model: null }],
  });
  expect(JSON.stringify(result.log)).not.toContain("EXCLUDED");
});
test("unmeasured turns reduce coverage without turning into zero samples", () => {
  const result = inspect([...fixtures[1].records, assistant]);
  expect(result.log?.usage).toMatchObject({ coverage: "partial", output: 4 });
  expect(result.log?.usage?.samples).toHaveLength(2);
});
