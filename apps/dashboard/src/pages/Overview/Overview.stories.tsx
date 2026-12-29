import { replayExample } from "../../../qa/replay-example.js";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within, userEvent } from "storybook/test";
import { Overview } from "./index.js";
import { demo } from "../../activity.js";

const meta = {
  title: "Pages/Overview",
  component: Overview,
  parameters: {
    layout: "fullscreen",
    route: "overview",
    docs: {
      description: {
        component:
          "Compare daily activity and open a private session. Unknown dates stay outside daily bars.",
      },
    },
  },
  tags: ["autodocs"],
  args: { samples: demo, local: false },
  argTypes: { samples: { control: "object" }, local: { control: "boolean" } },
} satisfies Meta<typeof Overview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Empty: Story = { args: { samples: [] } };
export const UnknownDates: Story = {
  args: { samples: [{ key: demo[0].key, events: [{ time: null }] }] },
};
export const Local: Story = { args: { local: true } };
export const SelectDay: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: "2026-06-01 UTC, 12 events" }),
    );
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "2026-06-01 · 12 events",
    );
  },
};
export const RecentReplay: Story = {
  parameters: { local: true },
  render: () => (
    <Overview
      local
      indexed={{
        ...replayExample,
        filters: {},
        change: () => {},
        open: () => {},
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: /shared/ }),
    );
    await userEvent.click(
      await canvas.findByRole("button", { name: /5 · unknown/ }),
    );
    await expect(canvas.getByRole("article")).toHaveTextContent(
      "Line 4 · Block 2",
    );
  },
};
