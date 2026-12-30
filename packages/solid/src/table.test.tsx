import {
  createMemo,
  createRenderEffect,
  createRoot,
  createSignal,
  createStore,
  Errored,
  flush,
  For,
  Loading,
  merge,
  Show,
  type Accessor,
  type Element as SolidElement,
} from "solid-js";
import { describe, expect, it, vi } from "vitest";
import {
  Cell,
  columnLayout,
  createAllColumns,
  createCellState,
  createColumnSort,
  createColumnState,
  createFeatureState,
  createHeaderGroups,
  createIsFiltered,
  createPagination,
  createRowState,
  createSelectAll,
  createSelection,
  createTable,
  createTableMeta,
  createTableRequest,
  createTableRows,
  createVisibleColumns,
  defineCell,
  defineColumn,
  defineColumns,
  defineFeature,
  defineRenderers,
  defineTable,
  featureOf,
  Footer,
  getSortDir,
  getSubscriptionCounts,
  Header,
  isSelected,
  pagination,
  pinStyle,
  remotePagination,
  remoteSorting,
  selectable,
  selection,
  sortDir,
  sorting,
  withProps,
  type CellApi,
  type CreateTableOptions,
  type ExternalBinding,
  type FooterApi,
  type HeaderApi,
  type SelectionCellApi,
  type SelectionHeaderApi,
  type StateOf,
  type Table,
} from "./index.js";
import { counted, get, mount, settle, texts } from "./test/dom.js";
import { DataTable, makeDef, people, SelectHeader, selectReads, type User } from "./test/fixture.js";

const names = (host: ParentNode) => texts(host, "td[data-col=name]");

describe("grouped headers over pinned columns", () => {
  const def = defineTable<User>()({
    getRowId: (user) => user.id,
    columns: (col) => [col.key("name", { group: "who" }), col.key("age", { group: "who" })],
    features: [columnLayout()],
  });

  it("splits a group when a column is pinned, and pins its cell", async () => {
    const table = createRoot(() => createTable(def));
    const [splitZones, setSplitZones] = createSignal(true);
    const { host } = mount(() => {
      const groups = createHeaderGroups(table, {
        get splitZones() {
          return splitZones();
        },
      });
      const columns = createVisibleColumns(table);
      return (
        <For each={groups()[0]?.headers} keyed={(header) => header.id}>
          {(header) => <div class="group" data-span={header().colSpan} style={pinStyle(columns(), header())} />}
        </For>
      );
    });
    const cells = () => [...host.querySelectorAll<HTMLElement>(".group")].map((cell) => [cell.dataset["span"], cell.style.position, cell.style.right]);
    expect(cells()).toEqual([["2", "", ""]]);
    table.columnLayout.pin("age", "end");
    await settle();
    expect(cells()).toEqual([["1", "", ""], ["1", "sticky", "0px"]]);
    setSplitZones(false);
    await settle();
    expect(cells()).toEqual([["2", "", ""]]);
  });
});

describe("a full table", () => {
  it("renders headers, cells, a plain date cell and the selection parts", () => {
    const table = createRoot(() => createTable(makeDef()));
    const { host } = mount(() => <DataTable table={table} data={people} />);
    expect(texts(host, "th")).toEqual(["", "Name", "Age", "Joined"]);
    expect(names(host)).toEqual(["Ada", "Bea"]);
    expect(texts(host, "td[data-col=joined]")).toEqual(["2020-01-02", "2021-03-04"]);
    expect(host.querySelectorAll("input.select")).toHaveLength(2);
    expect(texts(host, ".page")).toEqual(["1/3"]);
  });

  it("sorts, filters and pages as the table's state changes", async () => {
    const table = createRoot(() => createTable(makeDef()));
    const { host } = mount(() => <DataTable table={table} data={people} />);
    table.sorting.toggle("age");
    await settle();
    expect(names(host)).toEqual(["Dot", "Bea"]);
    get(host, "button.next", HTMLButtonElement).click();
    await settle();
    expect(names(host)).toEqual(["Eve", "Ada"]);
    expect(texts(host, ".page")).toEqual(["2/3"]);
    table.filtering.set("q", "a");
    await settle();
    // A filter changes the matching rows, so the page goes back to the first.
    expect(names(host)).toEqual(["Bea", "Ada"]);
    expect(texts(host, ".page")).toEqual(["1/2"]);
    get(host, "button.prev", HTMLButtonElement).click();
    await settle();
    expect(texts(host, ".page")).toEqual(["1/2"]);
  });

  it("selects through 0-arg handlers on the cell and the header", async () => {
    const table = createRoot(() => createTable(makeDef()));
    const { host } = mount(() => <DataTable table={table} data={people} />);
    get(host, "input.select[data-row=u2]", HTMLInputElement).click();
    await settle();
    expect(get(host, "input.select[data-row=u2]", HTMLInputElement).checked).toBe(true);
    expect(get(host, "input.select-all", HTMLInputElement).dataset["indeterminate"]).toBe("true");
    expect(texts(host, "output")).toEqual(["1"]);
    get(host, "input.select-all", HTMLInputElement).click();
    await settle();
    expect(get(host, "input.select[data-row=u1]", HTMLInputElement).checked).toBe(true);
    expect(get(host, "input.select-all", HTMLInputElement).checked).toBe(true);
    expect(texts(host, "output")).toEqual(["2"]);
    get(host, "input.select-all", HTMLInputElement).click();
    await settle();
    expect(texts(host, "output")).toEqual(["0"]);
  });

  it("hides a column without running the rows again", async () => {
    let runs = 0;
    const table = createRoot(() => createTable(makeDef()));
    const { host } = mount(() => <DataTable table={table} data={people} onRows={() => runs++} />);
    const before = runs;
    table.visibility.toggle("age");
    await settle();
    expect(texts(host, "th")).toEqual(["", "Name", "Joined"]);
    expect(host.querySelectorAll("td[data-col=age]")).toHaveLength(0);
    expect(runs).toBe(before);
  });
});

describe("fine-grained updates", () => {
  it("toggling a row wakes only that row's cell, and not the rows", async () => {
    let runs = 0;
    const table = createRoot(() => createTable(makeDef()));
    const { host } = mount(() => <DataTable table={table} data={people} onRows={() => runs++} />);
    selectReads.clear();
    const before = runs;
    get(host, "input.select[data-row=u1]", HTMLInputElement).click();
    await settle();
    expect(selectReads.get("u1")).toBe(1);
    expect(selectReads.get("u2")).toBeUndefined();
    expect(runs).toBe(before);
  });

  it("toggling a row runs only that row's createRowState", async () => {
    const table = createRoot(() => createTable(makeDef()));
    const runs = { u1: 0, u2: 0 };
    const states = createRoot(() => ({
      u1: createRowState(table, "u1", "selection", (part) => (runs.u1++, part)),
      u2: createRowState(table, "u2", "selection", (part) => (runs.u2++, part)),
    }));
    expect([states.u1(), states.u2()]).toEqual([false, false]);
    table.selection.toggle("u1");
    flush();
    expect([states.u1(), states.u2()]).toEqual([true, false]);
    expect(runs).toEqual({ u1: 2, u2: 1 });
  });

  it("updates a createRowState made mid-batch when the batch puts the selection back", () => {
    const table = createRoot(() => createTable(makeDef()));
    createRoot(() => createRowState(table, "u2", "selection"));
    const selected = table.batch(() => {
      table.selection.toggle("u1");
      const made = createRoot(() => createRowState(table, "u1", "selection"));
      expect(made()).toBe(true);
      table.selection.toggle("u1");
      return made;
    });
    flush();
    expect(selected()).toBe(false);
  });

  it("sorting a column runs only that column's createColumnState", () => {
    const table = createRoot(() => createTable(makeDef()));
    const runs = { name: 0, age: 0 };
    const dirs = createRoot(() => ({
      name: createColumnState(table, "name", sorting, (part) => (runs.name++, part)),
      age: createColumnState(table, "age", sorting, (part) => (runs.age++, part)),
    }));
    expect([dirs.name(), dirs.age()]).toEqual([false, false]);
    table.sorting.toggle("name");
    flush();
    expect([dirs.name(), dirs.age()]).toEqual(["asc", false]);
    expect(runs).toEqual({ name: 2, age: 1 });
  });

  it("reads the same part by the feature's factory as by its name", () => {
    const table = createRoot(() => createTable(makeDef()));
    table.sorting.toggle("name");
    table.selection.toggle("u1");
    flush();
    createRoot(() => {
      expect(createColumnState(table, "name", sorting)()).toBe("asc");
      expect(createColumnState(table, "name", "sorting")()).toBe("asc");
      expect(createRowState(table, "u1", selection, (part) => part ?? false)()).toBe(true);
      expect(createCellState(table, "u1", "name", selection)()).toBeUndefined();
    });
  });

  it("follows an accessor key to a new row", () => {
    const table = createRoot(() => createTable(makeDef()));
    const [id, setId] = createSignal("u1");
    const selected = createRoot(() => createRowState(table, id, "selection"));
    table.selection.toggle("u2");
    flush();
    expect(selected()).toBe(false);
    setId("u2");
    flush();
    expect(selected()).toBe(true);
  });
});

