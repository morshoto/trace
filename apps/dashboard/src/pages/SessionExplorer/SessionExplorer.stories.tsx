import { replayExample } from "../../../qa/replay-example.js";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within, userEvent } from "storybook/test";
import type { SessionSearch } from "@trace-internal/sdk";
import type { Detail } from "../../timeline.js";
import { demoDetail, demoSearch } from "../../demo-search.js";
import { SessionExplorer, type SessionExplorerProps } from "./index.js";

const longId = "repeated-session-長いセッション名と確認事項の一覧-".repeat(4);
const search: Record<string, SessionSearch> = {
  Populated: demoSearch,
  Empty: async () => ({
    ok: true,
    value: { items: [], cursor: null, partial: false },
  }),
  Partial: async (query) => {
    const page = await demoSearch(query);
    if (page.ok) page.value.partial = true;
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
  render: ({ state }) => (
    <SessionExplorer
      key={state}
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
      await canvas.findByRole("button", { name: /repeated-session/ }),
    );
    await expect(
      await canvas.findByRole("heading", { name: "10,000 events" }),
    ).toBeVisible();
  },
};
export const ToolResult: Story = {
  parameters: { local: true },
  render: () => <SessionExplorer {...replayExample} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: /shared/ }),
    );
    await userEvent.click(
      await canvas.findByRole("button", { name: /2 · Tool call/ }),
    );
    await userEvent.click(canvas.getByRole("button", { name: "Go to result" }));
    await expect(
      canvas.getByRole("button", { name: /3 · Tool result/ }),
    ).toHaveFocus();
    await expect(canvas.getByRole("article")).toHaveTextContent(
      "Block 0 · Call ID pair",
    );
  },
};
