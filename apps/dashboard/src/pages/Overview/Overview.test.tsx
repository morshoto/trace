// @vitest-environment jsdom

import { fireEvent, cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { replayExample } from "../../../qa/replay-example.js";
import { Overview } from "./index.js";

afterEach(cleanup);

test("keyboard selects a day and reaches the Explorer link", async () => {
  const user = userEvent.setup();
  render(<Overview />);
  await user.tab();
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "2026-06-01 UTC, 12 events",
  );
  await user.keyboard("{Enter}");
  expect(screen.getByRole("status").textContent).toContain(
    "2026-06-01 · 12 events",
  );
  expect(
    screen.getByRole("link", { name: "Session Explorer" }).getAttribute("href"),
  ).toBe("#explorer");
});

test("empty and local workspaces never fall back to chart examples", () => {
  const { rerender } = render(<Overview samples={[]} />);
  expect(screen.getByText("No activity")).toBeTruthy();
  rerender(<Overview local />);
  expect(screen.queryByText("Synthetic example")).toBeNull();
  expect(
    screen.queryByRole("link", { name: "Open session sample" }),
  ).toBeNull();
});

test("indexed bars distinguish months and drill into the provider by keyboard", async () => {
  const user = userEvent.setup();
  const open = vi.fn();
  render(
    <Overview
      local
      indexed={{
        filters: { provider: "codex" },
        change: vi.fn(),
        open,
        detail: vi.fn(),
        stats: async () => ({
          ok: true,
          value: {
            sessions: 1,
            events: 20000,
            unknownDates: 0,
            tokens: null,
            observedSessions: 0,
            recent: [],
            daily: ["2026-01-02", "2026-02-02"].map((date) => ({
              date,
              events: 10000,
              tokens: null,
            })),
          },
        }),
      }}
    />,
  );
  const day = await screen.findByRole("button", {
    name: "2026-02-02 UTC, 10000 events",
  });
  expect(day.textContent).toContain("2026-02-02");
  expect(screen.getByText("Unknown")).toBeTruthy();
  day.focus();
  await user.keyboard("{Enter}");
  expect(open).toHaveBeenCalledWith({
    provider: "codex",
    from: "2026-02-02",
    to: "2026-02-02",
  });
});

test("empty and failed indexed activity never shows sample totals", async () => {
  const indexed = {
    filters: {},
    change: vi.fn(),
    open: vi.fn(),
    detail: vi.fn(),
    stats: vi.fn().mockResolvedValueOnce({
      ok: true,
      value: {
        sessions: 0,
        events: 0,
        unknownDates: 0,
        tokens: null,
        observedSessions: 0,
        recent: [],
        daily: [],
      },
    }),
  };
  const { rerender } = render(<Overview local indexed={indexed} />);
  expect(await screen.findByText("No indexed sessions.")).toBeTruthy();
  rerender(
    <Overview
      local
      indexed={{
        ...indexed,
        stats: async () => ({ ok: false, error: "stale" }),
      }}
    />,
  );
  expect((await screen.findByRole("alert")).textContent).toContain(
    "unavailable. The index changed",
  );
  expect(screen.queryByText("Synthetic example")).toBeNull();
  expect(screen.queryByText("No indexed sessions.")).toBeNull();
});

test("recent session preserves an uncertain block and returns focus", async () => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const user = userEvent.setup();
    render(
      <Overview
        local
        indexed={{
          ...replayExample,
          filters: {},
          change: vi.fn(),
          open: vi.fn(),
        }}
      />,
    );
    const row = () => screen.findByRole("button", { name: /shared/ });
    await user.click(await row());
    await user.click(
      await screen.findByRole("button", { name: /5 · unknown/ }),
    );
    await user.click(screen.getByRole("button", { name: "Technical details" }));
    const selected = screen.getByRole("article").textContent;
    expect(selected).toContain("2026-01-02T00:00:00.000Z · result_b2");
    expect(selected).toContain("Line 4 · Block 2");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(await row());
  } finally {
    scroll.mockRestore();
  }
});

