// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { demoDetail, demoSearch } from "../../demo-search.js";
import { SessionExplorer } from "./index.js";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("keyboard opens and closes a selected session at the same row", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<SessionExplorer search={demoSearch} detail={demoDetail} />);
  const result = await screen.findByRole("button", { name: /demo-0\b/ });
  result.focus();
  await user.keyboard("{Enter}");
  expect(
    await screen.findByRole("list", { name: "Event timeline" }),
  ).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(
    await screen.findByRole("button", { name: /demo-0\b/ }),
  );
});

test("no matches recover without changing providers behind the user's back", async () => {
  const user = userEvent.setup();
  render(<SessionExplorer search={demoSearch} />);
  await user.type(screen.getByLabelText("Keyword"), "absent");
  expect(await screen.findByText("No matching sessions.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText("14 sessions on this page")).toBeTruthy();
});

test("chart drill-down preserves activity days until filters are cleared", async () => {
  const user = userEvent.setup();
  const search = vi.fn().mockResolvedValue({
    ok: true,
    value: { items: [], partial: false, cursor: null },
  });
  const initialFilters = {
    provider: "codex",
    from: "1970-01-02",
    to: "1970-01-02",
    dateMode: "activity",
  } as const;
  render(<SessionExplorer search={search} initialFilters={initialFilters} />);
  await screen.findByText("No matching sessions.");
  expect(search).toHaveBeenCalledWith({ ...initialFilters, limit: 25 });
  expect(
    screen.getByText("Dates match any event in the session."),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(search).toHaveBeenLastCalledWith({ limit: 25 });
  expect(
    screen.queryByText("Dates match any event in the session."),
  ).toBeNull();
});

import { replayExample } from "../../../qa/replay-example.js";
test("round trips a tool pair without crediting adjacent blocks", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<SessionExplorer {...replayExample} />);
  await user.click(await screen.findByRole("button", { name: /shared/ }));
  const button = (name: RegExp) => screen.getByRole("button", { name });
  const selected = () => screen.getByRole("article").textContent;
  await user.click(
    await screen.findByRole("button", { name: /2 · Tool call/ }),
  );
  expect(selected()).toContain("Call ID pair");
  await user.click(button(/Go to result/));
  expect(document.activeElement).toBe(button(/3 · Tool result/));
  expect(selected()).toContain("Line 4 · Block 0 · Call ID pair");
  await user.click(button(/Go to call/));
  expect(document.activeElement).toBe(button(/2 · Tool call/));
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(selected()).toContain("4 · Gap");
  expect(selected()).toContain("Line 4 · Block 1");
  expect(selected()).not.toContain("Call ID");
  await user.keyboard("{ArrowDown}");
  expect(selected()).toContain("5 · unknown");
});
