import { renderToString } from "@solidjs/web";
import { expect, it } from "vitest";
import { createFilterDraftState, createTable, defineTable, remoteFiltering } from "./index.js";
import { counted } from "./test/counted.js";

const def = defineTable<{ readonly id: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("id")],
  features: [remoteFiltering({ initial: { q: "" } })],
});

it("renders the draft from the server snapshot and subscribes to nothing", () => {
  const { table, live } = counted(
    createTable(def, {
      bind: {
        filtering: {
          get: (): { q: string } => {
            throw new ReferenceError("location is not defined");
          },
          getServerSnapshot: () => ({ q: "ada" }),
          set: () => {},
          subscribe: () => () => {},
        },
      },
    }),
  );
  const html = renderToString(() => {
    const draft = createFilterDraftState(table);
    return <p>{`${draft.value().q}:${String(draft.dirty())}`}</p>;
  });
  expect(html).toContain("ada:false");
  expect(live()).toBe(0);
});
