import { act, render, renderHook, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useEffect, useState, type ComponentProps } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Cell,
  Footer,
  Header,
  columnLayout,
  createStorageBinding,
  createTableStore,
  defineCell,
  defineColumns,
  defineFeature,
  defineRenderers,
  defineTable,
  featureOf,
  getSubscriptionCounts,
  pagination,
  pinStyle,
  remotePagination,
  remoteSorting,
  selectable,
  sortDir,
  sorting,
  useCellState,
  useColumnState,
  useFeatureState,
  useHeaderGroups,
  useIsFiltered,
  usePagination,
  useRowState,
  useSelectAll,
  useSelection,
  useTable,
  useTableRequest,
  useTableRows,
  useVisibleColumns,
  visibility,
  withProps,
  selection,
  type CellApi,
  type FooterApi,
  type HeaderApi,
  type SelectionCellApi,
  type SelectionHeaderApi,
  type StateOf,
  type Table,
  type TableStore,
} from "./index.js";
import * as server from "./server.js";
import { DataTable } from "./test/data-table.js";
import { counts, pagedTable, SelectAllHeader, since, track, type User, userTable, users } from "./test/fixtures.js";

const names = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[1]?.textContent);

type UserTable = TableStore<typeof userTable>;
type Sorting = StateOf<typeof userTable>["sorting"];
type Selection = StateOf<typeof userTable>["selection"];

interface FilterBoxProps {
  readonly table: UserTable;
}

function FilterBox({ table }: FilterBoxProps) {
  const filters = useFeatureState(table, "filtering");
  return <input aria-label="filter" value={filters.q} onChange={(event) => table.filtering.set("q", event.target.value)} />;
}

function SelectionBar({ table }: FilterBoxProps) {
  const view = useTableRows(table, users);
  const summary = useSelection(table, view);
  const all = useSelectAll(table, view.rows, { scope: "matching" });
  return (
    <p>
      <span>{`${String(summary.count)} selected, ${summary.visibleCount} on page, ${summary.target.kind}`}</span>
      <input type="checkbox" aria-label="select matching" checked={all.checked} onChange={all.toggle} />
    </p>
  );
}

const matchingTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.custom("select", { parts: [selectable({ scope: "matching" })], header: SelectAllHeader })],
  features: [selection()],
});

interface MatchingSelectAllProps {
  readonly totalCount: number;
}

/** The same matching-scope checkbox twice: from `<Header>`, and from `useSelectAll`. */
function MatchingSelectAll({ totalCount }: MatchingSelectAllProps) {
  const table = useTable(matchingTable);
  const view = useTableRows(table, users, { totalCount });
  const all = useSelectAll(table, view.rows, { scope: "matching", totalCount: view.totalCount });
  const headers = useHeaderGroups(table).flatMap((group) => group.headers);
  return (
    <div>
      {headers.map((header) => (
        <Header key={header.id} table={table} header={header} rows={view.rows} totalCount={view.totalCount} />
      ))}
      <output>{all.indeterminate ? "some" : all.checked ? "all" : "none"}</output>
      <button type="button" onClick={() => users.forEach((user) => table.selection.toggle(user.id))}>
        toggle each
      </button>
    </div>
  );
}

function App() {
  const table = useTable(userTable);
  return (
    <DataTable table={table} data={users}>
      <FilterBox table={table} />
      <SelectionBar table={table} />
      <button type="button" onClick={() => table.sorting.toggle("name")}>
        sort by name
      </button>
    </DataTable>
  );
}

/** Each group cell's span, and its `position` and `right`. */
const groupCells = () => screen.getAllByTestId("group").map((cell) => [cell.dataset["span"], cell.style.position, cell.style.right]);

describe("grouped headers over pinned columns", () => {
  const def = defineTable<User>()({
    getRowId: (user) => user.id,
    columns: (col) => [col.key("name", { group: "who" }), col.key("joined", { group: "who" })],
    features: [columnLayout()],
  });

  it("splits a group when a column is pinned, and pins its cell", () => {
    const table = createTableStore(def);
    interface GroupsProps {
      readonly splitZones: boolean;
    }
    function Groups({ splitZones }: GroupsProps) {
      const [top] = useHeaderGroups(table, { splitZones });
      const columns = useVisibleColumns(table);
      return top?.headers.map((header) => (
        <div key={header.id} data-testid="group" data-span={header.colSpan} style={pinStyle(columns, header)} />
      ));
    }
    const { rerender } = render(<Groups splitZones />);
    expect(groupCells()).toEqual([["2", "", ""]]);
    act(() => table.columnLayout.pin("joined", "end"));
    expect(groupCells()).toEqual([["1", "", ""], ["1", "sticky", "0px"]]);
    rerender(<Groups splitZones={false} />);
    expect(groupCells()).toEqual([["2", "", ""]]);
  });

  it("gives the same split rows until the columns change", () => {
    const table = createTableStore(def);
    const { result, rerender } = renderHook(() => useHeaderGroups(table, { splitZones: true }));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe("a full table", () => {
  it("renders cells, headers and the pager", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole("columnheader", { name: "Joined" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "initial" })).toBeTruthy();
    expect(names()).toEqual(["Cy", "Ada"]);
    expect(screen.getAllByRole("time").map((cell) => cell.textContent)).toEqual(["2024-03-01", "2024-01-01"]);
    expect(screen.getByText("page 1 of 2, 3 rows")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "next" }));
    expect(names()).toEqual(["Bob"]);
    expect(screen.getByText("page 2 of 2, 3 rows")).toBeTruthy();
    // On the last page, `next` stays put.
    await user.click(screen.getByRole("button", { name: "next" }));
    expect(screen.getByText("page 2 of 2, 3 rows")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "prev" }));
    expect(names()).toEqual(["Cy", "Ada"]);
  });

  it("sorts and filters", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "sort by name" }));
    expect(names()).toEqual(["Ada", "Bob"]);
    await user.click(screen.getByRole("button", { name: "next" }));
    expect(names()).toEqual(["Cy"]);

    // A filter change goes back to the first page.
    await user.type(screen.getByRole("textbox", { name: "filter" }), "y");
    expect(names()).toEqual(["Cy"]);
    expect(screen.getByText("page 1 of 1, 1 rows, filtered")).toBeTruthy();
    await user.clear(screen.getByRole("textbox", { name: "filter" }));
    expect(screen.getByText("page 1 of 2, 3 rows")).toBeTruthy();
  });

  it("selects rows with 0-argument handlers on onChange", async () => {
    const user = userEvent.setup();
    render(<App />);
    const page = screen.getByRole("checkbox", { name: "select page" });
    await user.click(screen.getByRole("checkbox", { name: "select 1" }));
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "select 1" }).checked).toBe(true);
    expect(page.dataset["indeterminate"]).toBe("true");
    expect(screen.getByText("1 selected, 1 on page, ids")).toBeTruthy();

    await user.click(page);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "select 2" }).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "select page" }).checked).toBe(true);
    expect(screen.getByText("2 selected, 2 on page, ids")).toBeTruthy();
    await user.click(page);
    expect(screen.getByText("0 selected, 0 on page, ids")).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: "select matching" }));
    expect(screen.getByText("3 selected, 2 on page, all")).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "select matching" }).checked).toBe(true);
    await user.click(screen.getByRole("checkbox", { name: "select matching" }));
    expect(screen.getByText("0 selected, 0 on page, ids")).toBeTruthy();
  });

  it("turns a matching select-all off once every matching row is deselected", async () => {
    const user = userEvent.setup();
    const view = render(<MatchingSelectAll totalCount={3} />);
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: "select page" });
    await user.click(box);
    expect(box.checked).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("all");

    await user.click(screen.getByRole("button", { name: "toggle each" }));
    expect(box.checked).toBe(false);
    expect(box.dataset["indeterminate"]).toBe("false");
    expect(screen.getByRole("status").textContent).toBe("none");

    // More rows match now, and none of the new ones is deselected.
    view.rerender(<MatchingSelectAll totalCount={5} />);
    expect(box.dataset["indeterminate"]).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("some");
  });
});

