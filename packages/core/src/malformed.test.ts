import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineTable } from "./define-table.js";
import { filtering, remoteFiltering } from "./features/filtering.js";
import { pagination, remotePagination } from "./features/pagination.js";
import { selection } from "./features/selection.js";
import { remoteSorting, sorting } from "./features/sorting.js";
import { columnLayout, visibility } from "./features/visibility.js";
import { defineStateAdapter, resolveTableState } from "./state-adapter.js";
import { createTableStore } from "./store.js";

interface User {
  readonly id: string;
  readonly name: string;
  readonly age: number;
}

interface Filters {
  readonly q: string;
}

const features = {
  client: [
    sorting(),
    filtering<Filters, User>({ rows: (row, { q }) => row.name.includes(q.trim()), initial: { q: "own" } }),
    pagination({ sizes: [20, 50] }),
    selection(),
    visibility(),
    columnLayout(),
  ] as const,
  remote: [
    remoteSorting(),
    remoteFiltering<Filters>({ initial: { q: "own" } }),
    remotePagination({ sizes: [20, 50] }),
    selection(),
    visibility(),
    columnLayout(),
  ] as const,
};

const tables = {
  client: defineTable<User>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.key("name", { sortable: true }), col.key("age", { sortable: true })],
    features: features.client,
    initialState: { filtering: { q: "a" } },
  }),
  remote: defineTable<User>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.key("name", { sortable: true }), col.key("age", { sortable: true })],
    features: features.remote,
    initialState: { filtering: { q: "a" } },
  }),
};

const names = ["sorting", "filtering", "pagination", "selection", "visibility", "columnLayout"] as const;

const adapter = defineStateAdapter({ features: names, parse: (text: string) => JSON.parse(text), serialize: () => "" });

const layout = { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: {} };
const page = { pageIndex: 0, pageSize: 20 };
const nothing = { mode: "ids", ids: [] };

/** The slice, its JSON, the state it loads as, and what the warning says after the slice's name. */
const cases: readonly (readonly [name: (typeof names)[number], text: string, expected: unknown, warning: string])[] = [
  ...["null", "5", '"text"', "{}"].map((text) => ["sorting", text, [], ""] as const),
  ["sorting", '[null,{"desc":true},{"id":5,"desc":true},{"id":"age","desc":true}]', [{ id: "age", desc: true }], "0, 1.id, 2.id"],
  ["sorting", '[{"id":"name"},{"id":"age","desc":"yes"}]', [{ id: "name", desc: false }, { id: "age", desc: false }], "0.desc, 1.desc"],
  ...["null", "5", '"text"', "[]"].map((text) => ["filtering", text, { q: "a" }, ""] as const),
  ...["null", "5", '"text"', "[]"].map((text) => ["pagination", text, page, "pageIndex, pageSize"] as const),
  ["pagination", '{"pageIndex":"2","pageSize":50}', { pageIndex: 0, pageSize: 50 }, "pageIndex"],
  ["pagination", '{"pageIndex":2,"pageSize":null,"cursor":"c"}', { pageIndex: 2, pageSize: 20, cursor: "c" }, "pageSize"],
  ["pagination", '{"pageIndex":2,"pageSize":50,"cursor":7}', { pageIndex: 2, pageSize: 50 }, "cursor"],
  ...["null", "5", '"text"', "[]", '{"mode":"some"}'].map((text) => ["selection", text, nothing, "mode"] as const),
  ["selection", '{"mode":"ids","ids":"r1"}', nothing, "ids"],
  ["selection", '{"mode":"all"}', nothing, "except"],
  ...["null", "5", '"text"', "[]", '{"hidden":"name"}'].map((text) => ["visibility", text, { hidden: [] }, "hidden"] as const),
  ...["null", "5", '"text"', "[]"].map(
    (text) => ["columnLayout", text, layout, "hidden, order, pinned.start, pinned.end, sizes"] as const,
  ),
  ["columnLayout", '{"pinned":{"left":["name"]}}', layout, "pinned.start, pinned.end"],
  ["columnLayout", '{"pinned":{"start":["name"],"end":"age"}}', { ...layout, pinned: { start: ["name"], end: [] } }, "pinned.end"],
  ["columnLayout", '{"pinned":null}', layout, "pinned.start, pinned.end"],
];

