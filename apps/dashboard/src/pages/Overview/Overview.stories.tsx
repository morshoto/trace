import { replayExample } from "../../../qa/replay-example.js";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import type { SessionStats, StatsFilters } from "@trace-internal/sdk";
import type { LocalClient } from "../../bridge.js";
import { fn, expect, within, userEvent } from "storybook/test";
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
    id: "調査を再開する前に記録とセッションの日時を確認する".repeat(4),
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
      await canvas.findByRole("button", { name: /5 · (unknown|不明)/ }),
    );
    await expect(canvas.getByRole("article")).toHaveTextContent(
      /Line 4 · Block 2|行 4 · ブロック 2/,
    );
  },
};

export const Japanese: Story = { globals: { locale: "ja" } };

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
      await canvas.findByRole("button", { name: "team" }),
    ).toBeVisible();
  },
};
