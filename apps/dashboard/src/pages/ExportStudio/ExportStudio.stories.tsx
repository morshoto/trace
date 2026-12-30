import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";
import type { ShareClient } from "../../share.js";
import { ExportStudio } from "./index.js";

const choices = Array.from({ length: 4 }, (_, i) => ({
  token: String(i).repeat(64),
  topic: "Open proposal " + (i + 1),
  question: "What would help us assess this proposal?",
}));
const share: ShareClient = async (_, action) => {
  switch (action.type) {
    case "options":
      return { ok: true, value: { type: "options", choices } };
    case "preview":
      return {
        ok: true,
        value: {
          type: "preview",
          preview: {
            id: "draft",
            format: action.selection.format,
            projection: {
              version: 1,
              items: action.selection.items.map(({ topic, question }) => ({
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
          type: "approve",
          receipt: { id: "approved", format: action.preview.format },
        },
      };
    default:
      return { ok: true, value: { type: "revoke" } };
  }
};
const meta = {
  title: "Pages/ExportStudio",
  component: ExportStudio,
  tags: ["autodocs"],
  parameters: {
    route: "studio",
    local: true,
    docs: {
      description: {
        component:
          "Private review of selected topics. These synthetic interactions cannot authorize a real file or window.",
      },
    },
  },
  args: {
    sessionKey: { provider: "codex", id: "harbor", revision: 2 },
    share,
    back: fn(),
  },
  argTypes: {
    share: { control: false },
    write: { control: false },
    present: { control: false },
  },
} satisfies Meta<typeof ExportStudio>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Loading: Story = { args: { share: () => new Promise(() => {}) } };
export const Failed: Story = {
  args: { share: async () => ({ ok: false, error: "denied" }) },
};
export const Empty: Story = {
  args: {
    share: async () => ({ ok: true, value: { type: "options", choices: [] } }),
  },
};
function review(
  mode: "redacted" | "mermaid" | "approved" | "stale" | "presentation",
): Story {
  return {
    ...(mode === "stale"
      ? {
          args: {
            share: (key, action) =>
              action.type === "approve"
                ? Promise.resolve({ ok: false, error: "denied" })
                : share(key, action),
          },
        }
      : {}),
    play: async ({ canvas }) => {
      const [first] = await canvas.findAllByRole("checkbox");
      await userEvent.click(first);
      if (mode === "mermaid" || mode === "presentation")
        await userEvent.selectOptions(
          canvas.getByRole("combobox", { name: /^Format$|^形式$/ }),
          mode,
        );
      if (mode === "redacted") {
        const [field] = canvas.getAllByRole("textbox");
        await userEvent.clear(field);
        await userEvent.type(field, "Bearer SYNTHETIC");
      }
      await userEvent.click(
        canvas.getByRole("button", {
          name: /^Review preview$|^プレビューを確認$/,
        }),
      );
      const approve = await canvas.findByRole("button", {
        name: /^Approve preview$|^プレビューを承認$/,
      });
      if (mode === "approved" || mode === "stale" || mode === "presentation") {
        await userEvent.click(approve);
        await expect(
          mode === "stale"
            ? await canvas.findByRole("alert")
            : await canvas.findByRole("button", {
                name: /Revoke approval|承認を取り消す/,
              }),
        ).toBeVisible();
      }
    },
  };
}
export const Redacted = review("redacted");
export const Mermaid = review("mermaid");
export const Approved: Story = {
  ...review("approved"),
  args: { write: async () => ({ ok: true, value: "saved" }) },
};
export const Stale = review("stale");
export const Japanese: Story = {
  ...Approved,
  globals: { locale: "ja" },
};
export const PresentationReady: Story = {
  ...review("presentation"),
  args: { present: async () => ({ ok: true, value: "saved" }) },
};

function delivery(
  result: "saved" | "download" | "cancelled" | "denied",
): Story {
  const approved = review("approved");
  return {
    args: {
      write: async () =>
        result === "denied"
          ? { ok: false, error: "denied" }
          : { ok: true, value: result },
    },
    play: async (context) => {
      await approved.play?.(context);
      const { canvas } = context;
      await userEvent.click(
        await canvas.findByRole("button", {
          name: /^Save file$|^ファイルを保存$/,
        }),
      );
      const outcome =
        result === "denied"
          ? await canvas.findByRole("alert")
          : await canvas.findByText(
              result === "saved"
                ? /^File saved$|^ファイルを保存しました$/
                : result === "download"
                  ? /Download requested|ダウンロードをリクエスト/
                  : /Save cancelled|保存をキャンセル/,
            );
      await expect(outcome).toBeVisible();
    },
  };
}
export const Saved = delivery("saved");
export const Cancelled = delivery("cancelled");
export const SaveFailed = delivery("denied");

export const Download = delivery("download");
