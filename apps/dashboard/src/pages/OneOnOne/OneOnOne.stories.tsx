import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { agendaExample } from "../../../qa/decision-example.js";
import { OneOnOne } from "./index.js";
const draft = agendaExample();
import type { BriefingState } from "@trace-internal/sdk";
import type { OneOnOneProps } from "./index.js";
type Client = NonNullable<OneOnOneProps["client"]>;
const blank: BriefingState = {
  draft: agendaExample([]),
  generation: 0,
  saved: false,
  needsReview: false,
  blocked: [],
  approvalKey: null,
};
const client: Client = {
  search: async () => ({
    ok: true,
    value: {
      items: [{ ...draft.key, count: 1, startedAt: null, lastActivity: null }],
      cursor: null,
      partial: false,
    },
  }),
  readBriefing: async () => ({ ok: true, value: blank }),
  editBriefing: async (key, edit) => {
    const saved = edit.op === "save";
    const rows = saved ? edit.items : [];
    const fresh = agendaExample(rows.map((item) => item.decisionId));
    return {
      ok: true,
      value: {
        ...blank,
        saved,
        generation: edit.generation + 1,
        approvalKey: rows.length ? "b".repeat(64) : null,
        draft: {
          ...fresh,
          key,
          memo: saved ? edit.memo : "",
          items: fresh.items.map((item, i) => ({ ...item, ...rows[i] })),
        },
      },
    };
  },
};
const meta = {
  title: "Pages/OneOnOne",
  component: OneOnOne,
  tags: ["autodocs"],
  parameters: {
    route: "oneOnOne",
    local: true,
    docs: {
      description: {
        component:
          "Edit selected topics or a private memo. Saving in this isolated example never shares text. The read-only story omits the draft client.",
      },
    },
  },
  args: { draft, back: fn(), client },
  argTypes: {
    draft: {
      control: "object",
      description: "Invented session and ordered private topics.",
    },
    back: { control: false },
    client: { control: false },
  },
} satisfies Meta<typeof OneOnOne>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByDisplayValue("Open proposal 1"),
    ).toBeVisible();
  },
};
export const SelectedOrder: Story = {
  args: { draft: agendaExample(["d_line5_2", "d_line5_0"]) },
};
export const LongQuestion: Story = {
  args: {
    draft: {
      ...draft,
      items: [
        {
          ...draft.items[0],
          question: "次のミーティングまでに確認したいことは何ですか？".repeat(
            12,
          ),
        },
      ],
    },
  },
};

export const ReadOnly: Story = { args: { client: undefined } };
export const ChooseSession: Story = {
  args: { draft: undefined, back: undefined },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("option", { name: /harbor/ }),
    ).toBeInTheDocument();
  },
};
export const MemoOnly: Story = {
  args: { draft: undefined, back: undefined },
  play: async ({ canvas, userEvent }) => {
    const option = await canvas.findByRole("option", { name: /harbor/ });
    await userEvent.selectOptions(
      option.closest("select") as HTMLSelectElement,
      option,
    );
    await expect(await canvas.findByRole("textbox")).toBeVisible();
    (document.activeElement as HTMLElement)?.blur();
  },
};
export const SavedMemo: Story = {
  ...MemoOnly,
  args: {
    ...MemoOnly.args,
    client: {
      ...client,
      readBriefing: async () => ({
        ok: true,
        value: {
          ...blank,
          saved: true,
          generation: 1,
          draft: {
            ...blank.draft,
            memo: "Review the rollout plan. 次回の確認事項",
          },
        },
      }),
    },
  },
};
export const Pending: Story = {
  args: { client: { ...client, readBriefing: () => new Promise(() => {}) } },
};
export const Unavailable: Story = {
  args: {
    client: {
      ...client,
      readBriefing: async () => ({ ok: false, error: "missing" }),
    },
  },
};
export const Excluded: Story = {
  args: {
    draft: undefined,
    back: undefined,
    client: {
      ...client,
      readBriefing: async () => ({
        ok: true,
        value: {
          ...blank,
          draft,
          saved: true,
          generation: 2,
          needsReview: true,
          blocked: [draft.items[0].decisionId],
        },
      }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    const option = await canvas.findByRole("option", { name: /harbor/ });
    await userEvent.selectOptions(
      option.closest("select") as HTMLSelectElement,
      option,
    );
    await expect(
      await canvas.findByDisplayValue("Open proposal 1"),
    ).toBeDisabled();
  },
};
export const Conflict: Story = {
  args: {
    client: {
      ...client,
      editBriefing: async () => ({ ok: false, error: "conflict" }),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", {
        name: /Save private agenda|議題を非公開で保存/,
      }),
    );
    await expect(await canvas.findByRole("alert")).toBeVisible();
  },
};
