import { createHash } from "node:crypto";
import { assertApproved, type ApprovedShare } from "./share-gate.js";

// Only this fixed stylesheet is allowed to run in the standalone document.
// Keep the dashboard palette, without loading its bundle, assets or state.
const style = `
:root{color-scheme:light dark;--page:#fafaf9;--surface:white;--ink:#191c1b;--accent:#07644e;--line:#dce0de}
@media(prefers-color-scheme:dark){:root{--page:#171818;--surface:#202222;--ink:#f5f6f5;--accent:#78e2be;--line:#383e3c}}
body{margin:0;background:var(--page);color:var(--ink);font:100%/1.55 system-ui,sans-serif}
main{max-width:46rem;margin:auto;padding:clamp(1rem,4vw,3rem)}
h1{font-size:clamp(1.6rem,4vw,2rem);letter-spacing:-.035em;line-height:1.25;margin:0 0 1.5rem}
ol{padding:0;margin:0;list-style:decimal-leading-zero inside}
li{margin-bottom:1rem;padding:clamp(1rem,3vw,1.5rem);border:1px solid var(--line);border-radius:1rem;background:var(--surface);break-inside:avoid}
li::marker{color:var(--accent);font-weight:650;font-variant-numeric:tabular-nums}
h2,p{overflow-wrap:anywhere;white-space:pre-wrap}
h2{margin:.5rem 0 0;font-size:1.2rem;letter-spacing:-.015em;line-height:1.4}
p{margin:.375rem 0 0}
@media print{:root{color-scheme:light;--page:white;--surface:white;--ink:black;--accent:black;--line:#aaa}main{padding:0}}
`;
const hash = createHash("sha256").update(style).digest("base64");
function escapeText(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export async function renderHtml(
  share: ApprovedShare<"html">,
): Promise<Uint8Array> {
  await assertApproved(share, "html");
  const list = share.items
    .map(
      ({ topic, question }) =>
        `<li><h2 dir="auto">${escapeText(topic)}</h2><p dir="auto">${escapeText(question)}</p></li>`,
    )
    .join("\n");
  const document = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Discussion topics</title>
<style>${style}</style>
</head>
<body><main><h1>Discussion topics</h1>
<ol>
${list}
</ol>
</main></body></html>\n`;
  const bytes = new TextEncoder().encode(document);
  await assertApproved(share, "html");
  return bytes;
}
