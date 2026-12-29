// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { NotFound } from "./index.js";
import styles from "./NotFound.module.scss";

afterEach(cleanup);
test("the scoped recovery link returns keyboard users to Overview", async () => {
  window.location.hash = "#missing";
  render(<NotFound />);
  const link = screen.getByRole("link", { name: "Return to overview" });
  expect(link.classList.contains(styles.recovery)).toBe(true);
  link.focus();
  expect(document.activeElement).toBe(link);
  fireEvent.click(link);
  await waitFor(() => expect(window.location.hash).toBe("#overview"));
});
