import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { NotFound } from "./index.js";

const meta = {
  title: "Pages/NotFound",
  component: NotFound,
  tags: ["autodocs"],
  parameters: {
    route: "missing",
    docs: {
      description: {
        component:
          "An unknown dashboard route offers a way back to Overview without displaying the original address.",
      },
    },
  },
  args: {},
  argTypes: {
    label: { control: "text", description: "Text of the recovery link." },
  },
} satisfies Meta<typeof NotFound>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, args }) => {
    await expect(
      canvas.getByRole("link", {
        name: args.label ?? /Return to overview|概要に戻る/,
      }),
    ).toHaveAttribute("href", "#overview");
  },
};
export const LongLabel: Story = {
  args: {
    label: "概要に戻って、セッションの一覧からもう一度確認したい会話を選択する",
  },
};

export const Japanese: Story = { globals: { locale: "ja" } };
