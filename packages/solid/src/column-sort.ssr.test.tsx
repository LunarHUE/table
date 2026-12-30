import { renderToString } from "@solidjs/web";
import { expect, it } from "vitest";
import { createColumnSort, createTable, defineTable, sorting, type StateOf } from "./index.js";
import { counted } from "./test/counted.js";

const def = defineTable<{ readonly id: string; readonly name: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("id", { sortable: true }), col.key("name", { sortable: true })],
  features: [sorting()],
});

type Sorting = StateOf<typeof def>["sorting"];

it("renders a header's sort from the server snapshot and subscribes to nothing", () => {
  const { table, live } = counted(
    createTable(def, {
      bind: {
        sorting: {
          get: (): Sorting => {
            throw new ReferenceError("location is not defined");
          },
          getServerSnapshot: (): Sorting => [
            { id: "name", desc: true },
            { id: "id", desc: false },
          ],
          set: () => {},
          subscribe: () => () => {},
        },
      },
    }),
  );
  const header = (id: string) =>
    renderToString(() => {
      const sort = createColumnSort(table, id);
      return <th aria-sort={sort.ariaSort}>{`${String(sort.dir)}:${String(sort.priority)}`}</th>;
    });
  expect(header("name")).toMatch(/aria-sort="descending".*desc:1/);
  expect(header("id")).toContain("asc:2");
  expect(header("id")).not.toContain("aria-sort");
  expect(live()).toBe(0);
});
