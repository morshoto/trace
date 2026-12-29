// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { LocaleProvider } from "../../locale.js";
import { decisionsExample } from "../../../qa/decision-example.js";
import { DecisionReview } from "./index.js";
afterEach(cleanup);
const data = decisionsExample();
const props = {
  sessionKey: data.key,
  load: async () => ({ ok: true as const, value: data }),
  back: vi.fn(),
};
test("keyboard selects exact alternatives, ambiguous, free text and pending replies", async () => {
  const user = userEvent.setup();
  render(<DecisionReview {...props} />);
  const detail = await screen.findByRole("article", { name: "When?" });
  expect(within(detail).getByText("Soon")).toBeTruthy();
  expect(within(detail).getAllByText("Later")).toHaveLength(2);
  expect(within(detail).getByText("Selected")).toBeTruthy();
  expect(within(detail).getByText("Unknown rationale")).toBeTruthy();
  expect(within(detail).getByText("No observed result")).toBeTruthy();
  const list = screen.getByRole("list", { name: "Decisions" });
  const buttons = within(list).getAllByRole("button");
  expect(buttons).toHaveLength(4);
  buttons[0].focus();
  await user.keyboard("{Tab}{Enter}");
  expect(document.activeElement).toBe(buttons[1]);
  expect(
    within(screen.getByRole("article")).getByText("Ambiguous reply"),
  ).toBeTruthy();
  expect(screen.queryByText("Selected")).toBeNull();
  await user.keyboard("{Tab}{Enter}");
  expect(screen.getByText("午後")).toBeTruthy();
  await user.keyboard("{Tab}{Enter}");
  expect(screen.getByText("No recorded reply")).toBeTruthy();
  expect(screen.queryByText("Confirmed")).toBeNull();
  await user.keyboard("{Escape}");
  expect(props.back).toHaveBeenCalledOnce();
});
test("localizes labels while preserving recorded language", async () => {
  render(
    <LocaleProvider initial="ja">
      <DecisionReview {...props} />
    </LocaleProvider>,
  );
  const card = await screen.findByRole("article", { name: "When?" });
  expect(within(card).getByText("選択済み")).toBeTruthy();
  expect(within(card).getAllByText("Later")).toHaveLength(2);
});
test("never render a response from another revision", async () => {
  render(
    <DecisionReview {...props} sessionKey={{ ...data.key, revision: 7 }} />,
  );
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Later")).toBeNull();
});
test("empty analysis is distinct from unavailable evidence", async () => {
  render(
    <DecisionReview
      {...props}
      load={async () => ({ ok: true, value: { ...data, items: [] } })}
    />,
  );
  expect(await screen.findByText("No decisions found.")).toBeTruthy();
});
test("separate inferred action, conflict and failure from the recorded reply", async () => {
  const value = decisionsExample("outcomes");
  render(
    <DecisionReview {...props} load={async () => ({ ok: true, value })} />,
  );
  const card = await screen.findByRole("article");
  for (const label of [
    "Revised",
    "Conflicting evidence",
    "Failed",
    "Reported pass",
    "Unresolved risk",
  ])
    expect(within(card).getByText(label)).toBeTruthy();
});
