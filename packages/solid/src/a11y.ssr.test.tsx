import { renderToString } from "@solidjs/web";
import { expect, it } from "vitest";
import { createColumnResize } from "./a11y.js";
import { columnLayout, columnSizeVars, createTable, createVisibleColumns, defineTable } from "./index.js";
import { counted } from "./test/counted.js";

const def = defineTable<{ readonly id: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("id", { label: "ID" })],
  features: [columnLayout()],
  initialState: { columnLayout: { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: { id: 90 } } },
});

it("renders the handle with the committed width and subscribes to nothing", () => {
  const { table, live } = counted(createTable(def));
  const html = renderToString(() => {
    const columns = createVisibleColumns(table);
    const resize = createColumnResize(table, { min: 60, max: 400 });
    return (
      <div style={{ ...columnSizeVars(columns()), ...resize.previewVars() }}>
        {columns().map((column) => (
          <span {...resize.handleProps(column)} />
        ))}
      </div>
    );
  });
  expect(html).toContain("--col-id-size:90px");
  expect(html).toContain('role="separator"');
  expect(html).toContain('aria-label="Resize ID"');
  expect(html).toContain('aria-valuenow="90"');
  expect(html).toContain("touch-action:none");
  expect(html).not.toMatch(/onpointerdown|onkeydown/i);
  expect(live()).toBe(0);
});
