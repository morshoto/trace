import type { Meta, StoryObj } from "@storybook/react-vite";
import type { SessionStats, StatsFilters } from "@trace-internal/sdk";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { replayExample } from "../../../qa/replay-example.js";
import { demo } from "../../activity.js";
import type { LocalClient } from "../../bridge.js";
import { Overview } from "./index.js";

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
  argTypes: {
    indexed: { control: false },
    samples: { control: "object" },
    local: { control: "boolean" },
  },
} satisfies Meta<typeof Overview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Empty: Story = { args: { samples: [] } };
export const UnknownDates: Story = {
  args: { samples: [{ key: demo[0].key, events: [{ time: null }] }] },
};
export const Local: Story = {
  parameters: { local: true },
  args: { local: true },
};
export const SelectDay: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", {
        name: /2026-06-01 UTC, 12 events|2026\/06\/01 UTC, 12 件/,
      }),
    );
    await expect(canvas.getByRole("status")).toHaveTextContent(
      /2026-06-01 · 12 events|2026\/06\/01 · 12 件/,
    );
  },
};

const empty: SessionStats = {
  sessions: 0,
  events: 0,
  unknownDates: 0,
  tokens: null,
  observedSessions: 0,
  recent: [],
  daily: [],
};
const indexed: SessionStats = {
  sessions: 2,
  events: 6,
  unknownDates: 2,
  tokens: 0,
  observedSessions: 1,
  recent: (["claude", "codex"] as const).map((provider) => ({
    provider,
    id: provider + "-normal",
    ...(provider === "codex"
      ? {
          label: "Review boundary conditions",
          labelSource: "recorded" as const,
        }
      : {}),
    directory: { key: "unknown", label: "Unknown" },
    count: 3,
    revision: 1,
    startedAt: 0,
    lastActivity: 86400000,
  })),
  daily: [
    { date: "1970-01-01", events: 2, tokens: 0 },
    { date: "1970-01-02", events: 2, tokens: null },
  ],
};
const multi: SessionStats = {
  ...empty,
  sessions: 1,
  events: 10002,
  unknownDates: 1,
  recent: [
    { ...indexed.recent[1], count: 10002, lastActivity: Date.UTC(1970, 1, 1) },
  ],
  daily: [
    { date: "1970-01-01", events: 10000, tokens: null },
    { date: "1970-02-01", events: 1, tokens: null },
  ],
};
function workspace(stats: LocalClient["stats"]): Story {
  const open = fn();
  return {
    parameters: { local: true },
    render: function Workspace() {
      const [filters, change] = useState<StatsFilters>({});
      return (
        <Overview
          local
          indexed={{
            stats,
            change,
            filters,
            open,
            detail: async () => ({ ok: false, error: "missing" }),
          }}
        />
      );
    },
  };
}
function snapshot(value: SessionStats) {
  return workspace(async ({ provider, from, to }) => {
    const recent = value.recent.filter(
      (row) => !provider || provider === row.provider,
    );
    const days = value.daily.filter(
      (row) => (!from || row.date >= from) && (!to || row.date <= to),
    );
    if (!recent.length || !days.length) return { ok: true, value: empty };
    const observed =
      recent.some((r) => r.provider === "claude") && days[0].tokens !== null;
    const daily = days.map((d) => ({
      ...d,
      tokens: observed ? d.tokens : null,
      events: value === multi ? d.events : recent.length,
    }));
    const unknownDates = from || to ? 0 : recent.length;
    return {
      ok: true,
      value: {
        recent,
        executionCoverage:
          recent.length === 2
            ? "partial"
            : recent[0].provider === "codex"
              ? "complete"
              : "unknown",
        workspace: {
          version: 3,
          timezone: "UTC",
          fromDate: from ?? null,
          toDate: to ?? null,
          hours: [],
          directories: [
            {
              key: "unknown",
              label: "Unknown",
              output: observed ? 0 : null,
              coverage: observed ? "partial" : "unknown",
              sessions: recent.map(({ id, provider, revision }) => ({
                id,
                provider,
                revision,
              })),
            },
          ],
        },
        daily,
        sessions: recent.length,
        unknownDates,
        events: daily.reduce((n, d) => n + d.events, unknownDates),
        tokens: observed ? 0 : null,
        observedSessions: observed ? 1 : 0,
      },
    };
  });
}
const longDays = Array.from({ length: 42 }, (_, day) => ({
  date: new Date(Date.UTC(1970, 0, day + 1)).toISOString().slice(0, 10),
  tokens: null,
  events: day,
}));
export const ExtendedRange: Story = {
  ...workspace(async () => ({
    ok: true,
    value: {
      ...empty,
      sessions: 1,
      events: 861,
      daily: longDays,
      recent: [
        {
          ...indexed.recent[1],
          count: 861,
          lastActivity: Date.UTC(1970, 1, 11),
        },
      ],
    },
  })),
  play: async ({ canvas }) => {
    const zero = await canvas.findByRole("button", {
      name: /1970-01-01 UTC, 0 events|1970\/01\/01 UTC, 0 件/,
    });
    await expect(
      zero.querySelector(".bar")?.getBoundingClientRect().width,
    ).toBe(0);
    const last = await canvas.findByRole("button", {
      name: /1970-02-11 UTC, 41 events|1970\/02\/11 UTC, 41 件/,
    });
    last.focus();
    await expect(last).toHaveFocus();
    await expect(last.parentElement?.scrollTop).toBeGreaterThan(0);
  },
};
export const Indexed: Story = snapshot(indexed);
export const MultiMonth: Story = snapshot(multi);
export const IndexedEmpty: Story = snapshot(empty);
export const IndexedError: Story = workspace(async () => ({
  ok: false,
  error: "stale",
}));
export const IndexedLoading: Story = workspace(() => new Promise(() => {}));
export const JapaneseRecent: Story = snapshot({
  ...indexed,
  recent: indexed.recent.map((r) => ({
    ...r,
    label: "調査を再開する前に記録とセッションの日時を確認する".repeat(3),
    labelSource: "recorded" as const,
  })),
});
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
      canvas.getByRole("button", { name: /Technical details|技術情報/ }),
    );
    await userEvent.click(
      await canvas.findByRole("button", { name: /5 · (unknown|不明)/ }),
    );
    await expect(canvas.getByRole("article")).toHaveTextContent(
      /Line 4 · Block 2|行 4 · ブロック 2/,
    );
    await expect(
      canvas.getByRole("button", { name: /Decision Review|判断の振り返り/ }),
    ).toBeVisible();
  },
};

