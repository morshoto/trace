import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    include: ["{apps,packages,tests}/**/*.test.{ts,tsx}"],
    css: {
      include: [/\.module\.scss$/],
      modules: { classNameStrategy: "scoped" },
    },
  },
});
