import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { syncSessions } from "@trace-internal/sdk";
import { openDashboard } from "../dist/launcher.js";
test("connected partial pages retain order and reject replaced membership", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-partial-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const ids = Array.from(
    { length: 53 },
    (_, i) => "case" + String(i).padStart(2, "0"),
  );
  const file = (id) => join(root, "codex-" + id + ".jsonl");
  const write = (id) =>
    writeFileSync(
      file(id),
      JSON.stringify({
        type: "session_meta",
        payload: { id, cli_version: "synthetic-1" },
      }) + "\n",
    );
  ids.forEach(write);
  syncSessions(cache, root, () => {});
  rmSync(file(ids[26]));
  const app = await openDashboard(cache, root, true);
  t.after(() => app.close());
  const page = app.page;
  page.setDefaultTimeout(4000);
  await page.getByRole("link", { name: "Session Explorer" }).click();
  const rows = page.getByRole("list", { name: "Sessions" }).locator("strong");
  const next = page.getByRole("button", { name: "Next page" });
  const back = page.getByRole("button", { name: "Previous page" });
  const expected = ids.filter((_, i) => i !== 26);
  for (const i of [0, 1, 2]) {
    await rows
      .first()
      .filter({ hasText: expected[i * 25] })
      .waitFor();
    assert.deepEqual(
      await rows.allTextContents(),
      expected.slice(i * 25, i * 25 + 25),
    );
    if (i === 0 && (await back.isEnabled())) throw Error("unexpected previous");
    if (i === 2) break;
    await next.press("Enter");
  }
  await back.press("Enter");
  await rows.first().filter({ hasText: expected[25] }).waitFor();
  assert.deepEqual(await rows.allTextContents(), expected.slice(25, 50));
  write(ids[26]);
  rmSync(file(ids[0]));
  await next.press("Enter");
  await page.getByRole("button", { name: /restart/i }).waitFor();
});
