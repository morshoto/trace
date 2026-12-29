// @vitest-environment jsdom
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
    stats: vi
      .fn()
      .mockResolvedValueOnce({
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
