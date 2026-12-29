import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within, userEvent } from "storybook/test";
import type { Scenario } from "../../scenarios.js";
import { SessionSample } from "./index.js";

declare const __SYNTHETIC_CASES__: Scenario[];
const rows = __SYNTHETIC_CASES__;
const meta = {
  title: "Pages/SessionSample",
  component: SessionSample,
  tags: ["autodocs"],
  parameters: {
    route: "session",
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Inspect one synthetic revision at a time. Displayed consent never authorizes a real action.",
      },
    },
  },
  args: { rows, initialName: "unevaluated" },
  argTypes: {
    rows: { control: false },
    wait: { control: false },
    initialName: {
      control: "select",
      options: [
        "",
        ...rows.filter((r) => r.provider === "codex").map((r) => r.name),
      ],
    },
  },
  render: (args) => <SessionSample key={args.initialName} {...args} />,
} satisfies Meta<typeof SessionSample>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Private: Story = { args: { initialName: "private" } };
export const Revoked: Story = { args: { initialName: "revoked" } };
export const ViewOnly: Story = { args: { initialName: "view_only" } };
export const Unavailable: Story = { args: { initialName: "conflict" } };
export const Empty: Story = { args: { initialName: "" } };
export const Loading: Story = {
  args: { wait: () => new Promise<void>(() => {}) },
};
export const ErrorState: Story = {
  args: {
    wait: async () => {
      throw Error("Synthetic failure");
    },
  },
};
export const ChangeScenario: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(
      canvas.getByLabelText(/Test scenario|テストシナリオ/),
      "revoked",
    );
    await expect(
      await canvas.findByText(/^(revoked|取り消し済み)$/, { selector: "dd" }),
    ).toBeVisible();
  },
};

export const Japanese: Story = { globals: { locale: "ja" } };
