import { expect, test } from "vitest";
import { sessionTitle } from "./session-title.js";

const row = {
  id: "e0df40e1-e44e-4eee-8171-8c923ab41331",
  directory: { key: "demo", label: "Garden" },
  startedAt: new Date(2026, 11, 4, 15, 8).getTime(),
  lastActivity: null,
};
const format = (
  label: string,
  labelSource: "recorded" | "derived" | "id" = "recorded",
) => sessionTitle({ ...row, label, labelSource }, "en", "Untitled");

test("preserve meaningful indexed titles and short requests", () => {
  expect(format("  Collect examples  ")).toBe("Collect examples");
  expect(format("不具合を直してください", "derived")).toBe(
    "不具合を直してください",
  );
  expect(format("Explain this JSON object", "derived")).toBe(
    "Explain this JSON object",
  );
});

test.each([
  row.id,
  "Run e0df40e1-e44e-4eee-8171-8c923ab41331",
  '{"ok":true}',
  "[1,2]",
  "tool_result: done",
  "   ",
  "/private/demo",
  "api_key=example",
  "demo@example.invalid",
  "Untitled",
])("use directory and local time for unusable title %s", (value) => {
  expect(format(value)).toBe("Garden · Dec 4, 2026, 3:08 PM");
});

test("never derive display text from the stable key or an unknown directory", () => {
  expect(
    sessionTitle(
      {
        ...row,
        directory: { key: "unknown", label: "Unknown" },
        startedAt: null,
        labelSource: "id",
        label: row.id,
      },
      "ja",
      "無題",
    ),
  ).toBe("無題");
});