type MatchingHeaderApi = HeaderApi<User, SelectionHeaderApi>;

function MatchingHeader({ header }: { readonly header: MatchingHeaderApi }) {
  return <input type="checkbox" aria-label="select matching" checked={header.checked} onChange={header.toggle} />;
}

const emptyMatchingTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.custom("select", { parts: [selectable({ scope: "matching" })], header: MatchingHeader })],
  features: [selection()],
});

describe("a matching-scope checkbox with no rows", () => {
  it("clears the selection from a Header without the rows prop", async () => {
    const user = userEvent.setup();
    const table = createTableStore(emptyMatchingTable);
    function Headers() {
      const [group] = useHeaderGroups(table);
      return group?.headers.map((header) => <Header key={header.id} table={table} header={header} />);
    }
    render(<Headers />);
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: "select matching" });
    await user.click(box);
    expect(table.getFeatureState("selection")).toEqual({ mode: "all", except: [] });
    expect(box.checked).toBe(true);
    await user.click(box);
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
    expect(box.checked).toBe(false);
  });

  it("clears the selection from useSelectAll once the rows go away", async () => {
    const user = userEvent.setup();
    const table = createTableStore(emptyMatchingTable);
    function SelectAll({ data }: { readonly data: readonly User[] }) {
      const view = useTableRows(table, data);
      const all = useSelectAll(table, view.rows, { scope: "matching" });
      return <input type="checkbox" aria-label="select matching" checked={all.checked} onChange={all.toggle} />;
    }
    const { rerender } = render(<SelectAll data={users} />);
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: "select matching" });
    await user.click(box);
    rerender(<SelectAll data={[]} />);
    expect(box.checked).toBe(true);
    await user.click(box);
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
  });
});

const singleTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.custom("select", { parts: [selectable()], header: SelectAllHeader })],
  features: [pagination({ sizes: [5] }), selection({ mode: "single" })],
});

describe("page-scoped select-all in single mode", () => {
  it("leaves the selection alone when there are several rows", () => {
    const table = createTableStore(singleTable);
    const { result } = renderHook(() => useSelectAll(table, useTableRows(table, users).rows));
    act(() => result.current.toggle());
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
    act(() => table.selection.toggle("1"));
    act(() => result.current.toggle());
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: ["1"] });
  });

  it("toggles the only row", () => {
    const table = createTableStore(singleTable);
    const one = users.slice(0, 1);
    const { result } = renderHook(() => useSelectAll(table, useTableRows(table, one).rows));
    act(() => result.current.toggle());
    expect(result.current.checked).toBe(true);
    act(() => result.current.toggle());
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
  });

  it("keeps the selected row when the header checkbox is clicked", async () => {
    const user = userEvent.setup();
    const table = createTableStore(singleTable);
    table.selection.toggle("1");
    render(<DataTable table={table} data={users} />);
    await user.click(screen.getByRole("checkbox", { name: "select page" }));
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: ["1"] });
  });
});

interface SortProbeProps {
  readonly table: UserTable;
  readonly id: string;
}

function SortProbe({ table, id }: SortProbeProps) {
  const dir = useColumnState(table, id, "sorting", (part) => String(part));
  track(`sort:${id}`);
  return <span>{`${id} ${dir}`}</span>;
}

function Probes() {
  const table = useTable(userTable);
  return (
    <>
      <SortProbe table={table} id="name" />
      <SortProbe table={table} id="joined" />
      <button type="button" onClick={() => table.sorting.toggle("name")}>
        sort
      </button>
    </>
  );
}

const shownTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.key("name"), col.key("joined")],
  features: [visibility(), selection()],
});

interface RowsOnlyProps {
  readonly table: TableStore<typeof shownTable>;
}

function RowsOnly({ table }: RowsOnlyProps) {
  const view = useTableRows(table, users);
  track("rows-only");
  return <p>{`${view.rows.length} rows`}</p>;
}

function Shown() {
  const table = useTable(shownTable);
  const columns = useVisibleColumns(table);
  return (
    <>
      <RowsOnly table={table} />
      <output>{columns.map((column) => column.id).join(",")}</output>
      <button type="button" onClick={() => table.visibility.toggle("joined")}>
        hide joined
      </button>
      <button type="button" onClick={() => table.selection.toggle("1")}>
        select 1
      </button>
    </>
  );
}