import { LanguagePicker, LocaleProvider } from "../../locale.js";

test("language changes preserve UTC selection and the chart", async () => {
  const user = userEvent.setup();
  render(
    <LocaleProvider initial="en">
      <LanguagePicker />
      <Overview />
    </LocaleProvider>,
  );
  await user.click(screen.getByRole("button", { name: /2026-06-01 UTC/ }));
  await user.selectOptions(screen.getByLabelText("Language"), "ja");
  expect(
    screen.getByRole("heading", { name: "日別のアクティビティ" }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: /2026\/06\/01 UTC/ })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  expect(screen.getByRole("status").textContent).toContain("12 件");
});

const range = {
  provider: "codex",
  from: "2026-01-01",
  to: "2026-01-31",
} as const;
const key = {
  provider: "codex",
  id: "sample-1234567890-revision",
  revision: 4,
} as const;
const activity = {
  sessions: 1,
  events: 3,
  unknownDates: 0,
  tokens: null,
  observedSessions: 0,
  daily: [],
  executionCoverage: "partial",
  workspace: {
    version: 3,
    timezone: "UTC",
    fromDate: range.from,
    toDate: range.to,
    directories: [
      {
        key: "folder",
        label: "作業",
        output: 0,
        coverage: "partial",
        sessions: [key],
      },
    ],
    hours: [0, 23].map((hour) => ({
      hour,
      directory: "folder",
      count: hour ? 2 : 1,
      sessions: [key],
    })),
  },
  recent: [
    {
      ...key,
      startedAt: 0,
      lastActivity: 1,
      count: 3,
      label: "Review",
      labelSource: "derived",
      directory: { key: "folder", label: "作業" },
    },
  ],
};
function show(value: unknown) {
  const open = vi.fn(),
    detail = vi.fn().mockResolvedValue({ ok: false, error: "missing" });
  const stats = vi.fn().mockResolvedValue({ ok: true, value });
  render(
    <Overview
      local
      indexed={{ stats, filters: range, change: vi.fn(), open, detail }}
    />,
  );
  return { stats, open, detail };
}
test("keyboard drills through UTC boundary hours and a directory with the same range", async () => {
  const user = userEvent.setup();
  const { stats, open, detail } = show(activity);
  const start = await screen.findByRole("button", {
    name: /00:00 UTC.*1 execution.*作業/,
  });
  expect(stats).toHaveBeenCalledWith({ ...range, facets: true });
  start.focus();
  await user.keyboard("{Enter}");
  expect(open).toHaveBeenCalledWith({ ...range, hour: 0 });
  await user.click(
    screen.getByRole("button", { name: /23:00 UTC.*2 executions.*作業/ }),
  );
  expect(open).toHaveBeenCalledWith({ ...range, hour: 23 });
  await user.click(screen.getByRole("button", { name: /作業.*0.*Partial/ }));
  expect(open).toHaveBeenCalledWith({ ...range, directory: "folder" });
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    await user.click(screen.getByRole("button", { name: /Review.*Derived/ }));
    expect(detail).toHaveBeenCalledWith(key);
  } finally {
    scroll.mockRestore();
  }
});
test("partial and unknown output remain distinct with many directories", async () => {
  const directories = Array.from({ length: 20 }, (_, i) => ({
    key: "d" + i,
    label: "work " + i,
    coverage: i ? "partial" : "unknown",
    output: i ? 1000 : null,
    sessions: [],
  }));
  show({
    ...activity,
    executionCoverage: "unknown",
    workspace: { ...activity.workspace, directories, hours: [] },
  });
  expect(await screen.findByText("19,000 · Partial")).toBeTruthy();
  expect(screen.getByRole("button", { name: /work 0.*Unknown/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /work 19.*1,000/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /00:00 UTC/ })).toBeNull();
  expect(screen.getByText("Execution counts unavailable.")).toBeTruthy();
});
test("rejects a workspace for a different range", async () => {
  show({ ...activity, workspace: { ...activity.workspace, fromDate: null } });
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Review")).toBeNull();
});

