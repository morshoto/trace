import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { agendaExample } from "../../../qa/decision-example.js";
import { OneOnOne } from "./index.js";
const draft = agendaExample();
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
          "Private suggestions for the current selection. Return to Decision Review to change the selection.",
      },
    },
  },
  args: { draft, back: fn() },
  argTypes: {
    draft: {
      control: "object",
      description: "Invented session and ordered private topics.",
    },
    back: { control: false },
  },
} satisfies Meta<typeof OneOnOne>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("heading", { name: "Open proposal 1" }),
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
