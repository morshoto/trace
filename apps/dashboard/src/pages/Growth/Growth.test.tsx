// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import {
  example,
  differences,
  flat,
  separated,
  emptyExample,
} from "../../../qa/growth-example.js";
import { replayExample } from "../../../qa/replay-example.js";
import { Growth } from "./index.js";
import type { GrowthQuery } from "@trace-internal/sdk";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const load = async (query: GrowthQuery) => ({
  ok: true as const,
  value: example(query),
});
test("uses SDK sample counts and observed zero, with no line across missing weeks", async () => {
  const user = userEvent.setup();
  render(<Growth load={load} detail={vi.fn()} />);
  const table = await screen.findByRole("table");
  const rows = within(table).getAllByRole("row");
  expect(rows).toHaveLength(5);
  expect(within(rows[1]).getByText("0")).toBeTruthy();
  expect(within(rows[2]).getByText("2")).toBeTruthy();
  expect(within(rows[2]).getByText("50")).toBeTruthy();
  expect(document.querySelectorAll("figure svg line")).toHaveLength(2);
  expect(within(table).queryByText(/unknown/)).toBeNull();
  expect(screen.getByRole("button", { name: /unknown/ })).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Metric"), "review");
  expect(screen.queryByRole("figure")).toBeNull();
  expect(screen.getAllByText("No score").length).toBeGreaterThan(3);
});
test("month and profile survive exact revision drill-down, focus and scroll return", async () => {
  const user = userEvent.setup();
  const query = vi.fn(load),
    detail = vi.fn(replayExample.detail);
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(window, "scrollY", "get").mockReturnValue(491);
  render(<Growth load={query} detail={detail} />);
  await user.selectOptions(await screen.findByLabelText("Profile"), "garden");
  await user.selectOptions(screen.getByLabelText("Period"), "month");
  expect(query).toHaveBeenLastCalledWith({
    period: "month",
    profile: "garden",
  });
  const trigger = await screen.findByRole("button", { name: /shared/ });
  trigger.focus();
  await user.keyboard("{Enter}");
  expect(detail).toHaveBeenCalledWith({
    provider: "claude",
    id: "shared",
    revision: 5,
  });
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Back to Growth" }),
  );
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(trigger);
  expect(scroll).toHaveBeenLastCalledWith(0, 491);
  expect((screen.getByLabelText("Profile") as HTMLSelectElement).value).toBe(
    "garden",
  );
  expect((screen.getByLabelText("Period") as HTMLSelectElement).value).toBe(
    "month",
  );
  expect(screen.getByText("43.75")).toBeTruthy();
});
test.each([0, 1])("no trend from %i dated points", async (n) => {
  const value = example({ period: "week" });
  value.series[0].periods.length = n;
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  await screen.findByRole("button", { name: /unknown/ });
  expect(document.querySelectorAll("figure svg line")).toHaveLength(0);
  expect(
    screen.getByText(
      n ? "One period only. No trend yet." : "No dated results.",
    ),
  ).toBeTruthy();
});
test("empty and failed requests never substitute examples", async () => {
  const { rerender } = render(
    <Growth
      load={async () => ({
        ok: true,
        value: { ...example({ period: "week" }), series: [] },
      })}
      detail={vi.fn()}
    />,
  );
  await screen.findByText("No completed evaluations in this selection.");
  rerender(
    <Growth
      load={async () => {
        throw Error("private");
      }}
      detail={vi.fn()}
    />,
  );
  expect((await screen.findByRole("alert")).textContent).not.toContain(
    "private",
  );
  expect(screen.queryByRole("table")).toBeNull();
});

test("unavailable historical revisions never redirect to current activity", async () => {
  const user = userEvent.setup();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const detail = vi.fn(replayExample.detail);
  render(<Growth load={load} detail={detail} />);
  const stale = await screen.findByRole("button", { name: /alpha/ });
  await user.click(stale);
  await screen.findByText(/Session unavailable/);
  expect(detail).toHaveBeenCalledTimes(1);
  expect(detail).toHaveBeenCalledWith({
    provider: "claude",
    id: "alpha",
    revision: 5,
  });
  await user.click(screen.getByRole("button", { name: "Back to Growth" }));
  expect(document.activeElement).toBe(stale);
});

