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

import { useLocale } from "./locale.js";
test("catalogs cover status codes, chart counts and jump controls inside a dialog", async () => {
  expect(Object.keys(ja.codes).sort()).toEqual(Object.keys(en.codes).sort());
  function Prompt() {
    const { m, eventLabel, value } = useLocale();
    return (
      <dialog open aria-label={m.detail}>
        <output>
          {value("failed")} · {eventLabel(10000)}
        </output>
        <button type="button">{m.jump}</button>
        <p>{m.noMatches}</p>
      </dialog>
    );
  }
  render(
    <LocaleProvider initial="en">
      <LanguagePicker />
      <Prompt />
    </LocaleProvider>,
  );
  const dialog = screen.getByRole("dialog", { name: "Session detail" });
  await userEvent
    .setup()
    .selectOptions(screen.getByLabelText("Language"), "ja");
  expect(screen.getByRole("dialog", { name: "セッション詳細" })).toBe(dialog);
  expect(dialog.textContent).toContain("失敗 · 10,000 件");
  expect(dialog.textContent).toContain("該当するセッションはありません。");
  expect(screen.getByRole("button", { name: "移動" })).toBeTruthy();
});
