import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { openDashboard } from "../dist/launcher.js";
import { fixture } from "./overview-fixture.mjs";
export async function facetFixture(t, count = 1) {
  const { root, cache, close } = await fixture(t, true);
  await close();
  const source = readFileSync(
    new URL(
      "../../../fixtures/synthetic/v3/codex-facets.jsonl",
      import.meta.url,
    ),
    "utf8",
  );
  for (let i = 0; i < count; i++) {
    const text = i
      ? source
          .replace('"project"', `"project-${i}"`)
          .replace('"調査"', `"調査 ${i}"`)
          .replace("/EXCLUDED/team", "/OTHER/team")
      : source;
    writeFileSync(join(root, `codex-project-${i}.jsonl`), text);
  }
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url)),
      "sync",
      "--root",
      root,
      "--cache",
      cache,
      "--json",
    ],
    { env: { HOME: cache } },
  );
  assert.equal(result.status, 3);
  assert.equal(JSON.parse(result.stdout).count, count);
  const view = await openDashboard(cache, root, true);
  t.after(() => view.close());
  view.page.setDefaultTimeout(6000);
  return view.page;
}
