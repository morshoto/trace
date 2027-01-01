import type { Meta, StoryObj } from "@storybook/react-vite";
import type { SessionSearch } from "@trace-internal/sdk";
import { expect, fn, userEvent, within } from "storybook/test";
import { replayExample } from "../../../qa/replay-example.js";
import { demoDetail, demoSearch } from "../../demo-search.js";
import type { Detail } from "../../timeline.js";
import { SessionExplorer, type SessionExplorerProps } from "./index.js";

const longId = "repeated-session-長いセッション名と確認事項の一覧-".repeat(4);
const longTitle = "各セッションの実行結果を確認して改善案を検討する".repeat(3);
const search: Record<string, SessionSearch> = {
  Populated: demoSearch,
  Indexed: async ({ provider, keyword, from, to }) => ({
    ok: true,
    value: {
      cursor: null,
      partial: false,
      items:
        provider === "claude" ||
        (keyword && !"codex-normal".includes(keyword)) ||
        (from && from > "1970-01-02") ||
        (to && to < "1970-01-01")
          ? []
          : [
              {
                id: "codex-normal",
                directory: { key: "unknown", label: "Unknown" },
                executionCount: 0,
                revision: 1,
                provider: "codex",
                count: 3,
                startedAt: 0,
                lastActivity: 86400000,
              },
            ],
    },
  }),
  Empty: async () => ({
    ok: true,
    value: { items: [], cursor: null, partial: false },
  }),
  Partial: async (query) => {
    const page = await demoSearch(query);
    if (page.ok) {
      page.value.partial = true;
      const available = query.provider ? 7 : 14;
      page.value.coverage = {
        version: 1,
        indexed: available + 1,
        available,
        unavailable: 1,
        partial: 0,
        matched: page.value.items.length,
      };
    }
    return page;
  },
  Error: async () => ({ ok: false, error: "failed" }),
  Loading: () => new Promise(() => {}),
  Long: async () => ({
    ok: true,
    value: {
      items: [
        {
          provider: "codex",
          id: longId,
          label: longTitle,
          labelSource: "recorded",
          revision: 1,
          count: 10000,
          startedAt: null,
          lastActivity: null,
        },
      ],
      cursor: null,
      partial: false,
    },
  }),
};
const history: Detail = async (key) => {
  const events = Array.from({ length: 10000 }, (_, order) => ({
    id: `event-${order + 1}`,
    order,
    source: { segment: 1, line: order + 1 },
    kind: "message" as const,
    speaker: "assistant" as const,
    text: "再試行する前に、各リクエストの結果を確認してください。Review each result before retrying. ".repeat(
      6,
    ),
  }));
  return {
    ok: true,
    value: {
      session: { ...key, version: 1, providerVersion: null, events },
      activity: {
        ...key,
        version: 2,
        startedAt: null,
        lastActivity: null,
        events: events.map(({ id }) => ({ id, time: null })),
      },
    },
  };
};
type Args = SessionExplorerProps & { state: string };
const meta = {
  title: "Pages/SessionExplorer",
  component: SessionExplorer,
  tags: ["autodocs"],
  parameters: {
    route: "explorer",
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Search a private index, open one revision and jump to a numbered event. All records here are invented.",
      },
    },
  },
  argTypes: {
    search: { control: false },
    detail: { control: false },
    state: { control: "select", options: Object.keys(search) },
  },
  args: { search: demoSearch, state: "Populated" },
  render: ({ state, initialFilters }) => (
    <SessionExplorer
      key={JSON.stringify([state, initialFilters])}
      initialFilters={initialFilters}
      facets={state === "Indexed" || !!initialFilters}
      search={search[state]}
      detail={state === "Long" ? history : demoDetail}
    />
  ),
} satisfies Meta<Args>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const NoMatches: Story = { args: { state: "Empty" } };
export const Loading: Story = { args: { state: "Loading" } };
export const Partial: Story = { args: { state: "Partial" } };
export const SearchError: Story = { args: { state: "Error" } };
export const LongLabels: Story = { args: { state: "Long" } };
export const LongTimeline: Story = {
  args: { state: "Long" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: /各セッションの実行結果/ }),
    );
    await expect(
      await canvas.findByRole("heading", {
        name: /10,000 (events|件のイベント)/,
      }),
    ).toBeVisible();
  },
};

