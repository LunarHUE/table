import { createSignal, For, type Accessor, type Element as SolidElement } from "solid-js";
import { describe, expectTypeOf, it } from "vitest";
import {
  Cell,
  columnLayout,
  columnVisible,
  createCellState,
  createColumnSort,
  createColumnState,
  createFeatureState,
  createHeaderGroups,
  createCursorPagination,
  createFilterDraftState,
  createPagination,
  createRowState,
  createSelectAll,
  createSelection,
  createTable,
  createTableMeta,
  createTableRequest,
  createTableRequestKey,
  createTableRows,
  createVisibleColumns,
  defineCell,
  defineColumn,
  defineColumns,
  defineFeature,
  defineRenderers,
  defineTable,
  featureOf,
  hasFeature,
  isSelected,
  pagination,
  pinStyle,
  remoteFiltering,
  remotePagination,
  remoteSorting,
  selectable,
  selection,
  sortDir,
  sorting,
  visibility,
  type AnyColumnView,
  type AnyTable,
  type AnyTableDef,
  type CellApi,
  type CellProps,
  type ColumnSortControls,
  type CreateTableOptions,
  type FooterApi,
  type HeaderApi,
  type HeaderGroup,
  type CursorPaginationControls,
  type FilterDraftControls,
  type NoPartApi,
  type PaginationControls,
  type Row,
  type SelectAllControls,
  type SelectionCellApi,
  type SelectionHeaderApi,
  type SelectionSummary,
  type WithDeprecatedCall,
  type RequestOf,
  type RowOf,
  type SortDir,
  type SortingApi,
  type SortingState,
  type StateOf,
  type Table,
  type TableOptionsArgs,
  type TableStore,
  type TableRowsView,
} from "./index.js";

interface User {
  readonly id: string;
  readonly name: string;
  readonly joined: Date;
}

const def = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.key("name", { sortable: true }), col.key("joined")],
  features: [remoteSorting(), remotePagination(), selection()],
});

it("types initialState by slice, as options or an accessor of them", () => {
  expectTypeOf(createTable(def, { initialState: { sorting: [{ id: "name", desc: true }] } })).toEqualTypeOf<TableStore<typeof def>>();
  expectTypeOf(createTable(def, () => ({ initialState: { sorting: [{ id: "name", desc: true }] } }))).toEqualTypeOf<TableStore<typeof def>>();
  // @ts-expect-error: the table has no such column
  createTable(def, { initialState: { sorting: [{ id: "nope", desc: true }] } });
});

const sortByHeader = (header: HeaderApi<User>) => featureOf(header.table, remoteSorting).toggle(header.header.id);