describe("render isolation", () => {
  it("leaves useTableRows asleep for visibility and selection writes", async () => {
    const user = userEvent.setup();
    render(<Shown />);
    const before = counts();
    await user.click(screen.getByRole("button", { name: "hide joined" }));
    expect(screen.getByRole("status").textContent).toBe("name");
    await user.click(screen.getByRole("button", { name: "select 1" }));
    expect(since(before, "rows-only")).toBe(0);
  });

  it("re-renders only the toggled row's selection cell", async () => {
    const user = userEvent.setup();
    render(<App />);
    const before = counts();
    await user.click(screen.getByRole("checkbox", { name: "select 1" }));
    expect(since(before, "select:1")).toBeGreaterThan(0);
    expect(since(before, "select:2")).toBe(0);
    expect(since(before, "name:1")).toBe(0);
    expect(since(before, "table")).toBe(0);
  });

  it("wakes only the sorted column's subscribers", async () => {
    const user = userEvent.setup();
    render(<Probes />);
    const before = counts();
    await user.click(screen.getByRole("button", { name: "sort" }));
    expect(screen.getByText("name asc")).toBeTruthy();
    expect(screen.getByText("joined false")).toBeTruthy();
    expect(since(before, "sort:name")).toBeGreaterThan(0);
    expect(since(before, "sort:joined")).toBe(0);
  });
});

function Controlled() {
  const [sort, setSort] = useState<Sorting>([]);
  const [selected, setSelected] = useState<Selection>({ mode: "ids", ids: [] });
  const table = useTable(userTable, {
    bind: {
      sorting: { kind: "controlled", state: sort, onStateChange: setSort },
      selection: { kind: "controlled", state: selected, onStateChange: setSelected },
    },
  });
  return (
    <DataTable table={table} data={users}>
      <output>{sort.map((entry) => `${entry.id}:${entry.desc ? "desc" : "asc"}`).join(",")}</output>
      <button
        type="button"
        onClick={() => {
          table.sorting.toggle("name");
          table.sorting.toggle("name");
          table.selection.toggle("1");
          table.selection.toggle("2");
        }}
      >
        twice
      </button>
      <button type="button" onClick={() => setSort([{ id: "joined", desc: false }])}>
        by joined
      </button>
    </DataTable>
  );
}

const statusText = () => screen.getByRole("status").textContent;

describe("useTable", () => {
  interface OptionsProps {
    readonly omit: readonly string[] | undefined;
    readonly locale: string;
    readonly seen: UserTable[];
  }

  function WithOptions({ omit, locale, seen }: OptionsProps) {
    const [count, setCount] = useState(0);
    const table = useTable(userTable, omit === undefined ? { meta: { locale } } : { omitColumns: omit, meta: { locale } });
    useEffect(() => {
      seen.push(table);
    });
    return (
      <DataTable table={table} data={users}>
        <button type="button" onClick={() => setCount(count + 1)}>{`bump ${count}`}</button>
        <button type="button" onClick={() => table.selection.toggle("2")}>
          select 2
        </button>
      </DataTable>
    );
  }

  describe("with initialState", () => {
    interface SeededProps {
      readonly sort: Sorting;
      readonly bound?: Sorting;
    }

    function Seeded({ sort, bound }: SeededProps) {
      const table = useTable(userTable, {
        initialState: { sorting: sort, filtering: { ...userTable.initialState.filtering, q: "a" } },
        ...(bound ? { bind: { sorting: { kind: "controlled", state: bound, onStateChange: () => {} } } } : {}),
      });
      const sorted = useFeatureState(table, "sorting");
      const filters = useFeatureState(table, "filtering");
      const filtered = useIsFiltered(table);
      return (
        <>
          <output>{`${sorted.map((entry) => `${entry.id} ${entry.desc ? "desc" : "asc"}`).join()} q=${filters.q} ${String(filtered)}`}</output>
          <button type="button" onClick={() => table.filtering.reset()}>
            reset
          </button>
        </>
      );
    }

    it("reads it once, and reset() goes back to the definition's defaults", async () => {
      const user = userEvent.setup();
      const view = render(<Seeded sort={[{ id: "name", desc: true }]} />);
      expect(statusText()).toBe("name desc q=a true");
      view.rerender(<Seeded sort={[{ id: "name", desc: false }]} />);
      expect(statusText()).toBe("name desc q=a true");
      await user.click(screen.getByRole("button", { name: "reset" }));
      expect(statusText()).toBe("name desc q= false");
    });

    it("loses to bind", () => {
      render(<Seeded sort={[{ id: "name", desc: true }]} bound={[{ id: "name", desc: false }]} />);
      expect(statusText()).toBe("name asc q=a true");
    });

    it("renders on the server", () => {
      expect(renderToString(<Seeded sort={[{ id: "name", desc: true }]} />)).toContain("name desc q=a true");
    });
  });

  it("returns the same table across state and option updates", async () => {
    const user = userEvent.setup();
    const seen: UserTable[] = [];
    const view = render(<WithOptions omit={undefined} locale="" seen={seen} />);
    await user.click(screen.getByRole("button", { name: "bump 0" }));
    await user.click(screen.getByRole("button", { name: "select 2" }));
    view.rerender(<WithOptions omit={["joined"]} locale="fr" seen={seen} />);
    expect(screen.queryByRole("columnheader", { name: "Joined" })).toBeNull();
    expect(screen.getByText("Ada (fr)")).toBeTruthy();
    // Leaving `omitColumns` out shows the column again.
    view.rerender(<WithOptions omit={undefined} locale="fr" seen={seen} />);
    expect(screen.getByRole("columnheader", { name: "Joined" })).toBeTruthy();
    expect(seen.length).toBeGreaterThan(3);
    expect(new Set(seen).size).toBe(1);
  });

  it("keeps cell objects when meta is a new object with the same values", () => {
    const seen: UserTable[] = [];
    const view = render(<WithOptions omit={undefined} locale="de" seen={seen} />);
    const before = counts();
    view.rerender(<WithOptions omit={undefined} locale="de" seen={seen} />);
    expect(since(before, "name:2")).toBe(0);
    expect(screen.getByText("Ada (de)")).toBeTruthy();
  });


  it("lands every command of one handler on controlled slices", async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.click(screen.getByRole("button", { name: "twice" }));
    expect(screen.getByRole("status").textContent).toBe("name:desc");
    expect(names()).toEqual(["Cy", "Bob"]);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "select 1" }).checked).toBe(true);
    expect(screen.getByRole("checkbox", { name: "select page" }).dataset["indeterminate"]).toBe("true");
  });

  it("follows the controlled state the app sets", async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.click(screen.getByRole("button", { name: "by joined" }));
    expect(names()).toEqual(["Ada", "Bob"]);
  });

  it.each([
    ["leaves `bind` out", {}],
    ["sets `bind` to undefined", { bind: undefined }],
    ["is undefined", undefined],
  ])("throws when a controlled slice's next options %s", (_, dropped) => {
    const controlled = {
      bind: { selection: { kind: "controlled" as const, state: { mode: "ids" as const, ids: [] }, onStateChange: () => {} } },
    };
    const view = renderHook(({ bound }) => useTable(userTable, bound ? controlled : dropped), { initialProps: { bound: true } });
    expect(() => view.rerender({ bound: false })).toThrow(/"selection"/);
  });

  it("reads and writes an external slice", async () => {
    const user = userEvent.setup();
    let value: Sorting = [];
    const listeners = new Set<() => void>();
    const external = {
      get: () => value,
      set: (next: Sorting) => {
        value = next;
        listeners.forEach((listener) => listener());
      },
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
    function External() {
      const table = useTable(userTable, { bind: { sorting: external } });
      return (
        <DataTable table={table} data={users}>
          <button type="button" onClick={() => table.sorting.toggle("name")}>
            sort
          </button>
        </DataTable>
      );
    }
    render(<External />);
    await user.click(screen.getByRole("button", { name: "sort" }));
    expect(value.map((entry) => entry.id)).toEqual(["name"]);
    expect(names()).toEqual(["Ada", "Bob"]);
    act(() => external.set([]));
    expect(names()).toEqual(["Cy", "Ada"]);
  });
});

