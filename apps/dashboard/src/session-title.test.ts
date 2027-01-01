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

test.each([
  "PIN1234",
  "My 2FA 1234",
  "OTP12345",
  "password1234",
  row.id,
  "Exit code 0",
  "Tool call completed",
])("do not republish an unsafe basename %s", (name) => {
  const result = sessionTitle(
    {
      ...row,
      labelSource: "id",
      label: row.id,
      directory: { key: "demo", label: name },
      startedAt: null,
    },
    "en",
    "Untitled",
  );
  expect(result).toBe("Untitled");
});
test("do not tag a directory alias of a stable key as a project", () => {
  expect(
    sessionTitle(
      {
        ...row,
        id: "internal-reference",
        labelSource: "id",
        directory: { key: "demo", label: "internal-reference" },
        startedAt: null,
      },
      "en",
      "Untitled",
    ),
  ).toBe("Untitled");
});