test("separates session total usage from output-only observations", async () => {
  show(activity);
  expect(await screen.findByText("Total tokens")).toBeTruthy();
  expect(screen.getByText(/Output-only records can contribute/)).toBeTruthy();
});

test("rejects hours attributed outside the supplied directory set", async () => {
  show({ ...activity, workspace: { ...activity.workspace, directories: [] } });
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Review")).toBeNull();
});

import { summaryExample } from "../../../qa/summary-example.js";

test("a recent session breadcrumb opens its opaque project with the active range", async () => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const open = vi.fn(),
    user = userEvent.setup();
  try {
    render(
      <Overview
        indexed={{
          ...summaryExample(),
          filters: { from: "2026-11-01" },
          change: () => {},
          open,
        }}
      />,
    );
    await user.click(
      await screen.findByRole("button", { name: /project|調査/ }),
    );
    const command = await screen.findByRole("button", { name: /^git 1/ });
    expect(command.querySelector("meter")?.value).toBe(1);
    await user.click(await screen.findByRole("button", { name: "team" }));
    expect(open).toHaveBeenCalledWith({
      from: "2026-11-01",
      directory: expect.stringMatching(/^dir_/),
    });
  } finally {
    scroll.mockRestore();
  }
});

import { exchange } from "../../../qa/exchange-example.js";

test("goal-only recent sessions keep context distinct from developer actions", async () => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    render(
      <Overview
        indexed={{
          ...exchange("goal"),
          filters: {},
          change: () => {},
          open: () => {},
        }}
      />,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /harbor/ }),
    );
    const timeline = await screen.findByRole("list", {
      name: "Event timeline",
    });
    expect(timeline.textContent).toContain("context · Goal Prompt");
    expect(screen.getByRole("heading", { name: "1 event" })).toBeTruthy();
    expect(timeline.textContent).not.toContain("developer · Prompt");
  } finally {
    scroll.mockRestore();
  }
});

import { decisionsExample } from "../../../qa/decision-example.js";
import { Shell } from "../../shell.js";

test.each([
  true,
  false,
])("recent session review scopes the active revision when available (%s)", async (supported) => {
  const previous = location.hash;
  location.hash = "#overview";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const review = vi.fn(async () => ({
      ok: true as const,
      value: decisionsExample(),
    }));
    const client = { ...exchange(), review: supported ? review : undefined };
    const user = userEvent.setup();
    render(<Shell local={client} explorer={() => client} />);
    await user.click(await screen.findByRole("button", { name: /harbor/ }));
    await screen.findByRole("list", { name: "Event timeline" });
    const trigger = screen.queryByRole("button", { name: "Decision Review" });
    if (!supported) {
      expect(trigger).toBeNull();
      expect(review).not.toHaveBeenCalled();
      return;
    }
    expect(trigger).toBeTruthy();
    trigger?.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("article", { name: "When?" });
    expect(review).toHaveBeenCalledExactlyOnceWith({
      provider: "codex",
      id: "harbor",
      revision: 2,
    });
    expect(location.hash).toBe("#overview");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByRole("list", { name: "Event timeline" })).toBeTruthy();
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});

import { replyVisit } from "../../../qa/exchange-example.js";
import { EvidenceContext } from "../../evidence.js";

