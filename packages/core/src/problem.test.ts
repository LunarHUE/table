import { afterEach, expect, it, vi } from "vitest";
import { problem, type Code } from "./problem.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

const codes: readonly Code[] = [
  "feature:duplicate",
  "feature:reserved",
  "feature:cycle",
  "feature:missing",
  "feature:unknown",
  "feature:unkeyed",
  "feature:uncalled",
  "column:duplicate",
  "column:unknown",
  "row:duplicate-id",
  "store:copies",
  "store:uncounted",
  "bind:owner",
  "state:malformed",
];

it("says what went wrong in development and links to the code's entry", () => {
  vi.stubEnv("NODE_ENV", "development");
  expect(problem("column:unknown", "price")).toBe(
    '@lunarhue/table-core: No column has the id "price". https://table.lunarhue.dev/errors#core:column:unknown',
  );
  expect(problem("store:copies")).toMatch(/two copies of @lunarhue\/table-core\. Install one copy\. https:/);
});

it("names who requires a missing feature", () => {
  vi.stubEnv("NODE_ENV", "development");
  expect(problem("feature:missing", "sorting grouping")).toContain(
    'Add sorting() to this table\'s features: feature "grouping" requires it.',
  );
  expect(problem("feature:missing", "sorting")).toContain("the table uses it");
});

it("says an installed feature has no keyed state", () => {
  vi.stubEnv("NODE_ENV", "development");
  expect(problem("feature:unkeyed", "pagination")).toBe(
    '@lunarhue/table-core: Feature "pagination" has no per-row or per-column state. https://table.lunarhue.dev/errors#core:feature:unkeyed',
  );
});

it("names the feature factory to call, when it has a name", () => {
  vi.stubEnv("NODE_ENV", "development");
  expect(problem("feature:uncalled", "sorting")).toBe(
    "@lunarhue/table-core: Expected a feature instance, received a function (did you forget to call sorting()?). https://table.lunarhue.dev/errors#core:feature:uncalled",
  );
  expect(problem("feature:uncalled")).toContain("received a function (did you forget to call it?).");
});

it("has a sentence and a link for every code", () => {
  vi.stubEnv("NODE_ENV", "test");
  for (const code of codes) {
    const message = problem(code, "x");
    expect(message.startsWith("@lunarhue/table-core: ")).toBe(true);
    expect(message.endsWith(` https://table.lunarhue.dev/errors#core:${code}`)).toBe(true);
  }
});

it("says the code and the value in production", () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(problem("row:duplicate-id", "r1")).toBe("@lunarhue/table-core: row:duplicate-id r1");
  expect(problem("store:copies")).toBe("@lunarhue/table-core: store:copies");
});
