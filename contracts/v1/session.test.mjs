import test from "node:test";
import assert from "node:assert/strict";
import { Session, normalize } from "./session.mjs";
import codex from "./examples/codex.json" with { type: "json" };
import claude from "./examples/claude.json" with { type: "json" };
import invalid from "./examples/invalid.json" with { type: "json" };
for (const example of [codex, claude]) {
  test(
    example.provider + " preserves resumed order, provenance and gaps",
    () => {
      const session = Session.parse(example);
      assert.deepEqual(
        session.events.map((e) => e.kind),
        ["message", "message", "tool", "gap"],
      );
      assert.equal(session.events[2].speaker, "tool");
      assert.equal(session.events[3].reason, "partial");
      assert.equal(session.events[1].source.segment, 2);
      assert.equal(session.events[0].usage, undefined);
    },
  );
}
test("foreign parent fails at its field", () => {
  const error = Session.safeParse(invalid).error;
  assert.deepEqual(error.issues[0].path, ["events", 1, "parent"]);
});
for (const [name, change] of Object.entries({
  version: (s) => (s.version = 2),
  duplicate: (s) => (s.events[1].id = s.events[0].id),
  order: (s) => (s.events[1].order = 0),
  tool: (s) => (s.events[2].speaker = "developer"),
  usage: (s) => (s.events[1].usage = { tokens: -1, scope: "message" }),
  raw: (s) => (s.raw = "secret"),
  future: (s) => (s.events[0].parent = s.events[1].id),
})) {
  test("reject " + name, () => {
    const s = structuredClone(codex);
    change(s);
    assert.throws(() => Session.parse(s));
  });
}
test("identical replay collapses, conflicting identity fails", () => {
  const s = structuredClone(claude);
  s.events.push(structuredClone(s.events[0]));
  assert.deepEqual(normalize(s), claude);
  s.events.at(-1).text = "conflict";
  assert.throws(() => normalize(s), /conflict/);
});

for (const example of [codex, claude]) {
  test(
    example.provider + " keeps child messages outside developer evidence",
    () => {
      const input = structuredClone(example);
      const message = input.events[1];
      message.source.agent = "child";
      assert.deepEqual(Session.safeParse(input).error.issues[0].path, [
        "events",
        1,
        "speaker",
      ]);
      for (const role of ["context", "assistant"]) {
        message.speaker = role;
        assert.doesNotThrow(() => Session.parse(input));
      }
    },
  );
}
test("provider identity includes agent and block, not normalized alias", () => {
  const input = structuredClone(claude);
  const alias = { ...structuredClone(input.events[0]), id: "alias", order: 4 };
  input.events.push(alias);
  assert.throws(() => Session.parse(input));
  alias.source.block = 1;
  assert.doesNotThrow(() => Session.parse(input));
  alias.source.block = 0;
  alias.source.agent = "other";
  assert.doesNotThrow(() => Session.parse(input));
});
