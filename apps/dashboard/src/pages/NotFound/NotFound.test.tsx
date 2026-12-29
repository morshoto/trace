// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, expect, test } from "vitest";
import { NotFound } from "./index.js";
import styles from "./NotFound.module.scss";

afterEach(cleanup);
test("the scoped recovery link returns keyboard users to Overview", async () => {
  window.location.hash = "#missing";
  render(<NotFound />);
  const link = screen.getByRole("link", { name: "Return to overview" });
  expect(link.classList.contains(styles.recovery)).toBe(true);
  const user = userEvent.setup();
  await user.tab();
  expect(document.activeElement).toBe(link);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(window.location.hash).toBe("#overview"));
});

import { LocaleProvider, LanguagePicker } from "../../locale.js";
test("Japanese recovery keeps the same route", async () => {
  render(
    <LocaleProvider initial="ja">
      <LanguagePicker />
      <NotFound />
    </LocaleProvider>,
  );
  expect(
    screen.getByRole("link", { name: "概要に戻る" }).getAttribute("href"),
  ).toBe("#overview");
});
