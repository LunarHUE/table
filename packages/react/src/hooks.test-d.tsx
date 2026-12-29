import { useState, type CSSProperties, type ReactNode } from "react";
import { describe, expectTypeOf, it } from "vitest";
import {
  columnLayout,
  defineCell,
  defineColumn,
  defineColumns,
  defineFeature,
  defineRenderers,
  defineTable,
  featureOf,
  hasFeature,
  pagination,
  pinStyle,
  remoteSorting,
  selectable,
  selection,
  sorting,
  useCellState,
  useColumnState,
  useCursorPagination,
  useFeatureState,
  useHeaderGroups,
  useIsFiltered,
  usePagination,
  useRowState,
  useSelectAll,
  useSelection,
  useTable,
  useTableMeta,
  useTableRequest,
  useTableRows,
  useVisibleColumns,
  visibility,
  type AnyColumnView,
  type AnyTable,
  type AnyTableDef,
  type CellApi,
  type CellProps,
  type FooterApi,
  type ColumnView,
  type HeaderApi,
  type HeaderCell,
  type HeaderGroup,
  type CursorPaginationControls,
  type NoPartApi,
  type PaginationControls,
  type Row,
  type RowOf,
  type SelectAllControls,
  type SelectionCellApi,
  type SelectionHeaderApi,
  type SelectionSummary,
  type SortDir,
  type SortingApi,
  type SortingState,
  type StateOf,
  type Table,
  type TableOptionsArgs,
  type TableRowsView,
  type TableStore,
} from "./index.js";
import { DateCell, userTable, type User } from "./test/fixtures.js";

type Pagination = ReturnType<typeof pagination>;

function DataTable<TRow>({ table, data }: { readonly table: Table<TRow, readonly [Pagination]>; readonly data: readonly TRow[] }) {
  const view = useTableRows(table, data);
  expectTypeOf(view).toEqualTypeOf<TableRowsView<TRow>>();
  expectTypeOf(usePagination(table, view)).toEqualTypeOf<PaginationControls>();
  expectTypeOf(usePagination(table, view).pageNumber).toEqualTypeOf<number>();
  expectTypeOf(usePagination(table, view).next).toEqualTypeOf<() => void>();
  expectTypeOf(useCursorPagination(table, { next: null })).toEqualTypeOf<CursorPaginationControls>();
  expectTypeOf(useCursorPagination(table, undefined).next).toEqualTypeOf<() => void>();
  // @ts-expect-error -- a cursor is a string.
  useCursorPagination(table, { next: 1 });
  expectTypeOf(useIsFiltered(table)).toEqualTypeOf<boolean>();
  if (hasFeature(table, sorting)) expectTypeOf(table.sorting.toggle).toBeFunction();
  // @ts-expect-error -- the generic table isn't known to have selection.
  useSelectAll(table, view.rows);
  return null;
}

/** One wrapper for any definition, with the row type taken from it. */
function DefTable<TDef extends AnyTableDef>({
  def,
  data,
  options,
}: {
  readonly def: TDef;
  readonly data: readonly RowOf<TDef>[];
  readonly options: TableOptionsArgs<TDef>;
}) {
  const table = useTable(def, ...options);
  const view = useTableRows(table, data, { totalCount: data.length });
  expectTypeOf(view).toEqualTypeOf<TableRowsView<RowOf<TDef>>>();
  // @ts-expect-error -- rows of another type.
  useTableRows(table, [{ other: true }]);
  return null;
}

/** A helper two tables of different rows share. */
function SortButtons({ table, columns }: { readonly table: AnyTable & { readonly sorting: SortingApi }; readonly columns: readonly AnyColumnView[] }) {
  return columns.map((column) => (
    <button key={column.id} onClick={() => table.sorting.toggle(column.id)}>
      {column.label}
    </button>
  ));
}

const SelectCell = ({ cell }: { readonly cell: CellApi<unknown, User, SelectionCellApi> }): ReactNode => String(cell.selected);

it("types the initialState option of useTable by slice", () => {
  const def = defineTable<{ readonly id: string; readonly name: string }>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.key("name", { sortable: true })],
    features: [sorting(), pagination()],
  });
  function Seeded() {
    useTable(def, { initialState: { sorting: [{ id: "name", desc: true }] } });
    // @ts-expect-error: the table has no such column
    useTable(def, { initialState: { sorting: [{ id: "nope", desc: true }] } });
    return null;
  }
  expectTypeOf(Seeded).returns.toBeNull();
});

const sortByHeader = (header: HeaderApi<User>) => featureOf(header.table, sorting).toggle(header.header.id);