const reasons = [
  "Profile ID",
  "Profile version",
  "Evaluator",
  "Destination",
  "Prompt",
  "Configuration",
  "Metrics",
  "Weights",
  "Scored metrics",
];
test.each(
  differences,
)("previous period with different %s has a reason and no numeric change", async (field) => {
  const value = separated([field]);
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  const rows = within(await screen.findByRole("table")).getAllByRole("row");
  expect(rows[1].textContent).toContain(reasons[differences.indexOf(field)]);
  expect(rows[1].textContent).not.toContain("+50");
  expect(rows[2].textContent).toContain("+25");
  expect(rows[3].textContent).toContain("No previous period");
});
test("all grouping differences are visible, along with scoped rerun counts and sample sizes", async () => {
  const value = separated();
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  const region = await screen.findByRole("region", {
    name: "Comparison groups",
  });
  for (const label of reasons) expect(region.textContent).toContain(label);
  for (const detail of [
    "Garden",
    "Field",
    "0.8.0",
    "local-rubric-v0",
    "local-rubric-v1",
    "50%",
    "25%",
  ])
    expect(region.textContent).toContain(detail);
  const exclusions = screen.getByRole("region", { name: "Excluded attempts" });
  expect(exclusions.textContent).toContain("Earlier runs1");
  expect(exclusions.textContent).toContain("Other comparison groups1");
  const row = within(screen.getByRole("table")).getAllByRole("row")[1];
  expect(within(row).getByText("2")).toBeTruthy();
  const user = userEvent.setup();
  await user.selectOptions(screen.getByLabelText("Comparison group"), "prior");
  expect(
    screen.getByRole("region", { name: "Excluded attempts" }).textContent,
  ).toContain("Other comparison groups5");
  expect(screen.queryByText("+25")).toBeNull();
});
test("monthly means distinguish equal scores, losses and missing scores", async () => {
  const value = example({ period: "month" });
  value.series[0].periods[1].total = 43.75;
  value.series[0].periods[1].metrics[0].score = 42;
  const user = userEvent.setup();
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  await user.selectOptions(screen.getByLabelText("Period"), "month");
  await screen.findByText("No change");
  await user.selectOptions(screen.getByLabelText("Metric"), "design");
  expect(screen.getByText("-1.75")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Metric"), "review");
  expect(screen.queryByText("No change")).toBeNull();
  expect(screen.queryByText("-1.75")).toBeNull();
});
test("empty reports explain each counted exclusion even without a series", async () => {
  const value = example({ period: "week" });
  value.series = [];
  value.excluded = {
    ...value.excluded,
    failed: 2,
    cancelled: 1,
    superseded: 1,
    insufficient: 1,
    running: 1,
    profile: 3,
    outsideRange: 5,
  };
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  const region = await screen.findByRole("region", {
    name: "Excluded attempts",
  });
  for (const label of [
    "Failed2",
    "Cancelled1",
    "Superseded1",
    "Insufficient evidence1",
    "In progress1",
    "Other profiles3",
    "Outside date range5",
  ])
    expect(region.textContent).toContain(label);
});

test("weight changes can shift coverage without changing the scored metrics", async () => {
  const value = separated(["weight"]);
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  const rows = within(await screen.findByRole("table")).getAllByRole("row");
  expect(rows[1].textContent).toContain("Coverage");
  expect(rows[1].textContent).not.toContain("Scored metrics");
});
test("tiny changes stay distinct from flat scores", async () => {
  const value = example({ period: "week" });
  value.series[0].periods[1].total = 0.00001;
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  expect(await screen.findByText("+0.00001")).toBeTruthy();
});
test("empty preview contains no completed or undated attempts", async () => {
  const value = emptyExample();
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  await screen.findByText("No completed evaluations in this selection.");
  expect(
    screen.queryByRole("region", { name: "Excluded attempts" }),
  ).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
});

test("one and three sessions scoring 61.2 remain flat for totals and metrics", async () => {
  const user = userEvent.setup();
  const value = flat();
  const [first, second] = value.series[0].periods;
  expect(first.count).toBe(1);
  expect(second.count).toBe(3);
  expect(second.total).not.toBe(first.total);
  render(<Growth load={async () => ({ ok: true, value })} detail={vi.fn()} />);
  const rows = within(await screen.findByRole("table")).getAllByRole("row");
  expect(rows[2].textContent).toContain("No change");
  await user.selectOptions(screen.getByLabelText("Metric"), "design");
  expect(rows[2].textContent).toContain("No change");
});

import { ExportContext } from "../../export-context.js";
test("the single Export action passes only the current session key", async () => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const open = vi.fn(),
      user = userEvent.setup();
    render(
      <ExportContext.Provider value={open}>
        <Growth load={load} detail={replayExample.detail} />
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
