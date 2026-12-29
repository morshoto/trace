import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import {
  agendaExample,
  decisionsExample,
} from "../../../qa/decision-example.js";
import { DecisionReview } from "./index.js";

import type { CorrectionOverlay } from "@trace-internal/sdk";
import { useMemo } from "react";
import type { LoadReview, SaveCorrection } from "../../review.js";
const value = decisionsExample();
const text = "Keep the afternoon free. 午後の予定を確認";
const entry = { decisionId: value.items[0].id, text };
function changes(revision: number): CorrectionOverlay {
  return {
    key: value.key,
    scope: "a".repeat(64),
    revision,
    entries:
      revision === 0
        ? []
        : revision === 1
          ? [entry]
          : [{ ...entry, excluded: true }],
  };
}
const snapshot = (revision: number) => async () => ({
  ok: true as const,
  value: { ...value, overlay: changes(revision) },
});
function previewSave(load: LoadReview): SaveCorrection {
  type Entry = CorrectionOverlay["entries"][number];
  const history = new Map<string, Entry[]>();
  let initialized = false;
  return async (key, edit) => {
    if (!initialized) {
      const initial = await load(key);
      if (initial.ok)
        for (const e of initial.value.overlay?.entries ?? []) {
          const stack: Entry[] = [];
          if (e.text) stack.push({ decisionId: e.decisionId, text: e.text });
          if (e.excluded) stack.push(e);
          history.set(e.decisionId, stack);
        }
      initialized = true;
    }
    const id = edit.decisionId;
    const stack = history.get(id) ?? [];
    if (edit.op === "undo") stack.pop();
    else if (edit.op === "exclude")
      stack.push({ ...stack.at(-1), decisionId: id, excluded: true });
    else stack.push({ decisionId: id, text: edit.text });
    history.set(id, stack);
    return {
      ok: true,
      value: {
        key,
        scope: edit.scope,
        revision: edit.expectedRevision + 1,
        entries: [...history.values()].flatMap((s) => s.slice(-1)),
      },
    };
  };
}
const meta = {
  title: "Pages/DecisionReview",
  component: DecisionReview,
  render: function ReviewCanvas(args) {
    const preview = useMemo(() => previewSave(args.load), [args.load]);
    return <DecisionReview {...args} save={args.save ?? preview} />;
  },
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
    load: snapshot(0),
    briefing: async (_, selection) => ({
      ok: true,
      value: agendaExample(
        selection?.decisionIds ?? [],
        selection?.correctionRevision,
      ),
    }),
    onAgenda: fn(),
    back: fn(),
    onEvidence: fn(),
  },
  argTypes: {
    sessionKey: { control: false },
    load: { control: false },
    briefing: { control: false },
    onAgenda: { control: false },
    back: { control: false },
    save: { control: false },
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

export const Corrected: Story = { args: { load: snapshot(1) } };
export const Excluded: Story = { args: { load: snapshot(2) } };
export const EditRationale: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: /Edit rationale|理由を編集/ }),
    );
    const textarea = await canvas.findByRole("textbox");
    await expect(textarea).toHaveFocus();
    await userEvent.type(textarea, text);
    await userEvent.click(
      canvas.getByRole("button", { name: /Save correction|修正を保存/ }),
    );
    await expect(await canvas.findByText(text)).toBeVisible();
  },
};
export const StaleCorrection: Story = {
  args: { save: async () => ({ ok: false, error: "conflict" }) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", {
        name: /Exclude from selection|選択対象から除外/,
      }),
    );
    await expect(await canvas.findByRole("alert")).toBeVisible();
  },
};

export const UndoExclusion: Story = {
  args: { load: snapshot(2) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", {
        name: /Undo last change|直前の変更を元に戻す/,
      }),
    );
    await expect(
      await canvas.findByRole("button", { name: /Edit rationale|理由を編集/ }),
    ).toHaveFocus();
    await expect(canvas.getByText(text)).toBeVisible();
  },
};

export const SelectedTopics: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("checkbox"));
    await expect(await canvas.findByText("Open proposal 1")).toBeVisible();
    (document.activeElement as HTMLElement)?.blur();
  },
};
export const PendingTopics: Story = {
  args: { briefing: () => new Promise(() => {}) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("checkbox"));
    await expect(await canvas.findByRole("status")).toBeVisible();
  },
};
export const UnavailableTopics: Story = {
  args: { briefing: async () => ({ ok: false, error: "missing" }) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("checkbox"));
    await expect(await canvas.findByRole("alert")).toBeVisible();
  },
};

export const AgendaHandoff: Story = {
  args: { onAgenda: fn() },
  play: async ({ canvas, args, userEvent }) => {
    await userEvent.click(await canvas.findByRole("checkbox"));
    const trigger = await canvas.findByRole("button", {
      name: /Open 1on1|1on1を開く/,
    });
    await userEvent.click(trigger);
    await expect(args.onAgenda).toHaveBeenCalledWith(agendaExample());
    await expect(trigger).toHaveFocus();
  },
};
