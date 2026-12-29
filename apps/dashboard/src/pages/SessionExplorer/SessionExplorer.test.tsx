// @vitest-environment jsdom
import { replayExample } from "../../../qa/replay-example.js";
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

import { LocaleProvider, LanguagePicker } from "../../locale.js";
test("language change keeps a mixed-language query, focus, revision and jump draft", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const user = userEvent.setup();
  const search = vi.fn(async () => demoSearch({ limit: 25 }));
  const mixed = "結果へ / Go to result <span>日本語</span>";
  const detailSource: typeof demoDetail = async (key) => {
    const result = await demoDetail(key);
    if (result.ok) {
      const row = result.value.session.events[1];
      if (row.kind === "message") row.text = mixed;
    }
    return result;
  };
  render(
    <LocaleProvider initial="en">
      <LanguagePicker />
      <SessionExplorer search={search} detail={detailSource} />
    </LocaleProvider>,
  );
  const query = screen.getByLabelText("Keyword");
  await user.type(query, "mixed 日本語");
  await user.selectOptions(screen.getByLabelText("Language"), "ja");
  expect(screen.getByDisplayValue("mixed 日本語")).toBe(query);
  await user.click(await screen.findByRole("button", { name: /demo-0\b/ }));
  const jump = await screen.findByLabelText("イベント番号");
  await user.type(jump, "2");
  await user.click(screen.getByRole("button", { name: "移動" }));
  const detail = await screen.findByRole("article", {
    name: "選択したイベント",
  });
  const evidence = detail.querySelector(".event-content")?.textContent;
  expect(evidence).toBe(mixed);
  expect(detail.querySelector(".event-content span")).toBeNull();
  const picker = screen.getByLabelText("言語");
  await user.selectOptions(picker, "en");
  expect(document.activeElement).toBe(picker);
  expect(screen.getByDisplayValue("2")).toBe(jump);
  expect(screen.getByRole("article", { name: "Selected event" })).toBe(detail);
  expect(detail.querySelector(".event-content")?.textContent).toBe(evidence);
  expect(detail.textContent).toContain("event-2");
});
