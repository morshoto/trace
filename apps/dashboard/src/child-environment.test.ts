import { expect, test } from "vitest";
import { childEnvironment } from "./child-environment.js";

test("browser and picker environments omit evaluator credentials without mutating worker settings", () => {
  const env = {
    PATH: "synthetic",
    TRACE_CODEX_API_KEY: "synthetic",
    trace_codex_api_key: "other",
    TRACE_CODEX_POLICY: "allow",
    TRACE_CODEX_MODEL: "example",
  };
  expect(childEnvironment(env)).toEqual({ PATH: "synthetic" });
  expect(env.TRACE_CODEX_API_KEY).toBe("synthetic");
});

test("browser and picker never read credential values", () => {
  const env = {
    PATH: "synthetic",
    get TRACE_CODEX_API_KEY(): string {
      throw Error("credential read");
    },
    get OPENAI_API_KEY(): string {
      throw Error("credential read");
    },
  };
  expect(childEnvironment(env)).toEqual({ PATH: "synthetic" });
});

test.each([
  "ANTHROPIC_AUTH_TOKEN",
  "AZURE_OPENAI_API_KEY",
  "OPENAI_ADMIN_KEY",
  "UNRECOGNIZED_SETTING",
])("only read allowlisted desktop settings, excluding %s", (name) => {
  const desktop = {
    PATH: "synthetic",
    HOME: "synthetic-home",
    DISPLAY: "synthetic-display",
    PLAYWRIGHT_BROWSERS_PATH: "synthetic-browser",
  };
  const env = {
    ...desktop,
    get [name](): string {
      throw Error("unexpected environment read");
    },
  };
  expect(childEnvironment(env)).toEqual(desktop);
});