describe("primitives", () => {
  it("gives undefined for a feature the table lacks, and false for filters it lacks", () => {
    const def = defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")] });
    const table = createRoot(() => createTable(def));
    createRoot(() => {
      expect(createFeatureState(table, "selection")()).toBeUndefined();
      expect(createRowState(table, "u1", "selection", (part) => part ?? "none")()).toBe("none");
      expect(createCellState(table, "u1", "name", "selection")()).toBeUndefined();
      expect(createIsFiltered(table)()).toBe(false);
    });
  });

  it("follows the filters and the request", () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name", { sortable: true })],
      features: [remoteSorting(), remotePagination()],
    });
    const table = createRoot(() => createTable(def));
    const request = createRoot(() => createTableRequest(table));
    expect(request()).toEqual({ sorting: [], pagination: { pageIndex: 0, pageSize: 10 } });
    table.sorting.toggle("name");
    flush();
    expect(request()).toEqual({ sorting: [{ id: "name", desc: false }], pagination: { pageIndex: 0, pageSize: 10 } });
    const filtered = createRoot(() => {
      const other = createTable(makeDef());
      return { other, isFiltered: createIsFiltered(other) };
    });
    expect(filtered.isFiltered()).toBe(false);
    filtered.other.filtering.set("q", "x");
    flush();
    expect(filtered.isFiltered()).toBe(true);
  });

  it("drops an omitted column's sort from the request, and brings it back", () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name", { sortable: true }), col.key("age", { sortable: true })],
      features: [remoteSorting()],
      initialState: { sorting: [{ id: "age", desc: true }] },
    });
    const [omit, setOmit] = createSignal<readonly string[]>([]);
    const seen: string[] = [];
    const table = createRoot(() => {
      const made = createTable(def, () => ({ omitColumns: omit() }));
      const request = createTableRequest(made);
      const view = createTableRows(made, () => people, { requestKey: made.getRequestKey() });
      createRenderEffect(
        () => `${request().sorting.map((entry) => entry.id).join()} stale ${String(view().isStale)}`,
        (value) => void seen.push(value),
      );
      return made;
    });
    flush();
    setOmit(["age"]);
    flush();
    expect(table.getFeatureState("sorting")).toEqual([{ id: "age", desc: true }]);
    setOmit([]);
    flush();
    expect(seen).toEqual(["age stale false", " stale true", "age stale false"]);
  });

  it("re-checks a stale view when the request key changes", () => {
    const def = defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name", { sortable: true })], features: [remoteSorting()] });
    const table = createRoot(() => createTable(def));
    const key = table.getRequestKey();
    const view = createRoot(() => createTableRows(table, () => people, () => ({ requestKey: key })));
    expect(view().isStale).toBe(false);
    table.sorting.toggle("name");
    flush();
    expect(view().isStale).toBe(true);
  });

  it("selects every matching row in matching scope", () => {
    const table = createRoot(() => createTable(makeDef()));
    const all = createRoot(() => {
      const view = createTableRows(table, () => people);
      return createSelectAll(table, () => view().rows, { scope: "matching" });
    });
    all.toggle();
    flush();
    expect(table.getFeatureState("selection")).toEqual({ mode: "all", except: [] });
    expect(all.checked).toBe(true);
    all.toggle();
    flush();
    expect(isSelected("u1")(table.getFeatureState("selection"))).toBe(false);
  });

  it.each([
    { scope: "page", selected: { mode: "ids", ids: ["u1", "u2"] } },
    { scope: "matching", selected: { mode: "all", except: [] } },
  ] as const)("select-all in $scope scope sees writes made earlier in the same handler", ({ scope, selected }) => {
    const table = createRoot(() => createTable(makeDef()));
    const all = createRoot(() => {
      const view = createTableRows(table, () => people);
      return createSelectAll(table, () => view().rows, { scope });
    });
    const none = { mode: "ids", ids: [] };
    const { toggle } = all;
    toggle();
    toggle();
    expect(table.getFeatureState("selection")).toEqual(none);
    toggle();
    flush();
    expect(all.checked).toBe(true);
    table.selection.clear();
    toggle();
    expect(table.getFeatureState("selection")).toEqual(selected);
    flush();
    expect(all.checked).toBe(true);
  });

  it("clears an all-matching selection while no rows show", () => {
    const table = createRoot(() => createTable(makeDef()));
    const [data, setData] = createSignal(people);
    const all = createRoot(() => {
      const view = createTableRows(table, data);
      return createSelectAll(table, () => view().rows, { scope: "matching" });
    });
    all.toggle();
    setData([]);
    flush();
    expect(Object.assign({}, all)).toMatchObject({ checked: true, indeterminate: false });
    all.toggle();
    flush();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
    expect(all.checked).toBe(false);
  });

  it("turns a matching select-all off once every matching row is deselected", async () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.custom("select", { parts: [selectable({ scope: "matching" })], header: SelectHeader })],
      features: [selection()],
    });
    const [total, setTotal] = createSignal(people.length);
    const { table, view, all, headerGroups } = createRoot(() => {
      const made = createTable(def);
      const rows = createTableRows(made, () => people, () => ({ totalCount: total() }));
      return {
        table: made,
        view: rows,
        all: createSelectAll(made, () => rows().rows, { scope: "matching", totalCount: () => rows().totalCount }),
        headerGroups: createHeaderGroups(made),
      };
    });
    const { host } = mount(() => (
      <For each={headerGroups()[0]?.headers}>
        {(header) => <Header table={table} header={header} rows={view().rows} totalCount={view().totalCount} />}
      </For>
    ));
    const box = get(host, "input.select-all", HTMLInputElement);
    box.click();
    await settle();
    expect(Object.assign({}, all)).toMatchObject({ checked: true, indeterminate: false });
    expect(box.checked).toBe(true);

    people.forEach((user) => table.selection.toggle(user.id));
    await settle();
    expect(Object.assign({}, all)).toMatchObject({ checked: false, indeterminate: false });
    expect(box.checked).toBe(false);
    expect(box.dataset["indeterminate"]).toBe("false");

    // More rows match now, and none of the new ones is deselected.
    setTotal(people.length + 1);
    await settle();
    expect(Object.assign({}, all)).toMatchObject({ checked: false, indeterminate: true });
    expect(box.dataset["indeterminate"]).toBe("true");
  });

  it("leaves a single-mode selection alone in page scope with several rows", () => {
    const def = defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")], features: [selection({ mode: "single" })] });
    const table = createRoot(() => createTable(def));
    const all = createRoot(() => {
      const view = createTableRows(table, () => people);
      return createSelectAll(table, () => view().rows);
    });
    all.toggle();
    flush();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
    table.selection.toggle("u1");
    flush();
    all.toggle();
    flush();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: ["u1"] });
  });

  it("toggles the only row in single mode", () => {
    const def = defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")], features: [selection({ mode: "single" })] });
    const table = createRoot(() => createTable(def));
    const all = createRoot(() => {
      const view = createTableRows(table, () => people.slice(0, 1));
      return createSelectAll(table, () => view().rows);
    });
    all.toggle();
    flush();
    expect(all.checked).toBe(true);
    all.toggle();
    flush();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
  });

  it("reads without subscribing when there is no owner", () => {
    const table = createTable(makeDef());
    const dir = createColumnState(table, "name", "sorting");
    table.sorting.toggle("name");
    expect(dir()).toBe("asc");
    expect(getSortDir(table.getFeatureState("sorting"), "name")).toBe(sortDir("name")(table.getFeatureState("sorting")));
  });
});

