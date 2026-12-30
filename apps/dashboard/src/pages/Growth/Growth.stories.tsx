import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import {
  example,
  emptyExample,
  flat,
  separated,
} from "../../../qa/growth-example.js";
import { replayExample } from "../../../qa/replay-example.js";
import { Growth, type GrowthProps } from "./index.js";

const defaults: GrowthProps = {
  load: async (query) => ({ ok: true, value: example(query) }),
  detail: replayExample.detail,
};
const meta = {
  title: "Pages/Growth",
  component: Growth,
  parameters: {
    local: true,
    route: "growth",
    docs: {
      description: {
        component:
          "Read period means for comparable evaluations and inspect each evaluated revision. Undated sessions stay separate.",
      },
    },
  },
  tags: ["autodocs"],
  args: defaults,
  argTypes: { load: { control: false }, detail: { control: false } },
} satisfies Meta<typeof Growth>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
function limited(count: number): GrowthProps["load"] {
  return async (query) => {
    const report = example(query);
    report.series[0].periods.length = count;
    return { ok: true, value: report };
  };
}
export const Single: Story = { args: { load: limited(1) } };
export const Undated: Story = { args: { load: limited(0) } };
export const Empty: Story = {
  args: {
    load: async () => ({
      ok: true,
      value: emptyExample(),
    }),
  },
};
export const Failed: Story = {
  args: { load: async () => ({ ok: false, error: "stale" }) },
};
export const Loading: Story = { args: { load: () => new Promise(() => {}) } };
export const Monthly: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(
      canvas.getByRole("combobox", { name: /^Period$|^集計期間$/ }),
      "month",
    );
    await expect(await canvas.findByText("43.75")).toBeVisible();
  },
};
export const Unscored: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(
      await canvas.findByRole("combobox", { name: /^Metric$|^評価項目$/ }),
      "review",
    );
    await expect(canvas.queryByRole("figure")).toBeNull();
  },
};
export const ReturnToGrowth: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = await canvas.findByRole("button", { name: /shared/ });
    await userEvent.click(trigger);
    await userEvent.click(
      await canvas.findByRole("button", { name: /Back to Growth|成長に戻る/ }),
    );
    await expect(trigger).toHaveFocus();
  },
};

export const MissingRevision: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: /alpha/ }));
    await expect(await canvas.findByRole("alert")).toBeVisible();
  },
};

export const Flat: Story = {
  args: { load: async () => ({ ok: true, value: flat() }) },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No change|変化なし/)).toBeVisible();
  },
};
export const Incompatible: Story = {
  args: { load: async () => ({ ok: true, value: separated() }) },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByText(/Not comparable|比較対象外/));
    await expect(
      canvas.getByRole("region", {
        name: /Comparison groups|比較グループの内訳/,
      }),
    ).toBeVisible();
  },
};
export const CoverageMask: Story = {
  args: { load: async () => ({ ok: true, value: separated(["coverage"]) }) },
};

export const ExportEntry: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: /shared/ }),
    );
    const trigger = await canvas.findByRole("button", {
      name: /^Export$|^エクスポート$/,
    });
    await expect(trigger).toBeVisible();
    trigger.focus();
    await expect(trigger).toHaveFocus();
  },
};

export const DifferentDestinations: Story = {
  args: { load: async () => ({ ok: true, value: separated(["destination"]) }) },
};