export const Japanese: Story = { globals: { locale: "ja" } };

// Three invented projects in two same-name directories, like qa/facet-fixture.mjs.
function projects(count: number): SessionStats {
  const recent = Array.from({ length: count }, (_, i) => ({
    provider: "codex" as const,
    id: i ? "project-" + i : "project",
    revision: 1,
    count: 4,
    startedAt: Date.parse("2026-11-01T05:30:00Z"),
    lastActivity: Date.parse("2026-11-01T23:00:00Z"),
    label: i ? "調査 " + i : "調査",
    labelSource: "recorded" as const,
    directory:
      count === 3
        ? {
            key: i ? "second" : "first",
            label: i ? "team · 72d492be" : "team · 34949b0e",
          }
        : { key: "d" + i, label: "作業ディレクトリ " + i },
  }));
  const directories = Array.from(
    new Map(recent.map((r) => [r.directory.key, r.directory])).values(),
  ).map((dir, i) => {
    const sessions = recent
      .filter((r) => r.directory.key === dir.key)
      .map(({ provider, id, revision }) => ({ provider, id, revision }));
    return {
      ...dir,
      sessions,
      coverage: "partial" as const,
      output: count === 3 ? (i ? 600 : 120) : 120 * (i + 1),
    };
  });
  return {
    ...empty,
    sessions: count,
    events: count * 4,
    recent: recent.slice(0, 5),
    daily: [{ date: "2026-11-01", events: count * 4, tokens: null }],
    executionCoverage: "complete",
    workspace: {
      version: 3,
      timezone: "UTC",
      fromDate: null,
      toDate: null,
      directories,
      hours: [0, 23].flatMap((hour) =>
        directories.map((d) => ({
          hour,
          directory: d.key,
          count: d.sessions.length,
          sessions: d.sessions,
        })),
      ),
    },
  };
}
export const DirectoryActivity: Story = {
  ...workspace(async () => ({ ok: true, value: projects(3) })),
  play: async ({ canvas }) => {
    const hour = await canvas.findByRole("button", {
      name: /00:00 UTC.*team · 34949b0e/,
    });
    await expect(hour).toHaveTextContent("3");
    await expect(canvas.getByText(/720 · /)).toBeVisible();
    await expect(
      canvas.getByRole("img", {
        name: /Share of recorded output|記録された出力トークンの割合/,
      }),
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: /team · 34949b0e.*16.7%/ }),
    ).toBeVisible();
  },
};
export const ManyDirectories: Story = workspace(async () => ({
  ok: true,
  value: projects(20),
}));

