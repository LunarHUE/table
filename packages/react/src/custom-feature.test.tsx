import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Cell, createRow, defineFeature, defineTable, useTable, useTableRows, useVisibleColumns, type Row, type TableStore } from "./index.js";

interface Sale {
  readonly id: string;
  readonly amount: number;
}

const sales: readonly Sale[] = [
  { id: "a", amount: 1 },
  { id: "b", amount: 2 },
  { id: "c", amount: 3 },
];

const marks = defineFeature({
  name: "marks",
  state: { initial: 1 },
  api: (ctx) => ({ set: (from: number) => ctx.setState(from) }),
});

/** Two stages, and only the second one reads `marks`. */
const report = defineFeature.forRow<Sale>()({
  name: "report",
  requires: () => [marks],
  rowStage: [
    { phase: "decorate", reads: ["marks"], run: (rows, ctx) => rows.filter((row) => row.original.amount >= ctx.getFeatureState("marks")) },
    // `toSorted` is newer than the ES2020 lib, and the spread made a copy to sort.
    // oxlint-disable-next-line unicorn/no-array-sort
    { phase: "sort", run: (rows) => [...rows].sort((a, b) => b.original.amount - a.original.amount) },
  ],
});

const salesTable = defineTable<Sale>()({
  getRowId: (sale) => sale.id,
  columns: (col) => [col.key("amount")],
  features: [marks(), report()],
});

const total = createRow<Sale>({ id: "total", original: { id: "total", amount: 6 } });

interface SalesProps {
  readonly onTable: (table: TableStore<typeof salesTable>) => void;
}

function Sales({ onTable }: SalesProps) {
  const table = useTable(salesTable);
  const view = useTableRows(table, sales);
  const columns = useVisibleColumns(table);
  onTable(table);
  const cells = (row: Row<Sale>) => columns.map((column) => <Cell key={column.id} table={table} row={row} column={column} />);
  return (
    <>
      <p aria-label="rows">{view.rows.map((row) => <span key={row.id}>{cells(row)}</span>)}</p>
      <p aria-label="total">{cells(total)}</p>
    </>
  );
}

describe("a custom feature with two row stages", () => {
  it("follows the slices every stage reads, beside a row from createRow", () => {
    let table: TableStore<typeof salesTable> | undefined;
    render(<Sales onTable={(made) => (table = made)} />);
    expect(screen.getByLabelText("rows").textContent).toBe("321");
    expect(screen.getByLabelText("total").textContent).toBe("6");
    act(() => table?.marks.set(2));
    expect(screen.getByLabelText("rows").textContent).toBe("32");
    expect(screen.getByLabelText("total").textContent).toBe("6");
  });
});