describe("initialState", () => {
  it("starts the table, and reset() goes back to the definition's defaults", async () => {
    const table = createRoot(() => createTable(makeDef(), { initialState: { sorting: [{ id: "age", desc: true }], filtering: { q: "a" } } }));
    const { host } = mount(() => <DataTable table={table} data={people} />);
    expect(names(host)).toEqual(["Cal", "Ada"]);
    expect(createRoot(() => createIsFiltered(table)())).toBe(true);
    table.sorting.clear();
    table.filtering.reset();
    await settle();
    expect(names(host)).toEqual(["Ada", "Bea"]);
    expect(createRoot(() => createIsFiltered(table)())).toBe(false);
  });

  it("loses to bind", () => {
    const table = createRoot(() =>
      createTable(makeDef(), {
        bind: { sorting: { kind: "controlled", state: [{ id: "name", desc: true }], onStateChange: () => {} } },
        initialState: { sorting: [{ id: "age", desc: true }], pagination: { pageIndex: 1, pageSize: 2 } },
      }),
    );
    expect(table.getState()).toMatchObject({ sorting: [{ id: "name", desc: true }], pagination: { pageIndex: 1, pageSize: 2 } });
  });

  it("is read once, so later option changes leave the state alone", async () => {
    const [desc, setDesc] = createSignal(true);
    const [omitColumns, setOmit] = createSignal<readonly string[]>([]);
    const reads = vi.fn<() => void>();
    const table = createRoot(() =>
      createTable(makeDef(), () => ({
        omitColumns: omitColumns(),
        get initialState() {
          reads();
          return { sorting: [{ id: "age" as const, desc: desc() }] };
        },
      })),
    );
    await settle();
    const made = reads.mock.calls.length;
    table.sorting.set("name", "asc");
    setDesc(false);
    setOmit(["joined"]);
    await settle();
    expect(table.getColumns().visibleColumns.map((column) => column.id)).not.toContain("joined");
    expect(table.getFeatureState("sorting")).toEqual([{ id: "name", desc: false }]);
    expect(reads).toHaveBeenCalledTimes(made);
  });
});

