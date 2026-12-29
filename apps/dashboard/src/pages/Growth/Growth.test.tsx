// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { example } from "../../../qa/growth-example.js";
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