const activityDay = {
  provider: "codex",
  from: "1970-01-02",
  to: "1970-01-02",
  dateMode: "activity",
} as const;
export const ActivityDay: Story = {
  parameters: { local: true },
  args: { state: "Indexed", initialFilters: activityDay },
  play: async ({ canvas }) => {
    await expect(
      await within(
        await canvas.findByRole("list", { name: /^Sessions$|^セッション$/ }),
      ).findByRole("button", { name: /Untitled session|無題のセッション/ }),
    ).toBeVisible();
    await expect(
      canvas.getByLabelText(/From \(UTC\)|開始日（UTC）/),
    ).toHaveValue("1970-01-02");
  },
};
export const ActivityEmpty: Story = {
  parameters: { local: true },
  args: { state: "Empty", initialFilters: activityDay },
};
export const ToolResult: Story = {
  parameters: { local: true },
  render: () => <SessionExplorer facets {...replayExample} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: /shared/ }),
    );
    const activity = await canvas.findByRole("button", {
      name: /Show activity.*Tool call|作業を表示.*ツール呼び出し/,
      expanded: false,
    });
    activity.focus();
    await userEvent.keyboard("{Enter}");
    await expect(
      canvas.getByRole("button", { name: /2 · (Tool call|ツール呼び出し)/ }),
    ).toHaveFocus();
    await userEvent.click(
      await canvas.findByRole("button", {
        name: /2 · (Tool call|ツール呼び出し)/,
      }),
    );
    await userEvent.click(
      canvas.getByRole("button", { name: /Technical details|技術情報/ }),
    );
    await userEvent.click(
      canvas.getByRole("button", { name: /Go to result|結果へ/ }),
    );
    await expect(
      canvas.getByRole("button", { name: /3 · (Tool result|ツール結果)/ }),
    ).toHaveFocus();
    await expect(canvas.getByRole("article")).toHaveTextContent(
      /Block 0 · Call ID pair|ブロック 0 · 呼び出し ID pair/,
    );
    await expect(
      canvas.getByRole("button", { name: /Decision Review|判断の振り返り/ }),
    ).toBeVisible();
  },
};

export const Japanese: Story = { globals: { locale: "ja" } };

import { browse, inspectProject, project } from "../../../qa/facet-example.js";
export const DirectoryPreview: Story = {
  parameters: {
    local: true,
    docs: {
      description: {
        story:
          "Compare the stacked phone preview with the wide list and 28% preview. Arrow Right moves focus into the preview.",
      },
    },
  },
  render: () => (
    <SessionExplorer facets search={browse} detail={inspectProject} />
  ),
  play: async ({ canvas }) => {
    await userEvent.hover(await canvas.findByRole("button", { name: /調査/ }));
    await expect(
      await canvas.findByText("確認", { selector: "blockquote" }),
    ).toBeVisible();
  },
};
export const IncomingHour: Story = {
  parameters: { local: true },
  render: () => (
    <SessionExplorer
      facets
      search={browse}
      detail={inspectProject}
      initialFilters={{
        hour: 5,
        directory: project.directory?.key,
        dateMode: "activity",
        from: "2026-11-01",
        to: "2026-11-01",
      }}
    />
  ),
  play: async ({ canvas }) => {
    const row = await canvas.findByRole("button", { name: /調査/ });
    row.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(
      canvas.getByRole("button", { name: /Open session|セッションを開く/ }),
    ).toHaveFocus();
  },
};
export const MissingPreview: Story = {
  parameters: { local: true },
  render: () => (
    <SessionExplorer
      facets
      search={async () => ({
        ok: true,
        value: {
          directories: [{ key: "unknown", label: "Unknown" }],
          items: [
            {
              ...project,
              label: longTitle,
              labelSource: "derived",
              directory: { key: "unknown", label: "Unknown" },
              executionCount: null,
              startedAt: null,
            },
          ],
          partial: false,
          cursor: null,
        },
      })}
      detail={async () => ({ ok: false, error: "missing" })}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.hover(
      await canvas.findByRole("button", { name: /各セッションの実行結果/ }),
    );
    await expect(
      await canvas.findByText(/Preview unavailable|プレビューを表示できません/),
    ).toBeVisible();
  },
};

import { summaryExample } from "../../../qa/summary-example.js";