describe("useTable", () => {
  it("returns the store for the definition", () => {
    const table = useTable(userTable);
    expectTypeOf(table).toEqualTypeOf<TableStore<typeof userTable>>();
    expectTypeOf(table).toExtend<Table<User, readonly [Pagination]>>();
  });

  it("types the bindings by the table's state", () => {
    expectTypeOf(useTable(userTable, { omitColumns: ["joined"], meta: { locale: "fr" } })).toEqualTypeOf<TableStore<typeof userTable>>();
    // Saved state may name a column the table no longer has, and the table drops it.
    useTable(userTable, { bind: { sorting: { kind: "controlled", state: [{ id: "nope", desc: false }], onStateChange: () => {} } } });
    // @ts-expect-error -- `desc` is a boolean.
    useTable(userTable, { bind: { sorting: { kind: "controlled", state: [{ id: "name", desc: 1 }], onStateChange: () => {} } } });
  });

  it("binds a useState of an exported state type", () => {
    const [saved, setSaved] = useState<SortingState>([]);
    const [narrow, setNarrow] = useState<StateOf<typeof userTable>["sorting"]>([]);
    useTable(userTable, { bind: { sorting: { kind: "controlled", state: saved, onStateChange: setSaved } } });
    useTable(userTable, { bind: { sorting: { kind: "controlled", state: saved, onStateChange: (updater) => setSaved(updater) } } });
    const table = useTable(userTable, { bind: { sorting: { kind: "controlled", state: narrow, onStateChange: setNarrow } } });
    expectTypeOf(table).toEqualTypeOf<TableStore<typeof userTable>>();
  });

  it("takes a header's or a column's id in a command", () => {
    const table = useTable(userTable);
    for (const { id } of useVisibleColumns(table)) table.sorting.toggle(id);
    expectTypeOf(sortByHeader).returns.toBeVoid();
  });
});

describe("a generic table component", () => {
  it("takes any table with pagination", () => {
    const table = useTable(userTable);
    expectTypeOf(DataTable<User>).parameter(0).toHaveProperty("table");
    void (<DataTable table={table} data={[]} />);
  });

  it("takes any definition and types the rows from it", () => {
    const users: readonly User[] = [];
    expectTypeOf(<DefTable def={userTable} data={users} options={[]} />).not.toBeAny();
    expectTypeOf<SelectionCellApi["canSelect"]>().toEqualTypeOf<boolean>();
    // @ts-expect-error -- rows of another type.
    void (<DefTable def={userTable} data={[{ other: true }]} options={[]} />);
  });

  it("shares a helper across tables of different rows", () => {
    const users = useTable(userTable);
    const orders = useTable(
      defineTable<{ readonly total: number }>()({
        getRowId: (order) => String(order.total),
        columns: (col) => [col.key("total", { sortable: true })],
        features: [sorting()],
      }),
    );
    const userColumns = useVisibleColumns(users);
    const orderColumns = useVisibleColumns(orders);
    expectTypeOf(userColumns).not.toEqualTypeOf(orderColumns);
    void (<SortButtons table={users} columns={userColumns} />);
    void (<SortButtons table={orders} columns={orderColumns} />);
  });
});

describe("the data-aware hooks", () => {
  it("types their results", () => {
    const table = useTable(userTable);
    const view = useTableRows(table, []);
    expectTypeOf(view.rows).toEqualTypeOf<readonly Row<User>[]>();
    expectTypeOf(useSelectAll(table, view.rows, { scope: "matching" })).toEqualTypeOf<SelectAllControls>();
    expectTypeOf(useSelectAll(table, view.rows).toggle).toEqualTypeOf<() => void>();
    expectTypeOf(useSelection(table, view)).toEqualTypeOf<SelectionSummary>();
    // @ts-expect-error -- rows of another type.
    useTableRows(table, [{ other: true }]);
  });

  it("types header groups, and pinStyle as a style", () => {
    const table = useTable(userTable);
    expectTypeOf(useHeaderGroups(table, { splitZones: true })).toEqualTypeOf<readonly HeaderGroup<User>[]>();
    // @ts-expect-error -- splitZones is a boolean.
    useHeaderGroups(table, { splitZones: "yes" });
    expectTypeOf(pinStyle).returns.toExtend<CSSProperties>();
  });

  it("types feature state and the request by the definition", () => {
    const table = useTable(userTable);
    expectTypeOf(useFeatureState(table, "filtering")).toEqualTypeOf<{ readonly q: string }>();
    expectTypeOf(useFeatureState(table, sorting)).toEqualTypeOf<readonly { readonly id: "name" | "joined"; readonly desc: boolean }[]>();
    expectTypeOf(useFeatureState(table, "missing")).toEqualTypeOf<unknown>();
    expectTypeOf(useTableRequest(table)).toEqualTypeOf<{}>();
  });
});

