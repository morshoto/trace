import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";
import { exchange, harbor } from "../../../qa/exchange-example.js";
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

import { type HistoryCase, historyView } from "../../../qa/skill-example.js";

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

import { normalEvaluation } from "../../../qa/evaluation-example.js";

function evaluationStory(
  mode: "ready" | "complete" | "failed" | "pending",
  action?: "confirm" | "weights" | "run",
): Story {
  const { key, client } = normalEvaluation(mode);
  return {
    args: { sessionKey: key, evaluation: client },
    play: async ({ canvas }) => {
      const evaluate = await canvas.findByRole("button", {
        name: /^Evaluate$|^評価する$/,
      });
      if (action === "weights") {
        const field = canvas.getByRole("spinbutton", {
          name: /Decision-making/,
        });
        await userEvent.clear(field);
        await userEvent.type(field, "5");
        await userEvent.click(
          canvas.getByRole("button", { name: /Apply weights|重みを適用/ }),
        );
        await expect(
          await canvas.findByText("50%", { selector: "dd" }),
        ).toBeVisible();
      } else if (action) {
        if (action === "confirm")
          await userEvent.selectOptions(
            canvas.getByRole("combobox", {
              name: /^Profile$|^評価プロファイル$/,
            }),
            "team",
          );
        await userEvent.click(evaluate);
        await expect(await canvas.findByRole("dialog")).toBeVisible();
        if (action === "run") {
          await userEvent.click(
            canvas.getByRole("button", { name: /Run evaluation|評価を実行/ }),
          );
          if (mode === "failed")
            await expect(await canvas.findByRole("alert")).toBeVisible();
          else
            await expect(
              await canvas.findByRole("button", {
                name: /Cancel active evaluation|実行中の評価をキャンセル/,
              }),
            ).toBeVisible();
        }
      }
    },
  };
}
export const ProfileSelection = evaluationStory("ready");
export const ConfirmEvaluation = evaluationStory("ready", "confirm");
export const AppliedProfile = evaluationStory("complete");
export const Reweighted = evaluationStory("complete", "weights");
export const InProgress = evaluationStory("pending", "run");
export const FailedRerun = evaluationStory("failed", "run");

import { evaluationFixture } from "../../../qa/evaluation-example.js";

function scopeStory(
  mode: "partial" | "blocked" | "consent" | "disabled" | "experimental",
): Story {
  const { view, client } = evaluationFixture("ready");
  if (mode === "disabled") view.codex = false;
  if (mode === "experimental") {
    view.key = { ...view.key, provider: "claude" };
    view.reports = [];
  }
  if (mode === "blocked" || mode === "experimental") {
    view.choices = [];
    view.eligibility = {
      version: 1,
      key: view.key,
      tier: "view_only",
      reason: mode === "experimental" ? "version" : "ambiguous",
      eligible: 0,
      total: 2,
      excluded: mode === "experimental" ? { version: 2 } : { ambiguous: 2 },
    };
  }
  return {
    args: { sessionKey: view.key, evaluation: client },
    play: async ({ canvas }) => {
      if (mode === "blocked" || mode === "experimental") {
        if (mode === "experimental")
          await expect(
            await canvas.findByText(
              /Claude Code support is experimental|Claude Code は試験対応/,
            ),
          ).toBeVisible();
        await expect(
          await canvas.findByText(/^View only$|^閲覧のみ$/),
        ).toBeVisible();
        return;
      }
      await expect(
        await canvas.findByText(/Local rubric only|端末内の評価基準のみ/),
      ).toBeVisible();
      await expect(
        canvas.queryByRole("combobox", { name: /^Evaluator$|^評価方法$/ }),
      ).toBeNull();
      if (mode === "consent") {
        await userEvent.selectOptions(
          canvas.getByRole("combobox", {
            name: /^Profile$|^評価プロファイル$/,
          }),
          "team",
        );
        await userEvent.click(
          canvas.getByRole("button", { name: /^Evaluate$|^評価する$/ }),
        );
        await expect(await canvas.findByRole("dialog")).toHaveTextContent(
          "local-rubric-v1",
        );
      }
    },
  };
}
export const MixedEvidence = scopeStory("partial");
export const BlockedEvidence = scopeStory("blocked");
export const PrivatePreview = scopeStory("consent");
export const OfflineOnly = scopeStory("disabled");
export const ExperimentalProvider = scopeStory("experimental");

export const EmbeddedEmpty: Story = {
  ...ProfileSelection,
  args: { ...ProfileSelection.args, embedded: true },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("button", { name: /^Evaluate$|^評価する$/ }),
    ).toBeVisible();
    await expect(canvas.queryByRole("table")).toBeNull();
    await expect(canvas.queryByRole("meter")).toBeNull();
  },
};
export const EmbeddedEvidence: Story = {
  ...Zero,
  args: {
    ...Zero.args,
    embedded: true,
    log: undefined,
  },
  loaders: [
    async () => {
      const result = await exchange().detail(harbor);
      if (!result.ok || !result.value.log)
        throw Error("Synthetic session missing");
      return { log: result.value.log };
    },
  ],
  render: (args, { loaded }) => <SkillMap {...args} log={loaded.log} />,
  play: async ({ canvas }) => {
    const table = await canvas.findByRole("table");
    await expect(table).toHaveTextContent(
      /Evidence excerpts · 1|根拠の抜粋数 · 1/,
    );
    await expect(canvas.getByRole("meter")).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
  },
};
