# Local Markdown and Mermaid writers

Call the writers only through the [Share gate](README.md#authorize-a-renderer).
Pass the exact key and receipt for the format the user just confirmed.
Each writer returns a UTF-8-ready JavaScript string, ending with one newline.
Wait for the gate before copying or writing the result.

```ts
const markdown = await gate.render(key, receipt, "markdown", renderMarkdown);
```

For a diagram, review a fresh selection with format `mermaid`, omit question
overrides and confirm the topic-only preview.

```ts
const diagram = await gate.render(key, diagramReceipt, "mermaid", renderMermaid);
```

Markdown uses a level-two heading for each topic and a paragraph for its
question. Both follow the reviewed order. The writer escapes list markers,
redaction brackets and automatic link syntax in the remaining Share v1
alphabet. Markup, directions to tools, private state and source links have no
dedicated fields. Human review is still necessary for sensitive prose.

Mermaid uses a top-down flowchart with local node IDs (`n1`, `n2`, …) in
selection order. The labels are the quoted approved topics. Share v1 carries
no evidence about relationships or branches, so the diagram has no edges.
A viewer controls the placement of independent nodes. No questions, source
identifiers or callbacks are included.

Run `pnpm exec vitest run packages/sdk/src/text-writers.test.ts` offline
after the frozen install. Tests use Marked, a DOM parser and Mermaid's official
flowchart parser as development tools. Neither parser ships in the writers.