describe("cell APIs", () => {
  it("adds the part API to the base", () => {
    expectTypeOf<CellApi<Date, User>["value"]>().toEqualTypeOf<Date>();
    expectTypeOf<CellApi<Date, User>["row"]>().toEqualTypeOf<Row<User>>();
    expectTypeOf<CellApi<Date, User>["column"]>().toEqualTypeOf<ColumnView<User>>();
    expectTypeOf<CellApi<unknown, User, SelectionCellApi>["selected"]>().toEqualTypeOf<boolean>();
    expectTypeOf<CellApi<unknown, User, SelectionCellApi>["toggleSelected"]>().toEqualTypeOf<() => void>();
    expectTypeOf<HeaderApi<User, SelectionHeaderApi>["header"]>().toEqualTypeOf<HeaderCell<User>>();
    expectTypeOf<HeaderApi<User, SelectionHeaderApi>["toggle"]>().toEqualTypeOf<() => void>();
    expectTypeOf<HeaderApi<User>>().not.toHaveProperty("toggle");
  });

  it("returns the component from defineCell", () => {
    expectTypeOf(defineCell(SelectCell, selectable())).toEqualTypeOf(SelectCell);
    // @ts-expect-error -- a part, not a config object.
    defineCell(SelectCell, { scope: "page" });
    expectTypeOf<SortDir>().toEqualTypeOf<"asc" | "desc" | false>();
  });
});

describe("defineRenderers", () => {
  const columns = defineColumns<User>()((col) => [
    defineColumn("select", { parts: [selectable()] }),
    col.key("name", { sortable: true }),
    col.accessor("year", (user) => user.joined.getFullYear()),
  ]);
  const render = defineRenderers(columns);

  it("infers each slot and keeps the table's sorting and feature checks", () => {
    const presented = render({
      select: {
        cell: (props) => {
          expectTypeOf(props.cell.row.original).toEqualTypeOf<User>();
          expectTypeOf(props.cell.selected).toEqualTypeOf<boolean>();
          return null;
        },
        header: (props) => <button onClick={props.header.toggle} />,
      },
      name: { cell: (props) => props.cell.value.toUpperCase() },
      year: { footer: (props) => props.footer.values.map((year) => year.toFixed()).join() },
    });
    expectTypeOf(presented).toEqualTypeOf<typeof columns>();
    // @ts-expect-error The selection part still requires selection.
    defineTable<User>()({ columns: presented, getRowId: (user) => user.id });
    // @ts-expect-error Unknown column.
    render({ missing: { cell: DateCell } });
    // @ts-expect-error A name is a string.
    render({ name: { cell: DateCell } });
    // @ts-expect-error No selection part on name.
    render({ name: { header: (props: { header: HeaderApi<User, SelectionHeaderApi> }) => props.header.checked } });
    // @ts-expect-error A footer receives footer props.
    render({ year: { footer: DateCell } });
    // @ts-expect-error Slots must be explicit.
    render({ name: () => null });
    // @ts-expect-error The accessor returns numbers.
    render({ year: { footer: (props: { footer: FooterApi<string, User> }) => props.footer.values.join() } });
    // @ts-expect-error A component is required.
    render({ name: { cell: 42 } });
  });
});

declare const cellTable: CellApi<Date, User>["table"];
declare const headerTable: HeaderApi["table"];
declare const footerTable: FooterApi<number, User>["table"];

describe("featureOf", () => {
  it("types feature APIs read from a slot's table", () => {
    expectTypeOf(featureOf(cellTable, sorting)).toEqualTypeOf<SortingApi>();
    expectTypeOf(featureOf(headerTable, sorting)).toEqualTypeOf<SortingApi>();
    expectTypeOf(featureOf(footerTable, sorting)).toEqualTypeOf<SortingApi>();
  });
});

// An interface, which has no index signature, so it checks that a typed table still goes everywhere an untyped one does.
interface Actions {
  readonly onEdit: (id: string) => void;
}
const onEdit = (_id: string) => {};
const ActionCell = (props: { readonly cell: CellApi<string, User, NoPartApi, Actions> }) => props.cell.value;

