import type { Meta, StoryObj } from "@storybook/react-vite";
import { Presentation } from "./index.js";
const meta = {
  title: "Pages/Presentation",
  parameters: {
    route: "presentation",
    docs: {
      description: {
        component:
          "Isolated meeting window. Only the approved topics and questions appear. No real approval or browser window is created here.",
      },
    },
  },
  component: Presentation,
  tags: ["autodocs"],
  argTypes: { locale: { table: { disable: true } } },
  args: {
    locale: "en",
    projection: {
      version: 1,
      items: [
        {
          topic: "Open proposal 1",
          question: "What would help us assess this proposal?",
        },
      ],
    },
  },
  render: (args, { globals }) => (
    <Presentation {...args} locale={globals.locale === "ja" ? "ja" : "en"} />
  ),
} satisfies Meta<typeof Presentation>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Closed: Story = { args: { projection: undefined } };
export const Long: Story = {
  args: {
    projection: {
      version: 1,
      items: [
        {
          topic: "判断の根拠を確認する。".repeat(16),
          question: "What evidence would strengthen this check? "
            .repeat(5)
            .trim(),
        },
        { topic: "次の実験", question: "どの仮説を先に試しますか？" },
      ],
    },
  },
};
