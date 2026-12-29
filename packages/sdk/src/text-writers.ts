import { assertApproved, type ApprovedShare } from "./share-gate.js";

// Share v1 already excludes raw markup, newlines and backslashes. Keep its
// remaining list markers, redaction brackets and GFM autolinks literal.
export function markdownLiteral(text: string) {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/^-/, "\\-")
    .replace(/^(\d{1,9})([.)])/, "$1\\$2")
    .replace(/(www)\./gi, "$1\\.")
    .replace(/[[\]]/g, "\\$&");
}

export async function renderMarkdown(share: ApprovedShare<"markdown">) {
  await assertApproved(share, "markdown");
  const text = share.items
    .map(
      ({ topic, question }) =>
        `## ${markdownLiteral(topic)}\n\n${markdownLiteral(question)}`,
    )
    .join("\n\n");
  return `${text}\n`;
}

export async function renderMermaid(share: ApprovedShare<"mermaid">) {
  await assertApproved(share, "mermaid");
  // Quoted labels preserve reserved words and punctuation. The approved
  // alphabet excludes double quotes. No branch data is available in Share v1.
  const nodes = share.items.map(({ topic }, i) => `  n${i + 1}["${topic}"]`);
  return ["flowchart TD", ...nodes, ""].join("\n");
}
