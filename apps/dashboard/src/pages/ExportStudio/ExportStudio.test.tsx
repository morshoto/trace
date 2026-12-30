// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { LanguagePicker, LocaleProvider } from "../../locale.js";
import type { ShareClient } from "../../share.js";
import { ExportStudio } from "./index.js";

afterEach(cleanup);
const key = { provider: "codex", id: "harbor", revision: 2 } as const;
const choices = [
  { token: "a".repeat(64), topic: "境界の確認。", question: "What changed?" },
  { token: "b".repeat(64), topic: "Second", question: "OMIT_QUESTION" },
];
const button = (name: string) => screen.getByRole("button", { name });
const client: ShareClient = async (_, a) => {
  switch (a.type) {
    case "options":
      return { ok: true, value: { type: a.type, choices } };
    case "preview":
      return {
        ok: true,
        value: {
          type: a.type,
          preview: {
            id: "example",
            format: a.selection.format,
            projection: {
              version: 1,
              items: a.selection.items.map(({ topic, question }) => ({
                topic: topic?.startsWith("Bearer")
                  ? "[redacted]"
                  : (topic ?? ""),
                ...(question ? { question } : {}),
              })),
            },
          },
        },
      };
    case "approve":
      return {
        ok: true,
        value: {
          type: a.type,
          receipt: { format: a.preview.format, id: "receipt" },
        },
      };
    default:
      return { ok: true, value: { type: "revoke" } };
  }
};
function setup(share: ShareClient = client) {
  const write = vi.fn(async () => ({
      ok: true as const,
      value: "saved" as const,
    })),
    back = vi.fn();
  const user = userEvent.setup();
  const props = { sessionKey: key, share, write, back };
  const view = render(
    <LocaleProvider initial="en">
      <LanguagePicker />
      <ExportStudio {...props} />
    </LocaleProvider>,
  );
  return { write, back, user, props, view };
}
test("no automatic selection or write, inspect the exact masked projection and explicitly approve", async () => {
  const share = vi.fn(client);
  const { user, write } = setup(share);
  const [first] = await screen.findAllByRole("checkbox");
  expect((first as HTMLInputElement).checked).toBe(false);
  expect((button("Review preview") as HTMLButtonElement).disabled).toBe(true);
  await user.click(first);
  const field = screen.getByLabelText("Topic 1");
  await user.clear(field);
  await user.type(field, "Bearer synthetic");
  await user.click(button("Review preview"));
  const preview = await screen.findByRole("region", { name: "Export preview" });
  expect(preview.textContent).toContain("[redacted]");
  expect((field as HTMLTextAreaElement).value).toBe("[redacted]");
  expect(first.closest("label")?.textContent).not.toContain("Bearer");
  expect(preview.textContent).not.toMatch(/synthetic|OMIT|harbor/);
  expect(within(preview).getByText("What changed?")).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
  await user.click(button("Approve preview"));
  expect(share).toHaveBeenCalledWith(key, {
    type: "approve",
    preview: {
      id: "example",
      format: "html",
      projection: {
        version: 1,
        items: [{ topic: "[redacted]", question: "What changed?" }],
      },
    },
  });
  expect(write).not.toHaveBeenCalled();
  await user.click(button("Save file"));
  expect(write).toHaveBeenCalledWith(key, { id: "receipt", format: "html" });
});
test("selection, prose, locale and format invalidate approval and Mermaid omits questions", async () => {
  const share = vi.fn(client),
    { user } = setup(share);
  const [first, second] = await screen.findAllByRole("checkbox");
  await user.click(first);
  async function approve() {
    await user.click(button("Review preview"));
    await user.click(button("Approve preview"));
    expect(button("Save file")).toBeTruthy();
  }
  await approve();
  await user.click(second);
  expect(screen.queryByText("Save file")).toBeNull();
  await approve();
  await user.type(screen.getByLabelText("Topic 1"), "A");
  expect(screen.queryByText("Save file")).toBeNull();
  await approve();
  await user.selectOptions(screen.getByLabelText("Format"), "mermaid");
  expect(screen.queryByText("Save file")).toBeNull();
  expect(screen.queryByLabelText("Question 1")).toBeNull();
  await approve();
  expect(share).toHaveBeenCalledWith(key, {
    type: "preview",
    selection: {
      format: "mermaid",
      items: choices.map(({ token, topic }, i) => ({
        token,
        topic: topic + (i ? "" : "A"),
      })),
    },
  });
  await user.selectOptions(screen.getByLabelText("Language"), "ja");
  expect(screen.queryByText("ファイルを保存")).toBeNull();
  expect(
    (screen.getByLabelText("トピック 1") as HTMLTextAreaElement).value,
  ).toBe("境界の確認。A");
  expect(share).toHaveBeenLastCalledWith(key, { type: "revoke" });
});
test("a stale approval cannot be handed to a writer, Escape closes", async () => {
  const { user, write, back } = setup((k, a) =>
    a.type === "approve"
      ? Promise.resolve({ ok: false, error: "denied" })
      : client(k, a),
  );
  await user.click((await screen.findAllByRole("checkbox"))[0]);
  await user.click(button("Review preview"));
  await user.click(button("Approve preview"));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Save file")).toBeNull();
  await user.keyboard("{Escape}");
  expect(back).toHaveBeenCalledOnce();
  expect(write).not.toHaveBeenCalled();
});
test("switching sessions revokes pending consent and ignores the late preview", async () => {
  let finish = () => {};
  const share = vi.fn<ShareClient>((k, a) =>
    a.type === "preview"
      ? new Promise((resolve) => {
          finish = () => resolve(client(k, a));
        })
      : client(k, a),
  );
  const { user, view, props } = setup(share);
  await user.click((await screen.findAllByRole("checkbox"))[0]);
  await user.click(button("Review preview"));
  view.rerender(
    <LocaleProvider initial="en">
      <LanguagePicker />
      <ExportStudio {...props} sessionKey={{ ...key, id: "other" }} />
    </LocaleProvider>,
  );
  finish();
  await waitFor(() =>
    expect(share).toHaveBeenCalledWith(key, { type: "revoke" }),
  );
  expect(
    ((await screen.findAllByRole("checkbox"))[0] as HTMLInputElement).checked,
  ).toBe(false);
  expect(screen.queryByText("Approve preview")).toBeNull();
});

