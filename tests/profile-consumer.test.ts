// @vitest-environment jsdom
import { expect, test } from "vitest";
import { defaultProfile } from "@trace-internal/sdk/profile";

test("the dashboard can read the built-in profile without a worker", () => {
  const profile = defaultProfile();
  expect(profile.id).toBe("trace-default");
  expect(profile.metrics.map((metric) => metric.weight)).toEqual([
    1, 1, 1, 1, 1, 1,
  ]);
});
