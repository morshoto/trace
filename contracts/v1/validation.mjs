import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { Dashboard, consume } from "./golden.mjs";
import { Share } from "./sharing.mjs";
import { cases } from "./replay.mjs";
import baseline from "./baseline.json" with { type: "json" };

function compare(actual, expected, path) {
  if (Object.is(actual, expected)) return;
  if (
    !actual ||
    !expected ||
    typeof actual !== "object" ||
    typeof expected !== "object" ||
    Array.isArray(actual) !== Array.isArray(expected)
  )
    throw Error(path + " differs from expected value");
  for (const key of new Set([...Object.keys(actual), ...Object.keys(expected)]))
    compare(actual[key], expected[key], path + "." + key);
}
function check(file, schema, expected) {
  let value;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw Error(file + " invalid JSON");
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw Error(
      file +
        ": " +
        [...issue.path, ...(issue.keys ?? [])].join(".") +
        " " +
        issue.code,
    );
  }
  compare(value, expected, file);
}
export function validate(root) {
  const dir = "fixtures/synthetic/v1";
  for (const path of readdirSync(join(root, dir), { recursive: true })) {
    const file = join(dir, path);
    if (path === "golden" && lstatSync(join(root, file)).isDirectory())
      continue;
    if (!Object.hasOwn(baseline, file) || !lstatSync(join(root, file)).isFile())
      throw Error(file + " unexpected output");
  }
  for (const provider of ["codex", "claude"])
    for (const name of Object.keys(cases)) {
      const id = provider + "-" + name;
      const prefix = join(root, dir, "golden", id);
      let pair;
      try {
        pair = consume(join(root, dir), provider, name);
      } catch {
        throw Error(id + ".jsonl invalid replay");
      }
      check(prefix + ".dashboard.json", Dashboard, pair.dashboard);
      check(prefix + ".share.json", Share.nullable(), pair.share);
    }
  for (const [file, digest] of Object.entries(baseline)) {
    const bytes = readFileSync(join(root, file));
    if (createHash("sha256").update(bytes).digest("hex") !== digest)
      throw Error(file + " differs from v1 baseline");
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  validate(".");
  console.log("Validated both providers and 24 dashboard/share pairs");
}
