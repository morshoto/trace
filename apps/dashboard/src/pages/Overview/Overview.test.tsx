// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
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