describe("table primitives", () => {
  const table = createTable(def);

  it("types rows, the request and feature state from the definition", () => {
    expectTypeOf(createTableRows(table, () => [] as User[])).toEqualTypeOf<Accessor<TableRowsView<User>>>();
    expectTypeOf(createTableRequest(table)).toEqualTypeOf<Accessor<RequestOf<typeof def>>>();
    expectTypeOf(createTableRequest(table)().pagination.pageSize).toEqualTypeOf<number>();
    expectTypeOf(createTableRequestKey(table)).toEqualTypeOf<Accessor<string>>();
    // @ts-expect-error The key needs the table, not its definition.
    createTableRequestKey(def);
    expectTypeOf(createFeatureState(table, "sorting")).toEqualTypeOf<Accessor<StateOf<typeof def>["sorting"]>>();
    expectTypeOf(createFeatureState(table, "sorting")()[0]?.id).toEqualTypeOf<"name" | undefined>();
    // @ts-expect-error The data must be the table's rows.
    createTableRows(table, () => [{ id: "x" }]);
    // Options may be an accessor.
    createTable(def, () => ({ omitColumns: ["joined"], meta: { locale: "en" } }));
  });

  it("types header groups, and pinStyle as a style", () => {
    const groups = createHeaderGroups(table, { splitZones: true });
    expectTypeOf(groups).toEqualTypeOf<Accessor<readonly HeaderGroup<User>[]>>();
    // @ts-expect-error splitZones is a boolean.
    createHeaderGroups(table, { splitZones: "yes" });
    const columns = createVisibleColumns(table);
    <For each={groups()[0]?.headers}>{(header) => <th style={{ width: "1px", ...pinStyle(columns(), header) }} />}</For>;
    <For each={columns()}>{(column) => <td style={pinStyle(columns(), column)} />}</For>;
  });

  it("binds a signal of an exported state type", () => {
    const [saved, setSaved] = createSignal<SortingState>([]);
    createTable(def, () => ({ bind: { sorting: { kind: "controlled", state: saved(), onStateChange: (updater) => setSaved(updater) } } }));
    const bound = createTable(def, () => ({ bind: { sorting: { kind: "controlled", state: saved(), onStateChange: setSaved } } }));
    expectTypeOf(bound).toEqualTypeOf(table);
  });

  it("takes a header's or a column's id in a command", () => {
    for (const { id } of createVisibleColumns(table)()) table.sorting.toggle(id);
    expectTypeOf(sortByHeader).returns.toBeVoid();
  });

  it("types the relative primitives with 0-arg commands", () => {
    const view = createTableRows(table, () => []);
    const pager = createPagination(table, view);
    expectTypeOf(pager).toEqualTypeOf<PaginationControls>();
    expectTypeOf(pager.next).toEqualTypeOf<() => void>();
    expectTypeOf(pager.pageNumber).toEqualTypeOf<number>();
    expectTypeOf(pager.pageCount).toEqualTypeOf<number>();
    const all = createSelectAll(table, () => view().rows, { scope: "matching" });
    expectTypeOf(all).toEqualTypeOf<WithDeprecatedCall<SelectAllControls>>();
    expectTypeOf(all).toExtend<SelectAllControls>();
    expectTypeOf(all.checked).toEqualTypeOf<boolean>();
    expectTypeOf(all.toggle).toEqualTypeOf<() => void>();
    const summary = createSelection(table, view);
    expectTypeOf(summary).toEqualTypeOf<WithDeprecatedCall<SelectionSummary>>();
    expectTypeOf(summary).toExtend<SelectionSummary>();
    expectTypeOf(summary.count).toEqualTypeOf<number | undefined>();
    // @ts-expect-error The summary's members are read-only.
    summary.count = 1;
    // Code typed for the accessors of 0.1 still compiles.
    expectTypeOf(all).toExtend<Accessor<SelectAllControls>>();
    expectTypeOf(summary).toExtend<Accessor<SelectionSummary>>();
    const plain = createTable(defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")] }));
    // @ts-expect-error A pager needs pagination.
    createPagination(plain, view);
    const cursorPager = createCursorPagination(table, () => ({ prev: undefined, next: null }));
    expectTypeOf(cursorPager).toEqualTypeOf<CursorPaginationControls>();
    expectTypeOf(cursorPager.next).toEqualTypeOf<() => void>();
    expectTypeOf(cursorPager.cursor).toEqualTypeOf<string | null>();
    createCursorPagination(table, () => undefined);
    // @ts-expect-error The cursors change with each page, so they come from an accessor.
    createCursorPagination(table, { next: "c1" });
    // @ts-expect-error A cursor pager needs pagination.
    createCursorPagination(plain, () => undefined);
    // @ts-expect-error A filter draft needs filtering.
    createFilterDraftState(plain);
  });

  it("types a filter draft from the table's filters", () => {
    interface Filters {
      q: string;
      role?: "admin" | "member";
    }
    const filtered = createTable(
      defineTable<User>()({
        getRowId: (user) => user.id,
        columns: (col) => [col.key("name")],
        features: [remoteFiltering<Filters>({ initial: { q: "" } })],
      }),
    );
    const draft = createFilterDraftState(filtered, { commit: "edited" });
    expectTypeOf(draft).toEqualTypeOf<FilterDraftControls<Filters>>();
    expectTypeOf(draft.value).toEqualTypeOf<Accessor<Filters>>();
    expectTypeOf(draft.dirty).toEqualTypeOf<Accessor<boolean>>();
    expectTypeOf(draft.commit).toEqualTypeOf<() => void>();
    draft.set("role", "admin");
    draft.unset("role");
    // @ts-expect-error `q` is a string.
    draft.set("q", 1);
    // @ts-expect-error `q` is required.
    draft.unset("q");
    // @ts-expect-error There is no such commit mode.
    createFilterDraftState(filtered, { commit: "changed" });
  });

  it("types a column's sort for both sorting features and a narrowed table", () => {
    const sort = createColumnSort(table, "name");
    expectTypeOf(sort).toEqualTypeOf<ColumnSortControls>();
    expectTypeOf(sort.dir).toEqualTypeOf<SortDir>();
    expectTypeOf(sort.priority).toEqualTypeOf<number | undefined>();
    expectTypeOf(sort.ariaSort).toEqualTypeOf<"ascending" | "descending" | undefined>();
    void (
      <th aria-sort={sort.ariaSort}>
        <button onClick={sort.toggle}>Name</button>
      </th>
    );
    sort.toggle();
    sort.toggle({ shiftKey: true });
    const local = createTable(defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name", { sortable: true })], features: [sorting()] }));
    createColumnSort(local, () => "name");
    if (hasFeature(headerTable, sorting)) createColumnSort(headerTable, "name");
    const plain = createTable(defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")] }));
    // @ts-expect-error A column sort needs sorting.
    createColumnSort(plain, "name");
  });
});

const SelectCell = defineCell((props: { readonly cell: CellApi<unknown, unknown, SelectionCellApi> }): SolidElement => {
  expectTypeOf(props.cell.selected).toEqualTypeOf<boolean>();
  expectTypeOf(props.cell.canSelect).toEqualTypeOf<boolean>();
  expectTypeOf(props.cell.toggleSelected).toEqualTypeOf<() => void>();
  return null;
}, selectable());

const DateCell = (props: { readonly cell: CellApi<Date, User> }) => {
  expectTypeOf(props.cell.value).toEqualTypeOf<Date>();
  expectTypeOf(props.cell.row).toEqualTypeOf<Row<User>>();
  return null;
};

const SelectHeader = (props: { readonly header: HeaderApi<unknown, SelectionHeaderApi> }) => {
  expectTypeOf(props.header.toggle).toEqualTypeOf<() => void>();
  expectTypeOf(props.header.indeterminate).toEqualTypeOf<boolean>();
  return null;
};

/** One table component for any rows, as an app writes it once. */
function DataTable<TRow>(props: { readonly table: Table<TRow>; readonly data: readonly TRow[] }) {
  const view = createTableRows(props.table, () => props.data);
  expectTypeOf(view).toEqualTypeOf<Accessor<TableRowsView<TRow>>>();
  const columns = createVisibleColumns(props.table);
  const table = props.table;
  if (hasFeature(table, pagination)) expectTypeOf(createPagination(table, view).canNext).toEqualTypeOf<boolean>();
  return (
    <For each={view().rows}>
      {(row) => <For each={columns()}>{(column) => <Cell table={props.table} row={row} column={column} />}</For>}
    </For>
  );
}

/** One wrapper for any definition, with the row type taken from it. */
function DefTable<TDef extends AnyTableDef>(props: {
  readonly def: TDef;
  readonly data: readonly RowOf<TDef>[];
  readonly options: TableOptionsArgs<TDef, CreateTableOptions<TDef>>;
}) {
  const table = createTable(props.def, ...props.options);
  const view = createTableRows(table, () => props.data, () => ({ totalCount: props.data.length }));
  expectTypeOf(view).toEqualTypeOf<Accessor<TableRowsView<RowOf<TDef>>>>();
  // @ts-expect-error The data must be the definition's rows.
  createTableRows(table, () => [{ id: "x" }]);
  return null;
}

/** A helper two tables of different rows share. */
function SortButtons(props: { readonly table: AnyTable & { readonly sorting: SortingApi }; readonly columns: readonly AnyColumnView[] }) {
  return <For each={props.columns}>{(column) => <button onClick={() => props.table.sorting.toggle(column.id)}>{column.label}</button>}</For>;
}

declare const cellTable: CellApi<Date, User>["table"];
declare const headerTable: HeaderApi["table"];
declare const footerTable: FooterApi<number, User>["table"];

describe("slot components", () => {
  it("types the cell and header APIs", () => {
    expectTypeOf(SelectCell).toEqualTypeOf<(props: { readonly cell: CellApi<unknown, unknown, SelectionCellApi> }) => SolidElement>();
    expectTypeOf(DateCell).toBeFunction();
    expectTypeOf(SelectHeader).toBeFunction();
  });

  it("types feature APIs read from a slot's table", () => {
    expectTypeOf(featureOf(cellTable, remoteSorting)).toEqualTypeOf<SortingApi>();
    expectTypeOf(featureOf(headerTable, remoteSorting)).toEqualTypeOf<SortingApi>();
    expectTypeOf(featureOf(footerTable, remoteSorting)).toEqualTypeOf<SortingApi>();
  });

  it("compiles a generic DataTable over any rows", () => {
    const table = createTable(def);
    expectTypeOf(<DataTable table={table} data={[] as User[]} />).not.toBeAny();
    // @ts-expect-error The data must be the table's rows.
    void (<DataTable table={table} data={[{ id: "x" }]} />);
  });

  it("compiles a wrapper generic over the definition", () => {
    expectTypeOf(<DefTable def={def} data={[] as User[]} options={[]} />).not.toBeAny();
    // @ts-expect-error The data must be the definition's rows.
    void (<DefTable def={def} data={[{ id: "x" }]} options={[]} />);
  });

  it("shares a helper across tables of different rows", () => {
    const users = createTable(def);
    const orders = createTable(
      defineTable<{ readonly total: number }>()({
        getRowId: (order) => String(order.total),
        columns: (col) => [col.key("total", { sortable: true })],
        features: [sorting()],
      }),
    );
    expectTypeOf(createVisibleColumns(users)()).not.toEqualTypeOf(createVisibleColumns(orders)());
    void (<SortButtons table={users} columns={createVisibleColumns(users)()} />);
    void (<SortButtons table={orders} columns={createVisibleColumns(orders)()} />);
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
    render({ name: { header: SelectHeader } });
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
    expectTypeOf(createTable(typed, { meta: { onEdit } }).meta).toEqualTypeOf<Actions>();
    // @ts-expect-error The options must give meta.
    createTable(typed);
    // @ts-expect-error The options must give meta.
    createTable(typed, { omitColumns: ["name"] });
    // @ts-expect-error `onEdit` takes a string.
    createTable(typed, { meta: { onEdit: (id: number) => id } });
    createTable(typed, () => ({ meta: { onEdit } }));
    // @ts-expect-error An accessor must give meta too.
    createTable(typed, () => ({ omitColumns: [] }));
    // @ts-expect-error An accessor must give options.
    createTable(typed, () => undefined);
    createTable(def, () => undefined);
    createTable(def, undefined);
  });

  it("types what reads the meta, and keeps the table fit for the rest", () => {
    const table = createTable(typed, { meta: { onEdit } });
    expectTypeOf(createTableMeta(table)).toEqualTypeOf<Accessor<Actions>>();
    expectTypeOf(createTableRows(table, () => [])).toEqualTypeOf<Accessor<TableRowsView<User>>>();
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
  const table = createTable(def);

  it("takes its type from the feature's factory", () => {
    expectTypeOf(createColumnState(table, "name", sorting)).toEqualTypeOf<Accessor<SortDir | undefined>>();
    expectTypeOf(createColumnState(table, "name", remoteSorting)).toEqualTypeOf<Accessor<SortDir | undefined>>();
    expectTypeOf(createColumnState(table, "name", visibility)).toEqualTypeOf<Accessor<boolean | undefined>>();
    expectTypeOf(createColumnState(table, "name", columnLayout)).toEqualTypeOf<Accessor<string | undefined>>();
    expectTypeOf(createRowState(table, "u1", selection)).toEqualTypeOf<Accessor<boolean | undefined>>();
    expectTypeOf(createCellState(table, "u1", "name", notes)).toEqualTypeOf<Accessor<{ count: number } | undefined>>();
  });

  it("gives a selector the part's type", () => {
    const dir = createColumnState(table, "name", sorting, (part) => {
      expectTypeOf(part).toEqualTypeOf<SortDir | undefined>();
      return part === "asc";
    });
    expectTypeOf(dir).toEqualTypeOf<Accessor<boolean>>();
    expectTypeOf(createRowState(table, "u1", selection, (part) => part ?? false)).toEqualTypeOf<Accessor<boolean>>();
    expectTypeOf(createCellState(table, "u1", "name", notes, (part) => part?.count)).toEqualTypeOf<Accessor<number | undefined>>();
    // @ts-expect-error a sort direction isn't a number
    createColumnState(table, "name", sorting, (part: number) => part);
  });

  it("rejects a selector of the feature's whole state", () => {
    expectTypeOf(sortDir("name")).parameter(0).toEqualTypeOf<SortingState>();
    // @ts-expect-error the part is a direction, not the sort list
    createColumnState(table, "name", sorting, sortDir("name"));
    // @ts-expect-error the part is unknown by name
    createColumnState(table, "name", "sorting", sortDir("name"));
    // @ts-expect-error the part is a boolean, not the visibility state
    createColumnState(table, "name", visibility, columnVisible("name"));
    // @ts-expect-error the part is a boolean, not the selection state
    createRowState(table, "u1", selection, isSelected("u1"));
  });

  it("still takes selectors of unknown, and one type argument", () => {
    expectTypeOf(createColumnState(table, "name", sorting, (part: unknown) => String(part))).toEqualTypeOf<Accessor<string>>();
    expectTypeOf(createRowState<boolean>(table, "u1", selection, (part) => part === true)).toEqualTypeOf<Accessor<boolean>>();
  });

  it("is unknown by name, and for a feature without keyed state", () => {
    expectTypeOf(createColumnState(table, "name", "sorting")).toEqualTypeOf<Accessor<unknown>>();
    expectTypeOf(createRowState(table, "u1", "selection")).toEqualTypeOf<Accessor<unknown>>();
    expectTypeOf(createCellState(table, "u1", "name", "notes")).toEqualTypeOf<Accessor<unknown>>();
    createRowState(table, "u1", "selection", (part) => {
      expectTypeOf(part).toBeUnknown();
      return part;
    });
    expectTypeOf(createRowState(table, "u1", pagination)).toEqualTypeOf<Accessor<unknown>>();
  });
});
