import { readFileSync } from "node:fs";
import { codexReader, claudeReader } from "../../packages/sdk/dist/index.js";
import { privateDetail } from "../../contracts/v2/detail.mjs";
const [provider, id, revision] = process.argv.slice(2);
const { session, activity } = (
  provider === "codex" ? codexReader : claudeReader
).read(readFileSync("input/" + provider + "-normal.jsonl", "utf8"));
const result = privateDetail(
  { provider, id, revision: Number(revision) },
  { version: 1, session, decisions: [], corrections: [], runs: [] },
  activity,
);
if (!result.ok) process.exit(1);
const { key, events, capability } = result.value;
console.log(
  JSON.stringify({
    ...key,
    events: events.map(({ id, speaker, time }) => ({ id, speaker, time })),
    capability,
  }),
);
