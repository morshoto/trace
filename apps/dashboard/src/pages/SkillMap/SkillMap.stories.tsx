import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { skillsExample } from "../../../qa/skill-example.js";
import { SkillMap } from "./index.js";

const meta = {
  title: "Pages/SkillMap",
  component: SkillMap,
  parameters: {
    route: "skills",
    local: true,
    docs: {
      description: {
        component:
          "Session-scoped skills. Synthetic scores and citations are read-only examples. Opening this view never evaluates a session.",
      },
    },
  },
  tags: ["autodocs"],
  args: { sessionKey: skillsExample().key, back: fn(), onEvidence: fn() },
  argTypes: {
    load: { control: false },
    log: { control: false },
    history: { control: false },
  },
} satisfies Meta<typeof SkillMap>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
function scored(mode: Parameters<typeof skillsExample>[0]): Story {
  const value = skillsExample(mode);
  return {
    args: { load: async () => ({ ok: true, value }) },
    play: async ({ canvas }) => {
      await expect(await canvas.findByRole("table")).toBeVisible();
      if (value.total === null)
        await expect(canvas.queryByRole("meter")).toBeNull();
      else
        await expect(canvas.getByRole("meter")).toHaveAttribute(
          "aria-valuenow",
          String(value.total),
        );
    },
  };
}
export const Partial = scored("partial");
export const Zero = scored("zero");
export const Insufficient = scored("missing");
export const LongLabel = scored("long");
export const Japanese: Story = { ...Partial, globals: { locale: "ja" } };
export const Loading: Story = { args: { load: () => new Promise(() => {}) } };
export const Stale: Story = {
  args: {
    sessionKey: { ...skillsExample().key, revision: 3 },
    load: async () => ({ ok: true, value: skillsExample() }),
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("alert")).toBeVisible();
  },
};
export const Unavailable: Story = {
  args: {
    load: async () => {
      throw Error();
    },
  },
};

import { type HistoryCase, historyView } from "../../../qa/history-example.js";

function historical(mode: HistoryCase): Story {
  const value = historyView(mode);
  return {
    args: { evaluation: async () => ({ ok: true, value }) },
    play: async ({ canvas }) => {
      await expect(
        await canvas.findByRole("region", {
          name: /Evaluation history|評価履歴/,
        }),
      ).toBeVisible();
    },
  };
}
export const History = historical("history");
export const ChangedPolicy = historical("changed-policy");
export const StaleHistory = historical("stale-history");
export const EmptyHistory = historical("empty-history");