describe("typed meta", () => {
  const columns = defineColumns<User, Actions>()((col) => [
    defineColumn("select", { parts: [selectable()] }),
    col.key("name", { sortable: true }),
  ]);
  const presented = defineRenderers(columns)({
    select: {
      cell: (props) => {
        expectTypeOf(props.cell.meta).toEqualTypeOf<Actions>();
        expectTypeOf(props.cell.selected).toEqualTypeOf<boolean>();
        return null;
      },
    },
    name: {
      cell: (props) => <button onClick={() => props.cell.meta.onEdit(props.cell.row.id)}>{props.cell.value}</button>,
      header: (props) => {
        expectTypeOf(props.header.meta).toEqualTypeOf<Actions>();
        return null;
      },
      footer: (props) => {
        expectTypeOf(props.footer.meta).toEqualTypeOf<Actions>();
        return null;
      },
    },
  });
  const typed = defineTable<User, Actions>()({ getRowId: (user) => user.id, columns: presented, features: [selection()] });

  it("requires meta when the table is made", () => {
    expectTypeOf(useTable(typed, { meta: { onEdit } }).meta).toEqualTypeOf<Actions>();
    // @ts-expect-error The options must give meta.
    useTable(typed);
    // @ts-expect-error The options must give meta.
    useTable(typed, { omitColumns: ["name"] });
    // @ts-expect-error `onEdit` takes a string.
    useTable(typed, { meta: { onEdit: (id: number) => id } });
    useTable(userTable, undefined);
  });

  it("types what reads the meta, and keeps the table fit for the rest", () => {
    const table = useTable(typed, { meta: { onEdit } });
    expectTypeOf(useTableMeta(table)).toEqualTypeOf<Actions>();
    expectTypeOf(useTableRows(table, [])).toEqualTypeOf<TableRowsView<User>>();
    expectTypeOf(table).toExtend<CellProps<User>["table"]>();
  });

  it("checks slot components against the meta", () => {
    const render = defineRenderers(columns);
    expectTypeOf(render({ name: { cell: ActionCell } })).toEqualTypeOf<typeof columns>();
    // A component that reads untyped meta fits a typed table.
    render({ name: { cell: (props: { readonly cell: CellApi<string, User> }) => String(props.cell.meta["onEdit"]) } });
    const untyped = defineColumns<User>()((col) => [col.key("name")]);
    // @ts-expect-error The columns name no meta, so nothing promises `onEdit`.
    defineRenderers(untyped)({ name: { cell: ActionCell } });
    // @ts-expect-error The components read meta this table doesn't promise.
    defineTable<User>()({ getRowId: (user) => user.id, columns: presented, features: [selection()] });
  });
});

const noNotes: Readonly<Record<string, number>> = {};
const notes = defineFeature({
  name: "notes",
  state: { initial: noNotes, keyed: "cell", keyedRead: (state, key) => ({ count: state[key] ?? 0 }) },
});

describe("keyed state", () => {
  const table = useTable(userTable);

  it("takes its type from the feature's factory", () => {
    expectTypeOf(useColumnState(table, "name", sorting)).toEqualTypeOf<SortDir | undefined>();
    expectTypeOf(useColumnState(table, "name", remoteSorting)).toEqualTypeOf<SortDir | undefined>();
    expectTypeOf(useColumnState(table, "name", visibility)).toEqualTypeOf<boolean | undefined>();
    expectTypeOf(useColumnState(table, "name", columnLayout)).toEqualTypeOf<string | undefined>();
    expectTypeOf(useRowState(table, "u1", selection)).toEqualTypeOf<boolean | undefined>();
    expectTypeOf(useCellState(table, "u1", "name", notes)).toEqualTypeOf<{ count: number } | undefined>();
  });

  it("gives a selector the part's type", () => {
    const dir = useColumnState(table, "name", sorting, (part) => {
      expectTypeOf(part).toEqualTypeOf<SortDir | undefined>();
      return part === "asc";
    });
    expectTypeOf(dir).toEqualTypeOf<boolean>();
    expectTypeOf(useRowState(table, "u1", selection, (part) => part ?? false)).toEqualTypeOf<boolean>();
    expectTypeOf(useCellState(table, "u1", "name", notes, (part) => part?.count)).toEqualTypeOf<number | undefined>();
    // @ts-expect-error a sort direction isn't a number
    useColumnState(table, "name", sorting, (part: number) => part);
  });

  it("still takes selectors of unknown, and one type argument", () => {
    expectTypeOf(useColumnState(table, "name", sorting, (part: unknown) => String(part))).toEqualTypeOf<string>();
    expectTypeOf(useRowState<boolean>(table, "u1", selection, (part) => part === true)).toEqualTypeOf<boolean>();
  });

  it("is unknown by name, and for a feature without keyed state", () => {
    expectTypeOf(useColumnState(table, "name", "sorting")).toEqualTypeOf<unknown>();
    expectTypeOf(useRowState(table, "u1", "selection")).toEqualTypeOf<unknown>();
    expectTypeOf(useCellState(table, "u1", "name", "notes")).toEqualTypeOf<unknown>();
    useRowState(table, "u1", "selection", (part) => {
      expectTypeOf(part).toBeUnknown();
      return part;
    });
    expectTypeOf(useRowState(table, "u1", pagination)).toEqualTypeOf<unknown>();
  });
});
