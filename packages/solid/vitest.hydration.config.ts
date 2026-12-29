import solid from "@solidjs/vite-plugin";
import { packageTests } from "../../vitest.base.ts";

// Hydration tests: Solid's browser build in jsdom, with JSX compiled to DOM
// code that claims the server's markup instead of building its own.
const config = packageTests({ conditions: ["browser", "development|production"] });

export default {
  ...config,
  plugins: [solid({ solid: { hydratable: true } })],
  test: {
    ...config.test,
    name: "@lunarhue/table-solid hydration",
    environment: "jsdom",
    include: ["src/**/*.hydration.test.tsx"],
    typecheck: { enabled: false },
  },
};
