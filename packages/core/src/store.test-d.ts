import { describe, expectTypeOf, it } from "vitest";
import type { AnyColumnView, ColumnPipelineResult, ColumnView } from "./column-pipeline.js";
import { defineTable, type StateOf, type Table, type TableOf } from "./define-table.js";
import { filtering, makeDef, pagination, selection, sorting, type PageState, type User } from "./fixtures/table.js";
import { remoteFiltering } from "./features/filtering.js";
import type { DataRow, DetailRow, Row, TableRowsView } from "./row-pipeline.js";
import { createTableStore, type TableStore, type TableStoreOptions } from "./store.js";

const def = makeDef();
const store = createTableStore(def);
type Sorting = ReturnType<typeof sorting>;
type Pagination = ReturnType<typeof pagination>;

it("is the table its definition makes, and fits a generic table of fewer features", () => {
  expectTypeOf(store).toEqualTypeOf<TableStore<typeof def>>();
  expectTypeOf(store).toExtend<TableOf<typeof def>>();
  expectTypeOf(store).toExtend<Table<User, readonly [Sorting]>>();
  expectTypeOf(store).toExtend<Table<User, readonly [Sorting, Pagination]>>();
  expectTypeOf(store).not.toExtend<Table<{ readonly other: true }, readonly [Sorting]>>();
  expectTypeOf(store.sorting.sortBy).toEqualTypeOf<(id: string, desc?: boolean) => void>();
});

it("types feature state by name, with column ids narrowed", () => {
  expectTypeOf(store.getFeatureState("sorting")).toEqualTypeOf<readonly { readonly id: "name" | "age"; readonly desc: boolean }[]>();
  expectTypeOf(store.getFeatureState("pagination")).toEqualTypeOf<PageState>();
  expectTypeOf(store.getServerFeatureState("filtering")).toEqualTypeOf<{ query: string }>();
  expectTypeOf(store.getState().selection).toEqualTypeOf<Readonly<Record<string, boolean>>>();
  // @ts-expect-error: no feature is named "nope"
  store.getFeatureState("nope");
});

it("types the request from the features with a request seam", () => {
  expectTypeOf(store.getRequest()).toEqualTypeOf<{
    readonly sorting: { sort: string[] };
    readonly filtering: { query: string };
  }>();
  expectTypeOf(store.getRequestKey()).toBeString();
});

it("types rows and columns by the table's row type", () => {
  const view = store.computeRows([]);
  expectTypeOf(view).toEqualTypeOf<TableRowsView<User>>();
  expectTypeOf(store.getColumns()).toEqualTypeOf<ColumnPipelineResult<User>>();
  // @ts-expect-error: the data must be the table's rows
  store.computeRows([{ id: "a" }]);
  expectTypeOf(view.orderedRows).toEqualTypeOf<readonly Row<User>[] | undefined>();
  const row = view.rows[0];
  if (row?.kind === "detail") {
    expectTypeOf(row).toEqualTypeOf<DetailRow<User>>();
    expectTypeOf(row.parentId).toBeString();
    expectTypeOf(row.canExpand).toEqualTypeOf<false>();
  } else if (row) {
    expectTypeOf(row).toEqualTypeOf<DataRow<User>>();
    expectTypeOf(row.parentId).toEqualTypeOf<string | null>();
  }
  expectTypeOf<Row<User>["original"]>().toEqualTypeOf<User>();
});

it("types bindings by slice", () => {
  createTableStore(def, {
    bind: { filtering: { kind: "controlled", state: { query: "" }, onStateChange: () => {} } },
    omitColumns: ["email"],
  });
  createTableStore(def, {
    // @ts-expect-error: the binding's value must be the slice's
    bind: { filtering: { kind: "controlled", state: { q: 1 }, onStateChange: () => {} } },
  });
  store.updateOptions({ meta: { page: "users" } });
  expectTypeOf(selection.featureName).toEqualTypeOf<"selection">();
  expectTypeOf(filtering.featureName).toEqualTypeOf<"filtering">();
});

