import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { openDashboard } from "../dist/launcher.js";
import { fixture } from "./overview-fixture.mjs";
export async function facetFixture(
  t,
  count = 1,
  activity = false,
  spreadDays = false,
  metadataOnly = false,
) {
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
    const input = activity
      ? text
          .replace('"output_tokens":0', '"output_tokens":' + (i + 1) * 120)
          .replace("01:31:00-04:00", "00:00:00Z")
          .replace("01:31:00-05:00", "23:00:00Z")
      : text;
    const day = new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
    writeFileSync(
      join(root, `codex-project-${i}.jsonl`),
      metadataOnly
        ? input.split("\n")[0] + "\n"
        : spreadDays
          ? input.replaceAll("2026-11-01", day)
          : input,
    );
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
  assert.equal(result.status, metadataOnly ? 0 : 3);
  assert.equal(JSON.parse(result.stdout).count, count);
  const view = await openDashboard(cache, root, true);
  t.after(() => view.close());
  view.page.setDefaultTimeout(6000);
  return view.page;
}
