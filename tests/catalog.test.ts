import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("dashboard catalog stays local with telemetry disabled", () => {
  const { scripts } = JSON.parse(
    readFileSync("apps/dashboard/package.json", "utf8"),
  );
  expect(scripts.storybook).toContain("storybook dev");
  expect(scripts.storybook).toContain("--host 127.0.0.1");
  expect(scripts["build-storybook"]).toContain("storybook build");
  for (const command of [scripts.storybook, scripts["build-storybook"]]) {
    expect(command).toContain("STORYBOOK_DISABLE_TELEMETRY=1");
  }
});

test("the catalog omits usage metadata and update notifications", async () => {
  const { default: config } = await import(
    "../apps/dashboard/.storybook/main.js"
  );
  expect(config.core).toMatchObject({
    disableTelemetry: true,
    disableProjectJson: true,
    disableWhatsNewNotifications: true,
  });
});
