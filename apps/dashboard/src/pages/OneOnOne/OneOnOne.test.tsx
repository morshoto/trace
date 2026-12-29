// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { decisionsExample } from "../../../qa/decision-example.js";
import { OneOnOne } from "./index.js";
afterEach(cleanup);
const { key, items } = decisionsExample();
const draft = {
  version: 1 as const,
  key,
  scope: "a".repeat(64),
  correctionRevision: 0,
  memo: "PRIVATE_MEMO",
  items: [2, 0].map((i) => ({
    decisionId: items[i].id,
    suggestion: items[i].state,
    source: items[i].proposal.evidence,
    topic: "Topic " + i,
    question: "Question " + i,
  })),
};
test("shows only ordered suggestions and returns to the selected decision with a keyboard", async () => {
  const back = vi.fn(),
    user = userEvent.setup();
  render(<OneOnOne draft={draft} back={back} />);
  expect(screen.getByText(/harbor/)).toBeTruthy();
  expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
    "Topic 2",
    "Topic 0",
  ]);
  expect(screen.queryByText("PRIVATE_MEMO")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  screen.getByRole("button", { name: /Back to decision/ }).focus();
  await user.keyboard("{Enter}");
  expect(back).toHaveBeenCalledOnce();
});