describe("reactive options", () => {
  describe("when a Solid store changes in place", () => {
    const def = defineTable<{ readonly name: string; readonly iban: string }>()({
      getRowId: (row) => row.name,
      columns: (col) => [col.key("name"), col.key("iban")],
    });

    it.each([
      ["an accessor", false],
      ["an object with getters", true],
    ])("follows omitColumns and meta from %s", (_name, getters) => {
      const [state, setState] = createStore<{ omit: string[]; meta: Record<string, string> }>({
        omit: [],
        meta: { currency: "USD" },
      });
      const options = {
        get omitColumns() {
          return state.omit;
        },
        get meta() {
          return state.meta;
        },
      };
      const { columns, meta } = createRoot(() => {
        const table = createTable(def, getters ? options : () => ({ omitColumns: state.omit, meta: state.meta }));
        return { columns: createVisibleColumns(table), meta: createTableMeta(table) };
      });
      const ids = () => columns().map((column) => column.id);
      flush();
      expect(ids()).toEqual(["name", "iban"]);
      expect(meta()).toEqual({ currency: "USD" });

      setState((draft) => void draft.omit.push("iban"));
      flush();
      expect(ids()).toEqual(["name"]);

      setState((draft) => void (draft.omit[0] = "name"));
      flush();
      expect(ids()).toEqual(["iban"]);

      setState((draft) => void draft.omit.pop());
      flush();
      expect(ids()).toEqual(["name", "iban"]);

      setState((draft) => void (draft.meta["currency"] = "EUR"));
      flush();
      expect(meta()).toEqual({ currency: "EUR" });

      setState((draft) => void (draft.meta["locale"] = "de"));
      flush();
      expect(meta()).toEqual({ currency: "EUR", locale: "de" });

      setState((draft) => void delete draft.meta["locale"]);
      flush();
      expect(meta()).toEqual({ currency: "EUR" });
    });
  });

  it("takes new omitColumns and meta from an accessor", async () => {
    const [omit, setOmit] = createSignal<readonly string[]>(["joined"]);
    const [suffix, setSuffix] = createSignal("y");
    const { table, columns, meta } = createRoot(() => {
      const made = createTable(makeDef(), () => ({ omitColumns: omit(), meta: { suffix: suffix() } }));
      return { table: made, columns: createVisibleColumns(made), meta: createTableMeta(made) };
    });
    const { host } = mount(() => <DataTable table={table} data={people} />);
    expect(columns().map((column) => column.id)).toEqual(["select", "name", "age"]);
    expect(texts(host, "th")).toEqual(["", "Name", "Age"]);
    setOmit(["age"]);
    await settle();
    await settle();
    expect(columns().map((column) => column.id)).toEqual(["select", "name", "joined"]);
    expect(texts(host, "th")).toEqual(["", "Name", "Joined"]);
    setOmit(["joined"]);
    setSuffix("yo");
    await settle();
    await settle();
    expect(meta()).toEqual({ suffix: "yo" });
    expect(texts(host, "td[data-col=age]")).toEqual(["36yo", "29yo"]);
  });

  describe("read through getters in a component", () => {
    type Def = ReturnType<typeof makeDef>;
    type Options = Required<Omit<Exclude<CreateTableOptions<Def>, Accessor<unknown>>, "initialState">>;

    // `mount` fails the test on any console report, such as Solid's STRICT_READ_UNTRACKED warning.
    it.each<[string, (props: Options) => CreateTableOptions<Def>]>([
      ["component props", (props) => props],
      ["an accessor of component props", (props) => () => props],
      ["merged props", (props) => merge({}, props)],
      [
        "a getter object",
        (props) => ({
          get omitColumns() {
            return props.omitColumns;
          },
          get meta() {
            return props.meta;
          },
          get bind() {
            return props.bind;
          },
        }),
      ],
    ])("follows %s without a dev warning", async (_, optionsFrom) => {
      const [omit, setOmit] = createSignal<readonly string[]>(["joined"]);
      const [suffix, setSuffix] = createSignal("y");
      const [desc, setDesc] = createSignal(false);
      const Grid = (props: Options) => {
        const table = createTable(makeDef(), optionsFrom(props));
        return <DataTable table={table} data={people} />;
      };
      const { host } = mount(() => (
        <Grid
          omitColumns={omit()}
          meta={{ suffix: suffix() }}
          bind={{ sorting: { kind: "controlled", state: [{ id: "age", desc: desc() }], onStateChange: () => {} } }}
        />
      ));
      expect(texts(host, "th")).toEqual(["", "Name", "Age"]);
      expect(texts(host, "td[data-col=age]")).toEqual(["23y", "29y"]);
      setOmit(["name"]);
      setSuffix("yo");
      setDesc(true);
      await settle();
      expect(texts(host, "th")).toEqual(["", "Age", "Joined"]);
      expect(texts(host, "td[data-col=age]")).toEqual(["41yo", "36yo"]);
    });
  });

  describe("changed by the write that changes the data", () => {
    interface Pay {
      readonly id: string;
      readonly from: string;
      readonly salary?: number;
    }
    const admin: readonly Pay[] = [{ id: "a1", from: "admin", salary: 100 }];
    const viewer: readonly Pay[] = [{ id: "v1", from: "viewer" }];

    it("never renders the new rows with the old omitColumns", async () => {
      const Salary = (props: { readonly cell: CellApi<number | undefined, Pay> }) => {
        const shown = () => {
          const { value } = props.cell;
          if (value === undefined) throw new Error("The salary cell rendered a row without a salary.");
          return value.toFixed(0);
        };
        return <span>{shown()}</span>;
      };
      const def = defineTable<Pay>()({ getRowId: (row) => row.id, columns: (col) => [col.key("from"), col.key("salary", { cell: Salary })] });
      const [role, setRole] = createSignal<"admin" | "viewer">("admin");
      const { host } = mount(() => {
        const table = createTable(def, () => ({ omitColumns: role() === "viewer" ? ["salary"] : [] }));
        const view = createTableRows(table, () => (role() === "admin" ? admin : viewer));
        const columns = createVisibleColumns(table);
        return (
          <For each={view().rows}>
            {(row) => <For each={columns()}>{(column) => <p><Cell table={table} row={row} column={column} /></p>}</For>}
          </For>
        );
      });
      expect(texts(host, "p")).toEqual(["admin", "100"]);
      setRole("viewer");
      await settle();
      expect(texts(host, "p")).toEqual(["viewer"]);
      setRole("admin");
      await settle();
      expect(texts(host, "p")).toEqual(["admin", "100"]);
    });

    it("gives rows, columns, meta and controlled state in one step", () => {
      const def = defineTable<Pay>()({
        getRowId: (row) => row.id,
        columns: (col) => [col.key("from", { sortable: true }), col.key("salary")],
        features: [sorting(), selection()],
      });
      const [role, setRole] = createSignal<"admin" | "viewer">("admin");
      const frames: string[] = [];
      createRoot(() => {
        const table = createTable(def, () => ({
          omitColumns: role() === "viewer" ? ["salary"] : [],
          meta: { role: role() },
          bind: {
            sorting: { kind: "controlled", state: role() === "viewer" ? [{ id: "from" as const, desc: true }] : [], onStateChange: () => {} },
            selection: { kind: "controlled", state: { mode: "ids" as const, ids: role() === "viewer" ? ["v1"] : [] }, onStateChange: () => {} },
          },
        }));
        const view = createTableRows(table, () => (role() === "admin" ? admin : viewer));
        const columns = createVisibleColumns(table);
        const meta = createTableMeta(table);
        const dir = createColumnState(table, "from", sorting);
        const selected = createRowState(table, "v1", selection);
        createRenderEffect(
          () =>
            [view().rows.map((row) => row.id), columns().map((column) => column.id), meta()["role"], dir(), selected()]
              .map(String)
              .join(" "),
          (frame) => void frames.push(frame),
        );
      });
      flush();
      setRole("viewer");
      flush();
      expect(frames).toEqual(["a1 from,salary admin false false", "v1 from viewer desc true"]);
    });

    it.each([
      ["leaves `bind` out", {}],
      ["sets `bind` to undefined", { bind: undefined }],
      ["is undefined", undefined],
    ])("throws when a controlled slice's next options %s", async (_, dropped) => {
      const def = defineTable<Pay>()({ getRowId: (row) => row.id, columns: (col) => [col.key("from")], features: [selection()] });
      // Solid also logs the error, from `createTable`'s effect, and an unexpected log fails the test.
      const logged: unknown[] = [];
      vi.spyOn(console, "error").mockImplementation((error: unknown) => void logged.push(error));
      const [bound, setBound] = createSignal(true);
      const Bound = () => {
        const table = createTable(def, () =>
          bound()
            ? { bind: { selection: { kind: "controlled", state: { mode: "ids" as const, ids: [] }, onStateChange: () => {} } } }
            : dropped,
        );
        const selected = createRowState(table, "a1", selection);
        return <p>{String(selected())}</p>;
      };
      const { host } = mount(() => (
        <Errored fallback={(error) => <p>{String(error())}</p>}>
          <Bound />
        </Errored>
      ));
      expect(texts(host, "p")).toEqual(["false"]);
      setBound(false);
      await settle();
      expect(texts(host, "p")).toEqual([expect.stringContaining('Slice "selection" changed owner')]);
      expect(logged.map(String)).toEqual([expect.stringContaining('Slice "selection" changed owner')]);
    });

    it("takes options without `bind` when no slice is controlled", () => {
      const def = defineTable<Pay>()({ getRowId: (row) => row.id, columns: (col) => [col.key("from")], features: [selection()] });
      const [page, setPage] = createSignal("a");
      const table = createRoot(() => createTable(def, () => ({ meta: { page: page() } })));
      flush();
      table.selection.toggle("a1");
      setPage("b");
      flush();
      expect(table.meta).toEqual({ page: "b" });
      expect(table.getState().selection).toEqual({ mode: "ids", ids: ["a1"] });
    });

    it("still wakes the store's own listeners", () => {
      const def = defineTable<Pay>()({ getRowId: (row) => row.id, columns: (col) => [col.key("from"), col.key("salary")] });
      const [omit, setOmit] = createSignal<readonly string[]>([]);
      const table = createRoot(() => createTable(def, () => ({ omitColumns: omit() })));
      flush();
      const seen: string[][] = [];
      table.subscribeColumns(() => seen.push(table.getColumns().visibleColumns.map((column) => column.id)));
      setOmit(["salary"]);
      flush();
      expect(seen).toEqual([["from"]]);
    });
  });
});

describe("disposal", () => {
  it("drops every store subscription when the root is disposed", () => {
    const { table, live } = counted(createTable(makeDef()));
    const stop = createRoot((dispose) => {
      const view = createTableRows(table, () => people);
      createFeatureState(table, "selection");
      createRowState(table, "u1", "selection");
      createColumnState(table, "name", "sorting");
      createVisibleColumns(table);
      createTableRequest(table);
      view();
      return dispose;
    });
    expect(live()).toBeGreaterThan(0);
    stop();
    expect(live()).toBe(0);
  });

  it("leaves no subscriptions once a full table unmounts", () => {
    const table = createRoot(() => createTable(makeDef()));
    const { dispose } = mount(() => <DataTable table={table} data={people} />);
    const live = getSubscriptionCounts(table);
    expect(live.feature).toBeGreaterThan(0);
    expect(live.keyed).toBeGreaterThan(0);
    expect(live.column).toBeGreaterThan(0);
    dispose();
    expect(getSubscriptionCounts(table)).toEqual({ feature: 0, keyed: 0, column: 0, total: 0 });
  });
});