const warn = vi.fn<(message: string) => void>();

beforeEach(() => {
  vi.stubGlobal("console", { warn });
});
afterEach(() => {
  warn.mockClear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each(["client", "remote"] as const)("malformed state in a %s table", (kind) => {
  const def = tables[kind];

  it.each(cases)("resolves %s given as %s", (name, text, expected) => {
    const resolved = resolveTableState(def, JSON.parse(`{"${name}":${text}}`));
    expect(resolved.state[name]).toEqual(expected);
    expect(adapter.resolve(def, `{"${name}":${text}}`)).toEqual(resolved);
    // The other slices keep their defaults.
    expect({ ...resolved.state, [name]: undefined }).toEqual({ ...resolveTableState(def).state, [name]: undefined });
  });

  it.each(cases)("reads a bound %s given as %s", (name, text, expected) => {
    // Every field an owner leaves out counts as missing, since a store has no partial state to merge.
    const state: unknown = JSON.parse(text);
    const bind = Object.fromEntries([[name, { kind: "controlled" as const, state, onStateChange: () => {} }]]);
    const table = createTableStore(def, { bind });
    expect(table.getState()[name]).toEqual(expected);
    expect(table.getServerState()[name]).toEqual(expected);
    // Reads stay stable, or React would render forever.
    expect(table.getState()[name]).toBe(table.getState()[name]);
    expect(() => table.getRequestKey()).not.toThrow();
  });
});

const says = (name: string, fields: string) => {
  const text = fields
    ? `The "${name}" state has missing or wrong-typed fields, which count as empty: ${fields}.`
    : `The "${name}" state has the wrong type, so the table ignores it.`;
  return `@lunarhue/table-core: ${text} https://table.lunarhue.dev/errors#core:state:malformed`;
};

it.each(["development", "production"])("names the slice and fields, once each and only in development, in %s", async (env) => {
  vi.stubEnv("NODE_ENV", env);
  // A fresh copy of the modules, since each copy gives a warning once.
  vi.resetModules();
  const core = await import("./index.js");
  const def = core.defineTable<User>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.key("name", { sortable: true }), col.key("age", { sortable: true })],
    features: [
      core.sorting(),
      core.remoteFiltering<Filters>({ initial: { q: "" } }),
      core.pagination(),
      core.selection(),
      core.visibility(),
      core.columnLayout(),
    ],
  });
  // Stale ids, out-of-range numbers and partial pages are fixed without a warning.
  core.resolveTableState(
    def,
    JSON.parse(
      `{"sorting":[{"id":"gone","desc":true}],"filtering":{"q":"x"},"pagination":{"pageIndex":-1},
        "selection":{"mode":"all","except":["r1"]},"visibility":{"hidden":["gone"]},"columnLayout":${JSON.stringify(layout)}}`,
    ),
  );
  expect(warn).not.toHaveBeenCalled();

  const seen = new Set<string>();
  for (const [name, text, , fields] of cases) {
    const message = says(name, fields);
    const isNew = env === "development" && !seen.has(message);
    seen.add(message);
    warn.mockClear();
    core.resolveTableState(def, JSON.parse(`{"${name}":${text}}`));
    expect(warn.mock.calls, `${name} ${text}`).toEqual(isNew ? [[message]] : []);
  }
});

it("falls back to the feature's own filters when the table's starting ones are malformed too", () => {
  const def = defineTable<User>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.key("name")],
    features: [remoteFiltering<Filters>({ initial: { q: "own" } })],
    initialState: JSON.parse('{"filtering":null}'),
  });
  expect(createTableStore(def).getState().filtering).toEqual({ q: "own" });
  expect(resolveTableState(def, JSON.parse('{"filtering":null}')).request).toEqual({ filtering: { q: "own" } });
});
