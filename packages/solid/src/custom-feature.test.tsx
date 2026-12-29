import { createRoot, For } from "solid-js";
import { describe, expect, it } from "vitest";
import {
  Cell,
  createRow,
  createTable,
  createTableRows,
  createVisibleColumns,
  defineFeature,
  defineTable,
  type Row,
} from "./index.js";
import { mount, settle, texts } from "./test/dom.js";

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

describe("a custom feature with two row stages", () => {
  it("follows the slices every stage reads, beside a row from createRow", async () => {
    const table = createRoot(() => createTable(salesTable));
    const { host } = mount(() => {
      const view = createTableRows(table, () => sales);
      const columns = createVisibleColumns(table);
      const cells = (row: Row<Sale>) => <For each={columns()}>{(column) => <Cell table={table} row={row} column={column} />}</For>;
      return (
        <>
          <For each={view().rows}>{(row) => <p class="row">{cells(row)}</p>}</For>
          <p class="total">{cells(total)}</p>
        </>
      );
    });
    expect(texts(host, ".row")).toEqual(["3", "2", "1"]);
    expect(texts(host, ".total")).toEqual(["6"]);
    table.marks.set(2);
    await settle();
    expect(texts(host, ".row")).toEqual(["3", "2"]);
    expect(texts(host, ".total")).toEqual(["6"]);
  });
});
