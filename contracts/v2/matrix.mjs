import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { matrix, produce } from "../../packages/sdk/examples/v2.mjs";
import { read } from "../../apps/dashboard/examples/v2.mjs";
const providers = ["claude", "codex"];
const bytes = (provider) => JSON.stringify(matrix(provider), null, 2) + "\n";
export function generate(dir) {
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).length) throw Error("expected empty destination");
  for (const provider of providers)
    writeFileSync(join(dir, provider + ".json"), bytes(provider), {
      flag: "wx",
    });
}
export function validate(dir) {
  if (
    !isDeepStrictEqual(
      readdirSync(dir).sort(),
      providers.map((p) => p + ".json"),
    )
  )
    throw Error("matrix inventory");
  for (const provider of providers) {
    if (!isDeepStrictEqual(read(provider, dir), produce(provider)))
      throw Error("consumer mismatch");
    if (readFileSync(join(dir, provider + ".json"), "utf8") !== bytes(provider))
      throw Error("fixture drift");
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  generate(process.argv[2]);
