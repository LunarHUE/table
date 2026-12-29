import { createRoot, flush, For, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import {
  Cell,
  createRowState,
  createTable,
  createTableRows,
  createVisibleColumns,
  defineTable,
  expansion,
  featureOf,
  pagination,
  type CellApi,
  type TableStore,
} from "./index.js";
import { get, mount, settle, texts } from "./test/dom.js";

interface Order {
  readonly id: string;
  readonly timeline: readonly string[];
}

const orders: readonly Order[] = [
  { id: "a", timeline: ["placed", "sent"] },
  { id: "b", timeline: [] },
  { id: "c", timeline: ["placed"] },
];

/** How many times each row's cell read whether the row is expanded. */
const reads = new Map<string, number>();

function ExpandCell(props: { readonly cell: CellApi<unknown, Order> }) {
  const isExpanded = () => {
    reads.set(props.cell.row.id, (reads.get(props.cell.row.id) ?? 0) + 1);
    return props.cell.row.isExpanded;
  };
  return (
    <Show when={props.cell.row.canExpand}>
      <button
        id={`toggle-${props.cell.row.id}`}
        aria-expanded={isExpanded() ? "true" : "false"}
        onClick={() => featureOf(props.cell.table, expansion).toggle(props.cell.row.id)}
      >
        Details
      </button>
    </Show>
  );
}

const ordersTable = defineTable<Order>()({
  getRowId: (order) => order.id,
  columns: (col) => [col.custom("expand", { cell: ExpandCell }), col.key("id")],
  features: [expansion({ canExpand: (order: Order) => order.timeline.length > 0 }), pagination({ sizes: [2] })],
});

function Orders(props: { readonly table: TableStore<typeof ordersTable> }) {
  const view = createTableRows(props.table, () => orders);
  const columns = createVisibleColumns(props.table);
  return (
    <>
      <table>
        <tbody>
          <For each={view().rows} keyed={(row) => row.id}>
            {(row) => (
              <Show
                when={row().kind === "detail"}
                fallback={
                  <tr data-row={row().id}>
                    <For each={columns()} keyed={(column) => column.id}>
                      {(column) => (
                        <td class={column().id}>
                          <Cell table={props.table} row={row()} column={column()} />
                        </td>
                      )}
                    </For>
                  </tr>
                }
              >
                <tr>
                  <td class="id">{row().original.timeline.join(", ")}</td>
                </tr>
              </Show>
            )}
          </For>
        </tbody>
      </table>
      <output>{view().totalCount}</output>
      <button class="expand-all" onClick={() => props.table.expansion.expandAll(view().rows)}>
        Expand all
      </button>
      <button class="collapse-all" onClick={props.table.expansion.collapseAll}>
        Collapse all
      </button>
    </>
  );
}

const make = () => createRoot(() => createTable(ordersTable));

describe("expansion", () => {
  it("shows a detail row under an expanded row and keeps the row's element", async () => {
    const table = make();
    const { host } = mount(() => <Orders table={table} />);
    expect(texts(host, "td.id")).toEqual(["a", "b"]);
    expect(host.querySelector("#toggle-b")).toBeNull();
    const row = get(host, "tr[data-row=a]", HTMLTableRowElement);
    const button = get(host, "#toggle-a", HTMLButtonElement);
    button.focus();
    button.click();
    await settle();
    expect(texts(host, "td.id")).toEqual(["a", "placed, sent", "b"]);
    expect(texts(host, "output")).toEqual(["3"]);
    expect(get(host, "tr[data-row=a]", HTMLTableRowElement)).toBe(row);
    expect(get(host, "#toggle-a", HTMLButtonElement)).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    button.click();
    await settle();
    expect(texts(host, "td.id")).toEqual(["a", "b"]);
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("wakes only the toggled row", async () => {
    const table = make();
    const { host } = mount(() => <Orders table={table} />);
    table.pagination.setPageSize(3);
    await settle();
    reads.clear();
    get(host, "#toggle-a", HTMLButtonElement).click();
    await settle();
    expect(reads.get("a")).toBeGreaterThan(0);
    expect(reads.get("c")).toBeUndefined();
  });

  it("runs only the toggled row's createRowState", () => {
    const table = make();
    const runs = { a: 0, c: 0 };
    const open = createRoot(() => ({
      a: createRowState(table, "a", expansion, (part) => (runs.a++, part)),
      c: createRowState(table, "c", expansion, (part) => (runs.c++, part)),
    }));
    expect([open.a(), open.c()]).toEqual([false, false]);
    table.expansion.toggle("a");
    flush();
    expect([open.a(), open.c()]).toEqual([true, false]);
    expect(runs).toEqual({ a: 2, c: 1 });
  });

  it("expands the page's rows and collapses every row", async () => {
    const table = make();
    const { host } = mount(() => <Orders table={table} />);
    get(host, ".expand-all", HTMLButtonElement).click();
    await settle();
    expect(texts(host, "td.id")).toEqual(["a", "placed, sent", "b"]);
    table.pagination.setPage(1);
    await settle();
    expect(texts(host, "td.id")).toEqual(["c"]);
    get(host, ".collapse-all", HTMLButtonElement).click();
    await settle();
    expect(table.getFeatureState("expansion").expanded).toEqual([]);
  });
});
