import { expect, test } from "vitest";
import { project } from "./index.js";

test("identifies the project", () => {
  expect(project).toBe("Trace");
});
