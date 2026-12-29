// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import {
  catalog,
  en,
  ja,
  chooseLocale,
  LocaleProvider,
  LanguagePicker,
} from "./locale.js";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});
test("a valid saved choice wins, then the first supported browser language", () => {
  expect(chooseLocale("en", ["ja-JP"])).toBe("en");
  expect(chooseLocale(null, ["fr", "JA-jp"])).toBe("ja");
  expect(chooseLocale("invalid", ["en-GB", "ja"])).toBe("en");
  expect(chooseLocale("invalid", ["javascript", "fr"])).toBe("en");
  expect(chooseLocale(null, [])).toBe("en");
});
test("catalogs stay paired with English fallback for missing strings", () => {
  expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
  expect(catalog({ theme: "配色" }).overview).toBe("Overview");
  expect(catalog({ theme: "配色" }).theme).toBe("配色");
});
test("stored settings are optional for keyboard language changes", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw Error();
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw Error();
  });
  const user = userEvent.setup();
  render(
    <LocaleProvider>
      <LanguagePicker />
    </LocaleProvider>,
  );
  await user.tab();
  const picker = screen.getByRole("combobox", { name: "Language" });
  await user.selectOptions(picker, "ja");
  expect(document.documentElement.lang).toBe("ja");
  expect(document.activeElement).toBe(picker);
  expect(screen.getByLabelText("言語")).toBe(picker);
});
