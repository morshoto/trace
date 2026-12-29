// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, test, expect } from "vitest";
import { Presentation } from "./index.js";
afterEach(cleanup);
const projection = {
  version: 1 as const,
  items: [
    { topic: "再試行", question: "What changed?" },
    { topic: "Second", question: "確認？" },
  ],
};
test("topics keep their order and original language without dashboard controls", () => {
  render(<Presentation projection={projection} locale="ja" />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "話し合うトピック",
  );
  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
  ).toEqual(["再試行", "Second"]);
  expect(screen.getByText("What changed?")).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});
test("revocation clears the visible projection and accessible text", () => {
  const { rerender } = render(
    <Presentation projection={projection} locale="en" />,
  );
  rerender(<Presentation locale="en" />);
  expect(screen.getByRole("status").textContent).toBe("Presentation closed");
  expect(document.body.textContent).not.toContain("What changed?");
});