import { summaryExample } from "../../../qa/summary-example.js";
export const RecentSummary: Story = {
  parameters: { local: true },
  render: () => (
    <Overview
      indexed={{
        ...summaryExample(),
        filters: {},
        open: () => {},
        change: () => {},
      }}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: /project|調査/ }),
    );
    await expect(
      await canvas.findByRole("button", { name: /^git 1/ }),
    ).toBeVisible();
    await expect(
      await canvas.findByRole("button", { name: "team" }),
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: /Decision Review|判断の振り返り/ }),
    ).toBeVisible();
  },
};

import { exchange } from "../../../qa/exchange-example.js";

function recentConversation(mode: Parameters<typeof exchange>[0]): Story {
  const client = exchange(mode);
  return {
    parameters: { local: true },
    render: () => (
      <Overview
        indexed={{ ...client, filters: {}, open: fn(), change: fn() }}
      />
    ),
    play: async ({ canvas }) => {
      await userEvent.click(
        await canvas.findByRole("button", { name: /harbor/ }),
      );
      await expect(
        await canvas.findByText("Plan a visit", {
          exact: false,
          selector: "button span",
        }),
      ).toBeVisible();
      await expect(
        canvas.getByRole("button", { name: /^Skill Map$|^スキルマップ$/ }),
      ).toBeVisible();
      if (mode !== "missing") {
        const label =
          document.documentElement.lang === "ja"
            ? "コンテキスト · 目標プロンプト"
            : "context · Goal Prompt";
        await expect(
          canvas.getByText("1 · " + label, { selector: "button strong" }),
        ).toBeVisible();
      }
      if (mode === "partialGoal") {
        await expect(
          canvas.getByText(
            document.documentElement.lang === "ja" ? "一部のみ" : "Partial",
            { selector: "button span" },
          ),
        ).toBeVisible();
        await expect(
          canvas.getAllByRole("option", { name: /Goal Prompt|目標プロンプト/ }),
        ).toHaveLength(1);
      }
      await expect(
        canvas.getByRole("button", { name: /Decision Review|判断の振り返り/ }),
      ).toBeVisible();
    },
  };
}
export const RecentConversation = recentConversation("normal");
export const GoalOnly = recentConversation("goal");
export const PartialGoal = recentConversation("partialGoal");

import {
  replyVisit,
  requireVisibleReply,
} from "../../../qa/exchange-example.js";
import { EvidenceContext } from "../../evidence.js";

function evidence(missing: boolean): Story {
  const client = exchange();
  const visit = replyVisit(missing, fn());
  return {
    parameters: { local: true },
    render: () => (
      <EvidenceContext.Provider value={visit}>
        <Overview
          indexed={{ ...client, filters: {}, open: fn(), change: fn() }}
        />
      </EvidenceContext.Provider>
    ),
    play: async ({ canvas }) => {
      await userEvent.click(
        await canvas.findByRole("button", { name: /harbor/ }),
      );
      const list = await canvas.findByRole("list", {
        name: /Event timeline|イベント履歴/,
      });
      const back = canvas.getByRole("button", {
        name: /Back to decision|判断に戻る/,
      });
      if (missing) {
        await expect(canvas.getByRole("alert")).toBeVisible();
        await expect(back).toHaveFocus();
      } else {
        const reply = within(list).getByRole("button", { name: /午後/ });
        await expect(reply).toHaveAttribute("data-event", "line9");
        await expect(reply).toHaveAttribute("data-item", "0");
        await expect(reply).toHaveFocus();
        await requireVisibleReply(reply);
        const toggle = canvas.getByRole("button", {
          name: /Technical details|技術情報/,
          expanded: false,
        });
        await userEvent.click(toggle);
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        const inspector = canvas.getByRole("article", {
          name: /Selected event|選択したイベント/,
        });
        await expect(within(inspector).getByRole("heading")).toHaveTextContent(
          /6 · (developer · Reply|開発者 · 回答)/i,
        );
        await expect(inspector).toHaveTextContent(
          /Segment 2 · Line 9|区間 2 · 行 9/,
        );
        await userEvent.click(toggle);
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        reply.focus();
        await requireVisibleReply(reply);
      }
    },
  };
}
export const EvidenceReply = evidence(false);
export const MissingEvidence = evidence(true);

export const ExportEntry: Story = {
  ...RecentReplay,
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

export const UnavailableSources = workspace(async () => ({
  ok: true,
  value: {
    ...empty,
    coverage: {
      version: 1,
      indexed: 2,
      available: 0,
      unavailable: 2,
      partial: 0,
      matched: 0,
    },
  },
}));
export const PartialSources = workspace(async () => ({
  ok: true,
  value: {
    ...projects(3),
    coverage: {
      version: 1,
      indexed: 4,
      available: 3,
      unavailable: 1,
      partial: 1,
      matched: 3,
    },
  },
}));