function Paged() {
  const table = useTable(pagedTable);
  return <DataTable table={table} data={users} />;
}

describe("a generic table on a table without the features", () => {
  it("calls the feature hooks without them", async () => {
    const user = userEvent.setup();
    render(<Paged />);
    expect(screen.getByText("page 1 of 2, 3 rows, no filtering")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "next" }));
    expect(screen.getByText("page 2 of 2, 3 rows, no filtering")).toBeTruthy();
  });
});

const picked = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [sorting(), selection()],
  initialState: { sorting: [{ id: "name", desc: true }], selection: { mode: "ids", ids: ["1"] } },
});

function KeyedParts() {
  const table = useTable(picked);
  const dir = useColumnState(table, "name", sorting);
  const dirByName = useColumnState(table, "name", "sorting");
  const selected = useRowState(table, "1", selection, (part) => part ?? false);
  const selectedByName = useRowState(table, "1", "selection");
  const cell = useCellState(table, "1", "name", selection);
  return <output>{[dir, dirByName, selected, selectedByName, cell].map(String).join(" ")}</output>;
}

describe("keyed state by factory", () => {
  it("reads the same part as by name, and undefined when the feature isn't keyed that way", () => {
    render(<KeyedParts />);
    expect(screen.getByRole("status").textContent).toBe("desc desc true true undefined");
  });
});

describe("useTableRequest", () => {
  const remote = defineTable<User>()({
    getRowId: (user) => user.id,
    columns: (col) => [col.key("name", { sortable: true })],
    features: [remoteSorting(), remotePagination()],
  });

  it("returns the same request until a value in it changes", async () => {
    const user = userEvent.setup();
    const seen: unknown[] = [];
    function Remote() {
      const table = useTable(remote);
      const request = useTableRequest(table);
      const view = useTableRows(table, users, { totalCount: 30, requestKey: "stale" });
      const sort = useColumnState(table, "name", "sorting", (part) => part);
      useEffect(() => {
        seen.push(request);
      });
      return (
        <>
          <output>{JSON.stringify(request)}</output>
          <p>{`${String(view.pageCount)} pages, stale ${String(view.isStale)}, ${String(sort)}`}</p>
          <button type="button" onClick={() => table.sorting.toggle("name")}>
            sort
          </button>
          <button type="button" onClick={() => table.pagination.setPage(0)}>
            same page
          </button>
        </>
      );
    }
    render(<Remote />);
    expect(screen.getByRole("status").textContent).toBe('{"sorting":[],"pagination":{"pageIndex":0,"pageSize":10}}');
    expect(screen.getByText("3 pages, stale true, false")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "same page" }));
    await user.click(screen.getByRole("button", { name: "sort" }));
    expect(screen.getByRole("status").textContent).toBe('{"sorting":[{"id":"name","desc":false}],"pagination":{"pageIndex":0,"pageSize":10}}');
    expect(new Set(seen).size).toBe(2);
  });

  it("drops an omitted column's sort from the request, and brings it back", () => {
    const sorted = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: remote.columns,
      features: [remoteSorting()],
      initialState: { sorting: [{ id: "name", desc: true }] },
    });
    function Remote({ omit }: { readonly omit: readonly string[] }) {
      const table = useTable(sorted, { omitColumns: omit });
      const request = useTableRequest(table);
      const sort = useColumnState(table, "name", "sorting", (part) => part);
      return <output>{`${JSON.stringify(request)} ${String(sort)}`}</output>;
    }
    const all = '{"sorting":[{"id":"name","desc":true}]} desc';
    const omitted = '{"sorting":[]} desc';
    const view = render(<Remote omit={[]} />);
    expect(screen.getByRole("status").textContent).toBe(all);
    view.rerender(<Remote omit={["name"]} />);
    expect(screen.getByRole("status").textContent).toBe(omitted);
    view.rerender(<Remote omit={[]} />);
    expect(screen.getByRole("status").textContent).toBe(all);
    expect(renderToString(<Remote omit={["name"]} />)).toContain("sorting&quot;:[]");
  });
});

function Page() {
  const table = useTable(userTable);
  return <DataTable table={table} data={users} />;
}

/** `value`, or the error a server gives for reading `localStorage`. */
const saved = <T,>(value: T | undefined): T => {
  if (value === undefined) throw new ReferenceError("localStorage is not defined");
  return value;
};

const isSorting = (value: unknown): value is Sorting => Array.isArray(value);

