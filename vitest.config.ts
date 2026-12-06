import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": new URL("./tests/fixtures/server-only.ts", import.meta.url).pathname },
  },
  test: {
    // Two environments: logic and server tests run in Node; React component tests need a DOM (jsdom).
    projects: [
      { extends: true, test: { name: "node", include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"], environment: "node" } },
      { extends: true, test: { name: "dom", include: ["tests/components/**/*.test.tsx"], environment: "jsdom", setupFiles: ["tests/components/setup.ts"] } },
    ],
    // Report every source file, not only those the tests import, so untested files count as 0%.
    // src/components/ui is generated shadcn code (CLAUDE.md), not ours to test.
    coverage: { include: ["src/**/*.{ts,tsx}"], exclude: ["src/components/ui/**", "src/generated/**"] },
  },
});
