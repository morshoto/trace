import { randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  linkSync,
  openSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  type createShareGate,
  type Key,
  renderHtml,
  renderMarkdown,
  renderMermaid,
  type ShareReceipt,
} from "@trace-internal/sdk";
import { renderPng } from "./png.js";

type Gate = ReturnType<typeof createShareGate>;
export type FileRequest = {
  key: Key;
  receipt: ShareReceipt;
  destination?: string;
  download?: boolean;
};

async function render(gate: Gate, key: Key, receipt: ShareReceipt) {
  switch (receipt.format) {
    case "html":
      return gate.render(key, receipt, "html", renderHtml);
    case "markdown":
      return gate.render(key, receipt, "markdown", renderMarkdown);
    case "mermaid":
      return gate.render(key, receipt, "mermaid", renderMermaid);
    case "png":
      return gate.render(key, receipt, "png", renderPng);
    default:
      throw Error("Unsupported file format");
  }
}

// Finish the gated render before creating anything. An exclusive link, unlike
// rename, cannot overwrite a destination created while the dialog was open.
export async function writeExport(
  gate: Gate,
  key: Key,
  receipt: ShareReceipt,
  destination: string,
) {
  const bytes = await render(gate, key, receipt);
  const stage = join(dirname(destination), `.trace-${randomUUID()}.tmp`);
  const fd = openSync(stage, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, bytes);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    linkSync(stage, destination);
  } finally {
    unlinkSync(stage);
  }
}

// The worker accepts this envelope only from the launcher, never dispatch().
export async function fileRequest(
  gate: Gate,
  { key, receipt, destination, download }: FileRequest,
) {
  try {
    if (receipt.format === "presentation") throw Error();
    if (download) {
      const bytes = await render(gate, key, receipt);
      gate.revoke();
      return {
        ok: true,
        encoded: Buffer.from(bytes).toString("base64"),
      } as const;
    }
    if (destination === undefined)
      await gate.render(key, receipt, receipt.format, () => undefined);
    else await writeExport(gate, key, receipt, destination);
    return { ok: true } as const;
  } catch {
    return { ok: false, error: "denied" } as const;
  }
}