it("types initialState by slice, for making a table only", () => {
  createTableStore(def, { initialState: { sorting: [{ id: "name", desc: true }] } });
  expectTypeOf<{ readonly initialState: StateOf<typeof def> }>().toExtend<TableStoreOptions<typeof def>>();
  // @ts-expect-error: the table has no such column
  createTableStore(def, { initialState: { sorting: [{ id: "nope", desc: true }] } });
  // @ts-expect-error: no feature is named "sortng"
  createTableStore(def, { initialState: { sortng: [] } });
  // @ts-expect-error: a slice is given whole
  createTableStore(def, { initialState: { pagination: { pageIndex: 1 } } });
  // @ts-expect-error: `updateOptions` doesn't take it
  store.updateOptions({ initialState: { sorting: [] } });
});

it("keeps every slice of initialState optional, even one the definition must set", () => {
  const filtered = defineTable<User>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.key("name")],
    features: [remoteFiltering<{ readonly role: "admin" | "member" }>()],
    initialState: { filtering: { role: "admin" } },
  });
  expectTypeOf<{ readonly initialState: {} }>().toExtend<TableStoreOptions<typeof filtered>>();
  createTableStore(filtered, { initialState: { filtering: { role: "member" } } });
});

it("fits a column view of any rows into AnyColumnView", () => {
  expectTypeOf<ColumnView<User>>().toExtend<AnyColumnView>();
  expectTypeOf<ColumnView<{ readonly total: number }>>().toExtend<AnyColumnView>();
  // `getValue` would get rows it can't read.
  expectTypeOf<ColumnView<User>>().not.toExtend<ColumnView>();
  const columns: readonly AnyColumnView[] = store.getColumns().visibleColumns;
  expectTypeOf(columns[0]?.label).toEqualTypeOf<string | undefined>();
  // @ts-expect-error: the row type isn't known
  columns[0]?.column.getValue?.({ id: "a" });
});

const onEdit = (_id: string) => {};

describe("typed meta", () => {
  interface Actions {
    readonly onEdit: (id: string) => void;
  }
  const config = { getRowId: (user: User) => user.id, columns: [] } as const;
  const typed = defineTable<User, Actions>()(config);

  it("requires meta of the type", () => {
    const made = createTableStore(typed, { meta: { onEdit } });
    expectTypeOf(made.meta).toEqualTypeOf<Actions>();
    expectTypeOf(made).toExtend<Table<User>>();
    expectTypeOf<TableStoreOptions<typeof typed>["meta"]>().toEqualTypeOf<Actions>();
    // @ts-expect-error: the options must give meta
    createTableStore(typed);
    // @ts-expect-error: the options must give meta
    createTableStore(typed, { omitColumns: [] });
    // @ts-expect-error: `onEdit` is missing
    createTableStore(typed, { meta: {} });
    // @ts-expect-error: `onEdit` takes a string
    createTableStore(typed, { meta: { onEdit: (id: number) => id } });
    // @ts-expect-error: `other` is no member of the meta
    createTableStore(typed, { meta: { onEdit, other: 1 } });
  });

  it("lets an update leave meta out, but checks one it gives", () => {
    const made = createTableStore(typed, { meta: { onEdit } });
    expectTypeOf(made.updateOptions).toBeCallableWith({ omitColumns: [] });
    made.updateOptions({ meta: { onEdit } });
    // @ts-expect-error: `onEdit` is missing
    made.updateOptions({ meta: {} });
  });

  it("keeps meta optional when it is untyped or every member is optional", () => {
    createTableStore(def, undefined);
    createTableStore(def, { meta: { anything: 1 } });
    const loose = defineTable<User, { readonly locale?: string }>()(config);
    expectTypeOf(createTableStore(loose).meta.locale).toEqualTypeOf<string | undefined>();
    // @ts-expect-error: the locale is a string
    createTableStore(loose, { meta: { locale: 1 } });
  });
});