test.each([
  false,
  true,
])("return from a delayed reply with missing evidence %s", async (missing) => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const back = vi.fn();
    const user = userEvent.setup();
    render(
      <EvidenceContext.Provider value={replyVisit(missing, back)}>
        <Overview
          indexed={{
            ...exchange(),
            filters: {},
            open: vi.fn(),
            change: vi.fn(),
          }}
        />
      </EvidenceContext.Provider>,
    );
    await user.click(await screen.findByRole("button", { name: /harbor/ }));
    await screen.findByRole("list", { name: "Event timeline" });
    const origin = screen.getByRole("button", { name: "Back to decision" });
    if (missing) {
      expect(screen.getByRole("alert").textContent).toContain(
        "Original evidence is unavailable",
      );
      expect(document.activeElement).toBe(origin);
    } else {
      expect(document.activeElement?.getAttribute("data-event")).toBe("line9");
      expect(document.activeElement?.getAttribute("data-item")).toBe("0");
      expect(document.activeElement?.textContent).toContain("午後");
      const reply = document.activeElement;
      const toggle = screen.getByRole("button", {
        name: "Technical details",
        expanded: false,
      });
      expect(screen.queryByText(/Segment 2 · Line 9/)).toBeNull();
      toggle.focus();
      await user.keyboard("{Enter}");
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(toggle);
      expect(screen.getByText(/Segment 2 · Line 9/)).toBeTruthy();
      expect(
        screen.getByRole("heading", { name: /6 · developer · Reply/i }),
      ).toBeTruthy();
      await user.keyboard(" ");
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(toggle);
      expect(reply?.getAttribute("aria-pressed")).toBe("true");
      expect(screen.queryByText(/Segment 2 · Line 9/)).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    }
    origin.focus();
    await user.keyboard("{Enter}");
    expect(back).toHaveBeenCalledTimes(1);
  } finally {
    scroll.mockRestore();
  }
});

test("directory shares use observed output only and support keyboard drill-down", async () => {
  const user = userEvent.setup();
  const dir = activity.workspace.directories[0];
  const directories = [
    { ...dir, output: 30 },
    { ...dir, key: "other", label: "other", output: 10, coverage: "complete" },
    { ...dir, key: "unknown", output: null, coverage: "unknown" },
    { ...dir, key: "zero", label: "zero", output: 0, coverage: "complete" },
  ];
  const { open } = show({
    ...activity,
    workspace: { ...activity.workspace, directories },
  });
  expect(
    await screen.findByRole("img", { name: /share of recorded output/i }),
  ).toBeTruthy();
  const folder = screen.getByRole("button", { name: /作業.*30.*75%.*Partial/ });
  folder.focus();
  await user.keyboard("{Enter}");
  expect(open).toHaveBeenCalledWith({ ...range, directory: "folder" });
  expect(screen.getByRole("button", { name: /other.*10.*25%/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /zero.*0.*0%/ })).toBeTruthy();
  expect(
    screen.getByRole("button", { name: /Unknown.*Unknown/ }).textContent,
  ).not.toContain("%");
});
test("zero output has no fabricated share", async () => {
  show(activity);
  const panel = await screen.findByRole("region", {
    name: "Output tokens by directory",
  });
  expect(panel.querySelector("svg")).toBeNull();
  expect(panel.textContent).not.toContain("%");
});

test("the recent session opens its unscored default Skill Map without evaluation", async () => {
  const previous = location.hash;
  location.hash = "#overview";
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const client = exchange();
    const user = userEvent.setup();
    render(<Shell local={client} explorer={() => client} />);
    await user.click(await screen.findByRole("button", { name: /harbor/ }));
    await screen.findByRole("list", { name: "Event timeline" });
    const trigger = screen.getByRole("button", { name: "Skill Map" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Session Detail",
    );
    const panel = await screen.findByRole("heading", {
      name: "Skill Map",
      level: 2,
    });
    expect(document.activeElement).toBe(panel);
    expect(
      await screen.findByText("No session evaluation has been recorded."),
    ).toBeTruthy();
    expect(screen.queryByRole("meter")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("list", { name: "Event timeline" }).closest("[hidden]"),
    ).toBeNull();
    expect(location.hash).toBe("#overview");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(trigger);
  } finally {
    location.hash = previous;
    scroll.mockRestore();
  }
});

import { ExportContext } from "../../export-context.js";
test("the single Export action passes only the current session key", async () => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const open = vi.fn(),
      user = userEvent.setup();
    render(
      <ExportContext.Provider value={open}>
        <Overview
          local
          indexed={{
            ...replayExample,
            filters: {},
            change: vi.fn(),
            open: vi.fn(),
          }}
        />
      </ExportContext.Provider>,
    );
    await user.click(await screen.findByRole("button", { name: /shared/ }));
    const trigger = await screen.findByRole("button", { name: "Export" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(open).toHaveBeenCalledWith({
      provider: "claude",
      id: "shared",
      revision: 5,
    });
  } finally {
    scroll.mockRestore();
  }
});