describe("server rendering", () => {
  it("renders from the server snapshots", () => {
    const html = renderToString(<Page />);
    expect(html).toContain("Cy");
    expect(html).toContain("page <!-- -->1<!-- --> of <!-- -->2");
  });

  it("renders the server snapshot's rows, then the client's once hydrated", async () => {
    type Paging = StateOf<typeof userTable>["pagination"];
    // Filled in after the server render, as `localStorage` exists only in the browser.
    const local: { sorting?: Sorting; pagination?: Paging } = {};
    const owner = { set: () => {}, subscribe: () => () => {} };
    const bind = {
      sorting: { ...owner, get: () => saved(local.sorting), getServerSnapshot: (): Sorting => [{ id: "name", desc: false }] },
      pagination: { ...owner, get: () => saved(local.pagination), getServerSnapshot: (): Paging => ({ pageIndex: 0, pageSize: 2 }) },
    };
    function Names() {
      const view = useTableRows(useTable(userTable, { bind }), users);
      return <p>{`${view.rows.map((row) => row.original.name).join()} of ${String(view.pageCount)}`}</p>;
    }
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = renderToString(<Names />);
    expect(host.textContent).toBe("Ada,Bob of 2");

    local.sorting = [{ id: "name", desc: true }];
    local.pagination = { pageIndex: 0, pageSize: 5 };
    const mismatches: unknown[] = [];
    const root = await act(async () => hydrateRoot(host, <Names />, { onRecoverableError: (error) => mismatches.push(error) }));
    expect(mismatches).toEqual([]);
    expect(host.textContent).toBe("Cy,Bob,Ada of 1");
    act(() => root.unmount());
    host.remove();
  });

  it("renders a storage binding's fallback, then the saved state once hydrated", async () => {
    localStorage.setItem("test:sorting", '[{"id":"name","desc":true}]');
    const sortingBinding = createStorageBinding("test:sorting", {
      fallback: [{ id: "name", desc: false }],
      parse: (value): Sorting => (isSorting(value) ? value : []),
    });
    const bind = { sorting: sortingBinding };
    function Names() {
      const table = useTable(userTable, { bind });
      const view = useTableRows(table, users);
      return <button onClick={() => table.sorting.set("name", "asc")}>{view.rows.map((row) => row.original.name).join()}</button>;
    }
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = renderToString(<Names />);
    expect(host.textContent).toBe("Ada,Bob");

    const mismatches: unknown[] = [];
    const root = await act(async () => hydrateRoot(host, <Names />, { onRecoverableError: (error) => mismatches.push(error) }));
    expect(mismatches).toEqual([]);
    expect(host.textContent).toBe("Cy,Bob");
    act(() => host.querySelector("button")?.click());
    expect(host.textContent).toBe("Ada,Bob");
    expect(localStorage.getItem("test:sorting")).toBe('[{"id":"name","desc":false}]');
    act(() => root.unmount());
    host.remove();
    localStorage.removeItem("test:sorting");
  });

  it("keeps hooks out of the react-server entry", () => {
    expect("defineTable" in server).toBe(true);
    expect("defineCell" in server).toBe(true);
    expect("withProps" in server).toBe(true);
    expect(Object.keys(server).filter((name) => name.startsWith("use"))).toEqual([]);
  });
});

describe("stores made outside React", () => {
  it("work with the hooks", () => {
    const store = createTableStore(userTable);
    function Probe() {
      const dir = useColumnState(store, "name", "sorting", (part) => sortDir("name")([]) === part);
      return <span>{String(dir)}</span>;
    }
    render(<Probe />);
    expect(screen.getByText("true")).toBeTruthy();
  });

  it("have no subscriptions left once a full table unmounts", () => {
    const store = createTableStore(userTable);
    const view = render(<DataTable table={store} data={users} />);
    const live = getSubscriptionCounts(store);
    expect(live.feature).toBeGreaterThan(0);
    expect(live.keyed).toBeGreaterThan(0);
    expect(live.column).toBeGreaterThan(0);
    view.unmount();
    expect(getSubscriptionCounts(store)).toEqual({ feature: 0, keyed: 0, column: 0, total: 0 });
  });
});

interface Invoice {
  readonly id: string;
  readonly label: string;
  readonly amount: number;
}

function TotalFooter({ footer }: { readonly footer: FooterApi<number, Invoice> }) {
  const sum = footer.values.reduce((total, value) => total + value, 0);
  const currency = typeof footer.meta.currency === "string" ? footer.meta.currency : "";
  return (
    <span data-testid="total">
      {currency}
      {sum} ({footer.rows.length})
    </span>
  );
}

const invoiceTable = defineTable<Invoice>()({
  getRowId: (item) => item.id,
  columns: (col) => [
    col.key("label", { label: "Item" }),
    col.key("amount", { label: "Amount", footer: TotalFooter }),
  ],
});

