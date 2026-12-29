import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

export const cli = fileURLToPath(
  new URL("../../apps/cli/dist/index.js", import.meta.url),
);
export const raw = (provider) =>
  readFileSync(
    new URL(
      "../../fixtures/synthetic/v1/" + provider + "-normal.jsonl",
      import.meta.url,
    ),
    "utf8",
  )
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
export const encode = (rows) =>
  rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
export function digest(root) {
  const hash = createHash("sha256");
  for (const file of readdirSync(root).sort())
    hash.update(file).update(readFileSync(join(root, file)));
  return hash.digest("hex");
}
export function run(cwd, entry, args, status = 0) {
  const result = spawnSync(
    process.execPath,
    ["--import", new URL("offline.mjs", import.meta.url).href, entry, ...args],
    { cwd, env: { HOME: cwd }, encoding: "utf8", timeout: 30000 },
  );
  if (
    result.status !== status ||
    result.stderr !== (status === 3 ? "warning: malformed\n" : "") ||
    result.stdout.includes(cwd) ||
    /SENTINEL|boundary|secret|\.jsonl|"(text|output|source)"/.test(
      result.stdout,
    )
  )
    throw Error("process check failed");
  return JSON.parse(result.stdout);
}
export function command(dir, op, status) {
  return run(
    dir,
    cli,
    [
      op,
      "--root",
      join(dir, "input"),
      "--cache",
      join(dir, ".trace"),
      "--json",
    ],
    status,
  );
}
