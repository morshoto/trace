import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generate, replay, cases } from "./replay.mjs";
const expected = {
  normal: 3,
  debugging: 4,
  architecture: 3,
  research: 3,
  agents: 5,
  large: 1000,
  incomplete: 4,
  sensitive: 3,
  empty: 0,
  pending: 3,
  error: 3,
  insufficient: 1,
};
test("two generations match frozen bytes, sizes, IDs and order", (t) => {
  const root = mkdtempSync(join(tmpdir(), "trace-"));
  t.after(() => rmSync(root, { recursive: true }));
  const a = join(root, "one"),
    b = join(root, "two");
  const manifest = generate(a);
  assert.deepEqual(manifest, generate(b));
  assert.deepEqual(
    manifest,
    JSON.parse(
      readFileSync(
        new URL("../../fixtures/synthetic/v1/manifest.json", import.meta.url),
      ),
    ),
  );
  assert.deepEqual(cases, expected);
  assert.equal(manifest.length, 24);
  for (const entry of manifest) {
    const { provider, name, file } = entry;
    const bytes = readFileSync(join(a, file));
    assert.deepEqual(bytes, readFileSync(join(b, file)));
    assert.equal(bytes.length, entry.bytes);
    const result = replay(provider, bytes.toString());
    assert.equal(result.id, provider + "-" + name);
    assert.equal(result.events.length, expected[name]);
    assert.deepEqual(
      result.events.map((e) => e.order),
      Array.from({ length: expected[name] }, (_, i) => i),
    );
    assert.deepEqual(
      result.events.map((e) => e.id),
      replay(provider, readFileSync(join(b, file), "utf8")).events.map(
        (e) => e.id,
      ),
    );
    if (name === "incomplete")
      assert.equal(result.events.at(-1).reason, "partial");
    if (name === "agents")
      assert.ok(
        result.events.some((e) => e.source.agent && e.speaker === "context"),
      );
    if (name === "sensitive") assert.match(bytes.toString(), /FAKE_PRIVATE_A/);
    if (name === "debugging")
      assert.equal(result.events.at(-1).speaker, "tool");
  }
  assert.throws(() => generate(a), /EEXIST/);
});
test("reject unsupported envelopes and embedded malformed records", () => {
  assert.throws(() => replay("codex", "{}"));
  assert.throws(() => replay("claude", "not json\n{}"));
});
