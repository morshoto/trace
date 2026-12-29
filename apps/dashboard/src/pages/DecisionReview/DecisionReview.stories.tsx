import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { decisionsExample } from "../../../qa/decision-example.js";
import { DecisionReview } from "./index.js";

const value = decisionsExample();
const meta = {
  title: "Pages/DecisionReview",
  component: DecisionReview,
  tags: ["autodocs"],
  parameters: {
    route: "review",
    local: true,
    docs: {
      description: {
        component:
          "Review one session revision. Recorded choices and replies remain separate from inferred outcomes and observed checks. Escape returns to the selected session.",
      },
    },
  },
  args: {
    sessionKey: value.key,
    load: async () => ({ ok: true, value }),
    back: fn(),
    onEvidence: fn(),
  },
  argTypes: {
    sessionKey: { control: false },
    load: { control: false },
    back: { control: false },
    onEvidence: { control: false },
  },
} satisfies Meta<typeof DecisionReview>;
export default meta;
type Story = StoryObj<typeof DecisionReview>;
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("article", { name: "When?" }),
    ).toBeVisible();
  },
};
export const Ambiguous: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /Where/ }));
    await expect(canvas.getByRole("article", { name: "Where?" })).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: /Original response 1|元の回答 1/ }),
    );
    await expect(args.onEvidence).toHaveBeenCalledWith(
      value.items[1].responses[0],
    );
  },
};
export const Outcomes: Story = {
  args: {
    load: async () => ({ ok: true, value: decisionsExample("outcomes") }),
  },
};
export const LongProposal: Story = {
  args: { load: async () => ({ ok: true, value: decisionsExample("long") }) },
};
export const Empty: Story = {
  args: { load: async () => ({ ok: true, value: { ...value, items: [] } }) },
};
export const Loading: Story = {
  args: { load: () => new Promise(() => {}) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent(
      /Loading decisions|判断を読み込み中/,
    );
    await expect(canvas.queryByRole("article")).toBeNull();
  },
};
export const MissingEvidence: Story = {
  args: { load: async () => ({ ok: false, error: "missing" }) },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      /Decision evidence is unavailable|判断の根拠を表示できません/,
    );
    await expect(canvas.queryByRole("article")).toBeNull();
  },
};
export const Japanese: Story = { globals: { locale: "ja" } };

export const Lifecycle: Story = {
  args: {
    load: async () => ({ ok: true, value: decisionsExample("lifecycle") }),
  },
};
