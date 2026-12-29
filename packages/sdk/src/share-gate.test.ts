import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, expect, onTestFinished, vi } from "vitest";
import {
  assertApproved,
  createShareGate,
  syncSessions,
  writeCorrection,
  readBriefing,
  editBriefing,
  type ShareFormat,
  type ApprovedShare,
} from "./index.js";

const key = { provider: "codex", id: "harbor", revision: 2 } as const;
const topic = "検証を続ける";
const question = "Which step comes next?";
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "trace-approval-"));
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const file = join(root, "codex-a.jsonl");
  const src = readFileSync(
    new URL("../../../fixtures/synthetic/v3/codex-log.jsonl", import.meta.url),
    "utf8",
  );
  writeFileSync(file, src);
  const sync = () => syncSessions(cache, root, () => {});
  sync();
  const gate = createShareGate(cache, root);
  async function prepare(format: ShareFormat = "html") {
    const [{ token }] = await gate.options(key);
    const selection = {
      format,
      items: [{ token, topic, ...(format === "mermaid" ? {} : { question }) }],
    };
    const preview = await gate.preview(key, selection);
    return { selection, preview };
  }
  return { root, cache, src, file, gate, prepare, sync };
}
test.each([
  "html",
  "markdown",
  "png",
  "mermaid",
  "presentation",
] as const)("only a live, frozen %s projection crosses the boundary", async (format) => {
  const { gate, prepare } = fixture();
  const { preview } = await prepare(format);
  const expected = {
    version: 1,
    items: [format === "mermaid" ? { topic } : { topic, question }],
  };
  expect(preview.projection).toEqual(expected);
  const receipt = await gate.approve(key, structuredClone(preview));
  expect(Object.keys(receipt).sort()).toEqual(["format", "id"]);
  let retained: ApprovedShare<typeof format> | undefined;
  const bytes = await gate.render(
    key,
    structuredClone(receipt),
    format,
    async (share) => {
      retained = share;
      await assertApproved(share, format);
      expect([share, share.items, ...share.items].every(Object.isFrozen)).toBe(
        true,
      );
      await expect(
        assertApproved(structuredClone(share), format),
      ).rejects.toThrow();
      await expect(
        assertApproved(share, format === "html" ? "png" : "html"),
      ).rejects.toThrow();
      return JSON.stringify(share);
    },
  );
  expect(JSON.parse(bytes)).toEqual(expected);
  await expect(assertApproved(retained, format)).rejects.toThrow();
  expect(await gate.render(key, receipt, format, JSON.stringify)).toBe(bytes);
  gate.revoke();
  const writer = vi.fn();
  await expect(gate.render(key, receipt, format, writer)).rejects.toThrow();
  expect(writer).not.toHaveBeenCalled();
});
test("a new preview invalidates its predecessor even when rendered prose matches", async () => {
  const { gate, prepare } = fixture();
  const { selection, preview } = await prepare();
  const receipt = await gate.approve(key, preview);
  const [{ token }, second] = await gate.options(key);
  expect(second.token).not.toBe(token);
  const next = await gate.preview(key, {
    ...selection,
    items: [{ token: second.token, topic, question }],
  });
  expect(next.projection).toEqual(preview.projection);
  await expect(
    gate.render(key, receipt, "html", JSON.stringify),
  ).rejects.toThrow();
  await expect(gate.approve(key, preview)).rejects.toThrow();
});
test("reject altered locale, extra private state, stale scope and guessed IDs", async () => {
  const { gate, prepare } = fixture();
  for (const patch of [
    { id: crypto.randomUUID() },
    { format: "png" },
    { memo: "OMIT" },
    { projection: { version: 1, items: [{ topic: "別", question }] } },
    { projection: { version: 1, items: [{ topic, question, path: "OMIT" }] } },
  ]) {
    const { preview } = await prepare();
    await expect(gate.approve(key, { ...preview, ...patch })).rejects.toThrow();
  }
  const { preview } = await prepare();
  await expect(
    gate.approve({ ...key, revision: 3 }, preview),
  ).rejects.toThrow();
});
test("only this gate, receipt, key and requested format can dispatch a writer", async () => {
  const { gate, prepare, cache, root } = fixture();
  const { preview } = await prepare();
  const receipt = await gate.approve(key, preview);
  const writer = vi.fn();
  for (const wrong of [
    undefined,
    preview,
    { ...receipt, private: "OMIT" },
    { ...receipt, id: crypto.randomUUID() },
    { ...receipt, format: "png" },
  ]) {
    await expect(gate.render(key, wrong, "html", writer)).rejects.toThrow();
  }
  await expect(
    gate.render({ ...key, id: "other" }, receipt, "html", writer),
  ).rejects.toThrow();
  await expect(gate.render(key, receipt, "png", writer)).rejects.toThrow();
  await expect(
    createShareGate(cache, root).render(key, receipt, "html", writer),
  ).rejects.toThrow();
  expect(writer).not.toHaveBeenCalled();
});
test("revoke dominates delayed preview, approval and writer completions", async () => {
  const { gate, prepare } = fixture();
  const { selection } = await prepare();
  const pending = gate.preview(key, selection);
  gate.revoke();
  await expect(pending).rejects.toThrow();
  const { preview } = await prepare();
  const approval = gate.approve(key, preview);
  gate.revoke();
  await expect(approval).rejects.toThrow();
  const { preview: current } = await prepare();
  const receipt = await gate.approve(key, current);
  let denied = false;
  const writer = vi.fn(async (share: ApprovedShare<"html">) => {
    gate.revoke();
    denied = await assertApproved(share, "html").then(
      () => false,
      () => true,
    );
    return "never release";
  });
  await expect(gate.render(key, receipt, "html", writer)).rejects.toThrow();
  expect(writer).toHaveBeenCalledOnce();
  expect(denied).toBe(true);
});
test.each([
  "source",
  "memo",
  "correction",
])("a %s change during rendering suppresses output", async (change) => {
  const { gate, prepare, src, file, cache, root } = fixture();
  const { preview } = await prepare();
  const receipt = await gate.approve(key, preview);
  const { draft, generation } = await readBriefing(cache, root, key);
  let denied = false;
  const writer = vi.fn(async (share: ApprovedShare<"html">) => {
    if (change === "source")
      writeFileSync(file, src.replace("harbor", "harboX"));
    if (change === "memo")
      await editBriefing(cache, root, key, {
        op: "save",
        scope: draft.scope,
        correctionRevision: draft.correctionRevision,
        generation,
        memo: "OMIT",
        items: [],
      });
    if (change === "correction")
      await writeCorrection(cache, root, key, {
        op: "exclude",
        scope: draft.scope,
        expectedRevision: 0,
        decisionId: "d_line5_0",
      });
    denied = await assertApproved(share, "html").then(
      () => false,
      () => true,
    );
    return "never release";
  });
  await expect(gate.render(key, receipt, "html", writer)).rejects.toThrow();
  expect(writer).toHaveBeenCalledOnce();
  expect(denied).toBe(true);
  const next = vi.fn();
  await expect(gate.render(key, receipt, "html", next)).rejects.toThrow();
  expect(next).not.toHaveBeenCalled();
});

test("a failed source refresh retires the receipt even after restoring the same bytes", async () => {
  const { gate, prepare, src, file } = fixture();
  const { preview } = await prepare();
  const receipt = await gate.approve(key, preview);
  writeFileSync(file, src.replace("harbor", "harboX"));
  const writer = vi.fn();
  await expect(gate.render(key, receipt, "html", writer)).rejects.toThrow();
  writeFileSync(file, src);
  await expect(gate.render(key, receipt, "html", writer)).rejects.toThrow();
  expect(writer).not.toHaveBeenCalled();
});

test("stale source blocks approval before dispatch", async () => {
  const { gate, prepare, src, file } = fixture();
  const { preview } = await prepare();
  writeFileSync(file, src.replace("harbor", "harboX"));
  await expect(gate.approve(key, preview)).rejects.toThrow();
  writeFileSync(file, src);
  await expect(gate.approve(key, preview)).rejects.toThrow();
});