const PlainSelectCell = (props: { readonly cell: CellApi<unknown, User, SelectionCellApi> }) => (
  <input
    type="checkbox"
    class="col-part-select"
    checked={props.cell.selected}
    onChange={() => props.cell.toggleSelected()}
  />
);

const PlainSelectHeader = (props: { readonly header: HeaderApi<User, SelectionHeaderApi> }) => (
  <input
    type="checkbox"
    class="col-part-all"
    checked={props.header.checked}
    onChange={() => props.header.toggle()}
  />
);

const LabeledCell = (props: { readonly cell: CellApi<unknown, User, SelectionCellApi>; readonly label: string }) => (
  <button class="labeled" onClick={props.cell.toggleSelected}>
    {props.label}
  </button>
);
const KeysFooter = (props: { readonly footer: FooterApi<unknown, User> }) => <output>{Object.keys(props.footer).join()}</output>;

describe("column parts", () => {
  it("apply to components from withProps, and add nothing to a footer", async () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [
        col.custom("select", { parts: [selectable()], cell: withProps(LabeledCell, { label: "Pick" }), footer: KeysFooter }),
      ],
      features: [selection()],
    });
    const table = createRoot(() => createTable(def));
    const { host } = mount(() => {
      const view = createTableRows(table, () => people.slice(0, 1));
      const columns = createVisibleColumns(table);
      return (
        <For each={columns()}>
          {(column) => (
            <>
              <For each={view().rows}>{(row) => <Cell table={table} row={row} column={column} />}</For>
              <Footer table={table} column={column} rows={view().rows} />
            </>
          )}
        </For>
      );
    });
    const labeled = get(host, "button.labeled", HTMLButtonElement);
    expect(labeled.textContent).toBe("Pick");
    labeled.click();
    await settle();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: ["u1"] });
    expect(new Set(texts(host, "output")[0]?.split(","))).toEqual(new Set(["column", "rows", "values", "table", "meta"]));
  });

  it("provides selection APIs to Cell and Header when selectable() is declared on column.parts", async () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [
        col.custom("select", { parts: [selectable()], cell: PlainSelectCell, header: PlainSelectHeader }),
        col.key("name", { label: "Name" }),
      ],
      features: [selection()],
    });
    const table = createRoot(() => createTable(def));
    const { host } = mount(() => <DataTable table={table} data={people} />);
    const boxes = [...host.querySelectorAll<HTMLInputElement>("input.col-part-select")];
    const allBox = get(host, "input.col-part-all", HTMLInputElement);
    expect(boxes).toHaveLength(people.length);
    expect(boxes[0]?.checked).toBe(false);
    expect(allBox.checked).toBe(false);

    allBox.click();
    await settle();
    expect(boxes.every((b) => b.checked)).toBe(true);
    expect(allBox.checked).toBe(true);
  });

  it("clears an all-matching selection from a Header without the rows prop", async () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.custom("select", { parts: [selectable({ scope: "matching" })], header: PlainSelectHeader })],
      features: [selection()],
    });
    const table = createRoot(() => createTable(def));
    const { host } = mount(() => {
      const groups = createHeaderGroups(table);
      return <For each={groups()[0]?.headers ?? []}>{(header) => <Header table={table} header={header} />}</For>;
    });
    const box = get(host, "input.col-part-all", HTMLInputElement);
    box.click();
    await settle();
    expect(table.getFeatureState("selection")).toEqual({ mode: "all", except: [] });
    expect(box.checked).toBe(true);
    box.click();
    await settle();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
    expect(box.checked).toBe(false);
  });
});

const metaName = (meta: Readonly<Record<string, unknown>>) => String(meta["name"]);

// These two get their part from the deprecated `defineCell`, which must keep working.
const SwitchCell = defineCell((props: { readonly cell: CellApi<unknown, unknown, SelectionCellApi> }) => (
  <button class="cell" data-selected={String(props.cell.selected)} onClick={props.cell.toggleSelected}>
    {metaName(props.cell.meta)}
  </button>
), selectable());
const SwitchHeader = defineCell((props: { readonly header: HeaderApi<unknown, SelectionHeaderApi> }) => (
  <button
    class="header"
    data-checked={String(props.header.checked)}
    data-indeterminate={String(props.header.indeterminate)}
    onClick={props.header.toggle}
  >
    {metaName(props.header.meta)}
  </button>
), selectable());
const SwitchFooter = (props: { readonly footer: FooterApi<unknown> }) => <b class="footer">{metaName(props.footer.meta)}</b>;

const switchColumns = [
  defineColumn("select", { cell: SwitchCell, header: SwitchHeader, footer: SwitchFooter }),
] as const;
const switchDef = defineTable<User>()({ getRowId: (user) => user.id, columns: switchColumns, features: [selection()] });
// Without selection(), a definition can't hold the select column, so the slots below keep the first table's column.
const plainDef = defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")], features: [] });
const firstTwo = people.slice(0, 2);

/** The three slots over a table the test can switch. */
const mountSwitch = (wrap: (slots: () => SolidElement) => SolidElement) => {
  const a = counted(createTable(switchDef, { meta: { name: "A" } }));
  const b = counted(createTable(switchDef, { meta: { name: "B" } }));
  const plain = createTable(plainDef, { meta: { name: "plain" } });
  a.table.selection.set(["u1", "u2"], true);
  const [active, setActive] = createSignal<Table<User>>(a.table);
  const { rows } = createTableRows(a.table, () => firstTwo)();
  const row = rows[0];
  const column = createVisibleColumns(a.table)()[0];
  const header = createHeaderGroups(a.table)()[0]?.headers[0];
  if (!row || !column || !header) throw new Error("The table has no row, column or header.");
  const { host } = mount(() =>
    wrap(() => (
      <>
        <Cell table={active()} row={row} column={column} />
        <Header table={active()} header={header} rows={rows} />
        <Footer table={active()} column={column} rows={rows} />
      </>
    )),
  );
  const button = (name: string) => get(host, `button.${name}`, HTMLButtonElement);
  const shown = () => ({
    meta: texts(host, "button, b"),
    selected: button("cell").dataset["selected"],
    checked: button("header").dataset["checked"],
    indeterminate: button("header").dataset["indeterminate"],
  });
  return { a, b, plain, setActive, button, shown };
};

describe("defineCell parts without their feature", () => {
  it.each([
    ["cell", { cell: SwitchCell }],
    ["header", { header: SwitchHeader }],
  ])("defineTable rejects a selectable() %s when the table lacks selection()", (_slot, slots) => {
    const define = () =>
      defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.custom("select", slots)], features: [] });
    expect(define).toThrow("feature:missing");
  });
});

const density = defineFeature({
  name: "density",
  state: { initial: "cozy", rowsEffect: "none" },
  api: (ctx) => ({ set: (next: string) => ctx.setState(next) }),
});
const SortButton = (props: { readonly header: HeaderApi }) => {
  return (
    <Show when={featureOf(props.header.table, sorting)}>
      {(sorter) => <button class="sort" onClick={() => sorter().toggle(props.header.header.id)} />}
    </Show>
  );
};
const DensityButton = (props: { readonly cell: CellApi<string> }) => {
  return (
    <Show when={featureOf(props.cell.table, density)}>
      {(api) => <button class="density" onClick={() => api().set("compact")} />}
    </Show>
  );
};
const slotColumns = defineColumns<User>()((col) => [col.key("name", { sortable: true, header: SortButton, cell: DensityButton })]);
const userId = (user: User) => user.id;
const FeatureSlots = (props: { readonly table: Table<User> }) => {
  const view = createTableRows(props.table, () => people.slice(0, 1));
  const groups = createHeaderGroups(props.table);
  const visible = createVisibleColumns(props.table);
  return (
    <>
      <For each={groups()[0]?.headers}>{(header) => <Header table={props.table} header={header} />}</For>
      <For each={view().rows}>
        {(row) => <For each={visible()}>{(column) => <Cell table={props.table} row={row} column={column} />}</For>}
      </For>
    </>
  );
};

