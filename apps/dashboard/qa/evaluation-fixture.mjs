import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDashboard } from "../dist/launcher.js";
import { syncSessions } from "../../../packages/sdk/dist/index.js";

export const normal = { provider: "codex", id: "codex-normal", revision: 1 };
export async function evaluationSession(t, prepare) {
  const dir = mkdtempSync(join(tmpdir(), "trace-evaluation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  for (const name of ["codex-normal", "claude-normal"])
    copyFileSync(
      new URL(
        "../../../fixtures/synthetic/v1/" + name + ".jsonl",
        import.meta.url,
      ),
      join(root, name + ".jsonl"),
    );
  for (const name of ["team.yaml", "rubric.md"])
    copyFileSync(
      new URL("../../../fixtures/synthetic/profiles/" + name, import.meta.url),
      join(dir, name),
    );
  prepare?.(root);
  const profile = join(dir, "team.yaml");
  const result = syncSessions(cache, root, () => {});
  assert.equal(result.count, 2);
  const { page, close } = await openDashboard(cache, root, true, profile);
  t.after(close);
  page.setDefaultTimeout(7000);
  return { page, root, cache, profile, dir };
}
export async function enterMap(page) {
  await page.locator('nav a[href="#explorer"]').click();
  await page
    .getByRole("button", {
      name: /^(?:Untitled session|無題のセッション).*Codex/,
    })
    .click();
  await page
    .getByRole("button", { name: /^Skill Map$|^スキルマップ$/ })
    .click();
  await page
    .locator("main select:has(option[value=default])")
    .waitFor({ state: "attached" });
}
