import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, vi } from "vitest";
import {
  syncSessions,
  readIndexedSessions,
  sessionStats,
  createSessionBrowser,
  codexReader,
  claudeReader,
} from "./index.js";

test("sync projects only changed records and warm pages never replay histories", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "project-"));
  onTestFinished(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  for (const name of ["v1/claude-normal.jsonl", "v3/codex-facets.jsonl"]) {
    writeFileSync(
      join(root, name.slice(3)),
      readFileSync(join("fixtures/synthetic", name)),
    );
  }
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const codex = vi.spyOn(codexReader, "read"),
    claude = vi.spyOn(claudeReader, "read");
  async function check() {
    const inputs = readIndexedSessions(cache, root);
    codex.mockClear();
    claude.mockClear();
    const browser = createSessionBrowser(cache, root);
    for (const filters of [
      {},
      { from: "2026-03-08" },
      { to: "2026-03-07" },
      { from: "2099-01-01" },
    ]) {
      const query = { ...filters, facets: true };
      const expected = sessionStats(inputs, query);
      const result = await browser.stats(query);
      if (!result.ok) throw Error(result.error);
      const { coverage, ...actual } = result.value;
      expect(actual).toEqual(expected);
      expect(coverage?.available).toBe(inputs.length);
    }
    const page = await browser.search({ facets: true, limit: 1 });
    if (!page.ok) throw Error();
    if (page.value.cursor)
      expect(
        await browser.search({
          facets: true,
          limit: 1,
          cursor: page.value.cursor,
        }),
      ).toMatchObject({ ok: true, value: { items: [{ provider: "codex" }] } });
    expect(
      await browser.search({ facets: true, limit: 1, hour: 5 }),
    ).toMatchObject({ ok: true });
    expect(codex).not.toHaveBeenCalled();
    expect(claude).not.toHaveBeenCalled();
  }
  await check();
  const file = join(root, "codex-facets.jsonl"),
    rotated = join(root, "codex-rotated.jsonl");
  renameSync(file, rotated);
  sync();
  expect(codex).not.toHaveBeenCalled();
  appendFileSync(
    rotated,
    '\n{"type":"event_msg","timestamp":"2026-03-10T00:00:00Z","payload":{"type":"user_message","message":"PRIVATE_SENTINEL"}}\n{',
  );
  sync();
  expect(codex).toHaveBeenCalledTimes(1);
  expect(claude).not.toHaveBeenCalled();
  await check();
  rmSync(join(root, "claude-normal.jsonl"));
  sync();
  await check();
  const path = join(cache, "index.json");
  const bytes = readFileSync(path, "utf8");
  expect(bytes).not.toMatch(/PRIVATE_SENTINEL|EXCLUDED/);
  rmSync(cache, { recursive: true });
  sync();
  expect(readFileSync(path, "utf8")).toBe(bytes);
  await check();
});