test("directory changes clear old charts and preserve the UTC drill-down", async () => {
  const user = userEvent.setup();
  const open = vi.fn(),
    change = vi.fn(),
    detail = vi.fn();
  const stats = vi.fn().mockResolvedValue({ ok: true, value: activity });
  const indexed = { open, change, detail, stats, filters: range };
  const view = render(<Overview indexed={indexed} />);
  const hour = await screen.findByRole("button", { name: /23:00 UTC/ });
  fireEvent.focus(hour);
  expect(screen.getByText(/23:00 UTC.*作業 2/)).toBeTruthy();
  const select = screen.getByRole("combobox", { name: "Directory" });
  await user.selectOptions(select, "folder");
  const filters = { ...range, directory: "folder" };
  expect(change).toHaveBeenCalledWith(filters);
  expect(screen.queryByRole("button", { name: /23:00 UTC/ })).toBeNull();
  view.rerender(<Overview indexed={{ ...indexed, filters }} />);
  await user.click(await screen.findByRole("button", { name: /23:00 UTC/ }));
  expect(stats).toHaveBeenLastCalledWith({ ...filters, facets: true });
  expect(open).toHaveBeenCalledWith({ ...filters, hour: 23 });
});

test("repair refresh replaces unavailable coverage without fabricated totals", async () => {
  const user = userEvent.setup();
  const coverage = {
    version: 1,
    indexed: 2,
    available: 0,
    unavailable: 2,
    partial: 0,
    matched: 0,
  };
  const { stats } = show({ ...activity, sessions: 0, recent: [], coverage });
  expect((await screen.findByRole("alert")).textContent).toContain("Repair");
  expect(document.querySelector(".totals")).toBeNull();
  stats.mockResolvedValueOnce({
    ok: true,
    value: {
      ...activity,
      coverage: { ...coverage, available: 1, unavailable: 1, matched: 1 },
    },
  });
  const refresh = screen.getByRole("button", { name: "Refresh results" });
  await user.click(refresh);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Unavailable: 1",
  );
  expect(document.querySelector(".totals")).toBeTruthy();
  stats.mockResolvedValueOnce({ ok: true, value: activity });
  await user.click(refresh);
  await screen.findByRole("button", { name: /23:00 UTC/ });
  expect(screen.queryByRole("alert")).toBeNull();
});

test.each([
  "detail",
  "stats",
])("changing %s clears the previous session before loading", async (service) => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const source = {
      stats: vi.fn().mockResolvedValue({ ok: true, value: activity }),
      detail: vi.fn().mockResolvedValue({ ok: false, error: "missing" }),
      filters: range,
      open: vi.fn(),
      change: vi.fn(),
    };
    const view = render(<Overview local indexed={source} />);
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: /Review.*Derived/ }));
    await screen.findByRole("heading", { name: "Review" });
    const replacement = vi
      .fn()
      .mockResolvedValue({ ok: false, error: "missing" });
    view.rerender(
      <Overview local indexed={{ ...source, [service]: replacement }} />,
    );
    expect(screen.queryByRole("heading", { name: "Review" })).toBeNull();
    if (service === "detail") expect(replacement).not.toHaveBeenCalled();
  } finally {
    scroll.mockRestore();
  }
});

test("directory controls and chart hide a directory that repeats its stable session key", async () => {
  const directory = activity.workspace.directories[0];
  show({
    ...activity,
    workspace: {
      ...activity.workspace,
      directories: [{ ...directory, label: key.id }],
    },
  });
  await screen.findByRole("button", { name: /Review.*Derived/ });
  const option = document.querySelector('option[value="folder"]');
  expect(option?.textContent).toBe("Unknown");
  expect(screen.queryByRole("button", { name: new RegExp(key.id) })).toBeNull();
  expect(document.body.textContent).not.toContain(key.id);
});
