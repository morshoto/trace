import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@trace-internal/sdk/profile": fileURLToPath(
        new URL("./packages/sdk/src/profile.ts", import.meta.url),
      ),
      "@trace-internal/sdk": fileURLToPath(
        new URL("./packages/sdk/src/index.ts", import.meta.url),
      ),
    },
  },
  esbuild: { jsx: "automatic" },
  test: {
    include: ["{apps,packages,tests}/**/*.test.{ts,tsx}"],
    css: {
      include: [/\.module\.scss$/],
      modules: { classNameStrategy: "scoped" },
    },
  },
});
