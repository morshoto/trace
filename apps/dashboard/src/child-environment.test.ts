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
