import { renderToString } from "@solidjs/web";
import { expect, it } from "vitest";
import { createSelectAll, createSelection, createTable, createTableRows, defineTable, selection, type StateOf } from "./index.js";
import { counted } from "./test/counted.js";

const def = defineTable<{ readonly id: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("id")],
  features: [selection()],
});

type Selection = StateOf<typeof def>["selection"];

it("renders the select-all and the summary from the server snapshot and subscribes to nothing", () => {
  const { table, live } = counted(
    createTable(def, {
      bind: {
        selection: {
          get: (): Selection => {
            throw new ReferenceError("location is not defined");
          },
          getServerSnapshot: (): Selection => ({ mode: "ids", ids: ["a"] }),
          set: () => {},
          subscribe: () => () => {},
        },
      },
    }),
  );
  const html = renderToString(() => {
    const view = createTableRows(table, () => [{ id: "a" }, { id: "b" }]);
    const all = createSelectAll(table, () => view().rows);
    const summary = createSelection(table, view);
    return <p>{`${String(all.checked)}:${String(all.indeterminate)}:${String(summary.count)}:${summary.ids.join()}`}</p>;
  });
  expect(html).toContain("false:true:1:a");
  expect(live()).toBe(0);
});