describe("featureOf in a slot component", () => {
  it("calls the commands of built-in and custom features", () => {
    const table = createRoot(() => createTable(defineTable<User>()({ getRowId: userId, columns: slotColumns, features: [sorting(), density()] })));
    const { host } = mount(() => <FeatureSlots table={table} />);
    get(host, "button.sort", HTMLButtonElement).click();
    get(host, "button.density", HTMLButtonElement).click();
    flush();
    expect(table.getFeatureState("sorting")).toEqual([{ id: "name", desc: false }]);
    expect(table.getFeatureState("density")).toBe("compact");
  });

  it("throws feature:missing while rendering when the table lacks the feature", () => {
    const table = createRoot(() => createTable(defineTable<User>()({ getRowId: userId, columns: slotColumns, features: [sorting()] })));
    const { host } = mount(() => (
      <Errored fallback={(error) => <p>{String(error())}</p>}>
        <FeatureSlots table={table} />
      </Errored>
    ));
    expect(texts(host, "p")).toEqual([expect.stringContaining("Add density() to this table's features")]);
  });
});

describe("a new table prop", () => {
  it.each([
    ["standalone", (slots: () => SolidElement) => slots()],
    ["in a keyed For", (slots: () => SolidElement) => <For each={firstTwo.slice(0, 1)} keyed={(user) => user.id}>{() => slots()}</For>],
  ])("moves meta, selection and commands to the new table in place, %s", (_name, wrap) => {
    const { a, b, setActive, button, shown } = mountSwitch(wrap);
    expect(shown()).toEqual({ meta: ["A", "A", "A"], selected: "true", checked: "true", indeterminate: "false" });
    const cell = button("cell");
    const header = button("header");

    setActive(b.table);
    flush();
    expect(shown()).toEqual({ meta: ["B", "B", "B"], selected: "false", checked: "false", indeterminate: "false" });
    expect(a.live()).toBe(0);
    expect(button("cell")).toBe(cell);
    expect(button("header")).toBe(header);

    cell.click();
    flush();
    expect(b.table.getState().selection).toEqual({ mode: "ids", ids: ["u1"] });
    expect(shown()).toMatchObject({ selected: "true", checked: "false", indeterminate: "true" });
    header.click();
    flush();
    expect(b.table.getState().selection).toEqual({ mode: "ids", ids: ["u1", "u2"] });
    expect(shown()).toMatchObject({ selected: "true", checked: "true", indeterminate: "false" });
    expect(a.table.getState().selection).toEqual({ mode: "ids", ids: ["u1", "u2"] });
  });

  it("drops and restores the selection members as the table loses and gains selection", () => {
    const { a, b, plain, setActive, button, shown } = mountSwitch((slots) => slots());
    setActive(plain);
    flush();
    expect(shown()).toEqual({ meta: ["plain", "plain", "plain"], selected: "undefined", checked: "undefined", indeterminate: "undefined" });
    expect(a.live()).toBe(0);
    setActive(b.table);
    flush();
    expect(shown()).toEqual({ meta: ["B", "B", "B"], selected: "false", checked: "false", indeterminate: "false" });
    button("header").click();
    flush();
    expect(shown()).toMatchObject({ selected: "true", checked: "true" });
  });

  it("keeps the selected row when a single-mode header checkbox is clicked", async () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.custom("select", { parts: [selectable()], cell: PlainSelectCell, header: PlainSelectHeader })],
      features: [selection({ mode: "single" })],
    });
    const table = createRoot(() => createTable(def));
    const { host } = mount(() => <DataTable table={table} data={people} />);
    table.selection.toggle("u1");
    await settle();
    get(host, "input.col-part-all", HTMLInputElement).click();
    await settle();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: ["u1"] });
  });
});

const ids = (rows: readonly { readonly id: string }[]) => rows.map((row) => row.id);

describe("createPagination when the data shrinks", () => {
  it("shows the last page that has rows and steps from it", () => {
    const [data, setData] = createSignal<readonly User[]>(people);
    const table = createRoot(() => createTable(makeDef()));
    const { view, pager } = createRoot(() => {
      const rows = createTableRows(table, data);
      return { view: rows, pager: createPagination(table, rows) };
    });
    table.pagination.setPage(2);
    flush();
    expect(ids(view().rows)).toEqual(["u5"]);
    expect(pager).toMatchObject({ pageIndex: 2, pageNumber: 3 });

    setData(people.slice(0, 3));
    flush();
    expect(ids(view().rows)).toEqual(["u3"]);
    expect(pager).toMatchObject({ pageIndex: 1, pageNumber: 2, pageCount: 2, canPrev: true, canNext: false });

    pager.prev();
    flush();
    expect(table.getFeatureState("pagination").pageIndex).toBe(0);
    expect(ids(view().rows)).toEqual(["u1", "u2"]);
    expect(pager).toMatchObject({ pageIndex: 0, pageNumber: 1, canPrev: false, canNext: true });
    pager.next();
    flush();
    expect(ids(view().rows)).toEqual(["u3"]);
    expect(pager).toMatchObject({ pageIndex: 1, canPrev: true, canNext: false });
  });

  it("shows page 0 with no rows when the data empties", () => {
    const [data, setData] = createSignal<readonly User[]>(people);
    const table = createRoot(() => createTable(makeDef()));
    const { view, pager } = createRoot(() => {
      const rows = createTableRows(table, data);
      return { view: rows, pager: createPagination(table, rows) };
    });
    table.pagination.setPage(2);
    setData([]);
    flush();
    expect(view().rows).toEqual([]);
    expect(pager).toMatchObject({ pageIndex: 0, pageNumber: 0, pageCount: 0, canPrev: false, canNext: false });
    pager.prev();
    flush();
    expect(pager.pageIndex).toBe(0);
  });

  it("keeps remotePagination's page while the count is unknown, and steps back from it", () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name")],
      features: [remotePagination()],
      initialState: { pagination: { pageIndex: 4, pageSize: 10 } },
    });
    const [total, setTotal] = createSignal<number | undefined>(undefined);
    const table = createRoot(() => createTable(def));
    const pager = createRoot(() => {
      const rows = createTableRows(
        table,
        () => (total() === undefined ? [] : people),
        () => {
          const totalCount = total();
          return totalCount === undefined ? undefined : { totalCount };
        },
      );
      return createPagination(table, rows);
    });
    expect(pager).toMatchObject({ pageIndex: 4, pageNumber: 0, pageCount: 0, canPrev: true, canNext: false });
    expect(table.getRequest().pagination).toEqual({ pageIndex: 4, pageSize: 10 });
    setTotal(100);
    flush();
    expect(pager).toMatchObject({ pageIndex: 4, pageNumber: 5, pageCount: 10, canPrev: true, canNext: true });
    pager.prev();
    flush();
    expect(pager.pageIndex).toBe(3);
    expect(table.getRequest().pagination).toEqual({ pageIndex: 3, pageSize: 10 });
  });
});

describe("createPagination in cursor mode", () => {
  it.each(["prev", "setPage"] as const)("drops the cursor from the request when %s goes back to the first page", (command) => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name")],
      features: [remotePagination({ mode: "cursor" })],
      initialState: { pagination: { pageIndex: 1, pageSize: 10, cursor: "c10" } },
    });
    const table = createRoot(() => createTable(def));
    const pager = createRoot(() => {
      const rows = createTableRows(
        table,
        () => people,
        () => ({ totalCount: 100 }),
      );
      return createPagination(table, rows);
    });
    // Every request counts: a stale one that a second request corrects still fetches the wrong page.
    const requests: unknown[] = [];
    table.subscribeRequest(() => requests.push(table.getRequest().pagination));
    if (command === "prev") pager.prev();
    else pager.setPage(0);
    flush();
    expect(requests).toEqual([{ pageIndex: 0, pageSize: 10 }]);
    expect(pager).toMatchObject({ pageIndex: 0, cursor: null });
  });
});

