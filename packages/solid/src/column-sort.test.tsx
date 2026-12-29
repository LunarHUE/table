import { createRoot, createSignal, For, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import { createColumnSort, createTable, defineTable, remoteSorting, sorting, type SortingTable } from "./index.js";
import { counted, get, mount, settle, texts } from "./test/dom.js";

interface User {
  readonly id: string;
  readonly name: string;
  readonly age: number;
  readonly city: string;
}

const makeTable = (feature: typeof sorting | typeof remoteSorting = sorting) =>
  createTable(
    defineTable<User>()({
      getRowId: (user) => user.id,
      columns: (col) => [col.key("name", { sortable: true }), col.key("age", { sortable: true }), col.key("city")],
      features: [feature()],
    }),
  );

function SortableHeader(props: { readonly table: SortingTable; readonly id: string }) {
  const sort = createColumnSort(props.table, () => props.id);
  return (
    <th data-col={props.id} data-dir={String(sort.dir)} aria-sort={sort.ariaSort}>
      <button onClick={sort.toggle}>
        {props.id}
        <Show when={sort.priority}>
          <span>, sort priority {sort.priority}</span>
        </Show>
      </button>
    </th>
  );
}

function setup(table: SortingTable = makeTable()) {
  const { host } = mount(() => (
    <table>
      <thead>
        <tr>
          <For each={["name", "age", "city"]}>{(id) => <SortableHeader table={table} id={id} />}</For>
        </tr>
      </thead>
    </table>
  ));
  const click = async (id: string, shiftKey = false) => {
    get(host, `th[data-col=${id}] button`, HTMLButtonElement).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey }));
    await settle();
  };
  const attributes = (name: string) => [...host.querySelectorAll("th")].map((th) => th.getAttribute(name));
  return { table, host, click, sorts: () => attributes("aria-sort"), dirs: () => attributes("data-dir") };
}

describe("createColumnSort", () => {
  it.each([
    ["sorting", sorting],
    ["remoteSorting", remoteSorting],
  ])("cycles one column through its directions with %s", async (_name, feature) => {
    const { host, click, sorts, dirs } = setup(makeTable(feature));
    expect(sorts()).toEqual([null, null, null]);
    expect(dirs()).toEqual(["false", "false", "false"]);
    await click("name");
    expect(sorts()).toEqual(["ascending", null, null]);
    expect(dirs()).toEqual(["asc", "false", "false"]);
    await click("name");
    expect(sorts()).toEqual(["descending", null, null]);
    // One sorted column needs no priority.
    expect(texts(host, "button")).toEqual(["name", "age", "city"]);
    await click("name");
    expect(sorts()).toEqual([null, null, null]);
  });

  it("puts aria-sort on the first sorted column only, and numbers them all", async () => {
    const { host, click, sorts, dirs } = setup();
    await click("age");
    await click("name", true);
    expect(sorts()).toEqual([null, "ascending", null]);
    expect(dirs()).toEqual(["asc", "asc", "false"]);
    expect(texts(host, "button")).toEqual(["name, sort priority 2", "age, sort priority 1", "city"]);
    await click("name", true);
    expect(sorts()).toEqual([null, "ascending", null]);
    expect(dirs()).toEqual(["desc", "asc", "false"]);
  });

  it("moves aria-sort to the next column when the first leaves the sort", async () => {
    const { table, host, click, sorts } = setup();
    table.sorting.replace([
      { id: "age", desc: false },
      { id: "name", desc: true },
    ]);
    await settle();
    expect(sorts()).toEqual([null, "ascending", null]);
    table.sorting.set("age", null);
    await settle();
    expect(sorts()).toEqual(["descending", null, null]);
    expect(texts(host, "button")).toEqual(["name", "age", "city"]);
    await click("age", true);
    // A plain click sorts by its column alone.
    await click("age");
    expect(sorts()).toEqual([null, "descending", null]);
    table.sorting.clear();
    await settle();
    expect(sorts()).toEqual([null, null, null]);
  });

  it("leaves a column that can't sort unsorted", async () => {
    const { click, sorts } = setup();
    await click("city");
    expect(sorts()).toEqual([null, null, null]);
  });

  it("follows an accessor column id, in its values and in toggle", async () => {
    const table = makeTable();
    const [id, setId] = createSignal("name");
    const { host } = mount(() => (
      <table>
        <thead>
          <tr>
            <SortableHeader table={table} id={id()} />
          </tr>
        </thead>
      </table>
    ));
    table.sorting.set("name", "desc");
    await settle();
    const th = get(host, "th", HTMLTableCellElement);
    expect(th.getAttribute("aria-sort")).toBe("descending");
    setId("age");
    await settle();
    expect(th.getAttribute("aria-sort")).toBeNull();
    get(host, "button", HTMLButtonElement).click();
    await settle();
    expect(th.getAttribute("aria-sort")).toBe("ascending");
  });

  it("toggles without an event, reads the store with no owner, and unsubscribes with its owner", () => {
    const { table, live } = counted(makeTable());
    const sort = createColumnSort(table, "name");
    sort.toggle();
    expect([sort.dir, sort.ariaSort, sort.priority]).toEqual(["asc", "ascending", undefined]);
    expect(live()).toBe(0);
    const dispose = createRoot((end) => {
      createColumnSort(table, "name");
      return end;
    });
    expect(live()).toBe(1);
    dispose();
    expect(live()).toBe(0);
  });
});
