import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": new URL("./tests/fixtures/server-only.ts", import.meta.url).pathname },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    environment: "node",
    // Report every source file, not only those the tests import, so untested files count as 0%.
    // src/components/ui is generated shadcn code (CLAUDE.md), not ours to test.
    coverage: { include: ["src/**/*.{ts,tsx}"], exclude: ["src/components/ui/**"] },
  },
});
