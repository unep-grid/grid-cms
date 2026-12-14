import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "examples/site/islands/widgets/**/*.test.ts",
      "packages/*/test/**/*.test.{ts,tsx}",
    ],
    exclude: ["**/node_modules/**", ".data/**"],
  },
});
