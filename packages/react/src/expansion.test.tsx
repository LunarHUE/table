import { fireEvent, render, screen } from "@testing-library/react";
import { memo } from "react";
import { describe, expect, it } from "vitest";
import {
  Cell,
  defineTable,
  expansion,
  featureOf,
  pagination,
  useRowState,
  useTable,
  useTableRows,
  useVisibleColumns,
  type AnyTable,
  type CellApi,
  type Row,
  type Table,
} from "./index.js";
import { counts, since, track } from "./test/fixtures.js";

interface Order {
  readonly id: string;
  readonly timeline: readonly string[];
}

const orders: readonly Order[] = [
  { id: "a", timeline: ["placed", "sent"] },
  { id: "b", timeline: [] },
  { id: "c", timeline: ["placed"] },
];

interface ExpandCellProps {
  readonly cell: CellApi<unknown, Order>;
}

function ExpandCell({ cell }: ExpandCellProps) {
  const { row } = cell;
  const { toggle } = featureOf(cell.table, expansion);
  if (!row.canExpand) return null;
  return (
    <button type="button" aria-expanded={row.isExpanded} onClick={() => toggle(row.id)}>
      Details for {row.id}
    </button>
  );
}

const ordersTable = defineTable<Order>()({
  getRowId: (order) => order.id,
  columns: (col) => [col.custom("expand", { cell: ExpandCell }), col.key("id")],
  features: [expansion({ canExpand: (order: Order) => order.timeline.length > 0 }), pagination({ sizes: [2] })],
});

interface OrderRowProps {
  readonly table: Table<Order>;
  readonly row: Row<Order>;
}

const OrderRow = memo(function OrderRow({ table, row }: OrderRowProps) {
  const columns = useVisibleColumns(table);
  track(`row:${row.id}`);
  if (row.kind === "detail") {
    return (
      <tr>
        <td colSpan={columns.length}>{row.original.timeline.join(", ")}</td>
      </tr>
    );
  }
  return (
    <tr>
      {columns.map((column) => (
        <td key={column.id}>
          <Cell table={table} row={row} column={column} />
        </td>
      ))}
    </tr>
  );
});

interface OpenProps {
  readonly table: AnyTable;
  readonly id: string;
}

const Open = memo(function Open({ table, id }: OpenProps) {
  track(`open:${id}`);
  return <output aria-label={`open ${id}`}>{String(useRowState(table, id, expansion))}</output>;
});

function Orders() {
  const table = useTable(ordersTable);
  const view = useTableRows(table, orders);
  return (
    <>
      <table>
        <tbody>
          {view.rows.map((row) => (
            <OrderRow key={row.id} table={table} row={row} />
          ))}
        </tbody>
      </table>
      <p data-testid="count">{view.totalCount}</p>
      <Open table={table} id="a" />
      <Open table={table} id="c" />
      <button type="button" onClick={() => table.pagination.setPage(1)}>
        Next
      </button>
      <button type="button" onClick={() => table.expansion.expandAll(view.rows)}>
        Expand all
      </button>
      <button type="button" onClick={table.expansion.collapseAll}>
        Collapse all
      </button>
    </>
  );
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const bodyRows = () => screen.getAllByRole("row").map((row) => row.lastElementChild?.textContent);

describe("expansion", () => {
  it("shows a detail row under an expanded row, from a slot component", () => {
    render(<Orders />);
    expect(bodyRows()).toEqual(["a", "b"]);
    expect(screen.queryByRole("button", { name: "Details for b" })).toBeNull();
    const button = screen.getByRole("button", { name: "Details for a" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    button.focus();
    click("Details for a");
    expect(bodyRows()).toEqual(["a", "placed, sent", "b"]);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    // The row's element stays, so the button keeps the focus.
    expect(document.activeElement).toBe(button);
    expect(screen.getByTestId("count").textContent).toBe("3");
    click("Details for a");
    expect(bodyRows()).toEqual(["a", "b"]);
  });

  it("renders only the toggled row and its state's readers", () => {
    render(<Orders />);
    const before = counts();
    click("Details for a");
    expect(since(before, "row:a")).toBeGreaterThan(0);
    expect(since(before, "row:b")).toBe(0);
    expect(screen.getByLabelText("open a").textContent).toBe("true");
    expect(since(before, "open:a")).toBeGreaterThan(0);
    expect(since(before, "open:c")).toBe(0);
  });

  it("expands the page's rows and collapses every row", () => {
    render(<Orders />);
    click("Expand all");
    expect(bodyRows()).toEqual(["a", "placed, sent", "b"]);
    click("Next");
    expect(bodyRows()).toEqual(["c"]);
    click("Expand all");
    expect(bodyRows()).toEqual(["c", "placed"]);
    click("Collapse all");
    expect(bodyRows()).toEqual(["c"]);
    expect(screen.getByLabelText("open a").textContent).toBe("false");
  });
});