describe("createSelection with every matching row selected", () => {
  it("has no count on a remotePagination table until totalCount arrives", () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name")],
      features: [remotePagination(), selection()],
    });
    const loaded = people.slice(0, 2);
    const [total, setTotal] = createSignal<number | undefined>(undefined);
    const table = createRoot(() => createTable(def));
    const summary = createRoot(() => {
      const rows = createTableRows(
        table,
        () => loaded,
        () => {
          const totalCount = total();
          return totalCount === undefined ? undefined : { totalCount };
        },
      );
      return createSelection(table, rows);
    });
    table.selection.toggle("u1");
    flush();
    expect(summary.count).toBe(1);
    table.selection.selectAllMatching();
    flush();
    expect(Object.assign({}, summary)).toMatchObject({ count: undefined, visibleCount: 2, target: { kind: "all", except: [] } });
    table.selection.toggle("u1");
    flush();
    expect(Object.assign({}, summary)).toMatchObject({ count: undefined, visibleCount: 1, except: ["u1"] });
    // A total equal to the loaded page is still a real total.
    setTotal(2);
    flush();
    expect(summary.count).toBe(1);
    setTotal(500);
    flush();
    expect(summary.count).toBe(499);
  });

  it("counts the rows on a client pagination table", () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name")],
      features: [pagination({ sizes: [2] }), selection()],
    });
    const table = createRoot(() => createTable(def));
    const summary = createRoot(() => createSelection(table, createTableRows(table, () => people)));
    table.selection.selectAllMatching();
    flush();
    expect(Object.assign({}, summary)).toMatchObject({ count: 5, visibleCount: 2 });
  });
});

describe("createSelection when the data changes", () => {
  it("counts every row left after an excluded row on another page is deleted", () => {
    const [data, setData] = createSignal<readonly User[]>(people);
    const table = createRoot(() => createTable(makeDef()));
    const summary = createRoot(() => createSelection(table, createTableRows(table, data)));
    table.selection.selectAllMatching();
    table.selection.toggle("u5");
    flush();
    expect(Object.assign({}, summary)).toMatchObject({ count: 4, visibleCount: 2 });
    setData(people.slice(0, 4));
    flush();
    expect(Object.assign({}, summary)).toMatchObject({ count: 4, visibleCount: 2 });
  });

  it("counts every row on a remote page after an excluded row is deleted", () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name")],
      features: [remotePagination(), selection()],
    });
    const [data, setData] = createSignal<readonly User[]>(people.slice(0, 3));
    const table = createRoot(() => createTable(def));
    const summary = createRoot(() => createSelection(table, createTableRows(table, data, () => ({ totalCount: data().length }))));
    table.selection.selectAllMatching();
    table.selection.toggle("u3");
    flush();
    setData(people.slice(0, 2));
    flush();
    expect(Object.assign({}, summary)).toMatchObject({ count: 2, visibleCount: 2 });
  });
});

const Badge = (props: { readonly tone: string; readonly label: string }) => <span data-tone={props.tone}>{props.label}</span>;
const InfoBadge = withProps(Badge, { tone: "info" });

describe("withProps", () => {
  it("updates an unbound prop in place", () => {
    const [label, setLabel] = createSignal("draft");
    const { host } = mount(() => <InfoBadge label={label()} />);
    const badge = get(host, "span", HTMLSpanElement);
    expect(badge.textContent).toBe("draft");
    setLabel("paid");
    flush();
    expect(get(host, "span", HTMLSpanElement)).toBe(badge);
    expect(badge.textContent).toBe("paid");
    expect(badge.dataset["tone"]).toBe("info");
  });

  it("follows a reactive override of a bound prop", () => {
    const [tone, setTone] = createSignal("warning");
    const { host } = mount(() => <InfoBadge label="draft" tone={tone()} />);
    const badge = get(host, "span", HTMLSpanElement);
    expect(badge.dataset["tone"]).toBe("warning");
    setTone("danger");
    flush();
    expect(badge.dataset["tone"]).toBe("danger");
  });

  it("follows the cell's value inside a cell component", () => {
    const def = defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name", { cell: (props: { readonly cell: CellApi<string> }) => <InfoBadge label={props.cell.value} /> })],
    });
    const ada: User = { id: "u1", name: "Ada", age: 36, joined: new Date("2020-01-02T00:00:00Z") };
    const [data, setData] = createSignal<readonly User[]>([ada]);
    const table = createRoot(() => createTable(def));
    const { host } = mount(() => {
      const rows = createTableRows(table, data);
      const columns = createVisibleColumns(table);
      return (
        <For each={rows().rows} keyed={(row) => row.id}>
          {(row) => <For each={columns()}>{(column) => <Cell table={table} row={row()} column={column} />}</For>}
        </For>
      );
    });
    expect(texts(host, "span")).toEqual(["Ada"]);
    setData([{ ...ada, name: "Augusta" }]);
    flush();
    expect(texts(host, "span")).toEqual(["Augusta"]);
  });
});

describe("a column without a cell component", () => {
  interface Item {
    readonly id: string;
    readonly value: unknown;
  }
  const def = defineTable<Item>()({ getRowId: (item) => item.id, columns: (col) => [col.key("value")] });
  const circular: Record<string, unknown> = {};
  circular["self"] = circular;

  const mountItems = (items: () => readonly Item[]) =>
    mount(() => {
      const table = createTable(def);
      const view = createTableRows(table, items);
      const columns = createVisibleColumns(table);
      return (
        <For each={view().rows}>
          {(row) => <For each={columns()}>{(column) => <p><Cell table={table} row={row} column={column} /></p>}</For>}
        </For>
      );
    }).host;

  const cases: readonly (readonly [name: string, value: unknown, shown: string])[] = [
    ["an invalid date", new Date(""), ""],
    ["an object with a bigint", { cents: 6n }, '{"cents":"6"}'],
    ["an array with a bigint", [1n], '["1"]'],
    ["a circular object", circular, ""],
    ["an object whose toJSON gives undefined", { toJSON: () => undefined }, ""],
  ];

  it.each(cases)("renders %s in the first rows", (_name, value, shown) => {
    const host = mountItems(() => [{ id: "a", value: new Date("2026-01-02") }, { id: "b", value }]);
    expect(texts(host, "p")).toEqual(["2026-01-02T00:00:00.000Z", shown]);
  });

  it.each(cases)("keeps every root reactive when %s arrives later", async (_name, value, shown) => {
    const [items, setItems] = createSignal<readonly Item[]>([{ id: "a", value: "first" }]);
    const [count, setCount] = createSignal(0);
    const host = mountItems(items);
    const { host: other } = mount(() => <output>{count()}</output>);
    setItems([{ id: "a", value }]);
    await settle();
    expect(texts(host, "p")).toEqual([shown]);
    setCount(1);
    setItems([{ id: "a", value: "last" }]);
    await settle();
    expect(texts(host, "p")).toEqual(["last"]);
    expect(texts(other, "output")).toEqual(["1"]);
  });

  it("still waits for pending data read inside an object", async () => {
    const { host } = mount(() => {
      const name = createMemo(() => Promise.resolve("Ada"));
      const value = { get name() { return name(); } };
      const table = createTable(def);
      const view = createTableRows(table, () => [{ id: "a", value }]);
      const columns = createVisibleColumns(table);
      return (
        <Loading fallback={<i>Loading</i>}>
          <For each={view().rows}>
            {(row) => <For each={columns()}>{(column) => <p><Cell table={table} row={row} column={column} /></p>}</For>}
          </For>
        </Loading>
      );
    });
    expect(texts(host, "i")).toEqual(["Loading"]);
    await new Promise((done) => setTimeout(done));
    await settle();
    expect(texts(host, "p")).toEqual(['{"name":"Ada"}']);
  });
});