function InvoiceFooters({ items }: { readonly items: readonly Invoice[] }) {
  const table = useTable(invoiceTable, { meta: { currency: "$" } });
  const view = useTableRows(table, items);
  const columns = useVisibleColumns(table);
  return (
    <table>
      <tfoot>
        <tr>
          {columns.map((column) => (
            <td key={column.id}>
              <Footer table={table} column={column} rows={view.rows} />
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}

describe("Footer", () => {
  it("renders the column footer component with values, rows and meta, and null when absent", () => {
    render(
      <InvoiceFooters
        items={[
          { id: "1", label: "A", amount: 15 },
          { id: "2", label: "B", amount: 25 },
        ]}
      />,
    );
    expect(screen.getByTestId("total").textContent).toBe("$40 (2)");
    expect(screen.getAllByRole("cell")[0]?.textContent).toBe("");
  });
});

function SwitchCell({ cell }: { readonly cell: CellApi<unknown, Item, SelectionCellApi> }) {
  return (
    <button type="button" aria-label="cell" aria-pressed={cell.selected} onClick={cell.toggleSelected}>
      {String(cell.meta["name"])}
    </button>
  );
}

function SwitchHeader({ header }: { readonly header: HeaderApi<Item, SelectionHeaderApi> }) {
  return (
    <button type="button" aria-label="header" aria-pressed={header.checked} onClick={header.toggle}>
      {String(header.meta["name"])}
    </button>
  );
}

function SwitchFooter({ footer }: { readonly footer: FooterApi<unknown, Item> }) {
  return <output aria-label="footer">{String(footer.meta["name"])}</output>;
}

const switchTable = defineTable<Item>()({
  getRowId: (item) => item.id,
  columns: (col) => [col.custom("select", { parts: [selectable()], cell: SwitchCell, header: SwitchHeader, footer: SwitchFooter })],
  features: [selection()],
});

const switchItems: readonly Item[] = [{ id: "i1" }, { id: "i2" }];

function SwitchSlots({ table }: { readonly table: Table<Item> }) {
  const { rows } = useTableRows(table, switchItems);
  const column = useVisibleColumns(table)[0];
  const header = useHeaderGroups(table)[0]?.headers[0];
  const row = rows[0];
  if (!row || !column || !header) return null;
  return (
    <>
      <Cell table={table} row={row} column={column} />
      <Header table={table} header={header} rows={rows} />
      <Footer table={table} column={column} rows={rows} />
    </>
  );
}

interface LabeledCellProps {
  readonly cell: CellApi<unknown, Item, SelectionCellApi>;
  readonly label: string;
}

function LabeledCell({ cell, label }: LabeledCellProps) {
  return (
    <button type="button" aria-label="cell" aria-pressed={cell.selected} onClick={cell.toggleSelected}>
      {label}
    </button>
  );
}

function KeysFooter({ footer }: { readonly footer: FooterApi<unknown, Item> }) {
  return <output aria-label="footer">{Object.keys(footer).join()}</output>;
}

describe("selectable() on a column", () => {
  it("applies to components from withProps, and adds nothing to a footer", async () => {
    const table = createTableStore(
      defineTable<Item>()({
        getRowId: (item) => item.id,
        columns: (col) => [
          col.custom("select", {
            parts: [selectable()],
            cell: withProps(LabeledCell, { label: "Pick" }),
            header: SwitchHeader,
            footer: KeysFooter,
          }),
        ],
        features: [selection()],
      }),
    );
    render(<SwitchSlots table={table} />);
    expect(button("cell").textContent).toBe("Pick");
    await userEvent.click(button("cell"));
    expect(button("cell").ariaPressed).toBe("true");
    expect(new Set(text("footer")?.split(","))).toEqual(new Set(["column", "rows", "values", "table", "meta"]));
  });
});

describe("the deprecated defineCell", () => {
  it("still gives a cell and a header their selection members", async () => {
    const table = createTableStore(
      defineTable<Item>()({
        getRowId: (item) => item.id,
        columns: (col) => [
          col.custom("select", {
            cell: defineCell((props: ComponentProps<typeof SwitchCell>) => <SwitchCell {...props} />, selectable()),
            header: defineCell((props: ComponentProps<typeof SwitchHeader>) => <SwitchHeader {...props} />, selectable()),
          }),
        ],
        features: [selection()],
      }),
    );
    render(<SwitchSlots table={table} />);
    await userEvent.click(button("cell"));
    expect(button("cell").ariaPressed).toBe("true");
    await userEvent.click(button("header"));
    expect(button("header").ariaPressed).toBe("true");
  });
});

describe("defineCell parts without their feature", () => {
  it.each([
    ["cell", { cell: defineCell(SwitchCell, selectable()) }],
    ["header", { header: defineCell(SwitchHeader, selectable()) }],
  ])("defineTable rejects a selectable() %s when the table lacks selection()", (_slot, slots) => {
    const define = () => defineTable<Item>()({ getRowId: (item) => item.id, columns: (col) => [col.custom("select", slots)], features: [] });
    expect(define).toThrow("feature:missing");
  });
});

const density = defineFeature({
  name: "density",
  state: { initial: "cozy", rowsEffect: "none" },
  api: (ctx) => ({ set: (next: string) => ctx.setState(next) }),
});

interface SortHeaderProps {
  readonly header: HeaderApi;
}

function SortHeader({ header }: SortHeaderProps) {
  const sorter = featureOf(header.table, sorting);
  return <button onClick={() => sorter.toggle(header.header.id)}>sort</button>;
}

interface DensityCellProps {
  readonly cell: CellApi<string>;
}

function DensityCell({ cell }: DensityCellProps) {
  const api = featureOf(cell.table, density);
  return <button onClick={() => api.set("compact")}>density</button>;
}

interface FeatureSlotsProps {
  readonly table: Table<User>;
}

function FeatureSlots({ table }: FeatureSlotsProps) {
  const row = useTableRows(table, users).rows[0];
  const column = useVisibleColumns(table)[0];
  const header = useHeaderGroups(table)[0]?.headers[0];
  if (!row || !column || !header) return null;
  return (
    <>
      <Header table={table} header={header} />
      <Cell table={table} row={row} column={column} />
    </>
  );
}

const slotColumns = defineColumns<User>()((col) => [col.key("name", { sortable: true, header: SortHeader, cell: DensityCell })]);
const userId = (user: User) => user.id;

describe("featureOf in a slot component", () => {
  it("calls the commands of built-in and custom features", async () => {
    const table = createTableStore(defineTable<User>()({ getRowId: userId, columns: slotColumns, features: [sorting(), density()] }));
    render(<FeatureSlots table={table} />);
    await userEvent.click(screen.getByRole("button", { name: "sort" }));
    await userEvent.click(screen.getByRole("button", { name: "density" }));
    expect(table.getFeatureState("sorting")).toEqual([{ id: "name", desc: false }]);
    expect(table.getFeatureState("density")).toBe("compact");
  });

  it("throws feature:missing while rendering when the table lacks the feature", () => {
    const table = createTableStore(defineTable<User>()({ getRowId: userId, columns: slotColumns, features: [sorting()] }));
    expect(() => renderToString(<FeatureSlots table={table} />)).toThrow("Add density() to this table's features");
  });
});

describe("a new table prop", () => {
  it("moves meta, selection and commands to the new table in place", async () => {
    const user = userEvent.setup();
    const a = createTableStore(switchTable, { meta: { name: "A" } });
    const b = createTableStore(switchTable, { meta: { name: "B" } });
    a.selection.set(["i1", "i2"], true);
    const { rerender } = render(<SwitchSlots table={a} />);
    const cell = button("cell");
    const header = button("header");
    const shown = () => [cell.textContent, cell.ariaPressed, header.textContent, header.ariaPressed, text("footer")];
    expect(shown()).toEqual(["A", "true", "A", "true", "A"]);

    rerender(<SwitchSlots table={b} />);
    expect(button("cell")).toBe(cell);
    expect(shown()).toEqual(["B", "false", "B", "false", "B"]);

    await user.click(cell);
    expect(b.getState().selection).toEqual({ mode: "ids", ids: ["i1"] });
    await user.click(header);
    expect(b.getState().selection).toEqual({ mode: "ids", ids: ["i1", "i2"] });
    expect(shown()).toEqual(["B", "true", "B", "true", "B"]);
    expect(a.getState().selection).toEqual({ mode: "ids", ids: ["i1", "i2"] });
  });
});

interface Item {
  readonly id: string;
}

const itemsOf = (n: number): readonly Item[] => Array.from({ length: n }, (_, i) => ({ id: `i${i}` }));

const pagedItems = defineTable<Item>()({
  getRowId: (item) => item.id,
  columns: (col) => [col.key("id")],
  features: [pagination({ sizes: [10] })],
});

const remoteItems = defineTable<Item>()({
  getRowId: (item) => item.id,
  columns: (col) => [col.key("id")],
  features: [remotePagination({ sizes: [10] })],
  // As if the URL asked for page 5 before the server answered.
  initialState: { pagination: { pageIndex: 4, pageSize: 10 } },
});

interface ItemPagerProps {
  readonly items: readonly Item[];
  readonly totalCount?: number;
}

function ItemPager({ items }: ItemPagerProps) {
  const table = useTable(pagedItems);
  const view = useTableRows(table, items);
  const pager = usePagination(table, view);
  return (
    <div>
      <output aria-label="rows">{view.rows.map((row) => row.id).join(",")}</output>
      <output aria-label="page">{`page ${pager.pageNumber} of ${pager.pageCount}`}</output>
      <button type="button" onClick={pager.prev} disabled={!pager.canPrev}>
        prev
      </button>
      <button type="button" onClick={pager.next} disabled={!pager.canNext}>
        next
      </button>
      <button type="button" onClick={() => table.pagination.setPage(9)}>
        last
      </button>
    </div>
  );
}

function RemoteItemPager({ items, totalCount }: ItemPagerProps) {
  const table = useTable(remoteItems);
  const view = useTableRows(table, items, totalCount === undefined ? undefined : { totalCount });
  const pager = usePagination(table, view);
  const request = useTableRequest(table);
  return (
    <div>
      <output aria-label="page">{`page ${pager.pageNumber} of ${pager.pageCount}`}</output>
      <output aria-label="request">{String(request.pagination.pageIndex)}</output>
      <button type="button" onClick={pager.prev} disabled={!pager.canPrev}>
        prev
      </button>
    </div>
  );
}

const text = (name: string) => screen.getByRole("status", { name }).textContent;
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("useSelectAll", () => {
  it.each([
    { scope: "page", selected: { mode: "ids", ids: ["1", "2"] } },
    { scope: "matching", selected: { mode: "all", except: [] } },
  ] as const)("toggle in $scope scope sees writes made earlier in the same handler", ({ scope, selected }) => {
    const table = createTableStore(userTable);
    const { result } = renderHook(() => useSelectAll(table, useTableRows(table, users).rows, { scope }));
    act(() => {
      const { toggle } = result.current;
      toggle();
      toggle();
    });
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
    act(() => result.current.toggle());
    expect(result.current.checked).toBe(true);
    act(() => {
      table.selection.clear();
      result.current.toggle();
    });
    expect(table.getFeatureState("selection")).toEqual(selected);
    expect(result.current.checked).toBe(true);
  });
});

describe("usePagination when the data shrinks", () => {
  it("shows the last page that has rows and steps from it", async () => {
    const user = userEvent.setup();
    const view = render(<ItemPager items={itemsOf(100)} />);
    await user.click(button("last"));
    expect(text("page")).toBe("page 10 of 10");
    expect(text("rows")).toBe("i90,i91,i92,i93,i94,i95,i96,i97,i98,i99");

    view.rerender(<ItemPager items={itemsOf(15)} />);
    expect(text("page")).toBe("page 2 of 2");
    expect(text("rows")).toBe("i10,i11,i12,i13,i14");
    expect(button("prev").disabled).toBe(false);
    expect(button("next").disabled).toBe(true);

    await user.click(button("prev"));
    expect(text("page")).toBe("page 1 of 2");
    expect(text("rows")).toBe("i0,i1,i2,i3,i4,i5,i6,i7,i8,i9");
    expect(button("prev").disabled).toBe(true);
    await user.click(button("next"));
    expect(text("page")).toBe("page 2 of 2");
    expect(text("rows")).toBe("i10,i11,i12,i13,i14");
  });

  it("shows page 0 of 0 with no rows when the data empties", async () => {
    const user = userEvent.setup();
    const view = render(<ItemPager items={itemsOf(100)} />);
    await user.click(button("last"));
    view.rerender(<ItemPager items={[]} />);
    expect(text("page")).toBe("page 0 of 0");
    expect(text("rows")).toBe("");
    expect(button("prev").disabled).toBe(true);
    expect(button("next").disabled).toBe(true);
  });

  it("keeps remotePagination's page while the count is unknown, and steps back from it", async () => {
    const user = userEvent.setup();
    const view = render(<RemoteItemPager items={[]} />);
    expect(text("page")).toBe("page 0 of 0");
    expect(text("request")).toBe("4");
    view.rerender(<RemoteItemPager items={itemsOf(10)} totalCount={100} />);
    expect(text("page")).toBe("page 5 of 10");
    await user.click(button("prev"));
    expect(text("page")).toBe("page 4 of 10");
    expect(text("request")).toBe("3");
  });
});

const cursorItems = defineTable<Item>()({
  getRowId: (item) => item.id,
  columns: (col) => [col.key("id")],
  features: [remotePagination({ sizes: [10], mode: "cursor" })],
  initialState: { pagination: { pageIndex: 1, pageSize: 10, cursor: "c10" } },
});

interface CursorPagerProps {
  readonly items: readonly Item[];
  readonly onRequest: (request: unknown) => void;
}

function CursorPager({ items, onRequest }: CursorPagerProps) {
  const table = useTable(cursorItems);
  const view = useTableRows(table, items, { totalCount: 100 });
  const pager = usePagination(table, view);
  useEffect(() => table.subscribeRequest(() => onRequest(table.getRequest().pagination)), [table, onRequest]);
  return (
    <div>
      <output aria-label="cursor">{String(pager.cursor)}</output>
      <button type="button" onClick={pager.prev}>
        prev
      </button>
      <button type="button" onClick={() => pager.setPage(0)}>
        first
      </button>
    </div>
  );
}

const selectableItems = defineTable<Item>()({
  getRowId: (item) => item.id,
  columns: (col) => [col.key("id")],
  features: [remotePagination({ sizes: [10] }), selection()],
});

const twoItems = itemsOf(2);

function RemoteSelectionBar({ items, totalCount }: ItemPagerProps) {
  const table = useTable(selectableItems);
  const view = useTableRows(table, items, totalCount === undefined ? undefined : { totalCount });
  const summary = useSelection(table, view);
  return (
    <div>
      <output aria-label="selected">{`${String(summary.count)} selected, ${summary.visibleCount} on page, ${summary.target.kind}`}</output>
      <button type="button" onClick={table.selection.selectAllMatching}>
        select matching
      </button>
      <button type="button" onClick={() => table.selection.toggle("i0")}>
        toggle first
      </button>
    </div>
  );
}

describe("usePagination in cursor mode", () => {
  it.each(["prev", "first"])("drops the cursor from the request when %s goes back to the first page", async (command) => {
    const user = userEvent.setup();
    // Every request counts: a stale one that a second request corrects still fetches the wrong page.
    const requests: unknown[] = [];
    const onRequest = (request: unknown) => requests.push(request);
    render(<CursorPager items={itemsOf(10)} onRequest={onRequest} />);
    expect(text("cursor")).toBe("c10");
    await user.click(button(command));
    expect(requests).toEqual([{ pageIndex: 0, pageSize: 10 }]);
    expect(text("cursor")).toBe("null");
  });
});

describe("useSelection with every matching row selected", () => {
  it("has no count on a remotePagination table until totalCount arrives", async () => {
    const user = userEvent.setup();
    const view = render(<RemoteSelectionBar items={twoItems} />);
    await user.click(button("toggle first"));
    expect(text("selected")).toBe("1 selected, 1 on page, ids");
    await user.click(button("select matching"));
    expect(text("selected")).toBe("undefined selected, 2 on page, all");
    await user.click(button("toggle first"));
    expect(text("selected")).toBe("undefined selected, 1 on page, all");
    // A total equal to the loaded page is still a real total.
    view.rerender(<RemoteSelectionBar items={twoItems} totalCount={2} />);
    expect(text("selected")).toBe("1 selected, 1 on page, all");
    view.rerender(<RemoteSelectionBar items={twoItems} totalCount={500} />);
    expect(text("selected")).toBe("499 selected, 1 on page, all");
  });
});

const pagedSelectableItems = defineTable<Item>()({
  getRowId: (item) => item.id,
  columns: (col) => [col.key("id")],
  features: [pagination({ sizes: [2] }), selection()],
  initialState: { selection: { mode: "all", except: ["i4"] } },
});

function ItemSelection({ items }: ItemPagerProps) {
  const table = useTable(pagedSelectableItems);
  const summary = useSelection(table, useTableRows(table, items));
  return <output aria-label="selected">{`${String(summary.count)} selected, ${summary.visibleCount} on page`}</output>;
}

describe("useSelection when the data changes", () => {
  it("counts every row left after an excluded row on another page is deleted", () => {
    const view = render(<ItemSelection items={itemsOf(5)} />);
    expect(text("selected")).toBe("4 selected, 2 on page");
    view.rerender(<ItemSelection items={itemsOf(4)} />);
    expect(text("selected")).toBe("4 selected, 2 on page");
  });

  it("updates when an excluded row on another page is swapped for a new one", () => {
    const view = render(<ItemSelection items={itemsOf(5)} />);
    // The rows shown and the total stay the same, so only the matching ids tell the two apart.
    view.rerender(<ItemSelection items={[...itemsOf(4), { id: "new" }]} />);
    expect(text("selected")).toBe("5 selected, 2 on page");
  });
});

describe("typed meta", () => {
  interface Actions {
    readonly onEdit: (id: string) => void;
    readonly label: string;
  }
  const columns = defineColumns<Item, Actions>()((col) => [col.key("id")]);
  const editTable = defineTable<Item, Actions>()({
    getRowId: (item) => item.id,
    columns: defineRenderers(columns)({
      id: { cell: ({ cell }) => <button onClick={() => cell.meta.onEdit(cell.row.id)}>{cell.meta.label}</button> },
    }),
  });
  const data: readonly Item[] = [{ id: "a" }];

  function EditTable({ onEdit, label }: Actions) {
    const table = useTable(editTable, { meta: { onEdit, label } });
    const view = useTableRows(table, data);
    const shown = useVisibleColumns(table);
    return view.rows.map((row) => shown.map((column) => <Cell key={`${row.id}:${column.id}`} table={table} row={row} column={column} />));
  }

  it("reaches cells and follows new options", async () => {
    const edited: string[] = [];
    const onEdit = (id: string) => void edited.push(id);
    const { rerender } = render(<EditTable onEdit={onEdit} label="Edit" />);
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(edited).toEqual(["a"]);
    rerender(<EditTable onEdit={onEdit} label="Change" />);
    expect(screen.getByRole("button").textContent).toBe("Change");
  });
});

describe("selection with canSelect", () => {
  interface Asset {
    readonly id: string;
    readonly locked: boolean;
  }
  interface LockCellProps {
    readonly cell: CellApi<unknown, Asset, SelectionCellApi>;
  }
  function LockCell({ cell }: LockCellProps) {
    return (
      <button type="button" onClick={cell.toggleSelected}>
        {`${cell.row.id} ${String(cell.canSelect)} ${String(cell.selected)}`}
      </button>
    );
  }
  const assetTable = defineTable<Asset>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.custom("select", { parts: [selectable()], cell: LockCell, header: SelectAllHeader })],
    features: [pagination({ sizes: [2] }), selection<Asset>({ canSelect: (row) => !row.locked })],
  });
  const start: readonly Asset[] = [
    { id: "a", locked: false },
    { id: "b", locked: true },
    { id: "c", locked: false },
    { id: "d", locked: true },
  ];

  it("gives cells canSelect, ignores toggles on blocked rows, and follows a row that locks", async () => {
    const user = userEvent.setup();
    const table = createTableStore(assetTable);
    const { rerender } = render(<DataTable table={table} data={start} />);
    expect(button("a true false")).toBeTruthy();
    await user.click(button("b false false"));
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: "select page" });
    await user.click(box);
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: ["a"] });
    expect(box.checked).toBe(true);
    act(() => table.selection.selectAllMatching());
    expect(button("b false false")).toBeTruthy();
    rerender(<DataTable table={table} data={start.map((row) => ({ ...row, locked: !row.locked }))} />);
    expect(button("a false false")).toBeTruthy();
    expect(button("b true true")).toBeTruthy();
  });

  it("leaves blocked rows on every page out of a matching select-all and the summary", () => {
    const table = createTableStore(assetTable);
    const { result, rerender } = renderHook(
      ({ data }) => {
        const view = useTableRows(table, data);
        return { all: useSelectAll(table, view.rows, { scope: "matching" }), summary: useSelection(table, view) };
      },
      { initialProps: { data: start } },
    );
    act(() => result.current.all.toggle());
    expect(result.current.all).toMatchObject({ checked: true, indeterminate: false });
    expect(result.current.summary).toMatchObject({ count: 2, visibleCount: 1, target: { kind: "all", except: ["b", "d"] } });
    // The row that locks is on the second page.
    rerender({ data: start.map((row) => (row.id === "c" ? { ...row, locked: true } : row)) });
    expect(result.current.all.checked).toBe(true);
    expect(result.current.summary).toMatchObject({ count: 1, except: ["b", "c", "d"] });
    act(() => result.current.all.toggle());
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
  });
});
