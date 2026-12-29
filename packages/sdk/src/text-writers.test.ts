// @vitest-environment jsdom
import { markdownLiteral } from "./text-writers.js";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseFlowchart } from "@mermaid-js/diagram-flowchart/language";
import { marked } from "marked";
import { test, expect, onTestFinished } from "vitest";
import {
  createShareGate,
  renderMarkdown,
  renderMermaid,
  syncSessions,
  readBriefing,
  editBriefing,
  type ApprovedShare,
} from "./index.js";

const key = { provider: "codex", id: "harbor", revision: 2 } as const;
const allowed = [
  { topic: "再検討。 「公平？」 (一)", question: "1. What's next?" },
  { topic: "www.example.invalid", question: "- Does this create a list?" },
  { topic: "再".repeat(240), question: "---" },
  { topic: "[redacted]", question: "Which question?" },
];
async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "trace-writers-"));
  const root = join(dir, "input"),
    cache = join(dir, "cache");
  mkdirSync(root);
  const src = join(
    import.meta.dirname,
    "../../../fixtures/synthetic/v3/codex-log.jsonl",
  );
  const file = join(root, "codex-a.jsonl");
  copyFileSync(src, file);
  onTestFinished(() => {
    try {
      expect(readFileSync(file)).toEqual(readFileSync(src));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  syncSessions(cache, root, () => {});
  const { draft, generation } = await readBriefing(cache, root, key);
  await editBriefing(cache, root, key, {
    op: "save",
    scope: draft.scope,
    correctionRevision: draft.correctionRevision,
    generation,
    memo: "OMIT MEMO",
    items: [
      {
        decisionId: "d_line5_0",
        topic: "Excluded text",
        question: "Omitted question?",
      },
    ],
  });
  const gate = createShareGate(cache, root);
  const choices = await gate.options(key);
  async function consent(format: "markdown" | "mermaid", items = allowed) {
    const selection = {
      format,
      items: items.map(({ topic, question }, i) => ({
        token: choices[3 - i].token,
        topic,
        ...(format === "markdown" ? { question } : {}),
      })),
    };
    const preview = await gate.preview(key, selection);
    return gate.approve(key, preview);
  }
  return { gate, consent, choices };
}
test("editable Markdown parses as exact ordered headings and questions without markup or autolinks", async () => {
  const { gate, consent } = await setup();
  const receipt = await consent("markdown");
  const text = await gate.render(key, receipt, "markdown", renderMarkdown);
  const html = marked.parse(text, { async: false });
  const doc = new DOMParser().parseFromString(html, "text/html");
  expect(
    Array.from(doc.body.querySelectorAll("*"), (e) => [
      e.tagName,
      e.textContent,
    ]),
  ).toEqual(
    allowed.flatMap(({ topic, question }) => [
      ["H2", topic],
      ["P", question],
    ]),
  );
  expect(text).not.toMatch(/OMIT|Omitted|Excluded|harbor|line5|trace:|午後/);
  expect(await gate.render(key, receipt, "markdown", renderMarkdown)).toEqual(
    text,
  );
});
test("Mermaid parses quoted labels, deterministic IDs and no links or inferred branches", async () => {
  const { gate, consent } = await setup();
  for (const items of [
    allowed,
    [{ topic: "end", question: "Missing branch?" }],
  ]) {
    const receipt = await consent("mermaid", items);
    const text = await gate.render(key, receipt, "mermaid", renderMermaid);
    const { diagnostics, model } = parseFlowchart(text);
    expect(diagnostics).toEqual([]);
    expect(model.vertices.map(({ id, text }) => [id, text])).toEqual(
      items.map(({ topic }, i) => [`n${i + 1}`, topic]),
    );
    expect(model.edges).toEqual([]);
    expect(model.callbacks).toEqual([]);
    expect(model.links).toEqual([]);
    expect(text).not.toMatch(/OMIT|Omitted|Excluded|harbor|line5|trace:|午後/);
    for (const { question } of items) expect(text).not.toContain(question);
  }
});
test("shape-only, mismatched and revoked grants cannot produce either text output", async () => {
  const { gate, consent } = await setup();
  const fake = { version: 1, items: allowed };
  await expect(
    renderMarkdown(fake as unknown as ApprovedShare<"markdown">),
  ).rejects.toThrow();
  await expect(
    renderMermaid(fake as unknown as ApprovedShare<"mermaid">),
  ).rejects.toThrow();
  const receipt = await consent("markdown");
  await expect(
    gate.render(key, receipt, "markdown", (s) =>
      renderMermaid(s as unknown as ApprovedShare<"mermaid">),
    ),
  ).rejects.toThrow();
  gate.revoke();
  await expect(
    gate.render(key, receipt, "markdown", renderMarkdown),
  ).rejects.toThrow();
  const diagram = await consent("mermaid");
  gate.revoke();
  await expect(
    gate.render(key, diagram, "mermaid", renderMermaid),
  ).rejects.toThrow();
});
test("reject markup and Mermaid directive syntax before writer invocation", async () => {
  const { gate, choices } = await setup();
  for (const topic of [
    "<b>markup",
    'end"] --> n2["Injected',
    "%%{init: unsafe}%%",
    "[click](file)",
  ]) {
    await expect(
      gate.preview(key, {
        format: "mermaid",
        items: [{ token: choices[0].token, topic }],
      }),
    ).rejects.toThrow();
  }
});

test("the literal formatter handles backslashes independently of upstream masking", () => {
  for (const text of ["\\[redacted]", "\\\\", "A\\B", "text\\"]) {
    const html = marked.parse(markdownLiteral(text), { async: false });
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.body.querySelector("p")?.textContent).toBe(text);
  }
});
