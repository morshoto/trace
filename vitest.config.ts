import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@trace-internal/sdk": new URL(
        "./packages/sdk/src/index.ts",
        import.meta.url,
      ).pathname,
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
