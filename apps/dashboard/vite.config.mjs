import { readFileSync } from "node:fs";
import { compileCases } from "./fixtures.mjs";

const rows = ["codex", "claude"].flatMap((provider) =>
  compileCases(
    provider,
    readFileSync(
      new URL(`../../fixtures/synthetic/v2/${provider}.json`, import.meta.url),
      "utf8",
    ),
  ),
);
export default ({ mode }) => ({
  define: { __SYNTHETIC_CASES__: JSON.stringify(rows), __QA__: mode === "qa" },
});