function summary(
  mode: Parameters<typeof summaryExample>[0],
  commands?: string[],
): Story {
  const client = summaryExample(mode, commands);
  return {
    parameters: { local: true },
    render: () => <SessionExplorer facets {...client} />,
    play: async ({ canvas }) => {
      await userEvent.click(
        await canvas.findByRole("button", { name: /調査/ }),
      );
      await expect(
        await canvas.findByRole("heading", {
          name: /Common commands|よく使うコマンド/,
        }),
      ).toBeVisible();
      await expect(
        canvas.getByRole("button", { name: /^Skill Map$|^スキルマップ$/ }),
      ).toBeVisible();
      await expect(
        canvas.getByRole("heading", {
          level: 1,
          name: /Session Detail|セッション詳細/,
        }),
      ).toBeVisible();
      if (mode !== "missing") {
        await expect(
          canvas.getByText(/Shell executions · 2|シェル実行回数 · 2/),
        ).toBeVisible();
        await expect(
          canvas.getByRole("button", { name: /^rg 1/ }),
        ).toBeVisible();
        await expect(
          canvas.getByText(/One execution can include|1 回の実行に複数/),
        ).toBeVisible();
      }
      await expect(
        canvas.getByRole("button", { name: /Decision Review|判断の振り返り/ }),
      ).toBeVisible();
    },
  };
}
export const SessionSummary = summary("project");
export const ModelChanges = summary("mixed");
export const TokenIntervals: Story = {
  ...summary("mixed"),
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /調査/ }));
    const first = await canvas.findByRole("button", {
      name: /Measurements 1 · Output tokens 4|測定番号 1 · 出力トークン 4/,
    });
    first.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tooltip")).toHaveTextContent(/11/);
  },
};
export const ManyCommands = summary(
  "mixed",
  "git rg cat cd cp curl deno echo find grep head jq ls node sed".split(" "),
);
export const LongCommands = summary("mixed", [
  "git",
  "rg",
  "synthetic-command-".repeat(5),
  "cd",
  "cp",
  "curl",
]);
export const LongModel = summary("long");
export const MissingSummary = summary("missing");

import { exchange } from "../../../qa/exchange-example.js";

function conversation(mode: Parameters<typeof exchange>[0]): Story {
  const client = exchange(mode);
  return {
    parameters: { local: true },
    render: () => <SessionExplorer facets {...client} />,
    play: async ({ canvas }) => {
      await userEvent.click(
        await canvas.findByRole("button", { name: /harbor/ }),
      );
      await expect(
        await canvas.findByRole("list", {
          name: /Event timeline|イベント履歴/,
        }),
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
        await userEvent.click(
          canvas.getByRole("button", {
            name: /Show activity.*Partial|作業を表示.*一部のみ/,
            expanded: false,
          }),
        );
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
export const Confirmations = conversation("normal");
export const LongProgress = conversation("long");
export const MissingStart = conversation("missing");
export const GoalOnly = conversation("goal");
export const PartialGoal = conversation("partialGoal");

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
        <SessionExplorer facets {...client} />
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
  ...ToolResult,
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

export const VerifiedAndUnavailableIntervals: Story = {
  ...conversation("normal"),
  render: () => {
    const client = exchange();
    const detail: Detail = async (key) => {
      const result = await client.detail(key);
      if (result.ok && result.value.log) {
        const log = result.value.log;
        log.events.push({
          event: "line11",
          item: 0,
          agent: null,
          order: 7,
          source: { segment: 2, line: 11, block: null },
          kind: "gap",
          role: "unknown",
          confidence: "uncertain",
          time: null,
          text: "omitted",
        });
        log.usage = {
          coverage: "partial",
          input: null,
          cachedInput: null,
          total: null,
          output: 4,
          models: [],
          samples: [
            { event: "line6", time: 4, output: 0 },
            { event: "line11", target: "line10", time: null, output: 4 },
          ],
          bins: [
            { start: 0, end: 1, output: 0 },
            { start: 1, end: 2, output: 4 },
          ],
        };
      }
      return result;
    };
    return <SessionExplorer facets {...client} detail={detail} />;
  },
};

export const QuickLook: Story = {
  parameters: { local: true },
  render: () => <SessionExplorer facets {...exchange()} />,
  play: async ({ canvas }) => {
    const row = await canvas.findByRole("button", { name: /harbor/ });
    await userEvent.hover(row);
    await expect(await canvas.findByText("Later")).toBeVisible();
  },
};
