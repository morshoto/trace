import { readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import baseline from "./baseline.json" with { type: "json" };
import { validate } from "./matrix.mjs";

export function verifyExchange(root) {
  try {
    validate(join(root, "fixtures/synthetic/v2"));
  } catch {
    throw Error("v2 matrix validation failed");
  }
  for (const [file, expected] of Object.entries(baseline)) {
    const path = join(root, file);
    if (
      !lstatSync(path).isFile() ||
      createHash("sha256").update(readFileSync(path)).digest("hex") !== expected
    )
      throw Error("v2 schema or output drift in " + file);
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  verifyExchange(".");
  console.log("Validated v2 synthetic exchange for 22 cases");
}