describe("an external binding that reads a signal", () => {
  const def = makeDef();
  type UsersTable = ReturnType<typeof createTable<typeof def>>;
  type Sorting = StateOf<typeof def>["sorting"];

  /** A binding that meets the `get`/`set` contract: `set` flushes, so `get` returns the new state at once. */
  function signalBinding(): ExternalBinding<Sorting> {
    const [state, setState] = createSignal<Sorting>([]);
    const listeners = new Set<() => void>();
    return {
      kind: "external",
      get: () => state(),
      set: (next) => {
        setState(() => next);
        flush();
        for (const listener of listeners) listener();
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    };
  }

  // Each primitive is the table's first subscriber, which is what pulls the
  // binding. `test/dom` fails a test in which Solid logs a warning.
  const primitives: Record<string, (table: UsersTable) => () => unknown> = {
    createFeatureState: (table) => createFeatureState(table, sorting),
    "createFeatureState of an unbound slice": (table) => createFeatureState(table, selection),
    createColumnState: (table) => createColumnState(table, "name", sorting),
    createRowState: (table) => createRowState(table, "u1", selection),
    createHeaderGroups: (table) => createHeaderGroups(table),
    createVisibleColumns: (table) => createVisibleColumns(table),
    createAllColumns: (table) => createAllColumns(table),
    createIsFiltered: (table) => createIsFiltered(table),
    createSelectAll: (table) => {
      const all = createSelectAll(table, () => []);
      return () => all.checked;
    },
    createSelection: (table) => {
      const summary = createSelection(table, () => table.computeRows([]));
      return () => summary.count;
    },
    createPagination: (table) => {
      const pager = createPagination(table, () => table.computeRows([]));
      return () => pager.pageIndex;
    },
    createColumnSort: (table) => {
      const sort = createColumnSort(table, "name");
      return () => sort.dir;
    },
  };

  it.each(Object.entries(primitives))("logs no warning when %s subscribes first", (_name, create) => {
    const Grid = () => {
      const read = create(createTable(def, { bind: { sorting: signalBinding() } }));
      return <output>{typeof read()}</output>;
    };
    const { host } = mount(() => <Grid />);
    expect(host.querySelectorAll("output")).toHaveLength(1);
  });

  it("still follows writes from commands and from outside the table", async () => {
    const binding = signalBinding();
    const tables: UsersTable[] = [];
    const Grid = () => {
      const table = createTable(def, { bind: { sorting: binding } });
      tables.push(table);
      const state = createFeatureState(table, sorting);
      const dir = createColumnState(table, () => "name", sorting);
      return (
        <output>
          {JSON.stringify(state())} {String(dir())}
        </output>
      );
    };
    const { host } = mount(() => <Grid />);
    const [before] = texts(host, "output");
    tables[0]?.sorting.set("name", "asc");
    await settle();
    const [ascending] = texts(host, "output");
    expect(ascending).toContain('{"id":"name","desc":false}');
    expect(ascending).not.toBe(before);
    binding.set([{ id: "name", desc: true }]);
    await settle();
    expect(texts(host, "output")[0]).toContain('{"id":"name","desc":true}');
  });
});

describe("typed meta", () => {
  interface Actions {
    readonly onEdit: (id: string) => void;
    readonly label: string;
  }
  const columns = defineColumns<User, Actions>()((col) => [col.key("name", { sortable: true })]);
  const def = defineTable<User, Actions>()({
    getRowId: (user) => user.id,
    columns: defineRenderers(columns)({
      name: {
        cell: (props) => <button onClick={() => props.cell.meta.onEdit(props.cell.row.id)}>{props.cell.meta.label}</button>,
      },
    }),
  });

  it("reaches cells and follows the app's signals", () => {
    const onEdit = vi.fn<(id: string) => void>();
    const [label, setLabel] = createSignal("Edit");
    const { host } = mount(() => {
      const table = createTable(def, () => ({ meta: { onEdit, label: label() } }));
      return <DataTable table={table} data={people} />;
    });
    get(host, "td button", HTMLButtonElement).click();
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(people[0]?.id);
    expect(texts(host, "td button")).toContain("Edit");
    setLabel("Change");
    flush();
    expect(new Set(texts(host, "td button"))).toEqual(new Set(["Change"]));
  });
});

describe("selection with canSelect", () => {
  interface Asset {
    readonly id: string;
    readonly locked: boolean;
  }
  const LockCell = (props: { readonly cell: CellApi<unknown, Asset, SelectionCellApi> }) => (
    <button
      data-row={props.cell.row.id}
      data-state={`${String(props.cell.canSelect)} ${String(props.cell.selected)}`}
      onClick={props.cell.toggleSelected}
    />
  );
  const def = defineTable<Asset>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.custom("select", { parts: [selectable()], cell: LockCell, header: SelectHeader })],
    features: [pagination({ sizes: [2] }), selection<Asset>({ canSelect: (row) => !row.locked })],
  });
  const start: readonly Asset[] = [
    { id: "a", locked: false },
    { id: "b", locked: true },
    { id: "c", locked: false },
    { id: "d", locked: true },
  ];

  it("gives cells canSelect, ignores toggles on blocked rows, and follows a row that locks", async () => {
    const [data, setData] = createSignal(start);
    const table = createRoot(() => createTable(def));
    const { host } = mount(() => <DataTable table={table} data={data()} />);
    const cell = (id: string) => get(host, `button[data-row=${id}]`, HTMLButtonElement);
    expect(cell("a").dataset["state"]).toBe("true false");
    expect(cell("b").dataset["state"]).toBe("false false");
    cell("b").click();
    await settle();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
    get(host, "input.select-all", HTMLInputElement).click();
    await settle();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: ["a"] });
    expect(get(host, "input.select-all", HTMLInputElement).checked).toBe(true);
    table.selection.selectAllMatching();
    await settle();
    expect(cell("b").dataset["state"]).toBe("false false");
    setData(start.map((row) => ({ ...row, locked: !row.locked })));
    await settle();
    expect(cell("a").dataset["state"]).toBe("false false");
    expect(cell("b").dataset["state"]).toBe("true true");
  });

  it("leaves blocked rows on every page out of a matching select-all and the summary", () => {
    const [data, setData] = createSignal(start);
    const { table, all, summary } = createRoot(() => {
      const made = createTable(def);
      const view = createTableRows(made, data);
      return { table: made, all: createSelectAll(made, () => view().rows, { scope: "matching" }), summary: createSelection(made, view) };
    });
    all.toggle();
    flush();
    expect(Object.assign({}, all)).toMatchObject({ checked: true, indeterminate: false });
    expect(Object.assign({}, summary)).toMatchObject({ count: 2, visibleCount: 1, target: { kind: "all", except: ["b", "d"] } });
    // The row that locks is on the second page.
    setData(start.map((row) => (row.id === "c" ? { ...row, locked: true } : row)));
    flush();
    expect(all.checked).toBe(true);
    expect(Object.assign({}, summary)).toMatchObject({ count: 1, except: ["b", "c", "d"] });
    all.toggle();
    flush();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: [] });
  });
});
