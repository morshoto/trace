import { childEnvironment } from "./child-environment.js";
import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import {
  shareReceiptSchema,
  type Key,
  type ShareReceipt,
} from "@trace-internal/sdk";
import type { Page } from "playwright";
import type { startWorker } from "./launcher.js";

const extensions = { html: "html", markdown: "md", mermaid: "mmd", png: "png" };
export type DestinationPicker = (
  format: keyof typeof extensions,
  signal: AbortSignal,
) => Promise<string | null>;
const run = promisify(execFile);

// Only fixed application strings enter the native dialog. No preview content,
// record identifier or browser-supplied path is passed to a system command.
export const chooseDestination: DestinationPicker = async (format, signal) => {
  const name = `discussion.${extensions[format]}`;
  let output: string;
  const options = {
    env: childEnvironment(),
    signal,
    encoding: "utf8" as const,
    windowsHide: true,
  };
  if (process.platform === "darwin") {
    output = (
      await run(
        "/usr/bin/osascript",
        [
          "-e",
          `try
return POSIX path of (choose file name default name "${name}")
on error number -128
return ""
end try`,
        ],
        options,
      )
    ).stdout;
  } else if (process.platform === "win32") {
    output = (
      await run(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-STA",
          "-Command",
          `[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); Add-Type -AssemblyName System.Windows.Forms; $dialog=New-Object Windows.Forms.SaveFileDialog; $dialog.FileName='${name}'; if($dialog.ShowDialog() -eq 'OK'){[Console]::WriteLine($dialog.FileName)}`,
        ],
        options,
      )
    ).stdout;
  } else {
    try {
      output = (
        await run(
          "zenity",
          ["--file-selection", "--save", `--filename=${name}`],
          options,
        )
      ).stdout;
    } catch (e) {
      if ((e as { code?: number }).code === 1) return null;
      throw Error("Dialog unavailable");
    }
  }
  return output.replace(/\r?\n$/, "") || null;
};

export async function bindSaveDialog(
  page: Page,
  worker: Awaited<ReturnType<typeof startWorker>>,
  pick: DestinationPicker,
) {
  let pending: AbortController | undefined;
  const cancel = () => pending?.abort();
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) cancel();
  });
  page.on("close", cancel);
  const denied = { ok: false, error: "denied" } as const;
  await page.exposeBinding(
    "traceWrite",
    async ({ frame }, key: Key, input: ShareReceipt) => {
      if (
        frame !== page.mainFrame() ||
        frame.url().split("#")[0] !== "https://trace.invalid/" ||
        pending
      )
        return denied;
      const controller = new AbortController();
      pending = controller;
      const { signal } = controller;
      try {
        const receipt = shareReceiptSchema.parse(input);
        if (
          receipt.format === "presentation" ||
          !(await worker.file({ key, receipt })).ok ||
          signal.aborted
        )
          return denied;
        const destination = await pick(receipt.format, signal);
        if (signal.aborted || destination === null)
          return { ok: true, value: "cancelled" };
        if (
          !isAbsolute(destination) ||
          !(await worker.file({ key, receipt, destination })).ok
        )
          return denied;
        return { ok: true, value: "saved" };
      } catch {
        return denied;
      } finally {
        pending = undefined;
      }
    },
  );
  return cancel;
}
