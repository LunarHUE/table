import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // One project per package, each from its own vitest.config.ts. The Solid
    // adapter's server rendering and hydration tests compile JSX differently,
    // so each has a project of its own. The scripts project tests the CI scripts, and
    // the e2e project tests how the suite picks frameworks for a change.
    projects: [
      "packages/*",
      "packages/solid/vitest.ssr.config.ts",
      "packages/solid/vitest.hydration.config.ts",
      "scripts/vitest.config.ts",
      "e2e/vitest.config.ts",
    ],
  },
});