test("presentation uses its own approved receipt and never saves a file", async () => {
  const { user, write, props, view } = setup();
  const present = vi.fn(async () => ({
    ok: true as const,
    value: "saved" as const,
  }));
  view.rerender(
    <LocaleProvider initial="en">
      <ExportStudio {...props} present={present} />
    </LocaleProvider>,
  );
  await user.click((await screen.findAllByRole("checkbox"))[0]);
  await user.selectOptions(screen.getByLabelText("Format"), "presentation");
  await user.click(button("Review preview"));
  expect(screen.queryByText("Open presentation")).toBeNull();
  await user.click(button("Approve preview"));
  await user.click(
    await screen.findByRole("button", { name: "Open presentation" }),
  );
  expect(present).toHaveBeenCalledWith(key, {
    format: "presentation",
    id: "receipt",
  });
  expect(write).not.toHaveBeenCalled();
  await user.click(button("Revoke approval"));
  expect(screen.queryByText("Open presentation")).toBeNull();
});

test("a cancelled save can retry but a failed file write retires the receipt", async () => {
  const { user, view, props } = setup();
  const write = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, value: "download" })
    .mockResolvedValueOnce({ ok: true, value: "cancelled" })
    .mockResolvedValueOnce({ ok: false, error: "denied" });
  view.rerender(
    <LocaleProvider initial="en">
      <ExportStudio {...props} write={write} />
    </LocaleProvider>,
  );
  await user.click((await screen.findAllByRole("checkbox"))[0]);
  await user.click(button("Review preview"));
  await user.click(button("Approve preview"));
  await user.click(button("Save file"));
  expect(screen.getByText(/Download requested/)).toBeTruthy();
  expect(screen.queryByText("Save file")).toBeNull();
  await user.click(button("Revoke approval"));
  await user.click(button("Review preview"));
  await user.click(button("Approve preview"));
  await user.click(button("Save file"));
  expect(screen.getByText("Save cancelled. You can try again.")).toBeTruthy();
  expect(screen.queryByText("File saved")).toBeNull();
  await user.click(button("Save file"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "unused file name",
  );
  expect(document.activeElement === button("Review preview")).toBe(true);
  expect(screen.queryByText("Save file")).toBeNull();
});
