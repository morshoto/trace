import type { Key, ShareReceipt } from "@trace-internal/sdk";

type Picker = (options: {
  suggestedName: string;
}) => Promise<FileSystemFileHandle>;
const denied = { ok: false, error: "denied" } as const;
export function deliveries(
  post: (
    input: unknown,
  ) => Promise<{ ok: boolean; encoded?: string; url?: string }>,
  current: () => AbortSignal,
) {
  return {
    async traceWrite(key: Key, receipt: ShareReceipt) {
      if (receipt.format === "presentation") return denied;
      const signal = current();
      const name =
        "discussion." +
        { markdown: "md", mermaid: "mmd", png: "png", html: "html" }[
          receipt.format
        ];
      try {
        const picker = (window as Window & { showSaveFilePicker?: Picker })
          .showSaveFilePicker;
        const file = await picker?.call(window, { suggestedName: name });
        signal.throwIfAborted();
        const result = await post({ op: "download", key, receipt });
        signal.throwIfAborted();
        if (!result.ok || !result.encoded) return denied;
        const bytes = Uint8Array.from(atob(result.encoded), (c) =>
          c.charCodeAt(0),
        );
        if (file) {
          if ((await file.getFile()).size !== 0) return denied;
          signal.throwIfAborted();
          const stream = await file.createWritable();
          const cancel = () => void stream.abort().catch(() => {});
          signal.addEventListener("abort", cancel, { once: true });
          try {
            signal.throwIfAborted();
            await stream.write(bytes);
            signal.throwIfAborted();
            await stream.close();
          } catch {
            cancel();
            return denied;
          } finally {
            signal.removeEventListener("abort", cancel);
          }
          return { ok: true, value: "saved" } as const;
        }
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([bytes], { type: "application/octet-stream" }),
        );
        link.download = name;
        signal.throwIfAborted();
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        return { ok: true, value: "download" } as const;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return { ok: true, value: "cancelled" } as const;
        return denied;
      }
    },
    async tracePresent(
      key: Key,
      receipt: ShareReceipt,
      theme: string,
      locale: string,
    ) {
      const popup = window.open("about:blank", "_blank");
      if (!popup) return denied;
      // about:blank inherits a copy of the opener's storage, including the
      // private origin's credentials if this tab later navigates back there.
      popup.opener = null;
      try {
        popup.sessionStorage.removeItem("trace.launch");
      } catch {
        popup.close();
        return denied;
      }
      const result = await post({
        op: "presentation",
        key,
        receipt,
        locale,
        theme,
      });
      if (!result.ok || !result.url || popup.closed) {
        popup.close();
        return denied;
      }
      popup.location.replace(result.url);
      return { ok: true, value: "saved" } as const;
    },
  };
}
