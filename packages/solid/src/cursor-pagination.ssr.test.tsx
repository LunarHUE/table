import { renderToString } from "@solidjs/web";
import { expect, it } from "vitest";
import { createCursorPagination, createTable, defineTable, remotePagination, type PageCursors, type PaginationState } from "./index.js";
import { counted } from "./test/counted.js";

const def = defineTable<{ readonly id: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("id")],
  features: [remotePagination({ mode: "cursor" })],
});

const render = (state: PaginationState, cursors: PageCursors) => {
  const { table, live } = counted(
    createTable(def, {
      bind: {
        pagination: {
          get: (): PaginationState => {
            throw new ReferenceError("location is not defined");
          },
          getServerSnapshot: () => state,
          set: () => {},
          subscribe: () => () => {},
        },
      },
    }),
  );
  const html = renderToString(() => {
    const pager = createCursorPagination(table, () => cursors);
    return <p>{`${pager.pageIndex}:${String(pager.cursor)}:${String(pager.canPrev)}:${String(pager.canNext)}`}</p>;
  });
  expect(live()).toBe(0);
  return html;
};

it("renders the pager from the server snapshot and subscribes to nothing", () => {
  expect(render({ pageIndex: 0, pageSize: 10 }, { next: "c1" })).toContain("0:null:false:true");
  expect(render({ pageIndex: 3, pageSize: 10, cursor: "c3" }, { prev: "c2", next: null })).toContain("3:c3:true:false");
});
