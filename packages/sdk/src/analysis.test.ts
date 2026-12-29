import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, onTestFinished, vi } from "vitest";
import * as extractor from "./decisions.js";
import {
  analyzeSession,
  createSessionBrowser,
  resolveExcerpt,
  syncSessions,
} from "./index.js";
const key = { provider: "codex" as const, id: "harbor", revision: 2 };
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-analysis-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "source"),
    cache = join(dir, ".trace");
  mkdirSync(root);
  const src = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  const file = join(root, "codex-harbor.jsonl");
  writeFileSync(file, src);
  writeFileSync(
    join(root, "codex-second.jsonl"),
    src.replaceAll("harbor", "second"),
  );
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const entry = () =>
    join(
      cache,
      readdirSync(cache).find((n) => n.startsWith("analysis-")) ?? "missing",
    );
  return { src, root, cache, file, sync, entry };
}
test("reuse extraction while resolving scoped proposal, options and reply", async () => {
  const { root, cache, src, file } = setup();
  const extract = vi.spyOn(extractor, "analyzeDecisions");
  try {
    const fresh = await analyzeSession(cache, root, key);
    const cached = await analyzeSession(cache, root, key);
    expect(cached).toEqual({ ...fresh, cache: "hit" });
    expect(fresh.cache).toBe("miss");
    expect(extract).toHaveBeenCalledTimes(1);
    const read = await createSessionBrowser(cache, root).inspect(key);
    if (!read.ok || !read.value.log) throw Error("fixture");
    const log = read.value.log;
    const [d] = cached.decisions;
    expect(
      [d.proposal, ...d.options, d.responses[0].evidence].map(
        (s) => resolveExcerpt(log, s).text,
      ),
    ).toEqual(["When?", "Soon", "Later", "Later"]);
    expect(cached.verifications[0]).toMatchObject({
      key,
      decision: { id: d.id, proposal: d.proposal },
      checks: [],
    });
    expect(JSON.stringify(cached)).not.toMatch(/OMIT|Later|Check the dates/);
    expect(readFileSync(file, "utf8")).toBe(src);
  } finally {
    extract.mockRestore();
  }
});
test("refresh only changed source, even at same key and length", async () => {
  const { cache, root, file, src, sync } = setup();
  const second = { ...key, id: "second" };
  const first = await analyzeSession(cache, root, key);
  await analyzeSession(cache, root, second);
  writeFileSync(file, src.replaceAll("Later", "Early"));
  await expect(analyzeSession(cache, root, key)).rejects.toThrow();
  sync();
  const next = await analyzeSession(cache, root, key);
  expect(next.cache).toBe("miss");
  expect(next.provenance.source).not.toBe(first.provenance.source);
  expect((await analyzeSession(cache, root, second)).cache).toBe("hit");
  await expect(
    analyzeSession(cache, root, { ...key, revision: 1 }),
  ).rejects.toThrow();
});
test("bind correction and extractor revisions, preserve prior result on abort", async () => {
  const { cache, root, entry } = setup();
  const initial = await analyzeSession(cache, root, key);
  const file = entry(),
    before = readFileSync(file, "utf8");
  const controller = new AbortController();
  const pending = analyzeSession(cache, root, key, {
    correctionRevision: 1,
    signal: controller.signal,
  });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(readFileSync(file, "utf8")).toBe(before);
  expect((await analyzeSession(cache, root, key)).cache).toBe("hit");
  expect(
    (await analyzeSession(cache, root, key, { correctionRevision: 1 })).cache,
  ).toBe("miss");
  expect(
    (await analyzeSession(cache, root, key, { correctionRevision: 1 })).cache,
  ).toBe("hit");
  writeFileSync(file, before.replace(initial.provenance.extractor, "obsolete"));
  expect((await analyzeSession(cache, root, key)).cache).toBe("miss");
  await expect(
    analyzeSession(cache, root, key, { correctionRevision: -1 }),
  ).rejects.toThrow();
});
test("ignore damaged evidence and refuse linked cache entries", async () => {
  const { cache, root, file, src, entry } = setup();
  const first = await analyzeSession(cache, root, key);
  const path = entry();
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace(
      '"status":"choice"',
      '"status":"pending"',
    ),
  );
  expect(await analyzeSession(cache, root, key)).toEqual(first);
  rmSync(path);
  symlinkSync(file, path);
  await expect(analyzeSession(cache, root, key)).rejects.toThrow();
  expect(readFileSync(file, "utf8")).toBe(src);
});
