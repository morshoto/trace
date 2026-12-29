// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { compileCases } from "../../../fixtures.mjs";
import { SessionSample } from "./index.js";
afterEach(cleanup);

const rows = (["codex", "claude"] as const).flatMap((provider) =>
  compileCases(
    provider,
    readFileSync(`fixtures/synthetic/v2/${provider}.json`, "utf8"),
  ),
);

test("change sample and clear private details from the page", async () => {
  const user = userEvent.setup();
  render(<SessionSample rows={rows} initialName="revoked" />);
  expect(await screen.findByText("revoked", { selector: "dd" })).toBeTruthy();
  const scenario = screen.getByLabelText("Test scenario");
  await user.selectOptions(scenario, "view_only");
  expect(await screen.findByText(/cannot be evaluated/)).toBeTruthy();
  expect(screen.queryByText("revoked", { selector: "dd" })).toBeNull();
  await user.selectOptions(scenario, "");
  expect(screen.queryByRole("article")).toBeNull();
  expect(screen.getByText("Choose a synthetic sample.")).toBeTruthy();
});

test("keyboard can change provider and conflicting records remain closed", async () => {
  const user = userEvent.setup();
  render(<SessionSample rows={rows} initialName="conflict" />);
  expect(await screen.findByText(/Conflicting records/)).toBeTruthy();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByLabelText("Provider"));
  await user.selectOptions(screen.getByLabelText("Provider"), "claude");
  expect(await screen.findByText("claude", { selector: "dd" })).toBeTruthy();
});
