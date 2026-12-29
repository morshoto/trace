// @vitest-environment jsdom
import { replayExample } from "../../../qa/replay-example.js";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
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
    "unavailable",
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
    const selected = screen.getByRole("article").textContent;
    expect(selected).toContain("2026-01-02T00:00:00.000Z · result_b2");
    expect(selected).toContain("Line 4 · Block 2");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(await row());
  } finally {
    scroll.mockRestore();
  }
});

import { LocaleProvider, LanguagePicker } from "../../locale.js";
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
    await user.click(await screen.findByRole("button", { name: "team" }));
    expect(open).toHaveBeenCalledWith({
      from: "2026-11-01",
      directory: expect.stringMatching(/^dir_/),
    });
  } finally {
    scroll.mockRestore();
  }
});
