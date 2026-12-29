import test from "node:test";
import assert from "node:assert/strict";
import { Briefing, Share, approve, project, serialize } from "./sharing.mjs";
import session from "./examples/codex.json" with { type: "json" };
import sample from "./examples/review.json" with { type: "json" };
import briefing from "./examples/briefing.json" with { type: "json" };
function setup() {
  const a = structuredClone({ ...sample, session }),
    b = structuredClone(a);
  a.session.events[0].text = "PRIVATE_A";
  b.session.id = "B";
  b.decisions[0].rationale = "OTHER_B";
  return { a, b, draft: structuredClone(briefing) };
}
for (const format of ["html", "markdown", "png", "mermaid", "presentation"]) {
  test(format + " isolates the entire AC5 payload", () => {
    const { a, b, draft } = setup();
    const approval = approve(a, draft);
    const result = serialize([b, a], draft, approval, format);
    assert.doesNotMatch(
      result,
      /PRIVATE_A|OTHER_B|events|runs|revisionId|provider|d1|e1/,
    );
    assert.match(result, /Bound the queue/);
    assert.equal(result.includes("What changes"), format !== "mermaid");
  });
}
test("draft cannot be serialized without explicit matching approval", () => {
  const { a, draft } = setup();
  assert.throws(() => project([a], draft, null));
  const approval = approve(a, draft);
  draft.items[0].question = "Changed?";
  assert.throws(() => project([a], draft, approval));
});
test("only approved redacted text crosses the boundary", () => {
  const { a, draft } = setup();
  a.decisions[0].rationale = "token=FAKE_SAMPLE";
  const result = project([a], draft, approve(a, draft));
  assert.equal(result.items[0].topic, "[redacted]");
  assert.throws(() => Share.parse({ ...result, history: [] }));
});
for (const [name, change] of Object.entries({
  empty: (_, d) => (d.items = []),
  foreign: (_, d) => (d.session = "B"),
  revision: (_, d) => d.revision++,
  cross: (_, d) => (d.items[0].session = "B"),
  unknown: (_, d) => (d.items[0].decision = "x"),
  raw: (_, d) => (d.rawLog = "text"),
  history: (_, d) => (d.history = []),
  path: (_, d) => (d.items[0].question = "See /private/example"),
  windows: (_, d) => (d.items[0].question = "C:\\private\\example"),
  relative: (_, d) => (d.items[0].question = "../private"),
  markup: (_, d) => (d.items[0].question = "<script>bad</script>"),
  excluded: (a) => a.corrections.push({ decision: "d1", action: "exclude" }),
})) {
  test("block " + name, () => {
    const { a, draft } = setup();
    change(a, draft);
    assert.throws(() => approve(a, draft));
  });
}
test("approval cannot be reused for different evidence", () => {
  const { a, draft } = setup(),
    approval = approve(a, draft);
  a.decisions[0].rationale = "Changed";
  assert.throws(() => project([a], draft, approval));
  assert.throws(() => Briefing.parse({ ...draft, private: true }));
});

test("private preview shows reviewed text without granting approval", async () => {
  const { preview } = await import("./sharing.mjs");
  const { a, draft } = setup();
  draft.items[0].topic = "token=FAKE_EXAMPLE";
  const proposed = preview(a, draft);
  assert.equal(proposed.status, "draft");
  assert.equal(proposed.items[0].topic, "[redacted]");
  assert.throws(() => Share.parse(proposed));
  assert.throws(() => project([a], draft, proposed));
  assert.deepEqual(
    project([a], draft, approve(a, draft)).items,
    proposed.items,
  );
});
